import { components, groupSubjects } from './subject-components'

type Box = { x: number; y: number; w: number; h: number }
type Pixels = Pick<ImageData, 'width' | 'height' | 'data'>

export function outlineFit(box: Box, target: Box, score: number) {
  const overlap = Math.max(0, Math.min(box.x + box.w, target.x + target.w) - Math.max(box.x, target.x))
    * Math.max(0, Math.min(box.y + box.h, target.y + target.h) - Math.max(box.y, target.y))
  return score * 0.55 + 0.45 * overlap / (box.w * box.h + target.w * target.h - overlap)
}

/**
 * Seed each solid island, then propagate ownership through the soft fringe.
 * A component crossing two detections gets seeds from both exclusive interiors.
 * Crossing a colour boundary costs more than travelling along a smooth surface.
 */
export function separateMatte(image: Pixels, alpha: Uint8ClampedArray, boxes: Box[]) {
  const { width: w, height: h, data } = image
  const core = new Uint8Array(alpha.length)
  for (let i = 0; i < alpha.length; i++) core[i] = Number(alpha[i] >= 128)
  const { labels, stats } = components(core, w, h)
  const groups = groupSubjects(stats, boxes, alpha.length)
  const owner = new Int32Array(alpha.length)
  const defaults = new Int32Array(stats.length + 1)
  for (const [index, group] of groups.entries()) {
    for (const id of group.ids) defaults[id] = boxes.length ? group.owner + 1 : index + 1
  }

  if (boxes.length > 1) {
    const seeds = new Map<number, number>()
    const stride = boxes.length + 1
    for (const [index, box] of boxes.entries()) {
      for (let y = Math.max(0, Math.floor(box.y)); y < Math.min(h, box.y + box.h); y++) {
        for (let x = Math.max(0, Math.floor(box.x)); x < Math.min(w, box.x + box.w); x++) {
          const i = y * w + x
          if (!defaults[labels[i]]) continue
          owner[i] = owner[i] ? -1 : index + 1
        }
      }
    }
    for (let i = 0; i < owner.length; i++) {
      if (owner[i] <= 0) continue
      const key = labels[i] * stride + owner[i]
      seeds.set(key, (seeds.get(key) ?? 0) + 1)
    }
    // A tiny intersection is not evidence of another object.
    const counts = new Int32Array(defaults.length)
    for (const [key, area] of seeds) {
      const id = Math.floor(key / stride)
      const box = boxes[key % stride - 1]
      if (area >= Math.max(8, Math.min(stats[id - 1].area, box.w * box.h) * 0.06)) counts[id]++
      else seeds.delete(key)
    }
    for (let i = 0; i < owner.length; i++) {
      const id = labels[i]
      if (counts[id] < 2) owner[i] = defaults[id]
      else if (owner[i] <= 0 || !seeds.has(id * stride + owner[i])) owner[i] = 0
    }
  } else {
    for (let i = 0; i < owner.length; i++) owner[i] = defaults[labels[i]]
  }

  const cost = new Float32Array(owner.length)
  for (let i = 0; i < owner.length; i++) if (!owner[i]) cost[i] = Infinity
  function relax(i: number, j: number) {
    if (!owner[j] || cost[j] >= cost[i]) return
    const a = i * 4, b = j * 4
    const contrast = Math.max(Math.abs(data[a] - data[b]), Math.abs(data[a+1] - data[b+1]), Math.abs(data[a+2] - data[b+2]))
    const next = cost[j] + 1 + (contrast / 10) ** 2
    if (next < cost[i]) { cost[i] = next; owner[i] = owner[j] }
  }
  // Bounded raster sweeps avoid a per-pixel priority queue on large flyers.
  for (let pass = 0; pass < 4; pass++) {
    const d = pass % 2 ? -1 : 1
    for (let i = d > 0 ? 0 : owner.length - 1; i >= 0 && i < owner.length; i += d) {
      if (!cost[i] || alpha[i] <= 12) continue
      if (i % w !== (d > 0 ? 0 : w - 1)) relax(i, i - d)
      if (i - d * w >= 0 && i - d * w < owner.length) relax(i, i - d * w)
    }
  }
  return { owner, count: boxes.length || groups.length }
}

/** Refine only the narrow transition band. If local colours cannot explain
 * the edge (hair on a textured photo), trust the model's soft alpha. */
export function refineBoundary(image: Pixels, alpha: Uint8ClampedArray) {
  const { width: w, height: h, data } = image
  const result = alpha.slice()
  for (let i = 0; i < alpha.length; i++) {
    const x = i % w, y = (i - x) / w
    const v = alpha[i]
    if ((v === 0 || v === 255) && (!x || v === alpha[i - 1]) && (x === w - 1 || v === alpha[i + 1])
        && (!y || v === alpha[i - w]) && (y === h - 1 || v === alpha[i + w])) continue
    let fg = -1, bg = -1, fd = 100, bd = 100
    for (let dy = Math.max(-4, -y); dy <= Math.min(4, h - y - 1); dy++) {
      for (let dx = Math.max(-4, -x); dx <= Math.min(4, w - x - 1); dx++) {
        const j = i + dy * w + dx, dist = dx * dx + dy * dy
        if (dist < 4) continue
        if (alpha[j] >= 245 && dist < fd) { fg = j * 4; fd = dist }
        if (alpha[j] <= 10 && dist < bd) { bg = j * 4; bd = dist }
      }
    }
    if (fg < 0 || bg < 0) continue
    let length = 0, dot = 0, norm = 0
    for (let c = 0; c < 3; c++) {
      const axis = data[fg+c] - data[bg+c], sample = data[i*4+c] - data[bg+c]
      length += axis * axis
      dot += axis * sample
      norm += sample * sample
    }
    if (length < 50 ** 2 || norm - dot * dot / length > 22 ** 2) continue
    const estimate = Math.max(0, Math.min(1, dot / length))
    result[i] = Math.round(255 * estimate)
  }
  return result
}
