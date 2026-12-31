import { withBrandContext } from '../brands'
/**
 * Spyda AI on the Cut page, the browser's half: hear the edit (mix the main
 * track's sound, find the quiet parts, send it to be transcribed), ask
 * Claude Opus 5.6 for a cut plan, and apply the plan as a ripple cut.
 */
import { supabase } from '../supabase'
import { claudeKeyHeaders } from '../spyda-api'
import { layout, newId, type Clip, type MediaItem, type VideoProject } from './timeline'

export const CUT_AI_CREDITS = 700
/** Sound is heard at 16 kHz mono, which is what speech recognition uses. */
export const HEAR_RATE = 16000
/** Seconds per transcription request (16-bit WAV, about 1.9 MB). */
export const HEAR_CHUNK_SECONDS = 60

export type Range = { start: number; end: number }
export type Word = { word: string; start: number; end: number }
export type CutKind = 'silence' | 'filler' | 'repeat' | 'mistake' | 'off-topic' | 'trim' | 'other'
export type Cut = Range & { kind: CutKind; reason: string }
export type CutPlan = { summary: string; cuts: Cut[] }

/* ── ripple cut ──────────────────────────────────────────────────── */

/** Sorted, merged ranges inside [0, total], each at least 0.05 s. */
export function normaliseRanges(ranges: Range[], total: number): Range[] {
  const sorted = ranges
    .map(range => ({ start: Math.max(0, Math.min(range.start, range.end)), end: Math.min(total, Math.max(range.start, range.end)) }))
    .filter(range => range.end - range.start >= 0.05)
    .sort((a, b) => a.start - b.start)
  const merged: Range[] = []
  for (const range of sorted) {
    const last = merged[merged.length - 1]
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end)
    else merged.push({ ...range })
  }
  return merged
}

/** Where a moment of the old timeline lands after the ranges are removed (a moment inside a range lands where it began). */
export function mapTime(t: number, ranges: Range[]) {
  let removed = 0
  for (const range of ranges) {
    if (t >= range.end) removed += range.end - range.start
    else if (t > range.start) return range.start - removed
    else break
  }
  return t - removed
}

/**
 * Removes timeline ranges from the main track and closes the gaps. Clips are
 * cut in their own source time (speed included); the pieces that remain keep
 * their settings, and only the last piece keeps the clip's transition.
 * Titles, overlays, music, sound and markers after a cut move earlier with it.
 */
export function rippleCut(project: VideoProject, ranges: Range[]): VideoProject {
  const { placed, total } = layout(project.clips)
  const cuts = normaliseRanges(ranges, total)
  if (!cuts.length) return project

  const clips: Clip[] = []
  for (const item of placed) {
    const clip = item.clip
    // The parts of this clip, in its source time, that stay.
    let keep: Range[] = [{ start: clip.in, end: clip.out }]
    for (const cut of cuts) {
      if (cut.end <= item.start || cut.start >= item.end) continue
      const a = clip.in + (Math.max(cut.start, item.start) - item.start) * clip.speed
      const b = clip.in + (Math.min(cut.end, item.end) - item.start) * clip.speed
      keep = keep.flatMap(part => {
        if (b <= part.start || a >= part.end) return [part]
        const out: Range[] = []
        if (a > part.start) out.push({ start: part.start, end: a })
        if (b < part.end) out.push({ start: b, end: part.end })
        return out
      })
    }
    keep = keep.filter(part => (part.end - part.start) / clip.speed >= 0.1)
    keep.forEach((part, index) => {
      const last = index === keep.length - 1
      clips.push({
        ...(index === 0 ? clip : structuredClone(clip)),
        id: index === 0 ? clip.id : newId('clip'),
        in: part.start,
        out: part.end,
        transition: last ? clip.transition : { type: 'cut', duration: 0 },
        // A fade belongs to the clip's real start and end, not to a cut inside it.
        fadeIn: index === 0 && part.start === clip.in ? clip.fadeIn : 0,
        fadeOut: last && part.end === clip.out ? clip.fadeOut : 0,
        // Keyframes are in the clip's own time, which changes when its start is cut.
        keyframes: index === 0 && part.start === clip.in ? clip.keyframes : undefined,
      })
    })
  }

  const move = (start: number) => Math.max(0, mapTime(start, cuts))
  // How much of something that started inside a cut was removed from its beginning.
  const eaten = (start: number) => {
    const inside = cuts.find(cut => start > cut.start && start < cut.end)
    return inside ? inside.end - start : 0
  }

  return {
    ...project,
    clips,
    titles: project.titles.map(title => ({ ...title, start: move(title.start) })),
    ...(project.effects ? { effects: project.effects.flatMap(item => {
      const start = move(item.start), duration = move(item.start + item.duration) - start
      return duration < 0.1 ? [] : [{ ...item, start, duration }]
    }) } : {}),
    overlays: project.overlays?.map(clip => {
      const start = clip.start ?? 0
      const skip = eaten(start)
      const next = { ...clip, start: move(start) }
      if (skip > 0) next.in = Math.min(clip.out - 0.1 * clip.speed, clip.in + skip * clip.speed)
      return next
    }),
    audio: project.audio.map(track => {
      const skip = eaten(track.start)
      const next = { ...track, start: move(track.start) }
      if (skip > 0) next.in = Math.min(track.out - 0.1, track.in + skip)
      return next
    }),
    markers: project.markers?.map(marker => ({ ...marker, t: move(marker.t) })),
  }
}

