import { useEffect, useState } from 'react'
import type { MediaItem } from './timeline'

/**
 * Still frames out of the user's own videos: the strip of pictures along a clip
 * on the timeline, and a thumbnail that is not just the black before the video
 * starts. Files are read one at a time, and not while the project plays.
 */

const MOST = 24
const HEIGHT = 72

/** How much there is to see in a picture, from its pixels (r, g, b, a…): 0 for plain black. */
export function interest(pixels: ArrayLike<number>) {
  let sum = 0, squares = 0
  const count = Math.max(1, Math.floor(pixels.length / 4))
  for (let i = 0; i + 2 < pixels.length; i += 4) {
    const light = 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]
    sum += light; squares += light * light
  }
  const mean = sum / count
  return Math.min(mean, 60) * 0.25 + Math.sqrt(Math.max(0, squares / count - mean * mean))
}
/** Below this a picture is as good as empty. */
export const DULL = 9

/** The source seconds the strip of a video this long shows: the middle of each equal part. */
export function stripTimes(duration: number) {
  const count = Math.min(MOST, Math.max(1, Math.ceil(duration / 2)))
  return Array.from({ length: count }, (_, index) => ((index + 0.5) * duration) / count)
}

/** Where each part of the strip sits along a clip that uses `from`..`to` of its source, in seconds of the clip. */
export function stripParts(count: number, duration: number, from: number, to: number, speed = 1) {
  const part = duration / count
  const parts: Array<{ index: number; start: number; length: number }> = []
  for (let index = 0; index < count; index++) {
    const start = Math.max(from, index * part), end = Math.min(to, index === count - 1 ? Math.max(duration, to) : (index + 1) * part)
    if (end > start) parts.push({ index, start: (start - from) / speed, length: (end - start) / speed })
  }
  return parts
}

/** Moves a video and waits for the picture there. False when it does not come. */
function seekTo(video: HTMLVideoElement, t: number) {
  return new Promise<boolean>(resolve => {
    const done = (ok: boolean) => { window.clearTimeout(timer); video.removeEventListener('seeked', seen); video.removeEventListener('error', failed); resolve(ok) }
    const seen = () => done(true), failed = () => done(false)
    const timer = window.setTimeout(failed, 6000)
    video.addEventListener('seeked', seen)
    video.addEventListener('error', failed)
    video.currentTime = t
  })
}

function draw(video: HTMLVideoElement, width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width)); canvas.height = Math.max(1, Math.round(height))
  canvas.getContext('2d', { willReadFrequently: true })!.drawImage(video, 0, 0, canvas.width, canvas.height)
  return canvas
}

/** The first moment of an opened video with something to see on it, `width` pixels wide. */
export async function pickPicture(video: HTMLVideoElement, duration: number, width = 160, from = 0, to = duration) {
  const span = Math.max(0, to - from)
  let best: { canvas: HTMLCanvasElement; score: number } | null = null
  for (const t of [Math.min(0.5, span / 3), span * 0.1, span * 0.25, span * 0.5, span * 0.75]) {
    if (!await seekTo(video, from + t)) continue
    const canvas = draw(video, width, (width * video.videoHeight) / Math.max(1, video.videoWidth))
    const score = interest(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data)
    if (!best || score > best.score) best = { canvas, score }
    if (score >= DULL * 1.6) break
  }
  return best?.canvas ?? null
}

async function withVideo<T>(url: string, use: (video: HTMLVideoElement) => Promise<T>): Promise<T | null> {
  const video = document.createElement('video')
  video.muted = true; video.playsInline = true; video.preload = 'auto'
  try {
    const ready = await new Promise<boolean>(resolve => {
      const timer = window.setTimeout(() => resolve(false), 10000)
      video.onloadeddata = () => { window.clearTimeout(timer); resolve(true) }
      video.onerror = () => { window.clearTimeout(timer); resolve(false) }
      video.src = url
    })
    return ready && video.videoWidth ? await use(video) : null
  } catch {
    return null
  } finally {
    video.removeAttribute('src'); video.load()
  }
}

