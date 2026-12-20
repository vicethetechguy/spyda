import { describe, expect, it } from 'vitest'
import { applyColorPlan, applyMediaPlan, applyMixerPlan, applySoundPlan, exportChanges, soundChanges } from './assist'
import { IDENTITY_TRANSFORM, NEUTRAL_GRADE } from './renderer'
import { makeClip, withSound, type MediaItem, type VideoProject } from './timeline'

const video = (id: string): MediaItem => ({ id, name: id, kind: 'video', url: '', duration: 10, width: 1920, height: 1080, thumbnail: null })
const project = (): VideoProject => ({ width: 1920, height: 1080, clips: [makeClip(video('a')), makeClip(video('b'))], titles: [], audio: [], overlays: [{ ...makeClip(video('c')), track: 2, start: 1 }] })
const wheel = { x: 0.2, y: -0.1, level: 0 }

describe('Spyda AI page plans', () => {
  it('grades only the clips a look names', () => {
    const before = project()
    const after = applyColorPlan(before, { summary: '', looks: [{ clips: [1], grade: { ...NEUTRAL_GRADE, temperature: 0.4 }, lift: wheel, gamma: wheel, gain: wheel, reason: '' }] })
    expect(after.clips[0]).toBe(before.clips[0])
    expect(after.clips[1].grade.temperature).toBe(0.4)
    expect(after.clips[1].color?.lift).toEqual(wheel)
  })

  it('sets the mix and ducking, and lists what changed', () => {
    const before = project()
    const lanes = withSound(before.sound).lanes
    const plan = { summary: '', lanes: { ...lanes, music: { ...lanes.music, volume: 0.3 } }, master: 1, limiter: true, duck: { on: true, amount: 0.6 } }
    const after = applySoundPlan(before, plan)
    expect(after.sound?.lanes.music.volume).toBe(0.3)
    expect(after.duck).toEqual({ on: true, amount: 0.6 })
    expect(soundChanges(plan, before).join(' ')).toContain('Music')
  })

  it('sets the overlay mix by its place on the timeline', () => {
    const before = project()
    const after = applyMixerPlan(before, { summary: '', overlays: [{ overlay: 0, blend: 'screen', opacity: 0.5, green_screen: { on: true, color: '#00b140', tolerance: 0.4, softness: 0.1, spill: 0.3 }, style: { radius: 0.08, border: 0, border_color: '#ffffff', shadow: 0.4 }, enter: { type: 'pop', duration: 0.4 }, exit: { type: 'fade', duration: 0.4 }, position: { scale: 0.3, x: 0.32, y: 0.3 } }] })
    const clip = after.overlays![0]
    expect(clip.mix?.blend).toBe('screen')
    expect(clip.mix?.key.on).toBe(true)
    expect(clip.style?.radius).toBe(0.08)
    expect(clip.transform).toEqual({ ...IDENTITY_TRANSFORM, ...before.overlays![0].transform, scale: 0.3, x: 0.32, y: 0.3 })
  })

  it('files media into folders and stars them', () => {
    const { media, folders } = applyMediaPlan([video('a'), video('b')], ['Old'], { summary: '', folders: [{ name: 'B-roll', items: ['a'] }], favourites: ['b'], add_to_timeline: [], found: [] })
    expect(media[0].folder).toBe('B-roll')
    expect(media[1].favourite).toBe(true)
    expect(folders).toEqual(['Old', 'B-roll'])
  })

  it('lists only the export settings that change', () => {
    expect(exportChanges({ summary: '', format: 'portrait', fps: 30, quality: 'high' }, { format: 'landscape', fps: 30, quality: 'high' })).toEqual(['Frame: 9:16 vertical'])
  })
})
