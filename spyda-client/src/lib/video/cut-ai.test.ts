import { describe, expect, it } from 'vitest'
import { encodeWav, findSilences, mapTime, normaliseRanges, rippleCut, savedSeconds } from './cut-ai'
import { layout, makeClip, type MediaItem, type VideoProject } from './timeline'

const video = (id: string, duration: number): MediaItem => ({ id, name: id, kind: 'video', url: '', duration, width: 1920, height: 1080, thumbnail: null })

function project(...lengths: number[]): VideoProject {
  const clips = lengths.map((length, index) => ({ ...makeClip(video(`m${index}`, length)), transition: { type: 'cut' as const, duration: 0 } }))
  return { width: 1920, height: 1080, clips, titles: [], audio: [] }
}

describe('normaliseRanges and mapTime', () => {
  it('sorts, clamps and merges', () => {
    expect(normaliseRanges([{ start: 5, end: 7 }, { start: 1, end: 2 }, { start: 6, end: 9 }, { start: 9.5, end: 20 }], 10)).toEqual([
      { start: 1, end: 2 }, { start: 5, end: 9 }, { start: 9.5, end: 10 },
    ])
  })
  it('moves later moments earlier by what was removed before them', () => {
    const cuts = [{ start: 1, end: 2 }, { start: 5, end: 7 }]
    expect(mapTime(0.5, cuts)).toBe(0.5)
    expect(mapTime(3, cuts)).toBe(2)
    expect(mapTime(6, cuts)).toBe(4) // inside a cut: where the cut began
    expect(mapTime(8, cuts)).toBe(5)
  })
})

describe('rippleCut', () => {
  it('cuts the middle of one clip into two pieces and closes the gap', () => {
    const before = project(10)
    const after = rippleCut(before, [{ start: 3, end: 5 }])
    expect(after.clips.map(clip => [clip.in, clip.out])).toEqual([[0, 3], [5, 10]])
    expect(after.clips[0].id).toBe(before.clips[0].id)
    expect(after.clips[1].id).not.toBe(before.clips[0].id)
    expect(layout(after.clips).total).toBeCloseTo(8)
  })

  it('removes whole clips and cuts across a clip boundary', () => {
    const after = rippleCut(project(4, 4, 4), [{ start: 3, end: 9 }])
    expect(after.clips.map(clip => [clip.mediaId, clip.in, clip.out])).toEqual([['m0', 0, 3], ['m2', 1, 4]])
    expect(layout(after.clips).total).toBeCloseTo(6)
  })

  it('respects clip speed (timeline seconds become source seconds)', () => {
    const base = project(10)
    base.clips[0].speed = 2 // 5 s on the timeline
    const after = rippleCut(base, [{ start: 1, end: 2 }])
    expect(after.clips.map(clip => [clip.in, clip.out])).toEqual([[0, 2], [4, 10]])
  })

  it('keeps the transition on the last piece only and fades on the real ends', () => {
    const base = project(10, 5)
    base.clips[0] = { ...base.clips[0], transition: { type: 'crossfade', duration: 0.5 }, fadeIn: 1, fadeOut: 1 }
    const after = rippleCut(base, [{ start: 2, end: 3 }])
    expect(after.clips[0].transition.type).toBe('cut')
    expect(after.clips[1].transition.type).toBe('crossfade')
    expect([after.clips[0].fadeIn, after.clips[0].fadeOut, after.clips[1].fadeIn, after.clips[1].fadeOut]).toEqual([1, 0, 0, 1])
  })

  it('moves titles, music and markers with the cut', () => {
    const base = project(20)
    base.titles = [{ id: 't', text: 'Hi', start: 12, duration: 2 } as any]
    base.audio = [
      { id: 'a', mediaId: 'x', start: 12, volume: 1, in: 0, out: 30 } as any,
      { id: 'b', mediaId: 'y', start: 6, volume: 1, in: 0, out: 30 } as any,
    ]
    base.markers = [{ id: 'k', t: 15, label: '', color: '#fff' }]
    const after = rippleCut(base, [{ start: 5, end: 10 }])
    expect(after.titles[0].start).toBe(7)
    expect(after.audio[0].start).toBe(7)
    // Music that started inside the cut starts where the cut was, skipping the part that was cut.
    expect(after.audio[1].start).toBe(5)
    expect(after.audio[1].in).toBe(4)
    expect(after.markers![0].t).toBe(10)
  })

  it('drops slivers shorter than 0.1 s and leaves the edit alone with no cuts', () => {
    const base = project(10)
    expect(rippleCut(base, [])).toBe(base)
    const after = rippleCut(base, [{ start: 0.05, end: 10 }])
    expect(after.clips).toHaveLength(0)
    expect(savedSeconds([{ start: 1, end: 2 }, { start: 1.5, end: 3 }], 10)).toBe(2)
  })
})

describe('findSilences', () => {
  it('finds the quiet gap between two loud parts', () => {
    const rate = 16000
    const samples = new Float32Array(rate * 3)
    for (let i = 0; i < samples.length; i++) {
      const t = i / rate
      const loud = t < 1 || t >= 2
      samples[i] = loud ? 0.3 * Math.sin(2 * Math.PI * 220 * t) : 0.0005 * Math.sin(i)
    }
    const quiet = findSilences(samples, rate)
    expect(quiet).toHaveLength(1)
    expect(quiet[0].start).toBeCloseTo(1, 1)
    expect(quiet[0].end).toBeCloseTo(2, 1)
  })
})

describe('encodeWav', () => {
  it('writes a 16-bit mono WAV header', () => {
    const wav = encodeWav(new Float32Array([0, 1, -1]), 16000)
    const view = new DataView(wav.buffer)
    expect(String.fromCharCode(...wav.subarray(0, 4))).toBe('RIFF')
    expect(view.getUint32(24, true)).toBe(16000)
    expect(view.getUint16(34, true)).toBe(16)
    expect(view.getInt16(46, true)).toBe(0x7fff)
    expect(wav.length).toBe(44 + 6)
  })
})
