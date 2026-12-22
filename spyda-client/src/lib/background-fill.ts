import type { DesignObject, PercentBox } from '../core/design-document'
import { loadDrawable } from './image-4k'

/**
 * The background of a flyer with everything lifted off it.
 *
 * Magic Layers' own fill continues textures into small gaps, which smears when
 * most of the picture is a gap. Here every lifted area is covered generously
 * and filled with a smooth blend of the colours around it, so a gradient or
 * plain background comes back clean.
 */

/** Grows (or, inverted, shrinks) a mask by a square of radius `r`. */
function spread(mask: Uint8Array, w: number, h: number, r: number) {
  const pass = (from: Uint8Array, count: number, length: number, step: number, stride: number) => {
    const out = new Uint8Array(from.length)
    for (let line = 0; line < count; line++) {
      let last = -Infinity
      for (let i = 0; i < length; i++) { const at = line * stride + i * step; if (from[at]) last = i; if (i - last <= r) out[at] = 1 }
      last = Infinity
      for (let i = length - 1; i >= 0; i--) { const at = line * stride + i * step; if (from[at]) last = i; if (last - i <= r) out[at] = 1 }
    }
    return out
  }
  return pass(pass(mask, h, w, 1, w), w, h, w, 1)
}

/** Joins nearby pieces, covers anything they enclose, and leaves a margin for halos and shadows. */
export function coverMask(mask: Uint8Array, w: number, h: number, margin: number) {
  const gap = margin * 2
  const outside = spread(mask, w, h, gap).map(v => 1 - v)
  // Padding the inverse keeps the picture's own edges from being eaten.
  const joined = spread(outside, w, h, gap - margin).map(v => 1 - v)
  const open = new Uint8Array(w * h)
  const stack: number[] = []
  const visit = (i: number) => { if (!joined[i] && !open[i]) { open[i] = 1; stack.push(i) } }
  for (let x = 0; x < w; x++) { visit(x); visit((h - 1) * w + x) }
  for (let y = 0; y < h; y++) { visit(y * w); visit(y * w + w - 1) }
  while (stack.length) {
    const i = stack.pop()!, x = i % w
    if (x) visit(i - 1)
    if (x < w - 1) visit(i + 1)
    if (i >= w) visit(i - w)
    if (i < w * (h - 1)) visit(i + w)
  }
  return open.map(v => 1 - v)
}

/** Fills the masked pixels of an RGBA picture with a smooth blend of their surroundings, coarse to fine. */
export function smoothFill(pixels: Uint8ClampedArray, mask: Uint8Array, w: number, h: number) {
  type Level = { w: number; h: number; colour: Float32Array; hole: Uint8Array }
  const first: Level = { w, h, colour: new Float32Array(w * h * 3), hole: mask }
  for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) first.colour[i * 3 + c] = pixels[i * 4 + c]
  if (mask.every(Boolean)) return false
  const levels = [first]
  while (levels[levels.length - 1].hole.some(Boolean)) {
    const fine = levels[levels.length - 1]
    const cw = Math.ceil(fine.w / 2), ch = Math.ceil(fine.h / 2)
    const next: Level = { w: cw, h: ch, colour: new Float32Array(cw * ch * 3), hole: new Uint8Array(cw * ch).fill(1) }
    const seen = new Uint8Array(cw * ch)
    for (let i = 0; i < fine.hole.length; i++) {
      if (fine.hole[i]) continue
      const to = (Math.floor(i / fine.w) >> 1) * cw + ((i % fine.w) >> 1)
      seen[to]++
      next.hole[to] = 0
      for (let c = 0; c < 3; c++) next.colour[to * 3 + c] += fine.colour[i * 3 + c]
    }
    for (let i = 0; i < seen.length; i++) if (seen[i]) for (let c = 0; c < 3; c++) next.colour[i * 3 + c] /= seen[i]
    levels.push(next)
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const { w: fw, h: fh, colour, hole } = levels[l], coarse = levels[l + 1]
    const holes: number[] = []
    for (let i = 0; i < hole.length; i++) {
      if (!hole[i]) continue
      holes.push(i)
      const from = (Math.floor(i / fw) >> 1) * coarse.w + ((i % fw) >> 1)
      for (let c = 0; c < 3; c++) colour[i * 3 + c] = coarse.colour[from * 3 + c]
    }
    // Relaxing at every size removes the blocks left by the coarser one.
    for (let round = 0; round < 24; round++) for (const i of holes) {
      const x = i % fw, y = (i - x) / fw
      const left = x ? i - 1 : i, right = x < fw - 1 ? i + 1 : i, up = y ? i - fw : i, down = y < fh - 1 ? i + fw : i
      for (let c = 0; c < 3; c++) colour[i * 3 + c] = (colour[left * 3 + c] + colour[right * 3 + c] + colour[up * 3 + c] + colour[down * 3 + c]) / 4
    }
  }
  for (let i = 0; i < mask.length; i++) if (mask[i]) {
    for (let c = 0; c < 3; c++) pixels[i * 4 + c] = Math.round(first.colour[i * 3 + c])
    pixels[i * 4 + 3] = 255
  }
  return true
}

