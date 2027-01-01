import { describe, expect, it } from 'vitest'
import { edgeScroll } from './scrub'

describe('holding the playhead at the edge of the timeline', () => {
  it('stays still in the middle', () => {
    expect(edgeScroll(200, 0, 400)).toBe(0)
    expect(edgeScroll(40, 0, 400)).toBe(0)
    expect(edgeScroll(360, 0, 400)).toBe(0)
  })
  it('scrolls towards the edge, faster further out, up to a limit', () => {
    expect(edgeScroll(380, 0, 400)).toBeGreaterThan(0)
    expect(edgeScroll(395, 0, 400)).toBeGreaterThan(edgeScroll(380, 0, 400))
    expect(edgeScroll(20, 0, 400)).toBeCloseTo(-edgeScroll(380, 0, 400))
    expect(edgeScroll(900, 0, 400)).toBe(edgeScroll(400, 0, 400))
  })
})
