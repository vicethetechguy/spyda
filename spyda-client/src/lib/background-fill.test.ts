import { describe, expect, it } from 'vitest'
import { coverMask, smoothFill } from './background-fill'

describe('background fill', () => {
  it('continues a gradient across a large hole and leaves the rest alone', () => {
    const w = 80, h = 60
    const pixels = new Uint8ClampedArray(w * h * 4), mask = new Uint8Array(w * h)
    for (let i = 0; i < w * h; i++) {
      const x = i % w, y = (i - x) / w
      const inside = x > 15 && x < 65 && y > 12 && y < 48
      mask[i] = inside ? 1 : 0
      pixels.set(inside ? [255, 0, 0, 255] : [x * 3, 100, y * 4, 255], i * 4)
    }
    expect(smoothFill(pixels, mask, w, h)).toBe(true)
    for (let i = 0; i < w * h; i++) {
      const x = i % w, y = (i - x) / w
      const allowed = mask[i] ? 12 : 0
      expect(Math.abs(pixels[i * 4] - x * 3)).toBeLessThanOrEqual(allowed)
      expect(Math.abs(pixels[i * 4 + 1] - 100)).toBeLessThanOrEqual(allowed)
      expect(Math.abs(pixels[i * 4 + 2] - y * 4)).toBeLessThanOrEqual(allowed)
    }
  })

  it('reports a picture with no background showing', () => {
    expect(smoothFill(new Uint8ClampedArray(16), new Uint8Array(4).fill(1), 2, 2)).toBe(false)
  })

  it('covers what a lifted shape encloses, with a margin, and not the far corner', () => {
    const w = 60, h = 60, mask = new Uint8Array(w * h)
    for (let y = 15; y < 46; y++) for (let x = 15; x < 46; x++) if (x < 17 || x > 43 || y < 17 || y > 43) mask[y * w + x] = 1
    const cover = coverMask(mask, w, h, 2)
    expect(cover[30 * w + 30]).toBe(1)
    expect(cover[30 * w + 13]).toBe(1)
    expect(cover[30 * w + 10]).toBe(0)
    expect(cover[0]).toBe(0)
  })
})