/* One file at a time: phones only decode a few videos at once. */
let line: Promise<unknown> = Promise.resolve()
function inLine<T>(work: () => Promise<T>): Promise<T> {
  const next = line.then(work, work)
  line = next.catch(() => undefined)
  return next
}

let resting: Promise<void> | null = null
let wakeUp = () => {}
/** Holds the reading of frames while the project plays or exports, to leave it the room. */
export function restFrames(rest: boolean) {
  if (rest && !resting) resting = new Promise(resolve => { wakeUp = resolve })
  else if (!rest && resting) { wakeUp(); resting = null }
}

/** A sharper, livelier still of part of a video file, for a project's card. */
export const stillOf = (url: string, duration: number, from: number, to: number, width: number) =>
  inLine(() => withVideo(url, async video => (await pickPicture(video, duration, width, from, Math.min(to, duration)))?.toDataURL('image/jpeg', 0.8) ?? null))

/** True when a saved thumbnail is missing or shows nothing. */
export function isDull(thumbnail: string | null): Promise<boolean> {
  if (!thumbnail) return Promise.resolve(true)
  return new Promise(resolve => {
    const image = new Image()
    image.onerror = () => resolve(true)
    image.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = 32; canvas.height = 32
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0, 32, 32)
      resolve(interest(context.getImageData(0, 0, 32, 32).data) < DULL)
    }
    image.src = thumbnail
  })
}

type Strip = { frames: Array<string | null>; /** Parts with nothing to see, such as the black before a video starts. */ dull: Set<number>; listeners: Set<() => void>; wanted: boolean }
const strips = new Map<string, Strip>()

async function fill(strip: Strip, media: Pick<MediaItem, 'url' | 'duration'>) {
  await withVideo(media.url, async video => {
    const times = stripTimes(media.duration)
    // Every eighth first, then the gaps, so a whole clip has pictures soon.
    const order = [8, 4, 2, 1].flatMap((step, pass) => times.map((_, index) => index).filter(index => index % step === 0 && (pass === 0 || index % (step * 2) !== 0)))
    for (const index of order) {
      while (resting) await resting
      if (!strip.listeners.size) { strip.wanted = false; return }
      if (strip.frames[index] || !await seekTo(video, times[index])) continue
      const canvas = draw(video, (HEIGHT * video.videoWidth) / Math.max(1, video.videoHeight), HEIGHT)
      if (interest(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data) < DULL) strip.dull.add(index)
      strip.frames[index] = canvas.toDataURL('image/jpeg', 0.6)
      strip.listeners.forEach(tell => tell())
    }
  })
}

const stripKey = (media: Pick<MediaItem, 'id'>) => media.id

/** The strip of a video, filling in as its frames are read. A part without its own picture yet borrows the nearest one before it. */
export function useStrip(media: MediaItem | undefined): Array<string | null> {
  const [, redraw] = useState(0)
  const key = media?.kind === 'video' && media.url && media.duration > 0 ? stripKey(media) : ''
  useEffect(() => {
    if (!key || !media) return
    let strip = strips.get(key)
    if (!strip) { strip = { frames: stripTimes(media.duration).map(() => null), dull: new Set(), listeners: new Set(), wanted: false }; strips.set(key, strip) }
    const tell = () => redraw(value => value + 1)
    strip.listeners.add(tell)
    tell()
    const current = strip
    if (!current.wanted && current.frames.some(frame => !frame)) { current.wanted = true; void inLine(() => fill(current, media)) }
    return () => { current.listeners.delete(tell) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, media?.url])
  return (key && strips.get(key)?.frames) || []
}

/** The picture nearest to `t` seconds into a file: from its strip when that is read, else (or when that moment is black) its thumbnail. */
export function pictureAt(media: MediaItem | undefined, t: number): string | null {
  if (!media) return null
  const strip = strips.get(stripKey(media)), frames = strip?.frames
  if (strip && frames?.length) {
    const at = Math.min(frames.length - 1, Math.max(0, Math.floor((t / media.duration) * frames.length)))
    for (let index = at; index >= 0; index--) if (frames[index]) return strip.dull.has(index) ? media.thumbnail ?? frames[index] : frames[index]
  }
  return media.thumbnail
}
