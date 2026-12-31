import { describe, expect, it } from 'vitest'
import { IDENTITY_TRANSFORM } from './renderer'
import { projectPoint } from './motion'
import { clipBox, hits, itemAt, snapBox, snapTurn } from './stage'

const wide = 16 / 9
describe('touching the picture', () => {
  it('finds a clip exactly where the renderer draws it', () => {
    for (const fit of ['contain', 'cover'] as const) for (const source of [9 / 16, 1, 2.4]) {
      const move = { ...IDENTITY_TRANSFORM, scale: 0.6, x: 0.1, y: -0.2, rotate: 30 }
      const box = clipBox(move, fit, source, wide)
      for (const [u, v] of [[0.02, 0.02], [0.98, 0.5], [0.5, 0.98]]) {
        const inside = projectPoint({ x: u, y: v }, move, fit, source, wide)
        expect(hits(box, inside.x, inside.y, wide)).toBe(true)
      }
      const outside = projectPoint({ x: 1.05, y: 0.5 }, move, fit, source, wide)
      expect(hits(box, outside.x, outside.y, wide)).toBe(false)
    }
  })
  it('picks the topmost thing, and small text beats the picture behind it', () => {
    const text = { x: 0.5, y: 0.5, width: 0.2, height: 0.04, rotate: 0 }, picture = { x: 0.5, y: 0.5, width: 1, height: 1, rotate: 0, main: true }
    expect(itemAt([text, picture], 0.5, 0.5, wide)).toBe(text)
    expect(itemAt([text, picture], 0.5, 0.56, wide, 0.08)).toBe(text)
    expect(itemAt([text, picture], 0.5, 0.9, wide, 0.08)).toBe(picture)
    expect(itemAt([text], 0.1, 0.1, wide, 0.05)).toBeNull()
  })
  it('lines a box up with the middle, the edges and its neighbours, only when close', () => {
    const box = { x: 0.505, y: 0.3, width: 0.2, height: 0.1, rotate: 0 }, reach = { x: 0.01, y: 0.01 }
    expect(snapBox(box, [], reach)).toEqual({ x: 0.5, y: 0.3, guides: [{ axis: 'x', at: 0.5 }] })
    expect(snapBox({ ...box, x: 0.105 }, [], reach).x).toBeCloseTo(0.1)
    expect(snapBox(box, [{ x: 0.8, y: 0.295, width: 0.1, height: 0.3, rotate: 0 }], reach).y).toBeCloseTo(0.295)
    expect(snapBox({ ...box, x: 0.37 }, [], reach).guides).toEqual([])
  })
  it('holds straight angles and stays within half a turn', () => {
    expect([snapTurn(2), snapTurn(-46), snapTurn(20), snapTurn(200), snapTurn(-181)]).toEqual([0, -45, 20, -160, -180])
  })
})
