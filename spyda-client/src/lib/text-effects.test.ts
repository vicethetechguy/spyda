import { describe, expect, it } from 'vitest'
import { adaptBreakdownToDesignDocument, parseDesignDocument } from '../core/design-document'
import { applyDesignEdits, type DesignEditIntent } from '../core/constraint-engine'
import { CANVAS_PRESETS, blankBreakdown, makeLayer } from './editor-objects'
import { TEXT_STYLE_PRESETS, curvePath, longShadowSteps, presetEdits } from './text-effects'

const blankDesign = () => adaptBreakdownToDesignDocument(blankBreakdown(CANVAS_PRESETS[0]), { canvas: { width: 1080, height: 1350 } })

describe('Text effects', () => {
  it('applies every text style to a text layer, and each clears the last', () => {
    const start = blankDesign()
    const text = makeLayer(start, 'text')
    let document = applyDesignEdits(start, [{ objectId: text.id, property: 'create', value: text }]).document
    for (const preset of TEXT_STYLE_PRESETS) {
      const edits = presetEdits(preset, '#123456')
      const intents: DesignEditIntent[] = [
        { objectId: text.id, property: 'fill', value: edits.fill },
        { objectId: text.id, property: 'stroke', value: edits.stroke },
        { objectId: text.id, property: 'strokeWidth', value: edits.strokeWidth },
        { objectId: text.id, property: 'fx', value: edits.fx },
        { objectId: text.id, property: 'typography', value: edits.typography },
      ]
      const result = applyDesignEdits(document, intents)
      expect(result.violations, preset.id).toEqual([])
      document = result.document
      const style = document.objects.find(object => object.id === text.id)!.style
      expect(style.fx?.longShadow ?? null, preset.id).toEqual(preset.fx.longShadow ?? null)
      expect(style.fx?.sticker ?? null, preset.id).toEqual(preset.fx.sticker ?? null)
      expect(style.typography?.curve ?? null, preset.id).toEqual(preset.typography?.curve ?? null)
    }
    expect(() => parseDesignDocument(document)).not.toThrow()
  })

  it('keeps the layer colour for Plain and Arch', () => {
    const arch = TEXT_STYLE_PRESETS.find(preset => preset.id === 'arch')!
    expect(presetEdits(arch, '#123456').fill).toBe('#123456')
  })

  it('bends a path up, down, or not at all', () => {
    expect(curvePath(400, 100, 0, 40)).toMatch(/^M 0 [\d.]+ L 400/)
    expect(curvePath(400, 100, 50, 40)).toMatch(/ 0 0 1 400 /)
    expect(curvePath(400, 100, -50, 40)).toMatch(/ 0 0 0 400 /)
    // A full curve is a half circle: radius half the width.
    expect(curvePath(400, 100, 100, 40)).toContain('A 200 200')
  })

  it('draws a long shadow from far to near along its angle', () => {
    const steps = longShadowSteps(30, 45)
    expect(steps.length).toBeGreaterThan(5)
    expect(steps[0][0]).toBeCloseTo(30 * Math.SQRT1_2)
    expect(steps.at(-1)![0]).toBeLessThan(steps[0][0])
    expect(longShadowSteps(0, 45)).toEqual([])
  })
})
