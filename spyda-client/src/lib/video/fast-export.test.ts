import { describe, expect, it } from 'vitest'
import { exportBitrate, frameTimes, joinRanges, onAt, timeStretch } from './fast-export'
import { layout, makeClip, type MediaItem } from './timeline'

const video = (id: string, duration: number): MediaItem => ({ id, name: id, kind: 'video', url: '', duration, width: 1920, height: 1080, thumbnail: null })

/** Zero crossings per second of a signal: twice its frequency. */
function frequency(data: Float32Array, rate: number) {
  let crossings = 0
  for (let i = 1; i < data.length; i++) if ((data[i - 1] < 0) !== (data[i] < 0)) crossings++
  return crossings / 2 / (data.length / rate)
}

describe('fast export timing', () => {
  it('makes one frame per 1/fps, from the start up to (not including) the end', () => {
    const times = frameTimes(2, 4, 30)
    expect(times).toHaveLength(60)
    expect(times[0]).toBe(2)
    expect(times[59]).toBeCloseTo(2 + 59 / 30)
  })

  it('uses the preview’s rule for which clips show', () => {
    const { placed } = layout([makeClip(video('a', 5)), makeClip(video('b', 5))])
    expect(onAt(placed[0], 0)).toBe(true)
    expect(onAt(placed[0], placed[0].end)).toBe(false)
    expect(onAt(placed[1], placed[1].start)).toBe(true)
  })

  it('sets about 8 Mbps for 1080p30 at High, and scales with quality', () => {
    expect(exportBitrate(1920, 1080, 30, 1)).toBeGreaterThan(7_500_000)
    expect(exportBitrate(1920, 1080, 30, 1)).toBeLessThan(8_500_000)
    expect(exportBitrate(1920, 1080, 30, 2)).toBe(exportBitrate(1920, 1080, 30, 1) * 2)
  })
})

describe('timeStretch', () => {
  const rate = 48000
  const tone = Float32Array.from({ length: rate * 2 }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / rate))

  it('changes the length by the speed but keeps the pitch', () => {
    for (const speed of [2, 0.5, 1.5]) {
      const [out] = timeStretch([tone], speed)
      expect(out.length).toBe(Math.floor(tone.length / speed))
      expect(frequency(out.subarray(4096, out.length - 4096), rate)).toBeGreaterThan(430)
      expect(frequency(out.subarray(4096, out.length - 4096), rate)).toBeLessThan(450)
    }
  })

  it('leaves normal speed alone and keeps every channel', () => {
    expect(timeStretch([tone], 1)[0]).toBe(tone)
    const stereo = timeStretch([tone, tone.map(v => v * 0.5)], 2)
    expect(stereo).toHaveLength(2)
    expect(stereo[1].length).toBe(stereo[0].length)
  })
})

describe('the sound an export reads', () => {
  it('joins the parts that touch and leaves out the long silences between', () => {
    expect(joinRanges([{ from: 3000, to: 3010 }, { from: 4, to: 9 }, { from: 0, to: 5 }, { from: 12, to: 20 }])).toEqual([{ from: 0, to: 20 }, { from: 3000, to: 3010 }])
    expect(joinRanges([{ from: 0, to: 30 }, { from: 2, to: 6 }])).toEqual([{ from: 0, to: 30 }])
  })
})
