/**
 * Vectorize: traces a picture into flat colour shapes that stay sharp at any
 * size and can each be recoloured, moved or reshaped.
 *
 *   1. Colours: k-means picks the picture's main colours (2 to 16); every
 *      pixel takes the nearest one, then a 3x3 majority pass removes speckle.
 *   2. Regions: each connected patch of one colour becomes a shape.
 *   3. Outlines: the boundary between a patch and everything else is traced
 *      as directed pixel edges, so outsides run clockwise and holes the other
 *      way: joined into one path, the holes stay open under the nonzero fill
 *      rule the canvas uses.
 *   4. Simplify: Ramer-Douglas-Peucker turns the pixel staircase into clean
 *      lines (Smooth then rounds the corners), within the 400 points a path
 *      layer holds.
 *
 * Pure functions on RGBA pixels, so it runs in a worker and in tests.
 */

export type Point = [number, number]

export type VectorizeOptions = {
  /** How many colours to keep (2..16). */
  colors: number
  /** 0 (bold, few points) .. 1 (fine, every small part). */
  detail: number
  /** Round the corners into curves. */
  smooth: boolean
  /** Leave out the colour that fills the picture's edges (a plain background). */
  dropBackground: boolean
}

export type VectorShape = {
  color: string
  /** The shape's box, as fractions of the picture. */
  box: { x: number; y: number; width: number; height: number }
  /** Outline and holes as one path, as fractions of `box`. */
  points: Point[]
  /** Pixels covered, for ordering (largest at the back). */
  area: number
}

export type VectorizeResult = { shapes: VectorShape[]; palette: string[]; width: number; height: number }

