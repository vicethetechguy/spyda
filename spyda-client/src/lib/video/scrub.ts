/** How close to the edge of the timeline a held playhead starts to scroll it, and how fast at most. */
const EDGE = 40
const FASTEST = 16

/**
 * Pixels to scroll this frame while the playhead is held at `x`, between the
 * timeline's `left` and `right` edges: nothing in the middle, faster the further out.
 */
export function edgeScroll(x: number, left: number, right: number) {
  const zone = Math.min(EDGE, (right - left) / 4)
  if (zone <= 0) return 0
  const out = x < left + zone ? x - (left + zone) : x > right - zone ? x - (right - zone) : 0
  return Math.sign(out) * Math.min(1, Math.abs(out) / zone) ** 1.5 * FASTEST
}
