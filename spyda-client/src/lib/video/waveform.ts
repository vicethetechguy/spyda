/**
 * The loudness of a sound over time, for drawing its wave on the timeline.
 * Sounds are read once, at a low rate (a drawing needs no more), and kept
 * while the page is open.
 */

/** Loudness readings kept for each second of sound. */
export const PEAKS_PER_SECOND = 40
/** Longer or heavier files are not read: decoding them could exhaust a phone. */
const MAX_SECONDS = 20 * 60
const MAX_BYTES = 80 * 1024 * 1024

/** The loudest sample in each slice of `samples`, scaled so the loudest slice is 1. */
export function peaksOf(samples: Float32Array, rate: number, perSecond = PEAKS_PER_SECOND): Float32Array {
  const size = rate / perSecond
  const peaks = new Float32Array(Math.max(1, Math.ceil(samples.length / size)))
  let loudest = 0
  for (let i = 0; i < samples.length; i++) {
    const slot = Math.min(peaks.length - 1, Math.floor(i / size))
    const level = Math.abs(samples[i])
    if (level > peaks[slot]) peaks[slot] = level
    if (level > loudest) loudest = level
  }
  if (loudest > 0.001) for (let i = 0; i < peaks.length; i++) peaks[i] /= loudest
  return peaks
}

/** `count` bar heights (0..1) for the part of a sound between `from` and `to` seconds. */
export function barsBetween(peaks: Float32Array, from: number, to: number, count: number, perSecond = PEAKS_PER_SECOND): number[] {
  const first = from * perSecond, span = Math.max(0, to - from) * perSecond
  return Array.from({ length: Math.max(0, count) }, (_, index) => {
    const start = Math.floor(first + (span * index) / count)
    const end = Math.max(start + 1, Math.ceil(first + (span * (index + 1)) / count))
    let level = 0
    for (let i = Math.max(0, start); i < end && i < peaks.length; i++) level = Math.max(level, peaks[i])
    return level
  })
}

const known = new Map<string, Promise<Float32Array | null>>()

async function read(url: string): Promise<Float32Array | null> {
  try {
    const response = await fetch(url)
    if (!response.ok) return null
    const bytes = await response.arrayBuffer()
    if (bytes.byteLength > MAX_BYTES) return null
    let context: OfflineAudioContext
    // Older Safari refuses rates this low.
    try { context = new OfflineAudioContext(1, 1, 8000) } catch { context = new OfflineAudioContext(1, 1, 22050) }
    const sound = await context.decodeAudioData(bytes)
    return peaksOf(sound.getChannelData(0), sound.sampleRate)
  } catch {
    return null
  }
}

/** The peaks of a sound file, or null when it cannot (or should not) be read. */
export function loadPeaks(media: { id: string; url: string; duration: number; size?: number }): Promise<Float32Array | null> {
  if (!media.url || media.duration > MAX_SECONDS || (media.size ?? 0) > MAX_BYTES) return Promise.resolve(null)
  let found = known.get(media.id)
  if (!found) {
    found = read(media.url)
    known.set(media.id, found)
    // A file that was not ready yet may be read again later.
    void found.then(peaks => { if (!peaks) known.delete(media.id) })
  }
  return found
}
