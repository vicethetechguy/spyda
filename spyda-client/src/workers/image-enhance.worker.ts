/// <reference lib="webworker" />
import { enhancePixels, type EnhanceOptions } from '../lib/image-enhance'

/** Enhances pixels off the main thread, so the editor stays responsive. */
self.onmessage = (event: MessageEvent<{ id: number; buffer: ArrayBuffer; width: number; height: number; options: EnhanceOptions }>) => {
  const { id, buffer, width, height, options } = event.data
  try {
    const data = enhancePixels(new Uint8ClampedArray(buffer), width, height, options)
    ;(self as unknown as Worker).postMessage({ id, buffer: data.buffer }, [data.buffer])
  } catch (error) {
    ;(self as unknown as Worker).postMessage({ id, error: error instanceof Error ? error.message : 'The picture could not be enhanced.' })
  }
}
