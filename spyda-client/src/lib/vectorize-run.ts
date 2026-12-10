import { vectorizePixels, type VectorizeOptions, type VectorizeResult } from './vectorize'

let worker: Worker | null = null
let nextJob = 1

/** Traces a canvas into vector shapes, in a worker where there is one. */
export async function vectorizeCanvas(canvas: HTMLCanvasElement, options: VectorizeOptions): Promise<VectorizeResult> {
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('The layer could not be vectorized.')
  const image = context.getImageData(0, 0, canvas.width, canvas.height)
  if (typeof Worker === 'undefined') return vectorizePixels(image.data, image.width, image.height, options)
  worker ??= new Worker(new URL('../workers/vectorize.worker.ts', import.meta.url), { type: 'module' })
  const id = nextJob++
  const active = worker
  return new Promise<VectorizeResult>((resolve, reject) => {
    const onMessage = (event: MessageEvent<{ id: number; result?: VectorizeResult; error?: string }>) => {
      if (event.data.id !== id) return
      active.removeEventListener('message', onMessage)
      if (event.data.result) resolve(event.data.result)
      else reject(new Error(event.data.error || 'The layer could not be vectorized.'))
    }
    active.addEventListener('message', onMessage)
    active.addEventListener('error', () => reject(new Error('The vectorizer stopped unexpectedly.')), { once: true })
    active.postMessage({ id, buffer: image.data.buffer, width: image.width, height: image.height, options }, [image.data.buffer])
  })
}