/** How much shorter the edit gets. */
export function savedSeconds(ranges: Range[], total: number) {
  return normaliseRanges(ranges, total).reduce((sum, range) => sum + range.end - range.start, 0)
}

/* ── hearing the edit ────────────────────────────────────────────── */

export type SpeechSource = 'video' | 'voice' | 'both'

export function speechClips(project: VideoProject, source: SpeechSource) {
  const { placed, total } = layout(project.clips)
  const items = source === 'voice' ? [] : placed.map(({ start, clip }) => ({ start, clip }))
  const voices = source === 'video' ? [] : project.audio.filter(t => t.lane === 'voice').map(t => ({
    start: t.start, clip: { mediaId: t.mediaId, in: t.in, out: t.out, volume: t.volume, speed: 1, muted: false },
  }))
  return { total: Math.max(total, ...voices.map(t => t.start + t.clip.out - t.clip.in)), placed: [...items, ...voices] }
}

/** The chosen speech tracks, mixed down to 16 kHz mono, as it plays on the timeline. */
export async function mixEditSound(project: VideoProject, media: MediaItem[], onProgress?: (share: number) => void, speech: SpeechSource = 'video'): Promise<Float32Array> {
  const { placed, total } = speechClips(project, speech)
  const length = Math.max(1, Math.ceil(total * HEAR_RATE))
  const context = new OfflineAudioContext(1, length, HEAR_RATE)
  const decoded = new Map<string, AudioBuffer | null>()
  let done = 0
  for (const item of placed) {
    const info = media.find(entry => entry.id === item.clip.mediaId)
    done++
    onProgress?.(done / Math.max(1, placed.length))
    if (!info || info.kind === 'image' || item.clip.muted || item.clip.volume <= 0) continue
    if (!decoded.has(info.id)) {
      try {
        const bytes = await (await fetch(info.url)).arrayBuffer()
        decoded.set(info.id, await context.decodeAudioData(bytes))
      } catch { decoded.set(info.id, null) } // a video without sound
    }
    const buffer = decoded.get(info.id)
    if (!buffer) continue
    const source = context.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = item.clip.speed
    const gain = context.createGain()
    gain.gain.value = item.clip.volume
    source.connect(gain).connect(context.destination)
    source.start(item.start, item.clip.in, Math.max(0, item.clip.out - item.clip.in))
  }
  const rendered = await context.startRendering()
  return rendered.getChannelData(0)
}

/**
 * The quiet stretches, at least `min` seconds long. "Quiet" is relative to the
 * edit itself: well below its typical speaking level, so room noise is quiet.
 */
export function findSilences(samples: Float32Array, rate = HEAR_RATE, min = 0.4): Range[] {
  const hop = Math.round(rate * 0.02)
  const levels: number[] = []
  for (let i = 0; i + hop <= samples.length; i += hop) {
    let sum = 0
    for (let j = i; j < i + hop; j++) sum += samples[j] * samples[j]
    levels.push(Math.sqrt(sum / hop))
  }
  if (!levels.length) return []
  const sorted = [...levels].sort((a, b) => a - b)
  const loud = sorted[Math.floor(sorted.length * 0.9)] || 0
  const floor = sorted[Math.floor(sorted.length * 0.1)] || 0
  if (loud < 0.003) return [{ start: 0, end: samples.length / rate }] // silent all through
  const threshold = Math.max(0.002, floor + (loud - floor) * 0.08)
  const out: Range[] = []
  let from = -1
  levels.forEach((level, index) => {
    if (level < threshold) { if (from < 0) from = index }
    else if (from >= 0) { if ((index - from) * 0.02 >= min) out.push({ start: from * 0.02, end: index * 0.02 }); from = -1 }
  })
  if (from >= 0 && (levels.length - from) * 0.02 >= min) out.push({ start: from * 0.02, end: levels.length * 0.02 })
  return out.map(range => ({ start: Math.round(range.start * 100) / 100, end: Math.round(range.end * 100) / 100 }))
}

