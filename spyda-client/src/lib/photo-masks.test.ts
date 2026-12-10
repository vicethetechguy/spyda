import { describe, expect, it } from 'vitest'
import { adaptBreakdownToDesignDocument, parseDesignDocument } from '../core/design-document'
import { applyDesignEdits } from '../core/constraint-engine'
import { CANVAS_PRESETS, blankBreakdown, makeLayer } from './editor-objects'
import { MASK_SHAPE_IDS, coverCrop, maskOutline, maskShapes, newMask } from './photo-masks'

const blankDesign = () => adaptBreakdownToDesignDocument(blankBreakdown(CANVAS_PRESETS[0]), { canvas: { width: 1080, height: 1350 } })

describe('Photo frames', () => {
  it('offers every frame shape from the library, each with a closed outline', () => {
    expect(maskShapes()).toHaveLength(MASK_SHAPE_IDS.length)
    for (const item of maskShapes()) expect(maskOutline(newMask(item.id))?.length, item.id).toBeGreaterThanOrEqual(3)
    expect(maskOutline(newMask('line'))).toBeNull()
    expect(maskOutline(newMask(null, [[0, 0], [1, 0], [0.5, 1]]))).toHaveLength(3)
  })

  it('covers the frame without stretching the photo', () => {
    // A 2000 × 1000 photo in a square frame: the middle 1000 × 1000.
    expect(coverCrop(2000, 1000, 1, { zoom: 1, x: 0, y: 0 })).toEqual({ x: 500, y: 0, width: 1000, height: 1000 })
    // Slid fully left, then zoomed in two times.
    expect(coverCrop(2000, 1000, 1, { zoom: 1, x: -1, y: 0 }).x).toBe(0)
    expect(coverCrop(2000, 1000, 1, { zoom: 2, x: 0, y: 0 })).toEqual({ x: 750, y: 250, width: 500, height: 500 })
  })

  it('stores a framed photo in the design', () => {
    const start = blankDesign()
    const photo = makeLayer(start, 'image', { assetRef: 'asset:test' })
    photo.style.fx = { mask: newMask('heart') }
    const result = applyDesignEdits(start, [{ objectId: photo.id, property: 'create', value: photo }])
    expect(result.violations).toEqual([])
    const moved = applyDesignEdits(result.document, [{ objectId: photo.id, property: 'fx', value: { mask: { ...newMask('heart'), zoom: 1.6, x: 0.3 } } }])
    expect(moved.document.objects.find(object => object.id === photo.id)!.style.fx?.mask).toMatchObject({ shape: 'heart', zoom: 1.6, x: 0.3 })
    expect(() => parseDesignDocument(moved.document)).not.toThrow()
  })
})

describe('coverCrop with a focal point', () => {
  it('centres the crop on the focal point, stopping at the picture edges', () => {
    // A 2000×1000 picture in a square box: a 1000-wide window slides across.
    expect(coverCrop(2000, 1000, 1, { zoom: 1, x: 0, y: 0 }, { x: 0.6, y: 0.5 })).toEqual({ x: 700, y: 0, width: 1000, height: 1000 })
    expect(coverCrop(2000, 1000, 1, { zoom: 1, x: 0, y: 0 }, { x: 0.05, y: 0.5 }).x).toBe(0)
    expect(coverCrop(2000, 1000, 1, { zoom: 1, x: 0, y: 0 }, { x: 0.99, y: 0.5 }).x).toBe(1000)
  })
  it('keeps the point in view when zoomed in', () => {
    const cut = coverCrop(1000, 1000, 1, { zoom: 4, x: 0, y: 0 }, { x: 0.8, y: 0.2 })
    expect(cut).toEqual({ x: 675, y: 75, width: 250, height: 250 })
  })
})
