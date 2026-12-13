import { describe, expect, it, vi } from 'vitest'

vi.mock('./supabase', () => ({ supabase: {} }))
const { controlLabel, feedbackArea, isFeedbackKey } = await import('./feedback')

const press = (key: string, extra: Record<string, unknown> = {}, target: unknown = { tagName: 'BODY' }) =>
  ({ key, ctrlKey: false, metaKey: false, altKey: false, repeat: false, isComposing: false, target: target as EventTarget, ...extra })

/** Just enough of an element for closest(): a chain of fake nodes. */
type FakeNode = { textContent: string; getAttribute: (name: string) => string | null; closest: (selector: string) => unknown }
function node(attrs: Record<string, string>, parent: FakeNode | null = null, text = ''): FakeNode {
  const self: FakeNode = {
    textContent: text,
    getAttribute: (name: string) => attrs[name] ?? null,
    closest(selector: string): unknown {
      if (selector.startsWith('[data-feedback-box]')) return 'data-feedback-box' in attrs || 'data-feedback-ignore' in attrs ? self : parent?.closest(selector) ?? null
      return attrs.role === 'button' || 'aria-label' in attrs ? self : parent?.closest(selector) ?? null
    },
  }
  return self
}

describe('isFeedbackKey', () => {
  it('opens on a plain f or F', () => {
    expect(isFeedbackKey(press('f'))).toBe(true)
    expect(isFeedbackKey(press('F'))).toBe(true)
  })
  it('leaves Ctrl+F, Cmd+F, Alt+F and held keys alone', () => {
    expect(isFeedbackKey(press('f', { ctrlKey: true }))).toBe(false)
    expect(isFeedbackKey(press('f', { metaKey: true }))).toBe(false)
    expect(isFeedbackKey(press('f', { altKey: true }))).toBe(false)
    expect(isFeedbackKey(press('f', { repeat: true }))).toBe(false)
  })
  it('never fires while typing', () => {
    expect(isFeedbackKey(press('f', {}, { tagName: 'INPUT' }))).toBe(false)
    expect(isFeedbackKey(press('f', {}, { tagName: 'TEXTAREA' }))).toBe(false)
    expect(isFeedbackKey(press('f', {}, { tagName: 'DIV', isContentEditable: true }))).toBe(false)
  })
})

describe('feedbackArea', () => {
  it('names the part of the app from the route', () => {
    expect(feedbackArea('/editor/new')).toBe('New canvas')
    expect(feedbackArea('/editor/abc')).toBe('Canvas editor')
    expect(feedbackArea('/motion')).toBe('Motion studio')
    expect(feedbackArea('/somewhere')).toBe('Spyda')
  })
})

describe('controlLabel', () => {
  it('reads the pressed control and drops shortcut hints', () => {
    const button = node({ 'aria-label': 'Rectangle, shortcut R' })
    expect(controlLabel(node({}, button) as unknown as EventTarget)).toBe('Rectangle')
  })
  it('ignores clicks inside the feedback box', () => {
    const box = node({ 'data-feedback-box': '' })
    expect(controlLabel(node({ role: 'button' }, box, 'Send') as unknown as EventTarget)).toBe('')
  })
  it('ignores the feedback edge tab itself', () => {
    expect(controlLabel(node({ 'aria-label': 'Send feedback', 'data-feedback-ignore': '' }) as unknown as EventTarget)).toBe('')
  })
})
