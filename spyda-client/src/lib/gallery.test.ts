import { describe, expect, it } from 'vitest'
import { overflowing } from './gallery'

const photo = (id: string, addedAt: number, size: number) => ({ id, addedAt, file: { size } as Blob })

describe('the editor gallery', () => {
  it('lets the oldest photos go when there are too many', () => {
    expect(overflowing([photo('old', 1, 1), photo('new', 3, 1), photo('mid', 2, 1)], 2, 100)).toEqual(['old'])
  })
  it('lets the oldest go when they take too much room, but always keeps the newest', () => {
    expect(overflowing([photo('a', 1, 60), photo('b', 2, 60)], 10, 100)).toEqual(['a'])
    expect(overflowing([photo('huge', 5, 500)], 10, 100)).toEqual([])
  })
})
