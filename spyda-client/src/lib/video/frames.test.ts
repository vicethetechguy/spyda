import { describe, expect, it } from 'vitest'
import { DULL, interest, stripParts, stripTimes } from './frames'

const pixels = (...lights: number[]) => lights.flatMap(light => [light, light, light, 255])

describe('frames', () => {
  it('tells an empty picture from one with something on it', () => {
    expect(interest(pixels(0, 0, 0, 0))).toBe(0)
    expect(interest(pixels(4, 6, 3, 5))).toBeLessThan(DULL)
    expect(interest(pixels(20, 180, 90, 240))).toBeGreaterThan(DULL * 1.6)
  })

  it('spreads the strip over the whole file, with a limit', () => {
    expect(stripTimes(1)).toEqual([0.5])
    expect(stripTimes(8)).toEqual([1, 3, 5, 7])
    expect(stripTimes(3600)).toHaveLength(24)
  })

  it('lines the strip up with the part of the file a clip uses', () => {
    expect(stripParts(4, 8, 0, 8)).toEqual([0, 1, 2, 3].map(index => ({ index, start: index * 2, length: 2 })))
    // Trimmed by 3 s at the start and 1 s at the end, at double speed.
    const parts = stripParts(4, 8, 3, 7, 2)
    expect(parts.map(part => part.index)).toEqual([1, 2, 3])
    expect(parts[0]).toEqual({ index: 1, start: 0, length: 0.5 })
    expect(parts.reduce((sum, part) => sum + part.length, 0)).toBeCloseTo(2)
  })
})
