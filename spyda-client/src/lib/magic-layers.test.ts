import { afterEach, describe, expect, it, vi } from 'vitest'
import sharp from 'sharp'
import { outlineFit, refineBoundary, separateMatte } from './layer-masks'
import { coverage, findInk, inpaint } from './magic-layers'

class Raster {
  width: number
  height: number
  data: ImageData['data']
  colorSpace = 'srgb' as const
  constructor(width: number, height: number) {
    this.width = width
    this.height = height
    this.data = new Uint8ClampedArray(width * height * 4)
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('Magic Layers separation', () => {
  it('restores a sharp panel boundary behind a removed badge in either orientation', () => {
    vi.stubGlobal('ImageData', Raster)
    for (const vertical of [true, false]) {
      const image = new Raster(80, 80)
      const hole = new Uint8Array(80 * 80)
      const reference = new Raster(80, 80)
      for (let i = 0; i < hole.length; i++) {
        const x = i % 80
        const y = Math.floor(i / 80)
        const colour = (vertical ? x : y) < 40 ? [15, 35, 80, 255] : [245, 170, 40, 255]
        reference.data.set(colour, i * 4)
        hole[i] = Number(Math.hypot(x - 40, y - 40) < 19)
        image.data.set(hole[i] ? [255, 255, 255, 255] : colour, i * 4)
      }
      expect(inpaint(image, hole).data).toEqual(reference.data)
    }
  })

  it('splits touching products on the colour seam, even off-centre', () => {
    const image = new Raster(100, 20)
    const alpha = new Uint8ClampedArray(2000).fill(255)
    for (let i = 0; i < alpha.length; i++) image.data[4*i] = i % 100 < 57 ? 245 : 10
    const { owner } = separateMatte(image, alpha, [
      { x: 0, y: 0, w: 65, h: 20 }, { x: 35, y: 0, w: 65, h: 20 },
    ])
    expect(owner.every((id, i) => id === (i % 100 < 57 ? 1 : 2))).toBe(true)
  })

  it('keeps a soft shadow from gluing two subjects together', () => {
    const image = new Raster(40, 10)
    const alpha = Uint8ClampedArray.from({ length: 400 }, (_, i) => i % 40 < 15 || i % 40 >= 25 ? 255 : 50)
    const { count, owner } = separateMatte(image, alpha, [])
    expect(count).toBe(2)
    expect(owner[16]).toBe(1)
    expect(owner[23]).toBe(2)
    expect(separateMatte(image, alpha.fill(75), []).count).toBe(0)
  })

  it('prefers the outline fitting the intended object over a larger surrounding panel or smaller detail', () => {
    const box = { x: 10, y: 10, w: 80, h: 80 }
    const fit = outlineFit(box, box, 0.88)
    expect(fit).toBeGreaterThan(outlineFit({ x: 0, y: 0, w: 100, h: 100 }, box, 0.94))
    expect(fit).toBeGreaterThan(outlineFit({ ...box, w: 30, h: 30 }, box, 0.99))
  })

  it('recovers partial opacity at a high contrast edge and retains uncertain hair', () => {
    const image = new Raster(11, 1)
    const alpha = new Uint8ClampedArray(11).fill(255, 5)
    for (let x = 0; x < 11; x++) image.data[4*x] = x < 5 ? 0 : x === 5 ? 96 : 255
    expect(refineBoundary(image, alpha)[5]).toBe(96)
    image.data[21] = 240
    alpha[5] = 80
    expect(refineBoundary(image, alpha)[5]).toBe(80)
  })

  it('separates light lettering across a wide gradient and restores the gradient behind it', () => {
    vi.stubGlobal('ImageData', Raster)
    const image = new Raster(160, 60)
    const mask = new Uint8Array(160 * 60)
    for (let i = 0; i < mask.length; i++) {
      const x = i % 160, y = Math.floor(i / 160)
      mask[i] = Number(x >= 20 && x < 140 && x % 20 < 10 && y >= 15 && y < 45)
      image.data.set(mask[i] ? [255,255,255,255] : [x,40,80,255], i * 4)
    }
    const ink = findInk(image, { x: 20, y: 15, w: 110, h: 30 }, new Uint8Array(mask.length), { x: 0.15, y: 0.25 }, true)
    expect(ink?.mask).toEqual(mask)
    const restored = inpaint(image, mask)
    expect(restored.data.every((v, i) => i % 4 !== 0 || Math.abs(v - (i/4) % 160) <= 2)).toBe(true)
  })

  it('lifts both the dark and light words of the sample headline', async () => {
    const { data, info } = await sharp('public/assets/spyda-sample-01.jpeg').ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const image = new Raster(info.width, info.height)
    image.data.set(data)
    const line = { x: 55, y: 658, w: 342, h: 42 }
    const ink = findInk(image, line, new Uint8Array(info.width*info.height), { x: 0.74, y: 0.22 }, true)!
    const lifted = coverage(image, ink.mask, ink.box, ink.paper, ink.colours, 0.5)
    let dark = 0, light = 0
    for (let i = 0; i < lifted.length; i++) {
      if (i % info.width < 222) dark += lifted[i]
      else light += lifted[i]
    }
    expect(dark).toBeGreaterThan(1500)
    expect(light).toBeGreaterThan(1000)
  })

  it('isolates the sample flyer caption without grabbing the adjacent line', async () => {
    const { data, info } = await sharp('public/assets/spyda-sample-01.jpeg').ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const image = new Raster(info.width, info.height)
    image.data.set(data)
    const ink = findInk(image, { x: 55, y: 819, w: 249, h: 23 }, new Uint8Array(info.width*info.height), { x: 0.5, y: 0.22 }, true)
    expect(ink?.box.x).toBeLessThan(61)
    expect(ink?.box.w).toBeGreaterThan(235)
    expect(ink!.box.y + ink!.box.h).toBeLessThan(848)
    expect(ink!.pixels).toBeGreaterThan(1000)
  })
})
