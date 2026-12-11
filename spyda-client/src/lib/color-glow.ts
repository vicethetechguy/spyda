import type { DesignDocument, DesignObject } from '../core/design-document'
import { makeLayer } from './editor-objects'

/**
 * Colour glows: soft clouds of colour that spill across the canvas, over the
 * background, shapes and the people in a photo, like the blurred gradient
 * light on event flyers. A glow is an ordinary layer (move it, resize it, put
 * it behind or in front of anything); `fx.aura` tells the canvas to paint it
 * as blended colour blobs instead of a solid shape.
 */
export type Aura = { colors: string[]; softness: number }

export const GLOW_PRESETS: ReadonlyArray<{ id: string; name: string; colors: string[] }> = [
  { id: 'sunset', name: 'Sunset', colors: ['#ff3d00', '#ff8a00', '#ff2fb2'] },
  { id: 'violet-haze', name: 'Violet haze', colors: ['#6d28d9', '#ec4899', '#fb923c'] },
  { id: 'peach', name: 'Peach', colors: ['#ff6b5b', '#ffb36b', '#ff5fa2'] },
  { id: 'festival', name: 'Festival', colors: ['#d946ef', '#f97316', '#facc15'] },
  { id: 'aurora', name: 'Aurora', colors: ['#22d3ee', '#a78bfa', '#f472b6'] },
  { id: 'ocean', name: 'Ocean', colors: ['#0ea5e9', '#6366f1', '#14b8a6'] },
  { id: 'lime', name: 'Lime pop', colors: ['#a3e635', '#22c55e', '#facc15'] },
  { id: 'ember', name: 'Ember', colors: ['#ef4444', '#f97316'] },
  { id: 'gold', name: 'Golden hour', colors: ['#f59e0b', '#fde047', '#fb7185'] },
  { id: 'magenta', name: 'Magenta', colors: ['#ff2fb2'] },
  { id: 'orange', name: 'Orange', colors: ['#ff6a00'] },
  { id: 'blue', name: 'Electric blue', colors: ['#2563eb', '#38bdf8'] },
]

/** `#rgb`, `#rrggbb` or `rgb()/rgba()` with a new alpha. Anything else passes through. */
export function withAlpha(color: string, alpha: number) {
  const a = Math.max(0, Math.min(1, alpha))
  const hex = color.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i)
  if (hex) {
    let h = hex[1]
    if (h.length === 3) h = h.split('').map(c => c + c).join('')
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16)
    return `rgba(${r}, ${g}, ${b}, ${a})`
  }
  const rgb = color.match(/^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/i)
  if (rgb) return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${a})`
  return color
}

/**
 * Where each colour's cloud sits inside the box, as fractions, and how big it
 * is: one colour fills the middle; more colours share the box like a mesh.
 */
export function blobLayout(count: number): Array<{ x: number; y: number; r: number }> {
  if (count <= 1) return [{ x: 0.5, y: 0.5, r: 0.5 }]
  if (count === 2) return [{ x: 0.36, y: 0.38, r: 0.42 }, { x: 0.64, y: 0.64, r: 0.42 }]
  if (count === 3) return [{ x: 0.34, y: 0.34, r: 0.38 }, { x: 0.68, y: 0.42, r: 0.36 }, { x: 0.46, y: 0.7, r: 0.38 }]
  return [{ x: 0.32, y: 0.32, r: 0.34 }, { x: 0.68, y: 0.32, r: 0.34 }, { x: 0.32, y: 0.68, r: 0.34 }, { x: 0.68, y: 0.68, r: 0.34 }]
}

/** Paints a glow into a box of `width` by `height` pixels at the context's origin. */
export function paintAura(ctx: CanvasRenderingContext2D, width: number, height: number, aura: Aura) {
  const colors = aura.colors.length ? aura.colors.slice(0, 4) : ['#ff2fb2']
  const softness = Math.max(0, Math.min(1, aura.softness))
  // Softer means the solid core shrinks and the colour fades out over more of the radius.
  const core = 0.42 * (1 - softness)
  const middle = core + (1 - core) * 0.45
  ctx.save()
  ctx.scale(width, height)
  blobLayout(colors.length).forEach((blob, i) => {
    const color = colors[i]
    const gradient = ctx.createRadialGradient(blob.x, blob.y, 0, blob.x, blob.y, blob.r)
    gradient.addColorStop(0, withAlpha(color, 1))
    gradient.addColorStop(core, withAlpha(color, 0.95))
    gradient.addColorStop(middle, withAlpha(color, 0.5))
    gradient.addColorStop(1, withAlpha(color, 0))
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 1, 1)
  })
  ctx.restore()
}

/** A new glow layer, centred, about three quarters of the canvas wide. */
export function glowLayer(document: DesignDocument, colors: string[], name = 'Colour glow', options: { bounds?: DesignObject['transform']['bounds']; zIndex?: number } = {}): DesignObject {
  const layer = makeLayer(document, 'circle', {
    name,
    bounds: options.bounds ?? { x: 12, y: 15, width: 76, height: 70 },
    zIndex: options.zIndex,
  })
  layer.style.fill = null
  layer.style.stroke = null
  layer.style.fx = { ...(layer.style.fx ?? {}), aura: { colors: colors.slice(0, 4), softness: 0.75 } }
  layer.content.description = `Colour glow: ${colors.join(', ')}`
  return layer
}

/**
 * A glow that wraps a layer, just behind it and spilling past its edges, like
 * the colour around the person on a flyer. Everything above it moves up one
 * so the glow sits directly under the layer.
 */
export function glowBehind(document: DesignDocument, target: DesignObject, colors: string[]) {
  const box = target.transform.bounds ?? { x: 0, y: 0, width: 100, height: 100 }
  const grow = 0.45
  const bounds = {
    x: box.x - (box.width * grow) / 2,
    y: box.y - (box.height * grow) / 2,
    width: box.width * (1 + grow),
    height: box.height * (1 + grow),
  }
  const layer = glowLayer(document, colors, `${target.name} glow`, { bounds, zIndex: target.zIndex })
  // Make room: the target and everything above it move up by one.
  const shifted = document.objects
    .filter(object => !object.status.removed && object.zIndex >= target.zIndex)
    .map(object => ({ objectId: object.id, zIndex: object.zIndex + 1 }))
  return { layer, shifted }
}
