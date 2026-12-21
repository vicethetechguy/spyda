import { describe, expect, it } from 'vitest'
import { asksForWholeDocument, batchSizeFor, buildBatches, buildPrice, pagesMentioned } from './build'

describe('Studio build on the client', () => {
  it('prices pages by level', () => {
    expect(buildPrice(20, 'standard')).toBe(100)
    expect(buildPrice(20, 'advanced')).toBe(400)
    expect(buildPrice(10, 'expert')).toBe(350)
    expect(buildPrice(99, 'standard')).toBe(250)
  })

  it('splits the pages into batches', () => {
    expect(buildBatches(10)).toEqual([[1, 4], [5, 8], [9, 10]])
    expect(buildBatches(7, batchSizeFor('expert'))).toEqual([[1, 3], [4, 6], [7, 7]])
  })

  it('spots a request for a whole document and a count in it', () => {
    expect(asksForWholeDocument('Make a 12-slide pitch deck for my bakery')).toBe(true)
    expect(asksForWholeDocument('Write an ebook about saving money')).toBe(true)
    expect(asksForWholeDocument('Make the headline bigger')).toBe(false)
    expect(pagesMentioned('Make a 12-slide pitch deck')).toBe(12)
    expect(pagesMentioned('an ebook of 30 pages')).toBe(30)
    expect(pagesMentioned('a deck about coffee')).toBeNull()
  })
})
