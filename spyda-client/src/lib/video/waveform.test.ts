import { describe, expect, it } from 'vitest'
import { barsBetween, loadPeaks, peaksOf } from './waveform'

describe('waveform', () => {
  it('keeps the loudest sample of each slice, scaled to the loudest of all', () => {
    const samples = new Float32Array(100)
    samples[5] = -0.25
    samples[55] = 0.5
    const peaks = peaksOf(samples, 100, 10)
    expect(peaks).toHaveLength(10)
    expect(peaks[0]).toBeCloseTo(0.5)
    expect(peaks[5]).toBeCloseTo(1)
    expect(peaks[9]).toBe(0)
  })

  it('leaves silence silent', () => {
    expect([...peaksOf(new Float32Array(20), 10, 1)]).toEqual([0, 0])
  })

  it('draws only the trimmed part of a sound', () => {
    const peaks = Float32Array.from([0, 0, 1, 1, 0, 0])
    expect(barsBetween(peaks, 2, 4, 2, 1)).toEqual([1, 1])
    expect(barsBetween(peaks, 0, 6, 3, 1)).toEqual([0, 1, 0])
    // Zoomed in, neighbouring bars share a reading; past the end is silent.
    expect(barsBetween(peaks, 3, 5, 4, 1)).toEqual([1, 1, 0, 0])
    expect(barsBetween(peaks, 5, 8, 3, 1)).toEqual([0, 0, 0])
  })

  it('does not read very long files', async () => {
    await expect(loadPeaks({ id: 'long', url: 'blob:x', duration: 99999 })).resolves.toBeNull()
  })
})
