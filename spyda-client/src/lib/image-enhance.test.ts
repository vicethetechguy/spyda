import { describe, expect, it } from 'vitest'
import { ENHANCE_PRESETS, boxBlur, enhancePixels } from './image-enhance'

function image(width: number, height: number, paint: (x: number, y: number) => [number, number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(paint(x, y), (y * width + x) * 4)
  return data
}

describe('Image Enhancer', () => {
  it('blurs with a box of the given radius and keeps flat areas flat', () => {
    const flat = new Float32Array(25).fill(100)
    expect([...boxBlur(flat, 5, 5, 2)].every(value => Math.abs(value - 100) < 1e-4)).toBe(true)
    const spike = new Float32Array(9); spike[4] = 90
    expect(boxBlur(spike, 3, 3, 1)[4]).toBeCloseTo(10)
  })

  it('makes a soft edge crisper and a faded picture fuller', () => {
    // A blurry, faded edge: grey 90 on the left, 160 on the right, a ramp between.
    const width = 40, height = 8
    const ramp = (x: number) => 90 + 70 * Math.min(1, Math.max(0, (x - 16) / 8))
    const data = image(width, height, x => [ramp(x), ramp(x), ramp(x), 255])
    const before = [data[(4 * width + 18) * 4], data[(4 * width + 22) * 4]]
    enhancePixels(data, width, height, ENHANCE_PRESETS.balanced)
    const after = [data[(4 * width + 18) * 4], data[(4 * width + 22) * 4]]
    expect(after[1] - after[0]).toBeGreaterThan(before[1] - before[0])
    // Tones are stretched towards a full range.
    expect(data[(4 * width + 2) * 4]).toBeLessThan(90)
    expect(data[(4 * width + 37) * 4]).toBeGreaterThan(160)
  })

  it('leaves transparency alone and keeps greys grey', () => {
    const data = image(12, 12, (x, y) => [120, 120, 120, (x + y) % 2 ? 0 : 200])
    enhancePixels(data, 12, 12, ENHANCE_PRESETS.strong)
    for (let p = 0; p < data.length; p += 4) {
      expect(data[p + 3]).toBe(((p / 4) % 12 + Math.floor(p / 48)) % 2 ? 0 : 200)
      expect(data[p]).toBe(data[p + 1])
      expect(data[p + 1]).toBe(data[p + 2])
    }
  })

  it('revives dull colour more than vivid colour', () => {
    const dull = image(4, 4, () => [140, 120, 110, 255])
    const vivid = image(4, 4, () => [230, 30, 30, 255])
    enhancePixels(dull, 4, 4, { clean: 0, details: 0, clarity: 0, restore: 1 })
    enhancePixels(vivid, 4, 4, { clean: 0, details: 0, clarity: 0, restore: 1 })
    expect(dull[0] - dull[2]).toBeGreaterThan(30)
    expect(vivid[0]).toBeGreaterThanOrEqual(230)
  })
})