/** 16-bit PCM WAV of mono samples. */
export function encodeWav(samples: Float32Array, rate = HEAR_RATE): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2)
  const view = new DataView(bytes.buffer)
  const text = (at: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i)) }
  text(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVE')
  text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  text(36, 'data'); view.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true)
  return bytes
}

function toBase64(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/* ── the server ──────────────────────────────────────────────────── */

export async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Sign in to use Spyda AI.')
  const response = await fetch('/api/video-ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...await claudeKeyHeaders() },
    body: JSON.stringify(typeof body.request === 'string' ? { ...body, request: withBrandContext(body.request, 5800) } : body),
  })
  const json = await response.json().catch(() => null)
  if (!response.ok || !json?.ok) throw new Error(json?.error || `Spyda AI could not be reached (${response.status}).`)
  return json as T
}

/** Words with their times on the timeline, heard a minute at a time. Skips stretches that are all quiet. */
export async function transcribeEdit(samples: Float32Array, silences: Range[], onProgress?: (share: number) => void): Promise<Word[]> {
  const chunk = HEAR_CHUNK_SECONDS * HEAR_RATE
  const pieces = Math.ceil(samples.length / chunk)
  const words: Word[] = []
  for (let index = 0; index < pieces; index++) {
    const start = index * HEAR_CHUNK_SECONDS
    const end = Math.min(samples.length / HEAR_RATE, start + HEAR_CHUNK_SECONDS)
    const quiet = silences.some(range => range.start <= start + 0.05 && range.end >= end - 0.05)
    if (!quiet) {
      const audio = `data:audio/wav;base64,${toBase64(encodeWav(samples.subarray(index * chunk, Math.min(samples.length, (index + 1) * chunk))))}`
      const result = await call<{ words: Word[] }>({ action: 'transcribe', audio, offset: start })
      words.push(...result.words)
    }
    onProgress?.((index + 1) / pieces)
  }
  return words
}

export async function requestCutPlan(input: {
  request: string
  duration: number
  range: Range
  words: Word[]
  silences: Range[]
  clips: Array<Range & { name: string }>
  frames: Array<{ t: number; image: string }>
}) {
  return call<CutPlan & { billing?: { creditsCharged: number; walletBalance: number } }>({ action: 'cut', ...input })
}

/** Clip list for the plan: where each clip sits and its file name. */
export function clipList(project: VideoProject, media: MediaItem[]) {
  return layout(project.clips).placed.map(item => ({
    start: Math.round(item.start * 100) / 100,
    end: Math.round(item.end * 100) / 100,
    name: media.find(entry => entry.id === item.clip.mediaId)?.name ?? 'Clip',
  }))
}

/** Up to `count` evenly spaced moments inside the range, for stills. */
export function stillTimes(range: Range, count = 12) {
  const span = range.end - range.start
  const n = Math.max(1, Math.min(count, Math.ceil(span / 2)))
  return Array.from({ length: n }, (_, i) => Math.round((range.start + (span * (i + 0.5)) / n) * 100) / 100)
}


/* ── hearing the edit, once per version of the main track ───────── */

export type Heard = { words: Word[]; silences: Range[] }
let heardCache: { key: string; heard: Heard } | null = null

/** Include timeline offsets so edits to transition lengths invalidate the transcript. */
export function soundKey(project: VideoProject, speech: SpeechSource = 'video') {
  const { placed, total } = speechClips(project, speech)
  return JSON.stringify([speech, total, placed.map(({ start, clip }) => [start, clip.mediaId, clip.in, clip.out, clip.speed, clip.muted, clip.volume])])
}

/** The words and quiet stretches of the edit; reused across pages until the main track changes. */
export async function hearEdit(project: VideoProject, media: MediaItem[], onStep: (step: 'listen' | 'transcribe', share: number) => void, speech: SpeechSource = 'video'): Promise<Heard> {
  const key = soundKey(project, speech)
  if (heardCache?.key === key) return heardCache.heard
  onStep('listen', 0)
  const samples = await mixEditSound(project, media, share => onStep('listen', share), speech)
  const silences = findSilences(samples)
  onStep('transcribe', 0)
  const words = await transcribeEdit(samples, silences, share => onStep('transcribe', share))
  heardCache = { key, heard: { words, silences } }
  return heardCache.heard
}
