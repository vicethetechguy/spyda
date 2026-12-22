import { describe, expect, it } from 'vitest'
import { formatById, formatFor } from './timeline'
import { playbackUrl, previewSize } from './preview'
import { exportBitrate, frameTimes } from './fast-export'

describe('preview and delivery', () => {
  it.each(['landscape-4k', 'portrait-4k'])('restores %s and keeps the output independent of preview mode', id => {
    const { width, height } = formatById(id)
    expect([width, height]).toEqual(id === 'landscape-4k' ? [3840, 2160] : [2160, 3840])
    expect(previewSize(width, height, 'full')).toEqual({ width, height })
    expect(previewSize(width, height, 'proxy', true)).toEqual({ width, height })
    const small = previewSize(width, height, 'proxy')
    expect(Math.max(small.width, small.height)).toBe(960)
    expect(small.width / small.height).toBeCloseTo(width / height)
    for (const fps of [24, 30, 60]) {
      expect(frameTimes(0, 1, fps)).toHaveLength(fps)
      expect(exportBitrate(width, height, fps, 1)).toBe(Math.round(3840 * 2160 * fps * 0.13))
    }
  })

  it('keeps existing upload defaults and handles unusual frame shapes', () => {
    expect(formatFor(3840, 2160).id).toBe('landscape')
    expect(previewSize(1920, 1080, 'auto')).toEqual({ width: 1280, height: 720 })
    expect(previewSize(1920, 872, 'proxy')).toEqual({ width: 960, height: 436 })
    expect(previewSize(640, 480, 'auto')).toEqual({ width: 640, height: 480 })
  })

  it('uses proxy URLs only for previews of matching media', () => {
    const cache = new Map([['original', 'small']])
    expect(playbackUrl('original', cache, false)).toBe('small')
    expect(playbackUrl('original', cache, true)).toBe('original')
    expect(playbackUrl('replacement', cache, false)).toBe('replacement')
  })
})
