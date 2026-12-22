import { encodeGifFrame } from './gif-frame'

export type GifJob = { index: number; width: number; height: number; pixels: Uint32Array<ArrayBuffer>; delay: number; first: boolean }
export type GifResult = { index: number; bytes: Uint8Array<ArrayBuffer> }

self.onmessage = ({ data }: MessageEvent<GifJob>) => {
  const result: GifResult = { index: data.index, bytes: encodeGifFrame(data) }
  ;(self as unknown as { postMessage: (message: unknown, transfer: Transferable[]) => void }).postMessage(result, [result.bytes.buffer])
}
