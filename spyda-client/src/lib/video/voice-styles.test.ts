import { describe, expect, it } from 'vitest'
import { FREE_VOICES, PAID_VOICES, VOICE_STYLES, deEss, resample, shiftPitch, timeStretch } from './voice-styles'

const RATE = 16000
const tone = (hz: number, seconds: number) => Float32Array.from({ length: Math.round(RATE * seconds) }, (_, i) => Math.sin((2 * Math.PI * hz * i) / RATE))
/** Pitch from zero crossings, away from the edges. */
const pitchOf = (samples: Float32Array) => {
  const from = Math.round(samples.length * 0.2), to = Math.round(samples.length * 0.8)
  let crossings = 0
  for (let i = from + 1; i < to; i++) if ((samples[i - 1] < 0) !== (samples[i] < 0)) crossings++
  return crossings / 2 / ((to - from) / RATE)
}

describe('voice styles', () => {
  it('has 19 voices: 9 free and 10 paid, with unique ids', () => {
    expect(VOICE_STYLES).toHaveLength(19)
    expect(FREE_VOICES).toHaveLength(9)
    expect(PAID_VOICES).toHaveLength(10)
    expect(new Set(VOICE_STYLES.map(voice => voice.id)).size).toBe(19)
  })

  it('tames strong sibilance while leaving low notes alone', () => {
    const low = tone(240, 0.5), high = tone(5900, 0.5)
    const original = low.slice()
    deEss(low, RATE, 0.6)
    deEss(high, RATE, 0.6)
    expect(low).toEqual(original)
    expect(Math.max(...high.slice(1000))).toBeLessThan(0.5)
  })

  it('time-stretch changes the length and keeps the pitch', () => {
    const input = tone(220, 1)
    const longer = timeStretch(input, 1.5, RATE)
    expect(longer.length).toBe(Math.round(input.length * 1.5))
    expect(pitchOf(longer)).toBeGreaterThan(205)
    expect(pitchOf(longer)).toBeLessThan(235)
  })

  it('resample hits the requested length', () => {
    expect(resample(tone(100, 0.5), 1234).length).toBe(1234)
  })

  it('pitch shift keeps the length and moves the pitch by the interval', () => {
    const input = tone(220, 1)
    const up = shiftPitch(input, 12, RATE)
    const down = shiftPitch(input, -5, RATE)
    expect(up.length).toBe(input.length)
    expect(down.length).toBe(input.length)
    expect(pitchOf(up) / 220).toBeCloseTo(2, 1)
    expect(pitchOf(down) / 220).toBeCloseTo(Math.pow(2, -5 / 12), 1)
  })
})
