import { describe, expect, it } from 'vitest'
import { blobLayout, withAlpha } from './color-glow'
import { familyFromFileName } from './custom-fonts'
import { placeMyElement, unionBox, type MyElement } from './my-elements'
import type { DesignObject } from '../core/design-document'

describe('colour glows', () => {
  it('turns hex and rgb colours into rgba with a new alpha', () => {
    expect(withAlpha('#ff8800', 0.5)).toBe('rgba(255, 136, 0, 0.5)')
    expect(withAlpha('#f80', 1)).toBe('rgba(255, 136, 0, 1)')
    expect(withAlpha('rgb(10, 20, 30)', 0)).toBe('rgba(10, 20, 30, 0)')
  })

  it('lays out one cloud per colour, inside the box', () => {
    for (const count of [1, 2, 3, 4]) {
      const blobs = blobLayout(count)
      expect(blobs).toHaveLength(count)
      for (const blob of blobs) {
        expect(blob.x).toBeGreaterThan(0); expect(blob.x).toBeLessThan(1)
        expect(blob.y).toBeGreaterThan(0); expect(blob.y).toBeLessThan(1)
      }
    }
  })
})

describe('custom fonts', () => {
  it('names a family from its file name', () => {
    expect(familyFromFileName('Gilroy-ExtraBold.otf')).toBe('Gilroy Extra Bold')
    expect(familyFromFileName('my_brand_font.ttf.woff2')).toBe('my brand font')
    expect(familyFromFileName('.woff')).toBe('My font')
  })
})

const layer = (id: string, bounds: { x: number; y: number; width: number; height: number }, extra: Partial<DesignObject['style']> = {}) => ({
  id, name: id, kind: 'shape', zIndex: 1,
  transform: { bounds, rotation: 0, opacity: 1, coordinateSpace: 'normalized-percent' },
  status: { visible: true, removed: false, consumed: false },
  protection: { locked: false, editableProperties: [] },
  relationships: { groupId: null },
  style: { fontSize: null, strokeWidth: null, letterSpacing: null, borderRadius: null, ...extra },
}) as unknown as DesignObject

describe('my elements', () => {
  it('finds the box around several layers', () => {
    expect(unionBox([layer('a', { x: 10, y: 10, width: 20, height: 10 }), layer('b', { x: 25, y: 30, width: 10, height: 10 })]))
      .toEqual({ x: 10, y: 10, width: 25, height: 30 })
  })

  it('places copies centred, the same size on the same canvas, grouped, with new ids', () => {
    const element: MyElement = {
      id: 'e', name: 'Badge', preview: '', createdAt: 0, canvas: { width: 1000, height: 1000 },
      objects: [layer('a', { x: 0, y: 0, width: 20, height: 20 }, { fontSize: 40 }), layer('b', { x: 20, y: 20, width: 20, height: 20 })],
    }
    let n = 0
    const copies = placeMyElement(element, { width: 1000, height: 1000 }, 5, () => `object-${++n}`)
    expect(new Set(copies.map(copy => copy.id)).size).toBe(2)
    expect(copies.every(copy => copy.zIndex > 5)).toBe(true)
    expect(copies[0].relationships.groupId).toBeTruthy()
    expect(copies[0].relationships.groupId).toBe(copies[1].relationships.groupId)
    const union = unionBox(copies)!
    expect(union.x + union.width / 2).toBeCloseTo(50)
    expect(union.y + union.height / 2).toBeCloseTo(50)
    expect(union.width).toBeCloseTo(40)
    expect(copies[0].style.fontSize).toBe(40)
  })

  it('keeps its size relative to a smaller canvas and scales type with it', () => {
    const element: MyElement = {
      id: 'e', name: 'Logo', preview: '', createdAt: 0, canvas: { width: 2000, height: 2000 },
      objects: [layer('a', { x: 40, y: 40, width: 20, height: 20 }, { fontSize: 100 })],
    }
    const [copy] = placeMyElement(element, { width: 1000, height: 1000 }, 0, () => 'object-x')
    expect(copy.transform.bounds!.width).toBeCloseTo(20)
    expect(copy.style.fontSize).toBe(50)
  })
})
