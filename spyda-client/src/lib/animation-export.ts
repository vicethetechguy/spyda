import type { GifJob, GifResult } from './gif.worker'

/**
 * A design's animation as a file. Every frame is drawn and encoded as fast as
 * the device can, not recorded while it plays, so an export takes a moment
 * rather than the length of the animation.
 */
export type MotionFormat = 'mp4' | 'gif'

export const MOTION_FORMATS: Array<{ id: MotionFormat; label: string; hint: string }> = [
  { id: 'mp4', label: 'MP4', hint: 'A video for posts, stories and reels' },
  { id: 'gif', label: 'GIF', hint: 'Plays by itself, over and over' },
]
export const isMotion = (format: string): format is MotionFormat => format === 'mp4' || format === 'gif'

export type Scene = {
  width: number
  height: number
  /** Seconds. */
  length: number
  moving: boolean
  /** Paints the design as it looks `t` seconds in. */
  paint: (context: CanvasRenderingContext2D, width: number, height: number, t: number) => void
}

const MP4_FPS = 30
/** GIF times are in hundredths of a second; 7 is just over 14 frames a second. */
const GIF_STEP = 7
/** A design without animation still makes a video people can post. */
const STILL_SECONDS = 5

/** The largest size within `edge` on the longer side, in whole even pixels (video needs even ones). */
export function fitEven(width: number, height: number, edge: number) {
  const scale = Math.min(1, edge / Math.max(width, height, 1))
  const even = (value: number) => Math.max(2, Math.round((value * scale) / 2) * 2)
  return { width: even(width), height: even(height) }
}

/** Lets the page paint its progress. A message, not a timer: timers are slowed down in background tabs. */
const breathe = () => new Promise<void>(resolve => {
  const channel = new MessageChannel()
  channel.port1.onmessage = () => { channel.port1.close(); resolve() }
  channel.port2.postMessage(0)
})

export async function exportMp4(scene: Scene, report: (progress: number) => void): Promise<Blob> {
  const mb = await import('mediabunny')
  const { width, height } = fitEven(scene.width, scene.height, 1920)
  const codec = typeof VideoEncoder === 'undefined' ? null : await mb.getFirstEncodableVideoCodec(['avc', 'vp9'], { width, height })
  if (!codec) throw new Error('This browser cannot make videos. Pick GIF, or use Chrome, Edge or Safari. Nothing was charged.')
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  const mp4 = codec === 'avc'
  const output = new mb.Output({ format: mp4 ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat(), target: new mb.BufferTarget() })
  const source = new mb.CanvasSource(canvas, { codec, bitrate: Math.min(16_000_000, Math.max(4_000_000, width * height * MP4_FPS * 0.16)), keyFrameInterval: 2 })
  output.addVideoTrack(source, { frameRate: MP4_FPS })
  await output.start()
  try {
    const frames = Math.round((scene.moving ? scene.length : STILL_SECONDS) * MP4_FPS)
    for (let index = 0; index < frames; index++) {
      if (index === 0 || scene.moving) scene.paint(context, width, height, index / MP4_FPS)
      await source.add(index / MP4_FPS, 1 / MP4_FPS)
      if (index % 6 === 0) { report(index / frames); await breathe() }
    }
    await output.finalize()
  } catch (error) {
    await output.cancel().catch(() => undefined)
    throw error
  }
  return new Blob([output.target.buffer!], { type: mp4 ? 'video/mp4' : 'video/webm' })
}

export async function exportGif(scene: Scene, report: (progress: number) => void, maxEdge = 720): Promise<Blob> {
  const { width, height } = fitEven(scene.width, scene.height, maxEdge)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  const count = scene.moving ? Math.max(2, Math.round((scene.length * 100) / GIF_STEP)) : 1

  const workers = Array.from({ length: Math.min(4, count, Math.max(1, (navigator.hardwareConcurrency || 4) - 1)) }, () => new Worker(new URL('./gif.worker.ts', import.meta.url), { type: 'module' }))
  const parts: Uint8Array<ArrayBuffer>[] = []
  const idle = [...workers]
  let free: (() => void) | null = null
  let failed: Error | null = null
  let open = 0
  const wake = () => { free?.(); free = null }
  for (const worker of workers) {
    worker.onmessage = ({ data }: MessageEvent<GifResult>) => { parts[data.index] = data.bytes; open--; idle.push(worker); wake() }
    worker.onerror = () => { failed = new Error('The GIF could not be made. Try MP4. Nothing was charged.'); wake() }
  }
  const change = () => new Promise<void>(resolve => { free = resolve })

  try {
    let held: { pixels: Uint32Array<ArrayBuffer>; steps: number } | null = null
    let index = 0
    const send = async () => {
      while (!idle.length && !failed) await change()
      if (failed) throw failed
      const job: GifJob = { index, width, height, pixels: held!.pixels, delay: held!.steps * GIF_STEP * 10, first: index === 0 }
      index++
      open++
      idle.pop()!.postMessage(job, [job.pixels.buffer])
    }
    for (let frame = 0; frame < count; frame++) {
      scene.paint(context, width, height, (frame * GIF_STEP) / 100)
      const pixels = new Uint32Array(context.getImageData(0, 0, width, height).data.buffer)
      // A frame that looks the same just holds the last one longer.
      if (held && held.pixels.every((value, at) => value === pixels[at])) held.steps++
      else {
        if (held) await send()
        held = { pixels, steps: 1 }
      }
      report((frame / count) * 0.95)
      await breathe()
    }
    await send()
    while (open && !failed) await change()
    if (failed) throw failed
    return new Blob([...parts, new Uint8Array([0x3b])], { type: 'image/gif' })
  } finally { workers.forEach(worker => worker.terminate()) }
}

export const exportAnimation = (format: MotionFormat, scene: Scene, report: (progress: number) => void) => (format === 'mp4' ? exportMp4 : exportGif)(scene, report)
