import { layout, makeClip, makeTitle, newId, type AudioTrackItem, type Clip, type MediaItem, type VideoProject } from './timeline'
import { makeCaption, timedCues } from './captions'
import type { Word } from './cut-ai'
import { encodeWav } from './cut-ai'

const looks = {
  natural: {}, warm: { temperature: 0.28, saturation: 0.08, highlights: -0.12 },
  bright: { exposure: 0.22, shadows: 0.15, vibrance: 0.18 },
  film: { contrast: 0.18, saturation: -0.12, fade: 0.08, vignette: 0.2 },
  cool: { temperature: -0.28, contrast: 0.12, saturation: -0.08 },
}

export type Shot = {
  clip: number; start: number; end: number; headline: string; reason: string
  motion: Clip['motion']; look: keyof typeof looks; transition: Clip['transition']['type']
  effect: 'none' | 'whoosh' | 'impact'
}
export type DirectorPlan = {
  summary: string; shots: Shot[]; narration: string; audio?: string
  billing?: { walletBalance: number; creditsCharged: number }
}

export function directorSource(media: MediaItem[], width: number, height: number, seconds: number): VideoProject {
  const clips = media.map(item => {
    const clip = makeClip(item)
    clip.transition = { type: 'cut', duration: 0 }
    if (item.kind === 'image') clip.out = Math.max(4, seconds / media.length)
    return clip
  })
  return { clips, width, height, audio: [], titles: [] }
}

function lines(words: Word[], width: number, height: number) {
  const groups: Word[][] = []
  for (const word of words) {
    const group = groups.at(-1)
    const last = group?.at(-1)
    if (!group || !last || group.length >= 5 || word.start - last.end > 0.45 ||
        /[.!?]$/.test(last.word) || group.map(w => w.word).join(' ').length + word.word.length > 34) groups.push([word])
    else group.push(word)
  }
  return groups.map(group => {
    const cue = { start: group[0].start, end: group[group.length - 1].end, text: group.map(w => w.word).join(' ') }
    return makeCaption(timedCues([cue], group)[0], width, height)
  })
}

export function assembleDirector(source: VideoProject, shots: Shot[], options: {
  words: Word[]; captions: boolean; music?: MediaItem; musicLevel: number; voice?: MediaItem
  effects: MediaItem[]; sound: boolean; accent?: string
}): VideoProject {
  const original = layout(source.clips).placed
  const { width, height } = source
  const clips = shots.map((shot, index) => {
    const src = original[shot.clip]
    if (!src || !Number.isFinite(shot.start + shot.end) || shot.start < src.start - 0.01 ||
        shot.end > src.end + 0.01 || shot.end - shot.start < 0.19) throw new Error('A shot needs new trim points.')
    const type = index === shots.length - 1 ? 'cut' : shot.transition
    return { ...src.clip, id: newId('clip'), in: Math.max(0, shot.start - src.start),
      out: Math.min(src.clip.out, shot.end - src.start), muted: !!options.voice || !options.sound,
      fit: 'cover' as const, grade: { ...src.clip.grade, ...looks[shot.look] }, motion: shot.motion,
      transition: { type, duration: type === 'cut' ? 0 : 0.3 } }
  })
  if (!clips.length) throw new Error('Keep at least one shot.')
  const { placed, total } = layout(clips)
  const titles = []
  const audio: AudioTrackItem[] = []
  const add = (m: MediaItem, lane: AudioTrackItem['lane'], start: number, volume: number) => {
    const out = Math.min(m.duration, total - start)
    if (out < 0.05) return
    audio.push({ id: newId('audio'), mediaId: m.id, start, volume, lane, in: 0, out,
      fadeIn: lane === 'music' ? Math.min(0.4, out/3) : 0, fadeOut: lane === 'music' ? Math.min(0.8, out/3) : 0 })
  }
  for (const item of placed) {
    const shot = shots[item.index]
    const start = item.start + item.transitionIn / 2, end = item.end - item.transitionOut / 2
    if (shot.headline.trim()) titles.push({ ...makeTitle(start, width, height), text: shot.headline.trim(),
      duration: Math.min(3.5, end - start), y: 0.23, size: height > width ? 0.048 : 0.075, background: true,
      color: options.accent ?? '#ffffff' })
    if (options.captions && !options.voice && options.sound) {
      const delta = item.start - shot.start
      const words = options.words.filter(w => (w.start+w.end)/2 >= shot.start && (w.start+w.end)/2 < shot.end)
        .map(w => ({ ...w, start: Math.max(start, w.start + delta), end: Math.min(end, w.end + delta) }))
        .filter(w => w.end > w.start)
      titles.push(...lines(words, width, height))
    }
    const effect = options.effects.find(m => m.sfx && m.id === 'sfx-' + shot.effect)
    if (effect) add(effect, 'sfx', item.start, 0.24)
  }
  if (options.voice) {
    if (options.voice.duration > total + 0.01) throw new Error('The narration is longer than this cut. Keep more footage or turn narration off.')
    add(options.voice, 'voice', 0, 1)
    if (options.captions) titles.push(...lines(options.words, width, height))
  }
  const music = options.music
  if (music && music.duration >= 0.5) {
    for (let start = 0; start < total; start += music.duration) add(music, 'music', start, options.musicLevel)
  }
  return { width, height, clips, titles: titles.sort((a,b) => a.start-b.start), audio, duck: { on: !!options.voice, amount: 0.45 } }
}

// A locally synthesised score. Chords, bass and a plucked melody share a beat grid.
export function directorMusic(duration: number, energetic: boolean) {
  const rate = 24000, beat = 60 / (energetic ? 116 : 84)
  const samples = new Float32Array(Math.ceil(duration * rate))
  const note = (midi: number, at: number, length: number, level: number, decay: number) => {
    const step = 2 * Math.PI * 440 * 2 ** ((midi - 69) / 12) / rate
    const start = Math.round(at * rate)
    for (let i = 0; i < length * rate && start+i < samples.length; i++) {
      const t = i / rate
      const env = Math.min(1, t * 60, (length - t) * 8) * Math.exp(-decay*t)
      samples[start+i] += level * env * (Math.sin(i*step) + 0.18 * Math.sin(i*step*2))
    }
  }
  const chords = [[57,60,64,71],[53,57,60,64],[48,55,60,64],[55,59,62,69]]
  for (let bar = 0; bar*beat*4 < duration; bar++) {
    const chord = chords[bar%4], at = bar*beat*4
    for (const pitch of chord) note(pitch, at, 4*beat, 0.075, 0.4)
    for (let j = 0; j < 8; j++) {
      const time = at + j * beat/2
      if (!(j%2)) note(chord[0]-12, time, beat, 0.26, energetic ? 6 : 3)
      if (energetic || j%2 === 0) note(chord[[0,2,1,3,2,1,3,1][j]]+12, time, 1.5*beat, 0.14, 5)
    }
  }
  return new File([encodeWav(samples, rate).slice().buffer], energetic ? 'Pulse.wav' : 'Dusk.wav', { type: 'audio/wav' })
}
