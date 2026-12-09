import { describe, expect, it } from 'vitest'
import { adaptBreakdownToDesignDocument, parseDesignDocument } from './design-document'
import { applyDesignEdits, fitBoxToCanvas } from './constraint-engine'
import { makeLayer, pathFromPoints } from '../lib/editor-objects'

function blank() {
  return adaptBreakdownToDesignDocument({
    design: {
      metadata: { width: 1080, height: 1350, aspectRatio: '4:5', orientation: 'portrait', colorSpace: 'RGB' },
      sections: [{ id: 'main', name: 'Main', bounds: { x: 0, y: 0, width: 100, height: 100 } }],
      styleTokens: {},
      editableComponents: [],
    },
  }, { canvas: { width: 1080, height: 1350 } })
}

function withShape() {
  const document = blank()
  const shape = makeLayer(document, 'rect')
  const created = applyDesignEdits(document, [{ objectId: shape.id, property: 'create', value: shape }])
  expect(created.violations).toEqual([])
  return { document: created.document, id: shape.id }
}

describe('Layers at the canvas edges', () => {
  it('lets a box hang past an edge but keeps a strip on the artboard', () => {
    expect(fitBoxToCanvas({ x: 95, y: -4, width: 12, height: 10 })).toEqual({ x: 95, y: -4, width: 12, height: 10 })
    expect(fitBoxToCanvas({ x: 120, y: 50, width: 20, height: 10 })).toEqual({ x: 97, y: 50, width: 20, height: 10 })
    expect(fitBoxToCanvas({ x: -90, y: -80, width: 20, height: 10 })).toEqual({ x: -17, y: -7, width: 20, height: 10 })
    expect(fitBoxToCanvas({ x: Number.NaN, y: 0, width: 10, height: 10 })).toBeNull()
  })

  it('moves a layer that fills the artboard, and past every edge, without refusing the change', () => {
    const { document, id } = withShape()
    const full = applyDesignEdits(document, [{ objectId: id, property: 'bounds', value: { x: 0, y: 0, width: 100, height: 100 }, explicitGeometryChange: true }])
    for (const bounds of [
      { x: 30, y: 10, width: 100, height: 100 },
      { x: -40, y: -20, width: 100, height: 100 },
      { x: 92, y: 10, width: 20, height: 20 },
      { x: 10, y: 140, width: 20, height: 20 },
      { x: 40, y: 40, width: 130, height: 90 },
    ]) {
      const moved = applyDesignEdits(full.document, [{ objectId: id, property: 'bounds', value: bounds, explicitGeometryChange: true }])
      expect(moved.violations).toEqual([])
      expect(() => parseDesignDocument(moved.document)).not.toThrow()
      const box = moved.document.objects.find(object => object.id === id)!.transform.bounds!
      expect(box.x).toBeLessThan(100)
      expect(box.y).toBeLessThan(100)
      expect(box.x + box.width).toBeGreaterThan(0)
      expect(box.y + box.height).toBeGreaterThan(0)
    }
    const moved = applyDesignEdits(full.document, [{ objectId: id, property: 'bounds', value: { x: 30, y: 10, width: 100, height: 100 }, explicitGeometryChange: true }])
    expect(moved.document.objects.find(object => object.id === id)!.transform.bounds).toEqual({ x: 30, y: 10, width: 100, height: 100 })
  })

  it('draws a pen path along or past the edge as a valid layer that can then move', () => {
    const document = blank()
    for (const points of [
      [[100, 20], [100, 70]],
      [[0, 100], [60, 100]],
      [[96, 96], [104, 110], [120, 90]],
      [[-5, 30], [40, 30], [20, 60]],
    ] as [number, number][][]) {
      const path = pathFromPoints(document, points, points.length >= 3)!
      const box = path.transform.bounds!
      expect(box.x + box.width).toBeLessThanOrEqual(100)
      expect(box.y + box.height).toBeLessThanOrEqual(100)
      const created = applyDesignEdits(document, [{ objectId: path.id, property: 'create', value: path }])
      expect(created.violations).toEqual([])
      const moved = applyDesignEdits(created.document, [{ objectId: path.id, property: 'bounds', value: { ...box, x: box.x + 30 }, explicitGeometryChange: true }])
      expect(moved.violations).toEqual([])
      expect(() => parseDesignDocument(moved.document)).not.toThrow()
    }
  })

  it('keeps a new layer that starts over an edge, and pulls one that starts off the artboard back on', () => {
    const document = blank()
    const shape = makeLayer(document, 'rect')
    shape.transform.bounds = { x: 90, y: 90, width: 30, height: 30 }
    const created = applyDesignEdits(document, [{ objectId: shape.id, property: 'create', value: shape }])
    expect(created.violations).toEqual([])
    expect(created.document.objects.find(object => object.id === shape.id)!.transform.bounds).toEqual({ x: 90, y: 90, width: 30, height: 30 })
    const away = makeLayer(created.document, 'rect')
    away.transform.bounds = { x: 150, y: 10, width: 30, height: 30 }
    const placed = applyDesignEdits(created.document, [{ objectId: away.id, property: 'create', value: away }])
    expect(placed.violations).toEqual([])
    expect(placed.document.objects.find(object => object.id === away.id)!.transform.bounds!.x).toBe(97)
  })
})
