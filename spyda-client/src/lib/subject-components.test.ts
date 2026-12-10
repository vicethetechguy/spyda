import { describe, expect, it } from 'vitest'
import { components, groupSubjects } from './subject-components'

function fixture() {
  const mask = new Uint8Array(100 * 60)
  function paint(x: number, y: number, w: number, h: number) {
    for (let row = y; row < y + h; row++) mask.fill(1, row * 100 + x, row * 100 + x + w)
  }
  paint(1, 1, 1, 1) // speckle
  paint(10, 10, 25, 35)
  paint(11, 47, 8, 4) // detached part
  paint(65, 20, 6, 8) // much smaller second object
  return components(mask, 100, 60)
}
describe('Magic Layers subject ownership', () => {
  it('gives separated islands independent layers without boxes and ignores speckles', () => {
    const groups = groupSubjects(fixture().stats, [], 6000)
    expect(groups.map(g => g.bounds.w)).toEqual([25, 6, 8])
  })
  it('keeps detached parts with their detection and assigns a nested subject once', () => {
    const groups = groupSubjects(fixture().stats, [
      { x: 6, y: 5, w: 70, h: 50 }, { x: 63, y: 18, w: 12, h: 12 },
    ], 6000)
    expect(groups.map(g => [g.owner, [...g.ids]])).toEqual([[0, [2, 4]], [1, [3]]])
  })
  it('recovers an outstanding detection without re-emitting the resolved subject', () => {
    const groups = groupSubjects(fixture().stats, [{ x: 63, y: 18, w: 12, h: 12 }], 6000)
    expect(groups.map(g => [...g.ids])).toEqual([[3]])
  })
})
