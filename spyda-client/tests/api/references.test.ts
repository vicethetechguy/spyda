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

describe('pictures as references', () => {
  const pixel = 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='

  it('attaches pictures for a model that can see, numbered in order', async () => {
    const { assistModelFor } = await import('../../api/_assist.js')
    const input = readAssistInput({ surface: 'doc', instruction: 'Use my photo', document: { html: '<p>Hi</p>' }, references: [{ name: 'Notes', kind: 'doc', text: 'words' }, { name: 'Cover.jpg', kind: 'image', text: '', image: pixel }] })
    const content = buildAssistMessages(input)[1].content as any[]
    expect(content[1]).toEqual({ type: 'image_url', image_url: { url: pixel, detail: 'high' } })
    expect(content[0].text).toContain('### Picture 1: @Cover.jpg')
    expect(content[0].text).toContain('spyda-ref:N')
    expect(assistModelFor('groq', input)).not.toBe('openai/gpt-oss-120b')
  })

  it('keeps plain text requests on the text model and refuses non-pictures', async () => {
    const { assistModelFor } = await import('../../api/_assist.js')
    const input = readAssistInput({ surface: 'sheet', instruction: 'Sum it', document: { sheets: [] }, references: [{ name: 'Bad', kind: 'image', text: '', image: 'data:text/html;base64,PHA+' }] })
    expect(input.references[0]).toMatchObject({ name: 'Bad', error: 'The picture could not be sent.' })
    expect(input.references[0].image).toBeUndefined()
    expect(typeof buildAssistMessages(input)[1].content).toBe('string')
    expect(assistModelFor('groq', input)).toBe('openai/gpt-oss-120b')
  })
})

describe('Spyda AI in the creation tools on GPT-6.3 Astra', () => {
  it('uses the flagship for OpenAI when the tools ask for it, even with pictures', async () => {
    const { assistModelFor } = await import('../../api/_assist.js')
    const input = readAssistInput({ surface: 'studio', instruction: 'Make a deck', document: { pages: [] } })
    expect(assistModelFor('openai', input, true)).toBe('gpt-6.3-astra')
    expect(assistModelFor('openai', input)).toBe('gpt-6.2-sol')
    // The Groq fallback keeps its own model.
    expect(assistModelFor('groq', input, true)).toBe('openai/gpt-oss-120b')
  })
})
