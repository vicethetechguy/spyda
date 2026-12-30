import { describe, expect, it } from 'vitest'
import { canvasSizeFor, describeSize, isPdf, ratioName } from './upload-design'

describe('uploading a design', () => {
  it('uses the exact size, and keeps the shape when it is too large', () => {
    expect(canvasSizeFor({ width: 1080, height: 1350 })).toEqual({ width: 1080, height: 1350 })
    expect(canvasSizeFor({ width: 733, height: 1291 })).toEqual({ width: 733, height: 1291 })
    expect(canvasSizeFor({ width: 16000, height: 8000 })).toEqual({ width: 8000, height: 4000 })
  })
  it('names the ratio and the format it knows', () => {
    expect(ratioName({ width: 1080, height: 1920 })).toBe('9:16')
    expect(ratioName({ width: 733, height: 1291 })).toBeNull()
    expect(describeSize({ width: 1080, height: 1350 })).toBe('1080 × 1350 · 4:5 · Instagram post')
  })
  it('knows a PDF by type or name', () => {
    expect(isPdf({ name: 'Flyer.PDF', type: '' })).toBe(true)
    expect(isPdf({ name: 'flyer.png', type: 'image/png' })).toBe(false)
  })
})
