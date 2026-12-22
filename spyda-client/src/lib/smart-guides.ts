/**
 * Smart guides: what is being dragged (one layer, or a whole group as one
 * block) snaps its edges and centre to the artboard's and to other layers',
 * and a line shows where they meet. Everything is in stage pixels.
 */

export type Rect = { x: number; y: number; width: number; height: number }
export type Point = { x: number; y: number }
/** How far a drag may go in each direction before it must stop. */
export type Range = { minX: number; maxX: number; minY: number; maxY: number }

const THRESHOLD = 5
const FREE: Range = { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity }

/** The box around all of them. */
export function unionRect(rects: Rect[]): Rect {
  const x = Math.min(...rects.map(rect => rect.x)), y = Math.min(...rects.map(rect => rect.y))
  return {
    x, y,
    width: Math.max(...rects.map(rect => rect.x + rect.width)) - x,
    height: Math.max(...rects.map(rect => rect.y + rect.height)) - y,
  }
}

/** A group stops where its first layer would, so its layers never shift against each other. */
export function sharedRange(ranges: Range[]): Range {
  return ranges.reduce((all, range) => ({
    minX: Math.max(all.minX, Math.min(0, range.minX)), maxX: Math.min(all.maxX, Math.max(0, range.maxX)),
    minY: Math.max(all.minY, Math.min(0, range.minY)), maxY: Math.min(all.maxY, Math.max(0, range.maxY)),
  }), FREE)
}

const lines = (start: number, size: number) => [start, start + size / 2, start + size]

function nearest(edges: number[], targets: number[]) {
  let found: { delta: number; at: number } | null = null
  for (const edge of edges) for (const target of targets) {
    const delta = target - edge
    if (Math.abs(delta) <= THRESHOLD && (!found || Math.abs(delta) < Math.abs(found.delta))) found = { delta, at: target }
  }
  return found
}

/** `start`: the dragged box before the drag; `raw`: how far the pointer has moved it. */
export function snapDrag({ start, raw, others, artboard, range = FREE, axisOnly = false, free = false }: {
  start: Rect
  raw: Point
  others: Rect[]
  artboard: { width: number; height: number }
  range?: Range
  /** Shift: only along the stronger direction. */
  axisOnly?: boolean
  /** Alt: no snapping. */
  free?: boolean
}): { delta: Point; guides: { v: number[]; h: number[] } } {
  const lockX = axisOnly && Math.abs(raw.x) < Math.abs(raw.y)
  const lockY = axisOnly && !lockX
  const moved = { x: lockX ? 0 : raw.x, y: lockY ? 0 : raw.y }
  const snapX = free || lockX ? null : nearest(lines(start.x + moved.x, start.width), [...lines(0, artboard.width), ...others.flatMap(rect => lines(rect.x, rect.width))])
  const snapY = free || lockY ? null : nearest(lines(start.y + moved.y, start.height), [...lines(0, artboard.height), ...others.flatMap(rect => lines(rect.y, rect.height))])
  const wanted = { x: moved.x + (snapX?.delta ?? 0), y: moved.y + (snapY?.delta ?? 0) }
  const delta = {
    x: Math.min(range.maxX, Math.max(range.minX, wanted.x)),
    y: Math.min(range.maxY, Math.max(range.minY, wanted.y)),
  }
  return {
    delta,
    guides: {
      v: snapX && Math.abs(delta.x - wanted.x) < 0.01 ? [snapX.at] : [],
      h: snapY && Math.abs(delta.y - wanted.y) < 0.01 ? [snapY.at] : [],
    },
  }
}
