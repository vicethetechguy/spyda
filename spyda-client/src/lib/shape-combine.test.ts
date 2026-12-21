import { describe, expect, it } from 'vitest'
import type { DesignDocument, DesignObject } from '../core/design-document'
import { DesignObjectSchema } from '../core/design-document'
import { canCombine, makeLayer, shapeLayer } from './editor-objects'
import { SHAPES } from './shape-library'
import { combineShapes } from './shape-combine'

const document = { canvas: { width: 1000, height: 1000 }, objects: [], sections: [{ id: 'main' }] } as unknown as DesignDocument
const rect = (x: number, y: number, width: number, height: number, zIndex: number, fill = '#ff0000') => {
  const layer = makeLayer(document, 'rect', { bounds: { x, y, width, height }, zIndex, fill })
  layer.style.borderRadius = 0
  return layer
}
/** Signed area in percent units: a hole wound the other way is subtracted. */
const area = (layer: DesignObject) => {
  const { width, height } = layer.transform.bounds!
  const points = layer.geometry!.points!.map(([x, y]) => [x * width, y * height])
  return Math.abs(points.reduce((sum, [x, y], i) => { const [nx, ny] = points[(i + 1) % points.length]; return sum + x * ny - nx * y }, 0) / 2)
}

describe('combineShapes', () => {
  const back = rect(10, 10, 20, 20, 1, '#111111'), front = rect(20, 10, 20, 20, 2, '#222222')

  it('joins, cuts, overlaps and splits', () => {
    expect(area(combineShapes(document, [back, front], 'unite')!)).toBeCloseTo(600, 0)
    expect(area(combineShapes(document, [back, front], 'subtract')!)).toBeCloseTo(200, 0)
    expect(area(combineShapes(document, [back, front], 'intersect')!)).toBeCloseTo(200, 0)
    expect(area(combineShapes(document, [back, front], 'exclude')!)).toBeCloseTo(400, 0)
  })

  it('cuts the front from the back whatever the click order, and keeps the right colour', () => {
    const cut = combineShapes(document, [front, back], 'subtract')!
    expect(cut.transform.bounds!.x).toBeCloseTo(10)
    expect(cut.style.fill).toBe('#111111')
    expect(combineShapes(document, [front, back], 'unite')!.style.fill).toBe('#222222')
  })

  it('cuts a hole, and the result can be combined again', () => {
    const ring = combineShapes(document, [rect(10, 10, 40, 40, 1), rect(20, 20, 20, 20, 2)], 'subtract')!
    expect(area(ring)).toBeCloseTo(1200, 0)
    expect(ring.style.stroke).toBeNull()
    expect(area(combineShapes(document, [ring, rect(25, 25, 10, 10, 9)], 'unite')!)).toBeCloseTo(1300, 0)
  })

  it('turns layers around their top-left corner, like the canvas', () => {
    const turned = rect(50, 50, 20, 10, 2)
    turned.transform.rotation = 90
    const { x, y, width, height } = combineShapes(document, [turned, rect(41, 51, 2, 2, 1)], 'unite')!.transform.bounds!
    expect([x, y, width, height].map(Math.round)).toEqual([40, 50, 10, 20])
  })

  it('stays inside the document limits for detailed shapes', () => {
    const detailed = SHAPES.filter(shape => !shape.open && shape.points.length > 100).slice(0, 4)
      .map((shape, index) => shapeLayer(document, shape, { center: [40 + index * 6, 50], zIndex: index }))
    const result = combineShapes(document, detailed, 'unite')!
    expect(result.geometry!.points!.length).toBeLessThanOrEqual(400)
    expect(DesignObjectSchema.safeParse(result).success).toBe(true)
  })

  it('returns nothing when nothing is left', () => {
    expect(combineShapes(document, [rect(0, 0, 10, 10, 1), rect(50, 50, 10, 10, 2)], 'intersect')).toBeNull()
  })

  it('offers only filled shapes', () => {
    expect(canCombine(back)).toBe(true)
    expect(canCombine(makeLayer(document, 'line'))).toBe(false)
    expect(canCombine(makeLayer(document, 'text'))).toBe(false)
  })
})
