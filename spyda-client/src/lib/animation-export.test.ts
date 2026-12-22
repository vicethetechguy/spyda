import { describe, expect, it } from 'vitest'
import { fitEven } from './animation-export'
import { encodeGifFrame } from './gif-frame'

describe('animation downloads', () => {
  it('fits a design inside the limit in even pixels, never larger', () => {
    expect(fitEven(1080, 1350, 1920)).toEqual({ width: 1080, height: 1350 })
    expect(fitEven(4961, 7016, 1920)).toEqual({ width: 1358, height: 1920 })
    expect(fitEven(1081, 1, 1920)).toEqual({ width: 1082, height: 2 })
  })
  it('writes a looping GIF whose later frames follow on without a second header', () => {
    const frame = (color: number, first: boolean) => encodeGifFrame({ width: 4, height: 4, pixels: new Uint32Array(16).fill(color), delay: 70, first })
    const [a, b] = [frame(0xff0000ff, true), frame(0xff00ff00, false)]
    const text = (bytes: Uint8Array) => String.fromCharCode(...bytes)
    expect(text(a)).toMatch(/^GIF89a/)
    expect([a[6], a[8]]).toEqual([4, 4])
    expect(text(a)).toContain('NETSCAPE2.0')
    expect(text(b)).not.toContain('GIF89a')
    // Graphic control block, then the delay in hundredths of a second.
    expect([b[0], b[1], b[4]]).toEqual([0x21, 0xf9, 7])
  })
})
