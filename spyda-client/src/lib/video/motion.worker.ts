import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny'
import { cameraStep, corrections, match, type Gray, type MotionMessage, type MotionRequest, type Sample } from './motion'

const send = (value: MotionMessage) => self.postMessage(value)
const round = (n: number) => Math.round(n * 10000) / 10000

self.onmessage = async ({ data }: MessageEvent<MotionRequest>) => {
  const { url, from, to, target } = data
  try {
    const input = new Input({ source: new BlobSource(await (await fetch(url)).blob()), formats: ALL_FORMATS })
    const track = await input.getPrimaryVideoTrack()
    if (!track || !await track.canDecode()) throw new Error()
    const scale = 320 / Math.max(track.displayWidth, track.displayHeight)
    const width = Math.round(track.displayWidth * scale), height = Math.round(track.displayHeight * scale)
    const sink = new CanvasSink(track, { width, height, fit: 'fill', poolSize: 2 })
    const first = await track.getFirstTimestamp()
    const count = Math.ceil((to - from) * 24)
    const times = Array.from({ length: count }, (_, i) => Math.max(first, from + i / 24))
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    let previous: Gray | null = null
    let x = target ? Math.round(target.x * width) : 0, y = target ? Math.round(target.y * height) : 0
    let index = 0, last = -1, lost = false, good = 0
    const path: Sample[] = []
    let shot: Sample[] = []
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      if (!frame) throw new Error()
      ctx.drawImage(frame.canvas, 0, 0)
      const rgba = ctx.getImageData(0, 0, width, height).data
      const pixels = new Uint8Array(width * height)
      for (let i = 0; i < pixels.length; i++) pixels[i] = (rgba[4*i] + 2*rgba[4*i+1] + rgba[4*i+2]) >> 2
      const current = { pixels, width, height }
      const at = round(from + index / 24)
      if (target) {
        if (previous) {
          const step = match(previous, current, x, y, 10, 20)
          if (!step) { lost = true; break }
          x += step.x; y += step.y
        }
        path.push({ at, x: round(x / width), y: round(y / height) })
      } else {
        if (previous) {
          const step = cameraStep(previous, current)
          if (step) { x += step.x; y += step.y; good++ }
          else { path.push(...corrections(shot)); shot = []; x = y = 0 }
        }
        shot.push({ at, x, y })
      }
      previous = current
      const progress = Math.floor(++index * 100 / count)
      if (progress !== last) send({ progress })
      last = progress
    }
    if (!target) path.push(...corrections(shot))
    if (target && path.length < 3) send({ error: 'Choose a distinct edge or pattern away from the frame border.' })
    else if (!target && good < 3) send({ error: 'Too little reliable background detail. Try a longer or clearer shot.' })
    else send({ path, lost })
  } catch { send({ error: 'Could not decode this video for motion analysis. Try an MP4 in Chrome or Edge.' }) }
}
