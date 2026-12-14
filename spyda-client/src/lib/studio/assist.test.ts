import { describe, expect, it } from 'vitest'
import { makeDoc, makeElement } from './model'
import { applyStudioOperations, describeStudio, picturesUsed } from './assist'

const doc = () => {
  const base = makeDoc('presentation')
  base.pages[1].elements.push(makeElement('image', { id: 'pic', src: 'asset:secret' }))
  return base
}

describe('studio assist', () => {
  it('describes pages and elements without media data', () => {
    const d = doc()
    const described = describeStudio(d, 1)
    expect(described.currentPage).toBe(d.pages[1].id)
    expect(described.pages).toHaveLength(2)
    expect(JSON.stringify(described)).not.toContain('asset:secret')
    expect(described.pages[0].elements[0]).toMatchObject({ type: 'text', text: 'Your presentation' })
  })

  it('updates, creates and deletes elements as one new document', () => {
    const d = doc()
    const [title] = d.pages[0].elements
    const body = d.pages[1].elements[1]
    const result = applyStudioOperations(d, [
      { op: 'update', page: d.pages[0].id, id: title.id, set: { text: 'Q3 results', color: '#ff0000', size: 9999, font: 'Comic Sans' } },
      { op: 'create', page: d.pages[0].id, kind: 'shape', name: 'Accent', set: { x: 8, y: 70, w: 20, h: 1, fill: '#9DFAB0', effect: 'wipe-in' } },
      { op: 'delete', page: d.pages[1].id, id: body.id },
    ])
    expect(result.applied).toBe(3)
    expect(d.pages[0].elements[0].text).toBe('Your presentation')
    const updated = result.doc.pages[0].elements[0]
    expect(updated.text).toBe('Q3 results')
    expect(updated.style.color).toBe('#FF0000')
    expect(updated.style.size).toBe(400)
    expect(updated.style.font).toBe(title.style.font)
    expect(result.doc.pages[0].elements.at(-1)).toMatchObject({ type: 'shape', name: 'Accent', animation: { type: 'wipe-in' } })
    expect(result.doc.pages[1].elements.some(item => item.id === body.id)).toBe(false)
  })

  it('adds pages after a named page and lets later operations use their ref', () => {
    const d = doc()
    const result = applyStudioOperations(d, [
      { op: 'addPage', ref: 'new-1', after: d.pages[0].id, transition: 'cube', background: { color: '#111111', gradient: null }, elements: [{ kind: 'text', name: 'Heading', set: { text: 'Agenda' } }] },
      { op: 'create', page: 'new-1', kind: 'text', set: { text: 'One' } },
      { op: 'page', page: d.pages[1].id, notes: 'Say thanks' },
    ])
    expect(result.applied).toBe(3)
    expect(result.doc.pages).toHaveLength(3)
    const added = result.doc.pages[1]
    expect(added.transition.type).toBe('cube')
    expect(added.background.color).toBe('#111111')
    expect(added.elements.map(item => item.text)).toEqual(['Agenda', 'One'])
    expect(result.doc.pages[2].notes).toBe('Say thanks')
    expect(result.addedPageIds).toEqual([added.id])
  })

  it('skips what it cannot apply and never swaps media', () => {
    const d = doc()
    const result = applyStudioOperations(d, [
      { op: 'update', page: 'nope', id: 'x', set: { text: 'a' } },
      { op: 'update', page: d.pages[1].id, id: 'pic', set: { text: 'not a picture', src: 'http://evil' } },
      { op: 'deletePage', page: d.pages[0].id },
      { op: 'deletePage', page: d.pages[1].id },
      { op: 'launch' },
      'junk',
    ])
    expect(result.applied).toBe(1)
    expect(result.skipped).toBe(5)
    expect(result.doc.pages).toHaveLength(1)
    expect(result.doc.pages[0].elements.find(item => item.id === 'pic')?.src).toBe('asset:secret')
  })
})

describe('studio assist pictures', () => {
  it('places the person\'s pictures and skips unknown ones', () => {
    const doc = makeDoc('ebook')
    const page = doc.pages[0].id
    const ops = [
      { op: 'create', page, kind: 'image', picture: 1, name: 'Cover photo', set: { x: 10, y: 10, w: 80, h: 50 } },
      { op: 'create', page, kind: 'image', picture: 3 },
      { op: 'addPage', ref: 'new-1', elements: [{ kind: 'image', picture: 2 }] },
    ]
    expect(picturesUsed(ops)).toEqual([1, 2, 3])
    const result = applyStudioOperations(doc, ops, ['asset:one', 'asset:two'])
    expect(result.applied).toBe(2)
    expect(result.skipped).toBe(1)
    const placed = result.doc.pages[0].elements.at(-1)!
    expect(placed).toMatchObject({ type: 'image', src: 'asset:one', name: 'Cover photo', w: 80 })
    expect(result.doc.pages.at(-1)!.elements[0]).toMatchObject({ type: 'image', src: 'asset:two' })
  })
})
