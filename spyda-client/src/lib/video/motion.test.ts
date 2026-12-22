import { makeClip, makeTitle, splitAt, syncTrackedTitles } from './timeline'
import { describe, expect, it } from 'vitest'
import { cameraStep, corrections, match, projectPoint, sampleAt, stabilise } from './motion'
import { IDENTITY_TRANSFORM as base } from './renderer'

function frame(dx: number, dy: number) {
  const width = 320, height = 180
  const pixels = Uint8Array.from({ length: width * height }, (_, i) => {
    const x = Math.floor((i % width - dx) / 4), y = Math.floor((Math.floor(i / width) - dy) / 4)
    return (Math.sin(x * 350.7 + y * 120.3) * 100000) & 255
  })
  return { width, height, pixels }
}

describe('motion analysis', () => {
  it('measures camera shake in source units, independent of preview resolution', () => {
    expect(cameraStep(frame(0,0), frame(5,-3))).toEqual({ x: 5/320, y: -3/180 })
  })
  it('tracks a patch, refusing textureless frames and missing targets', () => {
    const a = frame(0,0), blank = frame(0,0)
    blank.pixels.fill(120)
    expect(match(a, frame(-7,5), 150, 100, 10, 20)).toEqual({ x: -7, y: 5 })
    expect(match(a, blank, 150, 100)).toBeNull()
    expect(cameraStep(blank, blank)).toBeNull()
    expect(match(a, a, 0, 0)).toBeNull()
  })
  it('removes jitter without opposing a linear camera pan', () => {
    const pan = Array.from({ length: 40 }, (_, at) => ({ at, x: at / 500, y: 0 }))
    expect(corrections(pan).every(p => !p.x && !p.y)).toBe(true)
    const jitter = pan.map(p => ({ ...p, y: p.at % 2 ? 0.02 : -0.02 }))
    const smooth = corrections(jitter)
    expect(smooth.slice(6,-6).every(p => Math.abs(p.y + jitter[p.at].y) < 0.002)).toBe(true)
  })
  it('interpolates source timestamps and respects crop, flip and rotation', () => {
    const p = sampleAt([{ at: 2, x: 0.5, y: 0.5 }, { at: 3, x: 0.75, y: 0.5 }], 2.5)
    expect(projectPoint(p, base, 'cover', 2, 1)).toEqual({ x: 0.75, y: 0.5 })
    expect(projectPoint(p, { ...base, flipX: true, rotate: 90 }, 'contain', 2, 1).y).toBeCloseTo(0.375)
  })
  it('applies a bounded crop and restores manual transforms at zero strength', () => {
    const move = { ...base, x: 0.1, scale: 1.25 }
    const data = { path: [{ at: 0, x: 0.05, y: 0 }], margin: 0.05, strength: 1 }
    const result = stabilise(move, data, 0, 'cover', 1, 1)
    expect(result.x + 0.5 - result.scale / 2).toBeCloseTo(move.x + 0.5 - move.scale / 2)
    expect(stabilise(move, { ...data, strength: 0 }, 0, 'cover', 1, 1).x).toBeCloseTo(move.x)
  })
})

it('keeps labels with each fragment through a split, speed change and deletion', () => {
  const clip = makeClip({ id: 'vid', name: 'test', kind: 'video', width: 640, height: 480, duration: 4, thumbnail: null, url: '' })
  const label = { ...makeTitle(0, 640, 480), duration: 4, tracking: { clipId: clip.id, path: [{ at: 0, x: 0.5, y: 0.5 }] } }
  const original = { width: 640, height: 480, clips: [clip], titles: [label], audio: [] }
  const split = syncTrackedTitles(original, { ...original, clips: splitAt([clip], 2)! })
  expect(split.titles).toHaveLength(2)
  expect(split.titles[1].tracking?.clipId).toBe(split.clips[1].id)
  const changed = syncTrackedTitles(split, { ...split, clips: [{ ...split.clips[1], speed: 2 }] })
  expect(changed.titles).toHaveLength(1)
  expect(changed.titles[0]).toMatchObject({ start: 0, duration: 1 })
})
