import { describe, expect, it } from 'vitest'
import { rippleCut } from './cut-ai'
import { makeClip, type MediaItem, type VideoProject } from './timeline'
import { effectRows, effectsAt, fitEffect, type TimedEffect } from './timed-effects'

const effect = (id: string, start: number, duration: number): TimedEffect => ({ id, effect: 'vhs', amount: 0.8, start, duration })

describe('effects placed on the timeline', () => {
  it('run only between their start and end', () => {
    const list = [effect('b', 2, 3), effect('a', 1, 2)]
    expect(effectsAt(list, 0.9)).toEqual([])
    expect(effectsAt(list, 2.5).map(item => item.id)).toEqual(['a', 'b'])
    expect(effectsAt(list, 3).map(item => item.id)).toEqual(['b'])
    expect(effectsAt(list, 5)).toEqual([])
    expect(effectsAt(undefined, 1)).toEqual([])
  })

  it('stay inside the video', () => {
    expect(fitEffect(effect('a', 9, 3), 10)).toMatchObject({ start: 9, duration: 1 })
    const late = fitEffect(effect('a', 30, 3), 10)
    expect(late.start).toBeCloseTo(9.7)
    expect(late.duration).toBeCloseTo(0.3)
    expect(fitEffect(effect('a', -2, 3), 10)).toMatchObject({ start: 0, duration: 3 })
  })

  it('share a row until they overlap', () => {
    const { rows, count } = effectRows([effect('a', 0, 3), effect('b', 3, 2), effect('c', 1, 1)])
    expect(count).toBe(2)
    expect([rows.get('a'), rows.get('b'), rows.get('c')]).toEqual([0, 0, 1])
  })

  it('move along when part of the video is cut out', () => {
    const media: MediaItem = { id: 'm', name: 'm', kind: 'video', duration: 10, width: 16, height: 9 } as MediaItem
    const project = { width: 16, height: 9, clips: [makeClip(media)], titles: [], audio: [], effects: [effect('gone', 2.5, 1), effect('late', 6, 2)] } as VideoProject
    const { effects } = rippleCut(project, [{ start: 2, end: 4 }])
    expect(effects?.map(item => item.id)).toEqual(['late'])
    expect(effects?.[0].start).toBeCloseTo(4)
    expect(effects?.[0].duration).toBeCloseTo(2)
  })
})
