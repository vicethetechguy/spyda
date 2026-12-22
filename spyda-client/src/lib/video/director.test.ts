import { describe, expect, it } from 'vitest'
import { assembleDirector, directorSource, directorMusic, type Shot } from './director'
import { layout, type MediaItem } from './timeline'

const file = (id: string, duration = 5): MediaItem => ({ id, duration, name: id, url: '', kind: 'video', width: 1280, height: 720, thumbnail: null })
const source = directorSource([file('a'), file('b')], 1280, 720, 10)
const second: Shot = { clip: 1, start: 6, end: 9, motion: 'none', look: 'warm', headline: 'Welcome', reason: '', transition: 'crossfade', effect: 'none' }
const first: Shot = { ...second, clip: 0, start: 0, end: 3, headline: '' }
const settings = { words: [{ start: 7, end: 7.5, word: 'Hi' }], captions: true, sound: true, effects: [], musicLevel: 0.16 }

describe('AI Director', () => {
  it('remaps trims and captions, accounts for overlap and leaves the source untouched', () => {
    const before = JSON.stringify(source)
    const draft = assembleDirector(source, [second, first], { ...settings, music: file('song', 2) })
    expect(JSON.stringify(source)).toBe(before)
    expect(draft.clips.map(c => [c.mediaId,c.in,c.out])).toEqual([['b',1,4],['a',0,3]])
    expect(layout(draft.clips).total).toBeCloseTo(5.7)
    expect(draft.titles.find(t => t.text === 'Hi')?.start).toBeCloseTo(1)
    expect(draft.audio).toHaveLength(3)
    expect(draft.audio[2].out).toBeCloseTo(1.7)
    expect(draft.audio[2].volume).toBe(0.16)
  })
  it('mutes source speech under narration and rejects truncated voice tracks', () => {
    const draft = assembleDirector(source, [second], { ...settings, voice: file('voice', 2), words: [] })
    expect(draft.clips[0].muted).toBe(true)
    expect(draft.audio[0].lane).toBe('voice')
    expect(draft.duck?.on).toBe(true)
    expect(() => assembleDirector(source, [second], { ...settings, voice: file('voice') })).toThrow(/longer/)
    expect(() => assembleDirector(source, [{ ...second, start: 3 }], settings)).toThrow(/trim/)
  })
  it('creates distinct scores of the requested length', async () => {
    const scores = await Promise.all([false,true].map(async style => new Int16Array(await directorMusic(1,style).arrayBuffer())))
    expect(scores[0].length).toEqual(24000 + 22)
    expect(scores[0].some((sample,i) => i > 22 && sample !== scores[1][i])).toBe(true)
  })
})
