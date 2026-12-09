import { describe, expect, it } from 'vitest'
import { adaptBreakdownToDesignDocument, parseDesignDocument } from '../core/design-document'
import { applyDesignEdits } from '../core/constraint-engine'
import { FLYER_ELEMENTS, SHAPES, SHAPE_CATEGORIES, findShape, searchShapes } from './shape-library'
import { CANVAS_PRESETS, blankBreakdown, shapeLayer } from './editor-objects'

const blankDesign = () => adaptBreakdownToDesignDocument(blankBreakdown(CANVAS_PRESETS[0]), { canvas: { width: 1080, height: 1350 } })

describe('Shape library', () => {
  it('has a good number of shapes in every group', () => {
    expect(SHAPES.length).toBeGreaterThanOrEqual(70)
    for (const category of SHAPE_CATEGORIES) expect(SHAPES.filter(item => item.category === category.id).length).toBeGreaterThanOrEqual(4)
    expect(new Set(SHAPES.map(item => item.id)).size).toBe(SHAPES.length)
  })

  it('draws every shape inside its own box, within the canvas point limit', () => {
    for (const item of SHAPES) {
      expect(item.points.length, item.id).toBeGreaterThanOrEqual(2)
      expect(item.points.length, item.id).toBeLessThanOrEqual(400)
      for (const [x, y] of item.points) {
        expect(Number.isFinite(x) && Number.isFinite(y), item.id).toBe(true)
        expect(x >= 0 && x <= 1 && y >= 0 && y <= 1, item.id).toBe(true)
      }
      expect(item.aspect, item.id).toBeGreaterThan(0)
    }
  })

  it('places every shape as a valid layer that keeps its proportions', () => {
    let document = blankDesign()
    for (const item of SHAPES) {
      const layer = shapeLayer(document, item)
      const result = applyDesignEdits(document, [{ objectId: layer.id, property: 'create', value: layer }])
      expect(result.violations, item.id).toEqual([])
      document = result.document
      const box = layer.transform.bounds!
      const ratio = (box.width * (document.canvas.width || 1)) / (box.height * (document.canvas.height || 1))
      expect(ratio, item.id).toBeCloseTo(item.aspect, 1)
    }
    expect(() => parseDesignDocument(document)).not.toThrow()
  })

  it('finds shapes by name or keyword', () => {
    expect(searchShapes('sale').map(item => item.id)).toContain('burst-16')
    expect(searchShapes('love').map(item => item.id)).toEqual(['heart'])
    expect(searchShapes('')).toHaveLength(SHAPES.length)
  })

  it('builds every flyer element from a real shape', () => {
    for (const element of FLYER_ELEMENTS) expect(findShape(element.shapeId), element.id).not.toBeNull()
  })
})
