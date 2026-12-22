import { describe, expect, it } from 'vitest'
import { asksForWholeDocument, batchSizeFor, buildBatches, buildPrice, pagesMentioned } from './build'

describe('Studio build on the client', () => {
  it('prices pages by level', () => {
    expect(buildPrice(20, 'standard')).toBe(100)
    expect(buildPrice(20, 'advanced')).toBe(400)
    expect(buildPrice(10, 'expert')).toBe(350)
    expect(buildPrice(99, 'standard')).toBe(250)
  })

  it('prices Claude and both together, and only the fee on the person\'s own Claude key', () => {
    expect(buildPrice(10, 'advanced', 'claude')).toBe(550)
    expect(buildPrice(10, 'advanced', 'duo')).toBe(700)
    // 10 pages in batches of 4: three fees.
    expect(buildPrice(10, 'advanced', 'claude', true)).toBe(30)
    // Batches of 3: four fees, and GPT's check at 15 a page.
    expect(buildPrice(10, 'advanced', 'duo', true)).toBe(190)
    expect(buildPrice(10, 'advanced', 'gpt', true)).toBe(200)
  })

  it('goes on from the page a stopped build reached', () => {
    expect(buildBatches(10, 4, 5)).toEqual([[5, 8], [9, 10]])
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
