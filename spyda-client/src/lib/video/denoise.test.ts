import { describe, expect, it } from 'vitest'
import { denoise, fft, repairVoice } from './denoise'

const rate = 48000
function seeded(seed: number) {
  let s = seed
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 }
}
/** A "voice" (a tone that speaks for 0.5 s, pauses for 0.5 s) under steady hiss. */
function noisyTake(seconds = 4) {
  const random = seeded(7)
  const voice = new Float32Array(rate * seconds), noise = new Float32Array(rate * seconds)
  for (let i = 0; i < voice.length; i++) {
    const speaking = Math.floor(i / (rate / 2)) % 2 === 0
    voice[i] = speaking ? 0.4 * Math.sin((2 * Math.PI * 220 * i) / rate) + 0.15 * Math.sin((2 * Math.PI * 660 * i) / rate) : 0
    noise[i] = (random() * 2 - 1) * 0.05
  }
  return { voice, noise, mixed: voice.map((v, i) => v + noise[i]) }
}
const rms = (data: Float32Array, from: number, to: number) => {
  let sum = 0
  for (let i = from; i < to; i++) sum += data[i] * data[i]
  return Math.sqrt(sum / (to - from))
}
const db = (ratio: number) => 20 * Math.log10(ratio)

describe('fft', () => {
  it('goes there and back', () => {
    const re = Float64Array.from({ length: 64 }, (_, i) => Math.sin(i) + i / 64), im = new Float64Array(64)
    const copy = re.slice()
    fft(re, im); fft(re, im, true)
    for (let i = 0; i < 64; i++) expect(re[i]).toBeCloseTo(copy[i], 9)
  })
})

describe('denoise', () => {
  it('takes the hiss out of the pauses and keeps the voice', async () => {
    const { voice, mixed } = noisyTake()
    const [clean] = await denoise([mixed], rate, { strength: 0.6 })
    expect(clean.length).toBe(mixed.length)
    // A pause, away from the edges of words: the hiss drops by well over 15 dB.
    const pauseFrom = Math.round(rate * 1.6), pauseTo = Math.round(rate * 1.9)
    expect(db(rms(clean, pauseFrom, pauseTo) / rms(mixed, pauseFrom, pauseTo))).toBeLessThan(-15)
    // A word: the voice stays within 1.5 dB of how it was.
    const wordFrom = Math.round(rate * 2.1), wordTo = Math.round(rate * 2.4)
    expect(Math.abs(db(rms(clean, wordFrom, wordTo) / rms(voice, wordFrom, wordTo)))).toBeLessThan(1.5)
  })

  it('removes more when stronger', async () => {
    const { mixed } = noisyTake(2)
    const from = Math.round(rate * 0.6), to = Math.round(rate * 0.9)
    const [light] = await denoise([mixed], rate, { strength: 0.2 })
    const [strong] = await denoise([mixed], rate, { strength: 1 })
    expect(rms(strong, from, to)).toBeLessThan(rms(light, from, to))
  })

  it('reports progress and handles silence and every channel', async () => {
    const seen: number[] = []
    const out = await denoise([new Float32Array(rate), new Float32Array(rate)], rate, { onProgress: value => seen.push(value) })
    expect(out).toHaveLength(2)
    expect(out[0].every(value => value === 0)).toBe(true)
    expect(seen.at(-1)).toBe(1)
  })
})

describe('voice restoration', () => {
  it('reconstructs short flattened peaks of both signs without changing the source', () => {
    const signal = Float32Array.from({ length: rate }, (_, i) => 0.8 * Math.sin(2 * Math.PI * 250 * i / rate))
    const clipped = signal.map(v => Math.max(-0.65, Math.min(0.65, v)))
    const saved = clipped.slice()
    const report = { clicks: 0, peaks: 0, severe: 0 }
    const restored = repairVoice(clipped, rate, report)
    const error = (x: Float32Array) => rms(x.map((v, i) => v - signal[i]), 0, x.length)
    expect(error(restored)).toBeLessThan(error(clipped) * 0.25)
    expect(report.peaks).toBe(500)
    expect(clipped).toEqual(saved)
  })

  it('bridges isolated ticks but flags long overloads without guessing', () => {
    const source = new Float32Array(1000)
    source[20] = 0.82
    source.fill(-0.7, 80, 83)
    source.fill(1, 300, 800)
    const report = { clicks: 0, peaks: 0, severe: 0 }
    const result = repairVoice(source, rate, report)
    expect(report).toEqual({ clicks: 2, peaks: 0, severe: 1 })
    expect(result.slice(0, 300).every(x => x === 0)).toBe(true)
    expect(result.slice(300, 800).every(x => x === 1)).toBe(true)
  })

  it('preserves continuous low speech without relying on quiet gaps', async () => {
    const input = Float32Array.from({ length: rate }, (_, i) => 0.5 * Math.sin(2 * Math.PI * 110 * i / rate))
    const [result] = await denoise([input], rate)
    expect(rms(result, 4000, 40000)).toBeGreaterThan(0.31)
  })

  it('keeps stereo headroom after repair and supports bypass', async () => {
    const input = Float32Array.from({ length: rate / 2 }, (_, i) => Math.min(1, Math.max(-1, 1.2 * Math.sin(2 * Math.PI * 200 * i / rate))))
    const [left, right] = await denoise([input, input.map(x => x / 2)], rate)
    expect(Math.max(...left.map(Math.abs))).toBeCloseTo(0.89, 4)
    expect(rms(left, 2000, 20000) / rms(right, 2000, 20000)).toBeCloseTo(2, 3)
    await denoise([input], rate, { repair: false, onRepair: r => expect(r.peaks).toBe(0) })
  })

  it('honours cancellation even on short clips', async () => {
    await expect(denoise([new Float32Array(16)], rate, { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' })
  })
})
