/**
 * Image Enhancer: restores a picture's clarity, detail and colour.
 *
 * Works on raw RGBA pixels (so it runs in a worker and in tests), in four
 * passes on brightness, so colours never shift:
 *   1. Clean: smooths the faint speckle of noise and compression blocks,
 *      keeping real edges (differences larger than the noise level).
 *   2. Details: an unsharp mask with a threshold, so it sharpens edges,
 *      type and texture but not the noise it just cleaned.
 *   3. Clarity: local contrast at a wide radius, strongest in the midtones,
 *      which lifts a flat or hazy picture without clipping highlights.
 *   4. Restore: stretches faded tones to a full black-to-white range and
 *      gently revives washed-out colour (vibrance: dull colours most).
 * Transparency is left exactly as it was.
 */

export type EnhanceOptions = {
  /** 0..1 each. */
  clean: number
  details: number
  clarity: number
  restore: number
}

export type EnhanceStrength = 'light' | 'balanced' | 'strong'

export const ENHANCE_PRESETS: Record<EnhanceStrength, EnhanceOptions> = {
  light: { clean: 0.3, details: 0.35, clarity: 0.25, restore: 0.35 },
  balanced: { clean: 0.5, details: 0.6, clarity: 0.45, restore: 0.6 },
  strong: { clean: 0.7, details: 0.9, clarity: 0.7, restore: 0.85 },
}

/** Separable box blur with running sums: O(pixels) whatever the radius. */
export function boxBlur(source: Float32Array, width: number, height: number, radius: number): Float32Array {
  const r = Math.max(1, Math.round(radius))
  const temp = new Float32Array(source.length)
  const out = new Float32Array(source.length)
  for (let y = 0; y < height; y += 1) {
    const row = y * width
    let sum = 0
    for (let x = -r; x <= r; x += 1) sum += source[row + Math.min(width - 1, Math.max(0, x))]
    for (let x = 0; x < width; x += 1) {
      temp[row + x] = sum / (2 * r + 1)
      sum += source[row + Math.min(width - 1, x + r + 1)] - source[row + Math.max(0, x - r)]
    }
  }
  for (let x = 0; x < width; x += 1) {
    let sum = 0
    for (let y = -r; y <= r; y += 1) sum += temp[Math.min(height - 1, Math.max(0, y)) * width + x]
    for (let y = 0; y < height; y += 1) {
      out[y * width + x] = sum / (2 * r + 1)
      sum += temp[Math.min(height - 1, y + r + 1) * width + x] - temp[Math.max(0, y - r) * width + x]
    }
  }
  return out
}

/** Two box passes: close to a Gaussian, without its cost. */
function softBlur(source: Float32Array, width: number, height: number, radius: number) {
  return boxBlur(boxBlur(source, width, height, radius), width, height, radius)
}