export const MAX_PATH_POINTS = 400
export const MAX_SHAPES = 160

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map(value => Math.round(Math.max(0, Math.min(255, value))).toString(16).padStart(2, '0')).join('')}`

/** k-means on the opaque pixels (sampled), seeded so the same picture always traces the same way. */
export function quantize(data: Uint8ClampedArray, width: number, height: number, k: number): { labels: Int16Array; palette: [number, number, number][] } {
  const count = width * height
  const step = Math.max(1, Math.floor(count / 24000))
  const samples: [number, number, number][] = []
  for (let i = 0; i < count; i += step) if (data[i * 4 + 3] >= 128) samples.push([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]])
  const labels = new Int16Array(count).fill(-1)
  if (!samples.length) return { labels, palette: [] }

  // k-means++ style start: each next centre is the sample farthest from the chosen ones.
  const centres: [number, number, number][] = [samples[0]]
  const nearest = new Float64Array(samples.length).fill(Infinity)
  while (centres.length < Math.min(k, samples.length)) {
    const last = centres[centres.length - 1]
    let far = 0, farIndex = 0
    for (let s = 0; s < samples.length; s += 1) {
      const [r, g, b] = samples[s]
      const d = (r - last[0]) ** 2 + (g - last[1]) ** 2 + (b - last[2]) ** 2
      if (d < nearest[s]) nearest[s] = d
      if (nearest[s] > far) { far = nearest[s]; farIndex = s }
    }
    if (far === 0) break
    centres.push([...samples[farIndex]])
  }
  for (let round = 0; round < 10; round += 1) {
    const sums = centres.map(() => [0, 0, 0, 0])
    for (const [r, g, b] of samples) {
      let best = 0, bestD = Infinity
      for (let c = 0; c < centres.length; c += 1) {
        const d = (r - centres[c][0]) ** 2 + (g - centres[c][1]) ** 2 + (b - centres[c][2]) ** 2
        if (d < bestD) { bestD = d; best = c }
      }
      sums[best][0] += r; sums[best][1] += g; sums[best][2] += b; sums[best][3] += 1
    }
    centres.forEach((centre, c) => { if (sums[c][3]) { centre[0] = sums[c][0] / sums[c][3]; centre[1] = sums[c][1] / sums[c][3]; centre[2] = sums[c][2] / sums[c][3] } })
  }
  for (let i = 0; i < count; i += 1) {
    const p = i * 4
    if (data[p + 3] < 128) continue
    let best = 0, bestD = Infinity
    for (let c = 0; c < centres.length; c += 1) {
      const d = (data[p] - centres[c][0]) ** 2 + (data[p + 1] - centres[c][1]) ** 2 + (data[p + 2] - centres[c][2]) ** 2
      if (d < bestD) { bestD = d; best = c }
    }
    labels[i] = best
  }
  return { labels, palette: centres }
}

/** One pass of 3x3 majority voting: lone specks take their neighbours' colour. */
export function despeckle(labels: Int16Array, width: number, height: number): Int16Array {
  const out = new Int16Array(labels)
  const votes = new Map<number, number>()
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      votes.clear()
      for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
        const label = labels[(y + dy) * width + x + dx]
        votes.set(label, (votes.get(label) ?? 0) + 1)
      }
      // Only a speck (at most one same-coloured neighbour) changes; corners of real shapes stay sharp.
      const own = votes.get(labels[y * width + x]) ?? 0
      if (own > 2) continue
      let best = labels[y * width + x], bestVotes = own
      for (const [label, n] of votes) if (n > bestVotes) { best = label; bestVotes = n }
      if (bestVotes >= 5) out[y * width + x] = best
    }
  }
  return out
}

/** Connected patches (4-neighbour) of each label: region id per pixel, and each region's label and size. */
export function regions(labels: Int16Array, width: number, height: number) {
  const ids = new Int32Array(labels.length).fill(-1)
  const info: { label: number; area: number }[] = []
  const stack: number[] = []
  for (let start = 0; start < labels.length; start += 1) {
    if (ids[start] !== -1 || labels[start] < 0) continue
    const id = info.length
    const label = labels[start]
    let area = 0
    ids[start] = id
    stack.push(start)
    while (stack.length) {
      const i = stack.pop()!
      area += 1
      const x = i % width, y = (i - x) / width
      if (x > 0 && ids[i - 1] === -1 && labels[i - 1] === label) { ids[i - 1] = id; stack.push(i - 1) }
      if (x < width - 1 && ids[i + 1] === -1 && labels[i + 1] === label) { ids[i + 1] = id; stack.push(i + 1) }
      if (y > 0 && ids[i - width] === -1 && labels[i - width] === label) { ids[i - width] = id; stack.push(i - width) }
      if (y < height - 1 && ids[i + width] === -1 && labels[i + width] === label) { ids[i + width] = id; stack.push(i + width) }
    }
    info.push({ label, area })
  }
  return { ids, info }
}

/**
 * The closed outlines of one region, in pixel-corner coordinates. Edges run
 * with the region on their right, so outsides come out clockwise (on screen)
 * and holes anticlockwise.
 */
export function traceRegion(ids: Int32Array, width: number, height: number, id: number, box: { x0: number; y0: number; x1: number; y1: number }): Point[][] {
  const W = width + 1
  const next = new Map<number, number[]>()
  const add = (ax: number, ay: number, bx: number, by: number) => {
    const key = ay * W + ax
    const list = next.get(key)
    if (list) list.push(by * W + bx)
    else next.set(key, [by * W + bx])
  }
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && ids[y * width + x] === id
  for (let y = box.y0; y <= box.y1; y += 1) {
    for (let x = box.x0; x <= box.x1; x += 1) {
      if (!inside(x, y)) continue
      if (!inside(x, y - 1)) add(x, y, x + 1, y) // top: left to right
      if (!inside(x + 1, y)) add(x + 1, y, x + 1, y + 1) // right: downwards
      if (!inside(x, y + 1)) add(x + 1, y + 1, x, y + 1) // bottom: right to left
      if (!inside(x - 1, y)) add(x, y + 1, x, y) // left: upwards
    }
  }
  const loops: Point[][] = []
  for (const [startKey, list] of next) {
    while (list.length) {
      const loop: Point[] = []
      let from = startKey
      let to = list.pop()!
      let guard = 0
      while (guard++ < 4_000_000) {
        loop.push([from % W, Math.floor(from / W)])
        from = to
        if (from === startKey) break
        const options = next.get(from)
        if (!options?.length) break
        // At a pinch point (two edges leave one corner) take the right-hand turn, keeping loops simple.
        let pick = options.length - 1
        if (options.length > 1) {
          const [px, py] = loop[loop.length - 1]
          const dx = (from % W) - px, dy = Math.floor(from / W) - py
          pick = options.findIndex(candidate => {
            const cx = (candidate % W) - (from % W), cy = Math.floor(candidate / W) - Math.floor(from / W)
            return dx * cy - dy * cx > 0
          })
          if (pick < 0) pick = options.length - 1
        }
        to = options.splice(pick, 1)[0]
      }
      if (loop.length >= 3) loops.push(loop)
    }
  }
  return loops
}

/** Ramer-Douglas-Peucker on a closed loop. */
export function simplify(loop: Point[], tolerance: number): Point[] {
  if (loop.length < 4) return loop
  // Split the loop at its two farthest-apart points so both halves simplify as open lines.
  let far = 0, farIndex = 0
  for (let i = 1; i < loop.length; i += 1) {
    const d = (loop[i][0] - loop[0][0]) ** 2 + (loop[i][1] - loop[0][1]) ** 2
    if (d > far) { far = d; farIndex = i }
  }
  const line = (points: Point[]): Point[] => {
    const keep = new Uint8Array(points.length)
    keep[0] = keep[points.length - 1] = 1
    const stack: [number, number][] = [[0, points.length - 1]]
    while (stack.length) {
      const [a, b] = stack.pop()!
      const [ax, ay] = points[a], [bx, by] = points[b]
      const length = Math.hypot(bx - ax, by - ay) || 1
      let worst = 0, worstIndex = -1
      for (let i = a + 1; i < b; i += 1) {
        const d = Math.abs((bx - ax) * (ay - points[i][1]) - (ax - points[i][0]) * (by - ay)) / length
        if (d > worst) { worst = d; worstIndex = i }
      }
      if (worst > tolerance && worstIndex > 0) { keep[worstIndex] = 1; stack.push([a, worstIndex], [worstIndex, b]) }
    }
    return points.filter((_, i) => keep[i])
  }
  const first = line(loop.slice(0, farIndex + 1))
  const second = line([...loop.slice(farIndex), loop[0]])
  return [...first, ...second.slice(1, -1)]
}

/** Chaikin corner cutting: one pass rounds a polygon's corners into curves. */
export function smoothLoop(loop: Point[]): Point[] {
  if (loop.length < 3) return loop
  const out: Point[] = []
  for (let i = 0; i < loop.length; i += 1) {
    const [ax, ay] = loop[i], [bx, by] = loop[(i + 1) % loop.length]
    out.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75])
  }
  return out
}

/** Joins an outline and its holes into one path: each hole is reached by a bridge that is walked both ways, so it adds no area. */
export function joinLoops(outer: Point[], holes: Point[][]): Point[] {
  const path: Point[] = [...outer]
  for (const hole of holes) path.push(outer[0], ...hole, hole[0])
  return path
}

/**
 * Patches smaller than `minArea` (speckle along colour bands, JPEG noise)
 * take the colour of the neighbour they touch most, so they join it instead
 * of becoming hundreds of tiny shapes that crowd out real details.
 */
export function mergeSmall(labels: Int16Array, width: number, height: number, minArea: number): Int16Array {
  let current = labels
  for (let pass = 0; pass < 3; pass += 1) {
    const { ids, info } = regions(current, width, height)
    const small = info.map(region => region.area < minArea)
    if (!small.some(Boolean)) break
    const votes = new Map<number, Map<number, number>>()
    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i]
      if (id < 0 || !small[id]) continue
      const x = i % width
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j < 0 || j >= ids.length || ids[j] === id || current[j] < 0) continue
        let tally = votes.get(id)
        if (!tally) votes.set(id, (tally = new Map()))
        tally.set(current[j], (tally.get(current[j]) ?? 0) + 1)
      }
    }
    const next = new Int16Array(current)
    const target = new Map<number, number>()
    for (const [id, tally] of votes) {
      let best = -1, bestCount = 0
      for (const [label, n] of tally) if (n > bestCount) { best = label; bestCount = n }
      if (best >= 0) target.set(id, best)
    }
    for (let i = 0; i < ids.length; i += 1) {
      const to = ids[i] >= 0 ? target.get(ids[i]) : undefined
      if (to !== undefined) next[i] = to
    }
    current = next
  }
  return current
}

const signedArea = (loop: Point[]) => {
  let sum = 0
  for (let i = 0; i < loop.length; i += 1) {
    const [ax, ay] = loop[i], [bx, by] = loop[(i + 1) % loop.length]
    sum += ax * by - bx * ay
  }
  return sum / 2
}

/** Traces RGBA pixels into vector shapes. */
export function vectorizePixels(data: Uint8ClampedArray, width: number, height: number, options: VectorizeOptions): VectorizeResult {
  const k = Math.max(2, Math.min(16, Math.round(options.colors)))
  const { labels: raw, palette } = quantize(data, width, height, k)
  const labels = despeckle(raw, width, height)

  // The background: the colour that fills most of the picture's border.
  let background = -1
  if (options.dropBackground) {
    const tally = new Map<number, number>()
    const note = (i: number) => { if (labels[i] >= 0) tally.set(labels[i], (tally.get(labels[i]) ?? 0) + 1) }
    for (let x = 0; x < width; x += 1) { note(x); note((height - 1) * width + x) }
    for (let y = 0; y < height; y += 1) { note(y * width); note(y * width + width - 1) }
    let best = 0
    for (const [label, n] of tally) if (n > best) { best = n; background = label }
    if (best < (width + height) * 0.6) background = -1
  }

  // Smallest piece kept: tiny at high detail, so small type and fine lines survive.
  const minArea = Math.max(4, Math.round(width * height * 0.00015 * (1 - options.detail) ** 1.5))
  const { ids, info } = regions(mergeSmall(labels, width, height, minArea), width, height)
  const boxes = info.map(() => ({ x0: Infinity, y0: Infinity, x1: -1, y1: -1 }))
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i]
    if (id < 0) continue
    const x = i % width, y = (i - x) / width
    const box = boxes[id]
    if (x < box.x0) box.x0 = x
    if (y < box.y0) box.y0 = y
    if (x > box.x1) box.x1 = x
    if (y > box.y1) box.y1 = y
  }
  const order = info
    .map((region, id) => ({ ...region, id }))
    .filter(region => region.area >= minArea && region.label !== background)
    .sort((a, b) => b.area - a.area)
    .slice(0, MAX_SHAPES)

  const baseTolerance = 0.6 + (1 - options.detail) * 1.6
  const shapes: VectorShape[] = []

  /** Fits one patch (a mask on its own small grid) into paths of at most 400 points, splitting it in half when it can't. */
  const fitPatch = (mask: Int32Array, mw: number, mh: number, ox: number, oy: number, color: string, area: number, depth: number) => {
    let x0 = mw, y0 = mh, x1 = -1, y1 = -1
    for (let i = 0; i < mask.length; i += 1) {
      if (mask[i] !== 0) continue
      const x = i % mw, y = (i - x) / mw
      if (x < x0) x0 = x
      if (y < y0) y0 = y
      if (x > x1) x1 = x
      if (y > y1) y1 = y
    }
    if (x1 < 0) return
    const loops = traceRegion(mask, mw, mh, 0, { x0, y0, x1, y1 })
    if (!loops.length) return
    // The outline is the loop that runs clockwise with the largest area; the rest are holes.
    const measured = loops.map(loop => ({ loop, area: signedArea(loop) })).sort((a, b) => Math.abs(b.area) - Math.abs(a.area))
    const outerEntry = measured.find(entry => entry.area > 0) ?? measured[0]
    const holeLoops = measured.filter(entry => entry !== outerEntry && entry.area < 0 && Math.abs(entry.area) >= minArea).map(entry => entry.loop)
    // Several separate outlines (a split cut a patch in two): each half is fitted on its own.
    const others = measured.filter(entry => entry !== outerEntry && entry.area > 0)

    let tolerance = baseTolerance
    let path: Point[] = []
    // Up to a few pixels of simplification; past that, splitting keeps more of the shape.
    for (let attempt = 0; attempt < (depth >= 6 ? 12 : 4); attempt += 1) {
      const fit = (loop: Point[]) => {
        const simple = simplify(loop, tolerance)
        return options.smooth && simple.length * 2 <= MAX_PATH_POINTS / 2 ? smoothLoop(simple) : simple
      }
      const outer = fit(outerEntry.loop)
      let holes = holeLoops.map(fit).filter(hole => hole.length >= 3)
      path = joinLoops(outer, holes)
      while (path.length > MAX_PATH_POINTS && holes.length) { holes = holes.slice(0, -1); path = joinLoops(outer, holes) }
      if (path.length <= MAX_PATH_POINTS) break
      tolerance *= 1.6
    }
    if ((path.length > MAX_PATH_POINTS || others.length) && depth < 8) {
      // Cut the patch in two across its longer side and fit each half.
      const vertical = x1 - x0 >= y1 - y0
      const cut = vertical ? Math.floor((x0 + x1 + 1) / 2) : Math.floor((y0 + y1 + 1) / 2)
      for (const side of [0, 1]) {
        const half = new Int32Array(mask)
        for (let i = 0; i < half.length; i += 1) {
          if (half[i] !== 0) continue
          const x = i % mw, y = (i - x) / mw
          const coord = vertical ? x : y
          if (side === 0 ? coord >= cut : coord < cut) half[i] = -1
        }
        fitPatch(half, mw, mh, ox, oy, color, area / 2, depth + 1)
      }
      return
    }
    if (path.length < 3 || path.length > MAX_PATH_POINTS) return
    const bw = x1 + 1 - x0, bh = y1 + 1 - y0
    shapes.push({
      color,
      box: { x: (ox + x0) / width, y: (oy + y0) / height, width: bw / width, height: bh / height },
      points: path.map(([x, y]) => [+((x - x0) / bw).toFixed(4), +((y - y0) / bh).toFixed(4)]),
      area,
    })
  }

  for (const region of order) {
    const box = boxes[region.id]
    const mw = box.x1 + 1 - box.x0, mh = box.y1 + 1 - box.y0
    const mask = new Int32Array(mw * mh).fill(-1)
    for (let y = 0; y < mh; y += 1) for (let x = 0; x < mw; x += 1) if (ids[(box.y0 + y) * width + box.x0 + x] === region.id) mask[y * mw + x] = 0
    const [r, g, b] = palette[region.label]
    fitPatch(mask, mw, mh, box.x0, box.y0, hex(r, g, b), region.area, 0)
    if (shapes.length >= MAX_SHAPES * 2) break
  }
  return { shapes, palette: palette.map(([r, g, b]) => hex(r, g, b)), width, height }
}

/** The traced shapes as an SVG file, to use anywhere else. */
export function vectorToSvg(result: VectorizeResult, size: { width: number; height: number }): string {
  const { width, height } = size
  const paths = result.shapes.map(shape => {
    const d = shape.points.map(([x, y], i) => `${i ? 'L' : 'M'}${((shape.box.x + x * shape.box.width) * width).toFixed(1)} ${((shape.box.y + y * shape.box.height) * height).toFixed(1)}`).join('')
    return `<path d="${d}Z" fill="${shape.color}" stroke="${shape.color}" stroke-width="${(Math.max(width, height) / 900).toFixed(2)}" stroke-linejoin="round"/>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${paths.join('')}</svg>`
}
