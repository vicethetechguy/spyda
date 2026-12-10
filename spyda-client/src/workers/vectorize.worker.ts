/// <reference lib="webworker" />
import { vectorizePixels, type VectorizeOptions } from '../lib/vectorize'

/** Traces pixels into vector shapes off the main thread. */
self.onmessage = (event: MessageEvent<{ id: number; buffer: ArrayBuffer; width: number; height: number; options: VectorizeOptions }>) => {
  const { id, buffer, width, height, options } = event.data
  try {
    const result = vectorizePixels(new Uint8ClampedArray(buffer), width, height, options)
    ;(self as unknown as Worker).postMessage({ id, result })
  } catch (error) {
    ;(self as unknown as Worker).postMessage({ id, error: error instanceof Error ? error.message : 'The layer could not be vectorized.' })
  }
}
