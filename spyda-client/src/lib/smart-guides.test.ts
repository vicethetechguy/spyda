import { describe, expect, it } from 'vitest'
import { sharedRange, snapDrag, unionRect } from './smart-guides'

const artboard = { width: 400, height: 500 }

describe('smart guides', () => {
  // A headline and a narrower button under it: the block is 100 to 260 across.
  const start = unionRect([{ x: 100, y: 50, width: 160, height: 40 }, { x: 140, y: 100, width: 60, height: 20 }])

  it('centres a group on the artboard as one block', () => {
    expect(start).toEqual({ x: 100, y: 50, width: 160, height: 70 })
    const { delta, guides } = snapDrag({ start, raw: { x: 17, y: 30 }, others: [], artboard })
    expect(delta).toEqual({ x: 20, y: 30 })
    expect(guides).toEqual({ v: [200], h: [] })
  })

  it('lines a group up with another layer', () => {
    const { delta, guides } = snapDrag({ start, raw: { x: 60, y: 176 }, others: [{ x: 10, y: 300, width: 30, height: 30 }], artboard })
    expect(delta.y).toBe(180)
    expect(guides).toEqual({ v: [], h: [300] })
  })

  it('moves freely with Alt and along one axis with Shift', () => {
    expect(snapDrag({ start, raw: { x: 17, y: 30 }, others: [], artboard, free: true })).toEqual({ delta: { x: 17, y: 30 }, guides: { v: [], h: [] } })
    expect(snapDrag({ start, raw: { x: 17, y: 60 }, others: [], artboard, axisOnly: true }).delta).toEqual({ x: 0, y: 60 })
  })

  it('stops the whole group at the first layer to reach its limit', () => {
    const range = sharedRange([{ minX: -100, maxX: 140, minY: -50, maxY: 400 }, { minX: -5, maxX: 300, minY: -90, maxY: 100 }])
    expect(range).toEqual({ minX: -5, maxX: 140, minY: -50, maxY: 100 })
    // It would snap to the left edge, but cannot reach it, so no line is shown.
    expect(snapDrag({ start, raw: { x: -98, y: 11 }, others: [], artboard, range })).toEqual({ delta: { x: -5, y: 11 }, guides: { v: [], h: [] } })
  })
})
