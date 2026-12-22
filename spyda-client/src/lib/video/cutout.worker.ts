import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny'
import { segmentForeground, type Config } from '@imgly/background-removal'
import { packFrame, packMatte, refineMask, type CutoutJob, type CutoutMessage } from './cutout'

const send = (message: CutoutMessage) => self.postMessage(message)
self.onmessage = async ({ data }: MessageEvent<CutoutJob>) => {
  const { url, from, to, device, fps } = data
  let stage = 'decode'
  try {
    const input = new Input({ source: new BlobSource(await (await fetch(url)).blob()), formats: ALL_FORMATS })
    const track = await input.getPrimaryVideoTrack()
    if (!track || !await track.canDecode()) throw new Error()
    const scale = Math.min(1, 512 / Math.max(track.displayWidth, track.displayHeight))
    const width = Math.max(1, Math.round(track.displayWidth * scale)), height = Math.max(1, Math.round(track.displayHeight * scale))
    const first = await track.getFirstTimestamp()
    const count = Math.max(1, Math.ceil((to - from) * fps))
    if (count > 100000) { send({ error: 'Split this video into shorter shots before removing its background.' }); return }
    const times = Array.from({ length: count }, (_, i) => Math.max(first, from + i / fps))
    const sink = new CanvasSink(track, { width, height, fit: 'fill', poolSize: 2 })
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    const frames: Uint8Array<ArrayBuffer>[] = []
    let previous: Uint8Array | undefined, found = false, bytes = 0
    const config: Config = {
      device, model: 'isnet_quint8', rescale: true, output: { format: 'image/x-rgba8' },
      progress: (key, done, total) => {
        if (!frames.length && key.startsWith('fetch:') && total) send({ status: 'Loading AI files · ' + Math.round(done / total * 100) + '%', progress: 0 })
      },
    }
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      if (!frame) throw new Error()
      ctx.drawImage(frame.canvas, 0, 0)
      const pixels = ctx.getImageData(0, 0, width, height).data
      // IMG.LY's raw codec expects a shape-bearing blob. Its output includes RGBA.
      const source = new Blob([pixels], { type: 'image/x-rgba8;width=' + width + ';height=' + height })
      stage = 'model'
      const mask = await segmentForeground(source, config)
      if (mask.size !== width * height * 4) throw new Error()
      stage = 'decode'
      const { alpha, cut, coverage } = refineMask(new Uint8Array(await mask.arrayBuffer()), previous)
      if (coverage > 0.001 && coverage < 0.999) found = true
      previous = alpha
      const part = packFrame(alpha, cut)
      bytes += part.byteLength
      if (bytes > 192 * 1024 ** 2) { send({ error: 'The mask is too large. Split the clip or use fewer samples.' }); return }
      frames.push(part)
      send({ status: 'Isolating subject · ' + frames.length + ' / ' + count, progress: frames.length / count })
    }
    if (!found || frames.length !== count) { send({ error: 'No clear foreground found. Try a shot with a more distinct subject.' }); return }
    send({ blob: packMatte(width, height, from, fps, frames) })
  } catch {
    if (stage === 'model') send({ error: 'The AI model could not run. Check your connection for the model download and retry.', retryCPU: device === 'gpu' })
    else send({ error: 'Could not decode this clip. Try an MP4 in Chrome or Edge.' })
  }
}
