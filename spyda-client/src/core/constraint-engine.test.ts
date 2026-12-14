import { describe, expect, it } from 'vitest'
import { adaptBreakdownToDesignDocument } from './design-document'
import { applyDesignEdits, enforceDesignConstraints } from './constraint-engine'
import { planRenderStrategy } from './render-strategy'
import { prepareForEditing } from '../lib/editor-document'

function referenceDocument() {
  return adaptBreakdownToDesignDocument({
    design: {
      metadata: { width: 1080, height: 1350, aspectRatio: '4:5', orientation: 'portrait', colorSpace: 'RGB' },
      sections: [{ id: 'main', name: 'Main', bounds: { x: 0, y: 0, width: 100, height: 100 } }],
      styleTokens: {},
      editableComponents: [{ id: 'logo', type: 'brand', name: 'Logo', editable: true, content: 'Logo', style: 'Original colors', layerIndex: 4, boundingBox: { x: 5, y: 5, width: 12, height: 6 }, sectionId: 'main' }],
    },
  }, { canvas: { width: 1080, height: 1350 } })
}

describe('Constraint Engine and render planning', () => {
  it('rejects implicit geometry edits and preserves measured geometry', () => {
    const reference = referenceDocument()
    const edit = applyDesignEdits(reference, [{ objectId: 'logo', property: 'bounds', value: { x: 40, y: 40, width: 40, height: 40 } }])
    expect(edit.violations[0].code).toBe('geometry-not-explicit')

    const candidate = structuredClone(reference)
    candidate.canvas.width = 2000
    candidate.objects[0].transform.bounds = { x: 30, y: 30, width: 40, height: 30 }
    const enforced = enforceDesignConstraints(reference, candidate)
    expect(enforced.document.canvas.width).toBe(1080)
    expect(enforced.document.objects[0].transform.bounds).toEqual(reference.objects[0].transform.bounds)
    expect(enforced.violations.map(item => item.code)).toEqual(expect.arrayContaining(['canvas-size-changed', 'bounds-changed']))
  })

  it('keeps a layer you locked in place, and lets it move once unlocked', () => {
    const editable = prepareForEditing(referenceDocument())
    const locked = applyDesignEdits(editable, [{ objectId: 'logo', property: 'layerLocked', value: true }])
    expect(locked.violations).toEqual([])
    expect(locked.document.objects[0].constraints).toMatchObject({ lockPosition: true, lockSize: true, lockRotation: true })

    // Opening the design again keeps the lock.
    expect(prepareForEditing(locked.document).objects[0].constraints).toMatchObject({ lockPosition: true, lockSize: true, lockRotation: true })

    const before = locked.document.objects[0].transform.bounds
    const moved = applyDesignEdits(locked.document, [{ objectId: 'logo', property: 'bounds', value: { x: 40, y: 40, width: 12, height: 6 }, explicitGeometryChange: true }])
    expect(moved.violations.map(item => item.code)).toContain('bounds-changed')
    expect(moved.document.objects[0].transform.bounds).toEqual(before)

    // Its look can still change: the lock is about where it sits.
    const recoloured = applyDesignEdits(locked.document, [{ objectId: 'logo', property: 'opacity', value: 0.5 }])
    expect(recoloured.violations).toEqual([])
    expect(recoloured.document.objects[0].transform.opacity).toBe(0.5)

    const unlocked = applyDesignEdits(locked.document, [{ objectId: 'logo', property: 'layerLocked', value: false }])
    const free = applyDesignEdits(unlocked.document, [{ objectId: 'logo', property: 'bounds', value: { x: 40, y: 40, width: 12, height: 6 }, explicitGeometryChange: true }])
    expect(free.violations).toEqual([])
    expect(free.document.objects[0].transform.bounds).toMatchObject({ x: 40, y: 40 })
  })

  it('hides and shows a layer without removing it', () => {
    const hidden = applyDesignEdits(referenceDocument(), [{ objectId: 'logo', property: 'visible', value: false }])
    expect(hidden.violations).toEqual([])
    expect(hidden.document.objects[0].status).toMatchObject({ visible: false, removed: false })

    const shown = applyDesignEdits(hidden.document, [{ objectId: 'logo', property: 'visible', value: true }])
    expect(shown.document.objects[0].status).toMatchObject({ visible: true, removed: false })
  })

  it('avoids image generation for measured asset swaps', () => {
    const plan = planRenderStrategy(referenceDocument(), [{ objectId: 'logo', kind: 'asset-replacement', hasMeasuredBounds: true }])
    expect(plan.mode).toBe('deterministic-composite')
    expect(plan.invokeImageModel).toBe(false)
  })

  it('uses AI only when a flat-raster edit needs synthesis', () => {
    const plan = planRenderStrategy(referenceDocument(), [{ objectId: 'logo', kind: 'text-replacement', reconstructedLayerAvailable: false }])
    expect(plan.mode).toBe('ai-assisted')
    expect(plan.reasons[0]).toContain('flat raster')
  })
})