function surface(w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  return { canvas, context: canvas.getContext('2d', { willReadFrequently: true })! }
}

/** `layers`: what was lifted off, placed in the document; `frame`: where the picture sits in it. */
export async function backgroundOnly(source: HTMLImageElement | ImageBitmap, layers: DesignObject[], pictures: Map<string, Blob>, frame: PercentBox) {
  const fullW = source instanceof HTMLImageElement ? source.naturalWidth : source.width
  const fullH = source instanceof HTMLImageElement ? source.naturalHeight : source.height
  const scale = Math.min(1, 900 / Math.max(fullW, fullH))
  const w = Math.max(1, Math.round(fullW * scale)), h = Math.max(1, Math.round(fullH * scale))

  const lifted = surface(w, h)
  for (const layer of layers) {
    const bounds = layer.transform.bounds
    if (!bounds) continue
    const box = [(bounds.x - frame.x) / frame.width * w, (bounds.y - frame.y) / frame.height * h, bounds.width / frame.width * w, bounds.height / frame.height * h] as const
    const blob = layer.content.assetRef ? pictures.get(layer.content.assetRef.slice(6)) : undefined
    // Live text has no picture of its own, so its whole box is covered.
    if (!blob) { lifted.context.fillRect(...box); continue }
    const picture = await loadDrawable(blob)
    lifted.context.drawImage(picture, ...box)
    if ('close' in picture) picture.close()
  }
  const alpha = lifted.context.getImageData(0, 0, w, h).data
  const mask = new Uint8Array(w * h)
  for (let i = 0; i < mask.length; i++) mask[i] = alpha[i * 4 + 3] > 20 ? 1 : 0
  const cover = coverMask(mask, w, h, Math.max(3, Math.round(Math.max(w, h) * 0.014)))

  const small = surface(w, h)
  small.context.drawImage(source, 0, 0, w, h)
  const data = small.context.getImageData(0, 0, w, h)
  // Nothing of the background shows anywhere, so there is nothing to continue.
  if (!smoothFill(data.data, cover, w, h)) return null
  // Only the filled areas are laid over the full-size original; the rest keeps its detail.
  const soft = spread(cover, w, h, 1)
  for (let i = 0; i < cover.length; i++) data.data[i * 4 + 3] = cover[i] ? 255 : soft[i] ? 128 : 0
  small.context.putImageData(data, 0, 0)
  const out = surface(fullW, fullH)
  out.context.drawImage(source, 0, 0)
  out.context.imageSmoothingQuality = 'high'
  out.context.drawImage(small.canvas, 0, 0, fullW, fullH)
  return out.canvas
}
