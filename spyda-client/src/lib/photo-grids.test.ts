import { describe, expect, it } from 'vitest'
import { PHOTO_GRIDS, gridCells } from './photo-grids'

describe('photo grids', () => {
  it('every grid covers its whole box exactly once', () => {
    for (const grid of PHOTO_GRIDS) {
      const area = grid.cells.reduce((sum, [, , w, h]) => sum + w * h, 0)
      expect(area, grid.id).toBeCloseTo(1, 6)
      for (const [x, y, w, h] of grid.cells) {
        expect(x + w).toBeLessThanOrEqual(1.000001)
        expect(y + h).toBeLessThanOrEqual(1.000001)
      }
    }
  })
  it('places cells with an even gap and keeps the outer edges', () => {
    const grid = PHOTO_GRIDS.find(item => item.id === 'grid-2')!
    const [left, right] = gridCells(grid, { x: 10, y: 10, width: 80, height: 40 }, 1000, 1000, 20)
    expect(left.x).toBeCloseTo(10)
    expect(right.x + right.width).toBeCloseTo(90)
    // 20px gap on a 1000px artboard is 2%.
    expect(right.x - (left.x + left.width)).toBeCloseTo(2)
  })
})
