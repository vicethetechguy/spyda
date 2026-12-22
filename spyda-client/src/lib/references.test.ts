import { describe, expect, it, vi } from 'vitest'

vi.mock('./drive/store', () => ({ DRIVE_UPDATED_EVENT: 'x', extension: () => '', readDocHtml: vi.fn(), readDrive: () => [], readFileBlob: vi.fn(), readSheetData: vi.fn() }))
vi.mock('./studio/model', () => ({ readDoc: vi.fn(), readDocs: () => [], studioReady: async () => undefined }))

const { completeMention, findMentions, matchItems, partialMention } = await import('./references')

const items = [
  { key: '1', name: 'Market plan', kind: 'doc' as const, updatedAt: '2026-12-10' },
  { key: '2', name: 'Market plan 2027', kind: 'sheet' as const, updatedAt: '2026-12-12' },
  { key: '3', name: 'Brief', kind: 'pdf' as const, updatedAt: '2026-12-01' },
]

describe('@ project mentions', () => {
  it('finds the longest matching name, case-insensitive, each once', () => {
    expect(findMentions('Build an ebook from @market plan 2027 and @Brief, then @Brief again', items).map(item => item.key)).toEqual(['2', '3'])
    expect(findMentions('Use @Market plan.', items).map(item => item.key)).toEqual(['1'])
  })

  it('ignores emails, partial words and brand mentions', () => {
    expect(findMentions('mail me@Brief.com or @Briefing or @brand/brief', items)).toEqual([])
  })

  it('reads the mention being typed and completes it', () => {
    expect(partialMention('Make slides from @Mark')).toEqual({ start: 17, query: 'Mark' })
    expect(partialMention('@')).toEqual({ start: 0, query: '' })
    expect(partialMention('email me@x')).toBeNull()
    expect(partialMention('@brand/acme')).toBeNull()
    expect(completeMention('Make slides from @Mark', 'Market plan')).toBe('Make slides from @Market plan ')
  })

  it('ranks names that start with the query first', () => {
    expect(matchItems(items, 'plan').map(item => item.key)).toEqual(['1', '2'])
    expect(matchItems(items, 'br').map(item => item.key)).toEqual(['3'])
  })
})

describe('documents from the device', () => {
  it('reads a text file and refuses what it cannot read', async () => {
    const { readDeviceFile } = await import('./references')
    const notes = await readDeviceFile(new File(['# Notes\r\n\r\n\r\n\r\nLine'], 'notes.md', { type: 'text/markdown' }))
    expect(notes).toEqual({ name: 'notes.md', kind: 'text', text: '# Notes\n\nLine' })
    const zip = await readDeviceFile(new File(['x'], 'archive.zip', { type: 'application/zip' }))
    expect(zip.error).toMatch(/PDF, Word/)
    const empty = await readDeviceFile(new File([''], 'empty.txt', { type: 'text/plain' }))
    expect(empty.error).toBe('It is empty.')
  })
})
