import { describe, expect, it, vi } from 'vitest'

vi.mock('./references', () => ({ referencesIn: vi.fn() }))
vi.mock('./brands', () => ({ withBrandContext: (text: string) => text }))
vi.mock('idb-keyval', () => ({ createStore: () => ({}), get: vi.fn(), set: vi.fn() }))

const { attachedDocuments } = await import('./chat')

describe('documents attached in a chat', () => {
  it('keeps every document from the conversation, newest first, each name once', () => {
    const doc = (name: string, text: string) => ({ name, kind: 'pdf' as const, text })
    const messages = [
      { id: '1', role: 'user' as const, text: 'a', documents: [doc('Brief.pdf', 'old'), doc('Plan.docx', 'plan')], createdAt: '' },
      { id: '2', role: 'assistant' as const, text: 'ok', createdAt: '' },
      { id: '3', role: 'user' as const, text: 'b', documents: [doc('Brief.pdf', 'new')], createdAt: '' },
    ]
    expect(attachedDocuments(messages).map(item => `${item.name}:${item.text}`)).toEqual(['Brief.pdf:new', 'Plan.docx:plan'])
  })
})