/** Enhances `data` (RGBA, width × height) in place and returns it. */
export function enhancePixels(data: Uint8ClampedArray, width: number, height: number, options: EnhanceOptions): Uint8ClampedArray {
  const count = width * height
  if (!count) return data
  const luma = new Float32Array(count)
  for (let i = 0, p = 0; i < count; i += 1, p += 4) luma[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]

  let next = luma
  // 1. Clean: pull small wiggles towards their neighbourhood, leave real edges.
  if (options.clean > 0) {
    const blurred = softBlur(luma, width, height, 1)
    const noise = 2 + options.clean * 7
    next = new Float32Array(count)
    for (let i = 0; i < count; i += 1) {
      const diff = luma[i] - blurred[i]
      const keep = Math.min(1, Math.abs(diff) / noise)
      next[i] = blurred[i] + diff * (keep * keep * (3 - 2 * keep) * options.clean + (1 - options.clean))
    }
  }

  // 2. Details: sharpen what is clearly an edge; fade out below the noise floor.
  if (options.details > 0) {
    const blurred = softBlur(next, width, height, 1)
    const amount = 0.4 + options.details * 1.4
    const floor = 1.5 + options.clean * 3
    const sharpened = new Float32Array(count)
    for (let i = 0; i < count; i += 1) {
      const detail = next[i] - blurred[i]
      const gate = Math.min(1, Math.abs(detail) / floor)
      sharpened[i] = next[i] + amount * detail * gate
    }
    next = sharpened
  }

  // 3. Clarity: wide local contrast, weighted to the midtones.
  if (options.clarity > 0) {
    const radius = Math.max(4, Math.round(Math.max(width, height) / 160))
    const blurred = softBlur(next, width, height, radius)
    const amount = options.clarity * 0.9
    for (let i = 0; i < count; i += 1) {
      const tone = next[i] / 255
      const mid = 1 - (2 * tone - 1) ** 2
      next[i] += amount * (next[i] - blurred[i]) * (0.35 + 0.65 * mid)
    }
  }

  // 4. Restore tones: find where the picture's own black and white sit (ignoring a few stray pixels).
  let low = 0, high = 255
  if (options.restore > 0) {
    const histogram = new Uint32Array(256)
    for (let i = 0, p = 3; i < count; i += 1, p += 4) if (data[p] > 16) histogram[Math.max(0, Math.min(255, Math.round(luma[i])))] += 1
    const total = histogram.reduce((sum, value) => sum + value, 0)
    if (total) {
      const clip = total * 0.004
      let seen = 0
      while (low < 254 && seen + histogram[low] <= clip) seen += histogram[low++]
      seen = 0
      while (high > low + 1 && seen + histogram[high] <= clip) seen += histogram[high--]
      // Only fix a real fade, and never stretch a picture that is meant to be low-contrast to extremes.
      low = Math.min(low, 60) * options.restore
      high = 255 - (255 - Math.max(high, 195)) * options.restore
    }
  }
  const range = Math.max(1, high - low)
  const vibrance = options.restore * 0.35

  for (let i = 0, p = 0; i < count; i += 1, p += 4) {
    const delta = next[i] - luma[i]
    let r = data[p] + delta, g = data[p + 1] + delta, b = data[p + 2] + delta
    if (options.restore > 0) {
      r = ((r - low) / range) * 255
      g = ((g - low) / range) * 255
      b = ((b - low) / range) * 255
      // Vibrance: dull colours gain the most saturation, vivid ones barely any.
      const max = Math.max(r, g, b), min = Math.min(r, g, b)
      const saturation = max > 0 ? (max - min) / max : 0
      const boost = vibrance * (1 - saturation)
      const grey = 0.299 * r + 0.587 * g + 0.114 * b
      r += (r - grey) * boost
      g += (g - grey) * boost
      b += (b - grey) * boost
    }
    data[p] = r
    data[p + 1] = g
    data[p + 2] = b
  }
  return data
}

let worker: Worker | null = null
let nextJob = 1

/** Runs the enhancer on a canvas, in a worker where there is one, and returns the same canvas. */
export async function enhanceCanvas(canvas: HTMLCanvasElement, options: EnhanceOptions): Promise<HTMLCanvasElement> {
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('The picture could not be enhanced.')
  const image = context.getImageData(0, 0, canvas.width, canvas.height)
  if (typeof Worker === 'undefined') {
    enhancePixels(image.data, image.width, image.height, options)
    context.putImageData(image, 0, 0)
    return canvas
  }
  worker ??= new Worker(new URL('../workers/image-enhance.worker.ts', import.meta.url), { type: 'module' })
  const id = nextJob++
  const active = worker
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const onMessage = (event: MessageEvent<{ id: number; buffer?: ArrayBuffer; error?: string }>) => {
      if (event.data.id !== id) return
      active.removeEventListener('message', onMessage)
      if (event.data.buffer) resolve(event.data.buffer)
      else reject(new Error(event.data.error || 'The picture could not be enhanced.'))
    }
    active.addEventListener('message', onMessage)
    active.addEventListener('error', () => reject(new Error('The enhancer stopped unexpectedly.')), { once: true })
    active.postMessage({ id, buffer: image.data.buffer, width: image.width, height: image.height, options }, [image.data.buffer])
  })
  context.putImageData(new ImageData(new Uint8ClampedArray(buffer), canvas.width, canvas.height), 0, 0)
  return canvas
}
