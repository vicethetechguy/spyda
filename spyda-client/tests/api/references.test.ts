import { describe, expect, it } from 'vitest'
import { buildAssistMessages, readAssistInput } from '../../api/_assist.js'
import { readReferences, referencesBlock } from '../../api/_references.js'

describe('@ project references on the server', () => {
  it('bounds what it accepts', () => {
    const refs = readReferences([{ name: 'Notes', kind: 'doc', text: 'x'.repeat(70000) }, { name: '', text: 'no name' }, 'junk', { name: 'Brief', kind: 'pdf', text: '', error: 'It is empty.' }])
    expect(refs).toHaveLength(2)
    expect(refs[0].text).toHaveLength(60000)
    expect(refs[0].truncated).toBe(true)
    expect(readReferences('nope')).toEqual([])
  })

  it('adds the material after the request, framed as material', () => {
    const input = readAssistInput({ surface: 'studio', instruction: 'Build an ebook from @Notes', document: { pages: [] }, references: [{ name: 'Notes', kind: 'doc', text: '# Chapter 1' }] })
    const user = String(buildAssistMessages(input)[1].content)
    expect(user).toContain('Request: Build an ebook from @Notes')
    expect(user).toContain('### @Notes (doc)\n# Chapter 1')
    expect(user.indexOf('Request:')).toBeLessThan(user.indexOf('### @Notes'))
    expect(referencesBlock([])).toBe('')
  })
})
