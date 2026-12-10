import { describe, expect, it } from 'vitest'
import { NOTHING, keepShown, pick, pickAll } from './media-selection'

const order = ['a', 'b', 'c', 'd', 'e']

describe('media selection', () => {
  it('a plain click picks only that file', () => {
    expect(pick({ ids: ['a', 'b'], anchor: 'a' }, order, 'c')).toEqual({ ids: ['c'], anchor: 'c' })
  })

  it('Ctrl/Alt-click adds and removes one file', () => {
    let state = pick(NOTHING, order, 'b')
    state = pick(state, order, 'd', { toggle: true })
    expect(state.ids).toEqual(['b', 'd'])
    state = pick(state, order, 'b', { toggle: true })
    expect(state).toEqual({ ids: ['d'], anchor: 'b' })
  })

  it('Shift-click picks the range from the anchor, either way, and keeps the anchor', () => {
    const start = pick(NOTHING, order, 'b')
    const down = pick(start, order, 'd', { shift: true })
    expect(down).toEqual({ ids: ['b', 'c', 'd'], anchor: 'b' })
    expect(pick(down, order, 'a', { shift: true }).ids).toEqual(['a', 'b'])
  })

  it('Shift with Ctrl adds the range to what was picked', () => {
    let state = pick(NOTHING, order, 'a')
    state = pick(state, order, 'c', { toggle: true })
    state = pick(state, order, 'e', { shift: true, toggle: true })
    expect(state.ids).toEqual(['a', 'c', 'd', 'e'])
  })

  it('Shift-click with nothing picked picks just that file', () => {
    expect(pick(NOTHING, order, 'c', { shift: true })).toEqual({ ids: ['c'], anchor: 'c' })
  })

  it('select all, and dropping files that left the list', () => {
    expect(pickAll(order).ids).toEqual(order)
    expect(keepShown({ ids: ['a', 'x', 'c'], anchor: 'x' }, order)).toEqual({ ids: ['a', 'c'], anchor: 'a' })
  })
})
