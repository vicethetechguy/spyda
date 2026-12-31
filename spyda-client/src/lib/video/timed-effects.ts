/**
 * Effects placed on the timeline: each covers everything under the titles, for
 * just its own stretch of the video. (A clip's own `effect` covers that clip.)
 */

import type { EffectId } from './renderer'

export type TimedEffect = {
  id: string
  effect: EffectId
  /** Strength, 0..1. */
  amount: number
  start: number
  duration: number
}

export const EFFECT_LENGTH = 3
export const EFFECT_MIN = 0.3

/** Keeps an effect inside a video of length `end`. */
export function fitEffect<T extends { start: number; duration: number }>(item: T, end: number): T {
  const start = Math.max(0, Math.min(item.start, end - EFFECT_MIN))
  return { ...item, start, duration: Math.max(EFFECT_MIN, Math.min(item.duration, end - start)) }
}

/** The effects running at `t`, in the order they are laid over each other. */
export const effectsAt = (effects: readonly TimedEffect[] | undefined, t: number) =>
  (effects ?? []).filter(item => t >= item.start && t < item.start + item.duration).sort((a, b) => a.start - b.start)

/** Which row each effect (or title) sits in, so ones that overlap in time stay readable. */
export function effectRows(effects: ReadonlyArray<{ id: string; start: number; duration: number }> | undefined) {
  const ends: number[] = []
  const rows = new Map<string, number>()
  for (const item of [...(effects ?? [])].sort((a, b) => a.start - b.start)) {
    let row = ends.findIndex(at => at <= item.start + 0.001)
    if (row < 0) row = ends.length
    ends[row] = item.start + item.duration
    rows.set(item.id, row)
  }
  return { rows, count: ends.length }
}
