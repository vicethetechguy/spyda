import { describe, expect, it } from 'vitest'
import { applyEditPlan, type EditPlan } from './edit-ai'
import { makeClip, makeTitle, type MediaItem, type VideoProject } from './timeline'

const video = (id: string, duration: number): MediaItem => ({ id, name: id, kind: 'video', url: '', duration, width: 1920, height: 1080, thumbnail: null })

function project(width = 1920, height = 1080): VideoProject {
  const clips = [5, 5, 5].map((length, index) => ({ ...makeClip(video(`m${index}`, length)), transition: { type: 'cut' as const, duration: 0 } }))
  return { width, height, clips, titles: [{ ...makeTitle(1, width, height), text: 'Mine' }], audio: [] }
}

const plan: EditPlan = {
  summary: 'Added captions, a title and two transitions.',
  captions: [{ start: 0.2, end: 1.5, text: 'Hello there' }, { start: 1.5, end: 3, text: 'welcome back' }],
  titles: [{ start: 0, duration: 3, text: 'My trip', style: 'big', reason: 'Opening' }, { start: 6, duration: 3, text: 'Ada\nHost', style: 'lower-third', reason: 'Name' }],
  transitions: [{ after_clip: 0, type: 'crossfade', reason: 'Calm' }, { after_clip: 1, type: 'whip', reason: 'Energy' }],
}

describe('applyEditPlan', () => {
  it('adds captions, the chosen titles and transitions, keeping the person’s own titles', () => {
    const next = applyEditPlan(project(), plan, { captions: true, titles: [true, false], transitions: [false, true] })
    expect(next.titles.map(title => title.text)).toEqual(['My trip', 'Hello there', 'Mine', 'welcome back'])
    expect(next.titles.filter(title => title.caption)).toHaveLength(2)
    expect(next.titles.find(title => title.text === 'Hello there')!.duration).toBeCloseTo(1.3)
    expect(next.clips[0].transition.type).toBe('cut')
    expect(next.clips[1].transition).toEqual({ type: 'whip', duration: 0.6 })
  })

  it('replaces earlier Spyda AI captions with the new set', () => {
    const once = applyEditPlan(project(), plan, { captions: true, titles: [false, false], transitions: [false, false] })
    const twice = applyEditPlan(once, { ...plan, captions: [{ start: 0, end: 2, text: 'New line' }] }, { captions: true, titles: [false, false], transitions: [false, false] })
    expect(twice.titles.filter(title => title.caption).map(title => title.text)).toEqual(['New line'])
    expect(twice.titles.some(title => title.text === 'Mine')).toBe(true)
  })

  it('leaves captions alone when they are unticked, and sizes text for portrait frames', () => {
    const wide = applyEditPlan(project(), plan, { captions: false, titles: [true, true], transitions: [false, false] })
    expect(wide.titles.some(title => title.caption)).toBe(false)
    const tall = applyEditPlan(project(1080, 1920), plan, { captions: true, titles: [true, true], transitions: [false, false] })
    const wideCaption = applyEditPlan(project(), plan, { captions: true, titles: [false, false], transitions: [false, false] }).titles.find(title => title.caption)!
    expect(tall.titles.find(title => title.caption)!.size).toBeLessThan(wideCaption.size)
    expect(tall.titles.find(title => title.text.startsWith('Ada'))!.align).toBe('center')
    expect(wide.titles.find(title => title.text.startsWith('Ada'))!.align).toBe('left')
  })
})
