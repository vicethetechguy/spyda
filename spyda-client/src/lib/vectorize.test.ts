import { describe, expect, it } from 'vitest'
import { MAX_PATH_POINTS, simplify, vectorToSvg, vectorizePixels, type Point } from './vectorize'

function picture(width: number, height: number, paint: (x: number, y: number) => [number, number, number, number?]) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const [r, g, b, a = 255] = paint(x, y)
    data.set([r, g, b, a], (y * width + x) * 4)
  }
  return data
}

const area = (points: Point[]) => points.reduce((sum, [ax, ay], i) => { const [bx, by] = points[(i + 1) % points.length]; return sum + ax * by - bx * ay }, 0) / 2
const fine = { colors: 2, detail: 0.8, smooth: false, dropBackground: true }

describe('Vectorize', () => {
  it('traces a red square on white as one red shape, without the background', () => {
    const data = picture(60, 60, (x, y) => (x >= 15 && x < 45 && y >= 10 && y < 40 ? [220, 30, 40] : [255, 255, 255]))
    const result = vectorizePixels(data, 60, 60, fine)
    expect(result.shapes).toHaveLength(1)
    const [shape] = result.shapes
    expect(shape.color).toBe('#dc1e28')
    expect(shape.box.x).toBeCloseTo(15 / 60)
    expect(shape.box.width).toBeCloseTo(30 / 60)
    // A square needs four corners, not a staircase.
    expect(shape.points.length).toBeLessThanOrEqual(6)
  })

  it('keeps the hole in a ring: the hole runs the other way round', () => {
    const data = picture(80, 80, (x, y) => {
      const d = Math.hypot(x - 40, y - 40)
      return d < 30 && d > 15 ? [20, 20, 20] : [250, 250, 250]
    })
    const [ring] = vectorizePixels(data, 80, 80, fine).shapes
    // The path visits the outline, then bridges into the hole: two loops in one path.
    const firstReturn = ring.points.findIndex((point, i) => i > 2 && point[0] === ring.points[0][0] && point[1] === ring.points[0][1])
    expect(firstReturn).toBeGreaterThan(0)
    const outer = ring.points.slice(0, firstReturn)
    const hole = ring.points.slice(firstReturn + 1, -1)
    expect(area(outer)).toBeGreaterThan(0)
    expect(area(hole)).toBeLessThan(0)
  })

  it('keeps transparent areas empty and the background when asked', () => {
    const data = picture(40, 40, (x, y) => (x < 20 ? [0, 120, 255, 255] : [0, 0, 0, 0]))
    const result = vectorizePixels(data, 40, 40, { ...fine, dropBackground: false })
    expect(result.shapes).toHaveLength(1)
    expect(result.shapes[0].box.width).toBeCloseTo(0.5)
  })

  it('never makes a path longer than a layer can hold, even for noisy edges', () => {
    let seed = 7
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const data = picture(200, 200, (x, y) => (Math.hypot(x - 100, y - 100) < 70 + random() * 12 ? [0, 0, 0] : [255, 255, 255]))
    const result = vectorizePixels(data, 200, 200, { colors: 2, detail: 1, smooth: true, dropBackground: true })
    expect(result.shapes.length).toBeGreaterThan(0)
    for (const shape of result.shapes) expect(shape.points.length).toBeLessThanOrEqual(MAX_PATH_POINTS)
    expect(vectorToSvg(result, { width: 200, height: 200 })).toMatch(/^<svg[^>]*><path d="M/)
  })

  it('simplifies a straight staircase to its ends', () => {
    const line: Point[] = [[0, 0], [1, 0], [2, 0], [3, 0], [3, 1], [2, 1], [1, 1], [0, 1]]
    expect(simplify(line, 0.5).length).toBe(4)
  })
})
