import { describe, expect, it } from 'vitest'
import { matteIds, openMatte, packFrame, packMatte, refineMask } from './cutout'
import { makeClip } from './timeline'

describe('video background removal', () => {
  it('stores independent masks and samples in original media time after trimming', async () => {
    const frames = [0, 50, 255, 180].map((value, i) => packFrame(new Uint8Array(6).fill(value), i === 2))
    const matte = openMatte(await packMatte(3, 2, 5, 6, frames).arrayBuffer())
    const frame = matte.sample(5 + 0.5/6)
    expect(frame.mix).toBeCloseTo(0.5)
    expect(frame.a[0]).toBe(0)
    expect(frame.b[0]).toBe(50)
    expect(matte.sample(5 + 1.8/6).mix).toBe(0)
    expect(matte.sample(99).a[0]).toBe(180)
    expect(matte.sample(1).a[0]).toBe(0)
  })

  it('rejects damaged project masks', async () => {
    const data = await packMatte(2, 2, 0, 6, [packFrame(new Uint8Array(4), false)]).arrayBuffer()
    expect(() => openMatte(data.slice(0,-1))).toThrow()
    expect(() => openMatte(new ArrayBuffer(32))).toThrow()
  })

  it('filters small changes while preserving fast movement and hard cuts', () => {
    const rgba = (values: number[]) => Uint8Array.from(values.flatMap(a => [255, 255, 255, a]))
    const a = refineMask(rgba([0, 100, 255, 255]))
    const b = refineMask(rgba([0, 120, 255, 100]), a.alpha)
    expect(b.cut).toBe(false)
    expect(b.alpha[1]).toBe(114)
    expect(b.alpha[3]).toBe(100)
    const c = refineMask(rgba([255, 255, 0, 0]), b.alpha)
    expect(c.cut).toBe(true)
    expect(c.coverage).toBe(0.5)
  })

  it('shares the mask across split clips and includes overlays', () => {
    const clip = makeClip({ id: 'test', name: 'test', kind: 'video', duration: 4, height: 10, width: 10, thumbnail: null, url: '' })
    const cutout = { id: 'matte-one', mode: 'blur' as const, colour: '#ffffff', edge: 0, feather: 0.4 }
    const ids = matteIds({ width: 10, height: 10, clips: [{ ...clip, cutout }, { ...clip, cutout }],
      overlays: [{ ...clip, cutout: { ...cutout, id: 'matte-two' } }], titles: [], audio: [] })
    expect([...ids]).toEqual(['matte-one', 'matte-two'])
  })
})
