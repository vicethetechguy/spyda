import type { ClipFit, ClipTransform } from './renderer'

/**
 * What can be touched on the picture: where each thing sits, which one is under
 * a finger, and what it lines up with while it moves. Positions and sizes are
 * shares of the frame (x and width of its width, y and height of its height).
 */

export type Box = { x: number; y: number; width: number; height: number; rotate: number }
export type StageItem = Box & {
  kind: 'title' | 'clip'
  id: string
  name: string
  /** On the main track, usually the whole picture: it only moves once it is selected. */
  main?: boolean
  caption?: boolean
}
/** How far a gesture has gone since it began. */
export type StageMove = { dx: number; dy: number; scale: number; turn: number; stretch: number }
export type Guide = { axis: 'x' | 'y'; at: number }

/** A clip's rectangle, as the renderer frames it. */
export function clipBox(move: ClipTransform, fit: ClipFit, sourceAspect: number, aspect: number): Box {
  const ratio = sourceAspect / aspect
  const byHeight = fit === 'cover' ? ratio > 1 : ratio <= 1
  return { x: 0.5 + move.x, y: 0.5 + move.y, width: (byHeight ? ratio : 1) * move.scale, height: (byHeight ? 1 : 1 / ratio) * move.scale, rotate: move.rotate }
}

/** Is the point on the box? `slop` widens it, as a share of the frame height, so small text is easy to catch. */
export function hits(box: Box, x: number, y: number, aspect: number, slop = 0) {
  const a = (-box.rotate * Math.PI) / 180, dx = (x - box.x) * aspect, dy = y - box.y
  const u = dx * Math.cos(a) - dy * Math.sin(a), v = dx * Math.sin(a) + dy * Math.cos(a)
  return Math.abs(u) <= Math.max((box.width * aspect) / 2, slop) && Math.abs(v) <= Math.max(box.height / 2, slop)
}

/** The topmost item under the point: exactly under it first, then within reach. `items` run from top to bottom. */
export function itemAt<T extends Box & { main?: boolean }>(items: readonly T[], x: number, y: number, aspect: number, slop = 0): T | null {
  return items.find(item => !item.main && hits(item, x, y, aspect))
    ?? items.find(item => !item.main && hits(item, x, y, aspect, slop))
    ?? items.find(item => hits(item, x, y, aspect)) ?? null
}

/** Pulls a moving box onto the frame's middle and edges, and onto the other things on it. */
export function snapBox(box: Box, others: readonly Box[], reach: { x: number; y: number }): { x: number; y: number; guides: Guide[] } {
  const guides: Guide[] = []
  const straight = (item: Box) => Math.abs(item.rotate % 90) < 0.5
  const pull = (axis: 'x' | 'y') => {
    const size = axis === 'x' ? 'width' : 'height'
    const parts = (item: Box) => (straight(item) && Math.abs(item.rotate % 180) < 0.5 ? [0, -item[size] / 2, item[size] / 2] : [0])
    const lines = [0.5, 0, 1, ...others.flatMap(item => parts(item).map(offset => item[axis] + offset))]
    let best: { by: number; at: number } | null = null
    // The middle first: on a tie it wins over an edge.
    for (const offset of parts(box)) for (const at of lines) {
      const by = at - (box[axis] + offset)
      if (Math.abs(by) < reach[axis] && (!best || Math.abs(by) < Math.abs(best.by) - 1e-6)) best = { by, at }
    }
    if (best) guides.push({ axis, at: best.at })
    return box[axis] + (best?.by ?? 0)
  }
  return { x: pull('x'), y: pull('y'), guides }
}

/** Holds a turn at the straight and diagonal angles, and keeps it between -180 and 180. */
export function snapTurn(degrees: number, reach = 3) {
  const near = Math.round(degrees / 45) * 45
  const value = Math.abs(degrees - near) < reach ? near : degrees
  return ((((value + 180) % 360) + 360) % 360) - 180
}
