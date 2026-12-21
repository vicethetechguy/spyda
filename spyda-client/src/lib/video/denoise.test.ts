import { describe, expect, it } from 'vitest'
import { denoise, fft } from './denoise'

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
