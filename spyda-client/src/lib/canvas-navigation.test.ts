import { describe, expect, it } from 'vitest'
import { canvasKeyPan, canvasWheel } from './canvas-navigation'

const keys = { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false }
const wheel = { ...keys, deltaX: 0, deltaY: 60, deltaMode: 0 }

describe('Design workspace navigation', () => {
  it('preserves native two-axis trackpad scrolling without modifiers', () => {
    expect(canvasWheel({ ...wheel, deltaX: 14 }, 2, 800)).toBeNull()
  })

  it('pans sideways for either browser representation of Shift + wheel', () => {
    const shift = { ...wheel, shiftKey: true }
    expect(canvasWheel(shift, 2, 800)).toEqual({ kind: 'pan', left: 60 })
    expect(canvasWheel({ ...shift, deltaX: -60, deltaY: 0 }, 2, 800)).toEqual({ kind: 'pan', left: -60 })
    expect(canvasWheel({ ...shift, deltaMode: 1, deltaY: 3 }, 2, 800)).toEqual({ kind: 'pan', left: 48 })
    expect(canvasWheel({ ...shift, deltaMode: 2, deltaY: -1 }, 2, 800)).toEqual({ kind: 'pan', left: -800 })
  })

  it('zooms with Alt, Ctrl, Cmd and pinch, respecting editor limits', () => {
    for (const modifier of ['altKey', 'ctrlKey', 'metaKey']) {
      const input = { ...wheel, [modifier]: true }
      expect(canvasWheel(input, 2, 800)).toEqual({ kind: 'zoom', zoom: 2 * Math.exp(-0.15) })
      expect(canvasWheel(input, 0.25, 800)).toEqual({ kind: 'zoom', zoom: 0.25 })
      expect(canvasWheel({ ...input, deltaY: -120 }, 7, 800)).toEqual({ kind: 'zoom', zoom: 8 })
    }
  })

  it('keeps ordinary and Shift arrow nudges separate from keyboard panning', () => {
    const pan = { ...keys, shiftKey: true, altKey: true }
    expect(canvasKeyPan({ ...pan, key: 'ArrowLeft' })).toEqual({ left: -64, top: 0 })
    expect(canvasKeyPan({ ...pan, key: 'ArrowRight' })).toEqual({ left: 64, top: 0 })
    expect(canvasKeyPan({ ...pan, key: 'ArrowUp' })).toEqual({ left: 0, top: -64 })
    expect(canvasKeyPan({ ...pan, key: 'ArrowDown' })).toEqual({ left: 0, top: 64 })
    expect(canvasKeyPan({ ...keys, key: 'ArrowUp' })).toBeNull()
    expect(canvasKeyPan({ ...keys, shiftKey: true, key: 'ArrowUp' })).toBeNull()
  })
})
