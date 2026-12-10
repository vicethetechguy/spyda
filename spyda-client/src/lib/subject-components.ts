/** Labels 8-connected components; returns per-component pixel lists' stats. */
export function components(mask: Uint8Array, width: number, height: number) {
  const labels = new Int32Array(mask.length)
  const stats: { area: number; x0: number; y0: number; x1: number; y1: number; sumX: number; sumY: number }[] = []
  const stack: number[] = []
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || labels[start]) continue
    const id = stats.length + 1
    const stat = { area: 0, x0: width, y0: height, x1: 0, y1: 0, sumX: 0, sumY: 0 }
    labels[start] = id
    stack.push(start)
    while (stack.length) {
      const at = stack.pop()!
      const x = at % width
      const y = (at - x) / width
      stat.area += 1; stat.sumX += x; stat.sumY += y
      if (x < stat.x0) stat.x0 = x
      if (x > stat.x1) stat.x1 = x
      if (y < stat.y0) stat.y0 = y
      if (y > stat.y1) stat.y1 = y
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy
        if (ny < 0 || ny >= height) continue
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx
          if (nx < 0 || nx >= width) continue
          const next = ny * width + nx
          if (mask[next] && !labels[next]) { labels[next] = id; stack.push(next) }
        }
      }
    }
    stats.push(stat)
  }
  return { labels, stats }
}


type Box = { x: number; y: number; w: number; h: number }
type Piece = ReturnType<typeof components>['stats'][number]

/** Keep detached parts of a detected object together. Without detection boxes,
 * each sizeable island gets an independent layer. Labels start at one. */
export function groupSubjects(stats: Piece[], regions: Box[], frameArea: number) {
  const groups = new Map<number, { ids: Set<number>; bounds: Box; owner: number }>()
  for (const [index, s] of stats.entries()) {
    if (s.area < (regions.length ? 4 : Math.max(16, frameArea * 0.003))) continue
    const w = s.x1 - s.x0 + 1, h = s.y1 - s.y0 + 1
    let owner = -1, best = 0
    for (const [n, r] of regions.entries()) {
      const overlap = Math.max(0, Math.min(s.x1 + 1, r.x + r.w) - Math.max(s.x0, r.x))
        * Math.max(0, Math.min(s.y1 + 1, r.y + r.h) - Math.max(s.y0, r.y))
      const score = overlap / (w * h + r.w * r.h - overlap)
      if (score > best) { best = score; owner = n }
    }
    if (regions.length && owner < 0) continue
    const key = regions.length ? owner : index
    const g = groups.get(key)
    if (!g) groups.set(key, { ids: new Set([index + 1]), bounds: { x: s.x0, y: s.y0, w, h }, owner })
    else {
      g.ids.add(index + 1)
      const b = g.bounds, x = Math.min(b.x, s.x0), y = Math.min(b.y, s.y0)
      g.bounds = { x, y, w: Math.max(b.x + b.w, s.x1 + 1) - x, h: Math.max(b.y + b.h, s.y1 + 1) - y }
    }
  }
  return [...groups.values()]
}
