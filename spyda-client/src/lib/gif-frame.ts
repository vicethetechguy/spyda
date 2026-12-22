import { GIFEncoder, applyPalette, quantize } from 'gifenc'
import type { GifJob } from './gif.worker'

/** One frame of a GIF, with its own 256 colours. The first also carries the file's header and "repeat forever". */
export function encodeGifFrame({ width, height, pixels, delay, first }: Omit<GifJob, 'index'>): Uint8Array<ArrayBuffer> {
  const rgba = new Uint8Array(pixels.buffer)
  const palette = quantize(rgba, 256, { format: 'rgb565' })
  const gif = GIFEncoder({ auto: false })
  if (first) gif.writeHeader()
  gif.writeFrame(applyPalette(rgba, palette, 'rgb565'), width, height, { palette, delay, first, repeat: 0 })
  return gif.bytes()
}
