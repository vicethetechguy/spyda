import type { ClipFit, ClipTransform } from './renderer'

export type Point = { x: number; y: number }
export type Sample = Point & { at: number }
export type Stabilisation = { path: Sample[]; strength: number; margin: number }
export type Tracking = { clipId: string; path: Sample[] }
export type Gray = { width: number; height: number; pixels: Uint8Array }
export type MotionRequest = { url: string; from: number; to: number; target?: Point }
export type MotionMessage = { progress: number } | { error: string } | { path: Sample[]; lost: boolean }

export function sampleAt(path: Sample[], at: number): Point {
  let lo = 0, hi = path.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (path[mid].at < at) lo = mid + 1
    else hi = mid
  }
  const b = path[lo], a = path[lo - 1]
  if (!a || at >= b.at) return b
  const k = (at - a.at) / (b.at - a.at)
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }
}

// Compare a textured patch against the next frame. Search nearby pixels first so larger
// displacements can be rejected early. Ignore patches with no useful contrast.
export function match(a: Gray, b: Gray, x: number, y: number, radius = 6, range = 12) {
  const { width: w, height: h } = a
  if (x < radius || y < radius || x >= w - radius || y >= h - radius) return null
  const offsets: number[] = []
  let sum = 0, squares = 0
  for (let j = -radius; j <= radius; j++) for (let i = -radius; i <= radius; i++) {
    const at = (y + j) * w + x + i
    offsets.push(at)
    sum += a.pixels[at]
    squares += a.pixels[at] ** 2
  }
  const n = offsets.length, contrast = Math.sqrt(Math.max(0, squares / n - (sum / n) ** 2))
  if (contrast < 6) return null
  let best = Infinity, dx = 0, dy = 0
  function search(cx: number, cy: number, reach: number, step: number) {
    for (let v = cy - reach; v <= cy + reach; v += step) {
      if (y + v < radius || y + v >= h - radius) continue
      for (let u = cx - reach; u <= cx + reach; u += step) {
        if (x + u < radius || x + u >= w - radius) continue
        const shift = v * w + u
        let cost = (Math.abs(u) + Math.abs(v)) * 0.045 * n
        for (let i = 0; i < n && cost < best; i++) {
          const at = offsets[i]
          cost += Math.abs(a.pixels[at] - b.pixels[at + shift])
        }
        if (cost < best) { best = cost; dx = u; dy = v }
      }
    }
  }
  search(0, 0, 2, 1)
  if (best > n * 0.2) search(0, 0, range, 1)
  if (best / n > Math.min(35, contrast * 0.72)) return null
  return { x: dx, y: dy }
}

export function cameraStep(a: Gray, b: Gray): Point | null {
  const vectors: Point[] = []
  for (let row = 1; row <= 4; row++) for (let col = 1; col <= 6; col++) {
    const d = match(a, b, Math.round(a.width * col / 7), Math.round(a.height * row / 5))
    if (d) vectors.push(d)
  }
  if (vectors.length < 4) return null
  const median = (axis: keyof Point) => vectors.map(p => p[axis]).sort((x,y) => x-y)[vectors.length >> 1]
  const x = median('x'), y = median('y')
  const agree = vectors.filter(p => Math.abs(p.x - x) <= 1 && Math.abs(p.y - y) <= 1)
  if (agree.length < Math.max(4, vectors.length * 0.5)) return null
  return { x: x / a.width, y: y / a.height }
}

// Centre a triangular window on each sample. Linear pans survive unchanged.
// Shorten the window at shot boundaries so unrelated frames never mix.
export function corrections(positions: Sample[]): Sample[] {
  const round = (v: number) => Math.round(Math.max(-0.065, Math.min(0.065, v)) * 10000) / 10000
  return positions.map((p, i) => {
    const r = Math.min(6, i, positions.length - 1 - i)
    let x = 0, y = 0, total = 0
    for (let j = -r; j <= r; j++) {
      const w = r + 1 - Math.abs(j)
      x += (positions[i+j].x - p.x) * w
      y += (positions[i+j].y - p.y) * w
      total += w
    }
    return { at: p.at, x: round(x / total), y: round(y / total) }
  })
}

// Project source coordinates through the same fit, flip, scale and rotation as the WebGL shader.
export function projectPoint(point: Point, transform: ClipTransform, fit: ClipFit, sourceAspect: number, aspect: number) {
  const ratio = sourceAspect / aspect
  const byHeight = fit === 'cover' ? ratio > 1 : ratio <= 1
  const x = (point.x - 0.5) * (byHeight ? ratio : 1) * (transform.flipX ? -1 : 1)
  const y = (point.y - 0.5) * (byHeight ? 1 : 1 / ratio) * (transform.flipY ? -1 : 1)
  const angle = transform.rotate * Math.PI / 180
  return {
    x: 0.5 + transform.x + transform.scale * (x * Math.cos(angle) - y * Math.sin(angle) / aspect),
    y: 0.5 + transform.y + transform.scale * (x * Math.sin(angle) * aspect + y * Math.cos(angle)),
  }
}

export function stabilise(move: ClipTransform, data: Stabilisation, time: number, fit: ClipFit, sourceAspect: number, aspect: number) {
  const d = sampleAt(data.path, time)
  const scale = move.scale / (1 - 2 * data.margin * data.strength)
  const origin = projectPoint({ x: 0.5 + d.x * data.strength, y: 0.5 + d.y * data.strength }, { ...move, scale }, fit, sourceAspect, aspect)
  return { ...move, scale, x: origin.x - 0.5, y: origin.y - 0.5 }
}
