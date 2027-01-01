import { describe, expect, it } from 'vitest'
import { applyClipPart, applySoundPart, applyTitlePart, clipReach, titleReach } from './apply-all'
import { makeClip, makeTitle, type Clip, type MediaItem, type VideoProject } from './timeline'

const media: MediaItem = { id: 'm', name: 'm', kind: 'video', url: '', duration: 10, width: 1920, height: 1080, thumbnail: null }
const clip = (id: string, patch: Partial<Clip> = {}): Clip => ({ ...makeClip(media), id, ...patch })
const project = (): VideoProject => ({
  width: 1920, height: 1080,
  clips: [clip('a', { effect: 'vhs', amount: 0.4, fadeIn: 3, speed: 2, transition: { type: 'cube', duration: 1 } }), clip('b', { out: 2, volume: 0.3 }), clip('c')],
  overlays: [clip('o', { track: 2, start: 1, transform: { ...makeClip(media).transform, scale: 0.3 } }), clip('p', { track: 3, start: 2 })],
  titles: [{ ...makeTitle(0, 1920, 1080), id: 't1', text: 'One', color: '#ff0000', look: undefined, x: 0.2 }, { ...makeTitle(4, 1920, 1080), id: 't2', text: 'Two', look: 'neon' as never }, { ...makeTitle(5, 1920, 1080), id: 'cap', text: 'Caption', caption: true }],
  audio: [{ id: 's1', mediaId: 'm', start: 0, in: 0, out: 10, volume: 0.5, fadeIn: 4, fadeOut: 0 }, { id: 's2', mediaId: 'm', start: 0, in: 0, out: 2, volume: 1, fadeIn: 0, fadeOut: 0 }, { id: 'v', mediaId: 'm', start: 0, in: 0, out: 2, volume: 1, fadeIn: 0, fadeOut: 0, lane: 'voice' }],
})

describe('apply to all', () => {
  it('copies only the part asked for, to every clip', () => {
    const before = project(), after = applyClipPart(before, 'a', 'effect')
    expect([...after.clips, ...after.overlays!].map(item => [item.effect, item.amount])).toEqual(Array(5).fill(['vhs', 0.4]))
    expect(after.clips[1]).toEqual({ ...before.clips[1], effect: 'vhs', amount: 0.4 })
    expect(clipReach(before, 'a', 'effect')).toBe(5)
  })

  it('gives a transition to the cuts of the main track', () => {
    const before = project(), after = applyClipPart(before, 'a', 'transition')
    expect(after.clips.map(item => item.transition)).toEqual(Array(3).fill({ type: 'cube', duration: 1 }))
    expect(after.overlays).toBe(before.overlays)
    expect(clipReach(before, 'a', 'transition')).toBe(2)
  })

  it('keeps the place of a picture-in-picture away from the main track', () => {
    const before = project(), after = applyClipPart(before, 'o', 'framing')
    expect(after.clips).toBe(before.clips)
    expect(after.overlays!.map(item => item.transform.scale)).toEqual([0.3, 0.3])
    expect(clipReach(before, 'o', 'framing')).toBe(2)
  })

  it('shortens fades that would not fit', () => {
    expect(applyClipPart(project(), 'a', 'fades').clips.map(item => item.fadeIn)).toEqual([3, 1, 3])
    expect(applySoundPart(project(), 's1', 'fades').audio.map(item => item.fadeIn)).toEqual([4, 1, 0])
  })

  it('restyles the other texts, not their words, time, place or the captions', () => {
    const before = project(), [, two, caption] = applyTitlePart(before, 't1', 'style').titles
    expect(two).toMatchObject({ text: 'Two', start: 4, x: 0.5, color: '#ff0000', look: undefined })
    expect(caption).toBe(before.titles[2])
    expect(applyTitlePart(before, 't1', 'place').titles[1]).toMatchObject({ x: 0.2, color: '#FFFFFF', look: 'neon' })
    expect(titleReach(before, before.titles[0])).toBe(2)
  })
})
