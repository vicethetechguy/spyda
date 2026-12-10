import { describe, expect, it } from 'vitest'
import { FREE_VOICES, PAID_VOICES, VOICE_STYLES, resample, shiftPitch, timeStretch } from './voice-styles'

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
  it('has 15 voices: 5 free and 10 paid, with unique ids', () => {
    expect(VOICE_STYLES).toHaveLength(15)
    expect(FREE_VOICES).toHaveLength(5)
    expect(PAID_VOICES).toHaveLength(10)
    expect(new Set(VOICE_STYLES.map(voice => voice.id)).size).toBe(15)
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
