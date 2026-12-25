import { describe, expect, it } from 'vitest'
import { EXPLORE, FORMATS, exploreMatches } from './design-formats'

describe('design formats', () => {
  it('has no repeated ids', () => {
    expect(new Set(FORMATS.map(item => item.id)).size).toBe(FORMATS.length)
    expect(new Set(EXPLORE.map(item => item.id)).size).toBe(EXPLORE.length)
  })
  it('finds templates by name and by what people call them', () => {
    expect(exploreMatches('cv', null).map(item => item.id)).toEqual(['resume'])
    expect(exploreMatches('  PITCH deck ', null).map(item => item.id)).toEqual(['presentation'])
    expect(exploreMatches('zzz', null)).toEqual([])
  })
  it('keeps to the picked group', () => {
    const video = exploreMatches('', 'video')
    expect(video.length).toBeGreaterThan(2)
    expect(video.every(item => item.group === 'video')).toBe(true)
  })
})
