import { describe, expect, it } from 'vitest'
import { readDocEdits, restorePictures, tokenizePictures } from './doc-assist'

describe('doc assist', () => {
  it('swaps pictures for tokens and back', () => {
    const html = '<p>Hi</p><img src="data:image/png;base64,AAAA" alt="a"><img src="data:image/png;base64,AAAA"><img src=\'asset:9\'>'
    const { html: out, pictures } = tokenizePictures(html)
    expect(out).not.toContain('base64')
    expect(out).toContain('spyda-img:0')
    expect(out).toContain('spyda-img:1')
    expect(pictures).toEqual(['data:image/png;base64,AAAA', 'asset:9'])
    expect(restorePictures('<h1>New</h1><img src="spyda-img:1"><img src="https://evil.example/x.png"><img src="spyda-img:7">', pictures))
      .toBe('<h1>New</h1><img src="asset:9">')
  })

  it('keeps valid edits and turns a selection edit into an insert when nothing is selected', () => {
    const { edits, skipped } = readDocEdits([
      { op: 'replaceSelection', html: '<p>Better</p>' },
      { op: 'append', html: '<p>End</p>' },
      { op: 'delete', html: '<p>x</p>' },
      { op: 'insert', html: '   ' },
    ], false)
    expect(edits).toEqual([{ mode: 'insert', html: '<p>Better</p>' }, { mode: 'append', html: '<p>End</p>' }])
    expect(skipped).toBe(2)
  })
})

describe('placing the person\'s pictures', () => {
  it('turns spyda-ref:N into a picture and drops unknown ones', async () => {
    const { placeReferencePictures, restorePictures } = await import('./doc-assist')
    const pictures = ['data:image/png;base64,AAA']
    const html = placeReferencePictures('<img src="spyda-ref:1" alt="cover"><img src="spyda-ref:7">', ['data:image/jpeg;base64,BBB'], pictures)
    expect(restorePictures(html, pictures)).toBe('<img src="data:image/jpeg;base64,BBB" alt="cover">')
  })
})
