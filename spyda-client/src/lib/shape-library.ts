/**
 * Spyda's shape library: every shape is a list of points (fractions of its box,
 * 0 to 1) drawn as a closed or open path, so it needs nothing new from the
 * canvas, the exports or the video studio. Curves are sampled finely enough to
 * look smooth at poster size. Shapes with holes (rings, frames) trace the
 * outside one way and the inside the other, which the non-zero fill rule cuts
 * out.
 */

export type Point = [number, number]

export type ShapeCategory = 'basic' | 'stars' | 'badges' | 'arrows' | 'callouts' | 'decor' | 'frames' | 'lines' | 'dividers'

export type LibraryShape = {
  id: string
  name: string
  category: ShapeCategory
  /** Extra words for search. */
  keywords?: string
  /** Width over height of the shape's box, in pixels. */
  aspect: number
  /** `rect` and `ellipse` use the canvas's own shapes (so corners stay editable). */
  native?: 'rect' | 'rounded' | 'ellipse' | 'line'
  /** Open paths are drawn as a stroke. */
  open?: boolean
  points: Point[]
}

export const SHAPE_CATEGORIES: Array<{ id: ShapeCategory; label: string }> = [
  { id: 'basic', label: 'Basic' },
  { id: 'stars', label: 'Stars & bursts' },
  { id: 'badges', label: 'Badges & labels' },
  { id: 'arrows', label: 'Arrows' },
  { id: 'callouts', label: 'Speech & callouts' },
  { id: 'decor', label: 'Nature & decor' },
  { id: 'frames', label: 'Frames' },
  { id: 'lines', label: 'Lines & strokes' },
  { id: 'dividers', label: 'Dividers' },
]

const TAU = Math.PI * 2
const round = (value: number) => Math.round(value * 10000) / 10000

/** Scales points to fill the 0..1 box exactly, keeping their proportions per axis. */
function fit(points: Point[]): Point[] {
  const xs = points.map(point => point[0]), ys = points.map(point => point[1])
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys)
  const w = maxX - minX || 1, h = maxY - minY || 1
  return points.map(([x, y]) => [round((x - minX) / w), round((y - minY) / h)])
}

/** The aspect a shape's raw points describe, so it isn't stretched when placed. */
function aspectOf(points: Point[]) {
  const xs = points.map(point => point[0]), ys = points.map(point => point[1])
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys)
  return h ? Math.round((w / h) * 1000) / 1000 : 1
}

/**
 * `steps` points along `at(t)`. With no range it is a closed loop (t from 0
 * up to, not including, 1); with a range both ends are included.
 */
function sample(steps: number, at: (t: number) => Point, ...range: [number, number] | []): Point[] {
  const [from, to] = range.length ? range : [0, 1]
  const divisor = range.length ? steps - 1 : steps
  return Array.from({ length: steps }, (_, index) => at(from + ((to - from) * index) / divisor))
}

const circlePoints = (steps: number, r = 0.5, cx = 0.5, cy = 0.5, start = -Math.PI / 2, reverse = false): Point[] =>
  sample(steps, t => {
    const angle = start + (reverse ? -1 : 1) * t * TAU
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)]
  })

const polygon = (sides: number, rotation = -Math.PI / 2): Point[] =>
  Array.from({ length: sides }, (_, index) => {
    const angle = rotation + (index / sides) * TAU
    return [0.5 + 0.5 * Math.cos(angle), 0.5 + 0.5 * Math.sin(angle)]
  })

const star = (spikes: number, inner: number, rotation = -Math.PI / 2): Point[] =>
  Array.from({ length: spikes * 2 }, (_, index) => {
    const angle = rotation + (index / (spikes * 2)) * TAU
    const r = index % 2 ? inner * 0.5 : 0.5
    return [0.5 + r * Math.cos(angle), 0.5 + r * Math.sin(angle)]
  })

/** A wavy circle: `bumps` scallops of depth `depth`. */
const scallop = (bumps: number, depth: number, steps = 240): Point[] =>
  sample(steps, t => {
    const angle = -Math.PI / 2 + t * TAU
    const r = 0.5 - depth + depth * Math.abs(Math.cos((t * bumps * TAU) / 2))
    return [0.5 + r * Math.cos(angle), 0.5 + r * Math.sin(angle)]
  })

/** A rounded rectangle traced as points: corner radius `r` in box units. */
function roundedRect(w: number, h: number, r: number, steps = 10, x = 0, y = 0): Point[] {
  const corner = (cx: number, cy: number, start: number) =>
    sample(steps, t => [cx + r * Math.cos(start + (t * Math.PI) / 2), cy + r * Math.sin(start + (t * Math.PI) / 2)], 0, 1)
  return [
    ...corner(x + w - r, y + r, -Math.PI / 2),
    ...corner(x + w - r, y + h - r, 0),
    ...corner(x + r, y + h - r, Math.PI / 2),
    ...corner(x + r, y + r, Math.PI),
  ]
}

const heart = () => sample(160, t => {
  const a = t * TAU
  return [16 * Math.sin(a) ** 3, -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))]
})

const blob = (seed: number[]) => sample(180, t => {
  const a = t * TAU
  const r = 1 + seed.reduce((sum, amount, index) => sum + amount * Math.sin((index + 2) * a + index * 1.7), 0)
  return [r * Math.cos(a), r * Math.sin(a)]
})

const rose = (petals: number, inner = 0.35) => sample(240, t => {
  const a = t * TAU
  const r = inner + (1 - inner) * Math.abs(Math.cos((petals * a) / 2))
  return [r * Math.cos(a - Math.PI / 2), r * Math.sin(a - Math.PI / 2)]
})

const cloud = (): Point[] => {
  // Puffs along the top, a flat-ish base.
  const puffs: Array<[number, number, number]> = [[0.2, 0.62, 0.2], [0.42, 0.42, 0.26], [0.68, 0.46, 0.22], [0.84, 0.64, 0.16]]
  const points: Point[] = [[0.16, 0.82]]
  puffs.forEach(([cx, cy, r], index) => {
    const from = index === 0 ? Math.PI * 0.75 : Math.PI * 1.05
    const to = index === puffs.length - 1 ? Math.PI * 2.4 : Math.PI * 1.95
    for (let step = 0; step <= 24; step++) {
      const a = from + ((to - from) * step) / 24
      points.push([cx + r * Math.cos(a), cy + r * Math.sin(a)])
    }
  })
  points.push([0.9, 0.82])
  return points
}

/** An outline with a hole: outside clockwise, inside the other way round. */
const withHole = (outside: Point[], inside: Point[]): Point[] => [...outside, outside[0], ...[...inside].reverse(), inside[inside.length - 1]]

function shape(id: string, name: string, category: ShapeCategory, raw: Point[], extra: Partial<LibraryShape> = {}): LibraryShape {
  return { id, name, category, aspect: extra.aspect ?? aspectOf(raw), points: fit(raw), ...extra }
}

const SQUARE: Point[] = [[0, 0], [1, 0], [1, 1], [0, 1]]

export const SHAPES: LibraryShape[] = [
  // Basic
  shape('square', 'Square', 'basic', SQUARE, { native: 'rect', keywords: 'rectangle box' }),
  shape('rounded-square', 'Rounded square', 'basic', roundedRect(1, 1, 0.18), { native: 'rounded', keywords: 'rectangle card' }),
  shape('circle', 'Circle', 'basic', circlePoints(96), { native: 'ellipse', keywords: 'round oval dot' }),
  shape('pill', 'Pill', 'basic', roundedRect(2.6, 1, 0.5, 18), { keywords: 'capsule stadium button' }),
  shape('triangle', 'Triangle', 'basic', [[0.5, 0], [1, 1], [0, 1]], { aspect: 1.1 }),
  shape('right-triangle', 'Right triangle', 'basic', [[0, 0], [1, 1], [0, 1]], { aspect: 1 }),
  shape('diamond', 'Diamond', 'basic', [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], { aspect: 0.8, keywords: 'rhombus' }),
  shape('pentagon', 'Pentagon', 'basic', polygon(5)),
  shape('hexagon', 'Hexagon', 'basic', polygon(6, 0), { keywords: 'honeycomb' }),
  shape('heptagon', 'Heptagon', 'basic', polygon(7)),
  shape('octagon', 'Octagon', 'basic', polygon(8, Math.PI / 8), { keywords: 'stop sign' }),
  shape('decagon', 'Decagon', 'basic', polygon(10)),
  shape('parallelogram', 'Parallelogram', 'basic', [[0.25, 0], [1, 0], [0.75, 1], [0, 1]], { aspect: 1.6, keywords: 'slant skew' }),
  shape('trapezoid', 'Trapezoid', 'basic', [[0.2, 0], [0.8, 0], [1, 1], [0, 1]], { aspect: 1.5 }),
  shape('semicircle', 'Semicircle', 'basic', sample(72, t => [0.5 + 0.5 * Math.cos(Math.PI + t * Math.PI), 0.5 + 0.5 * Math.sin(Math.PI + t * Math.PI)], 0, 1), { aspect: 2, keywords: 'half circle dome' }),
  shape('quarter-circle', 'Quarter circle', 'basic', [[0, 1], ...sample(40, t => [Math.cos(-t * Math.PI / 2), 1 + Math.sin(-t * Math.PI / 2)] as Point, 0, 1)], { aspect: 1, keywords: 'pie corner' }),
  shape('arch', 'Arch', 'basic', [[0, 1], [0, 0.4], ...sample(48, t => [0.5 + 0.5 * Math.cos(Math.PI + t * Math.PI), 0.4 + 0.4 * Math.sin(Math.PI + t * Math.PI)] as Point, 0, 1), [1, 1]], { aspect: 0.75, keywords: 'door window' }),
  shape('cross', 'Cross', 'basic', [[0.35, 0], [0.65, 0], [0.65, 0.35], [1, 0.35], [1, 0.65], [0.65, 0.65], [0.65, 1], [0.35, 1], [0.35, 0.65], [0, 0.65], [0, 0.35], [0.35, 0.35]], { aspect: 1, keywords: 'plus add medical' }),
  shape('egg', 'Egg', 'basic', sample(120, t => { const a = t * TAU; return [0.4 * Math.cos(a) * (1 + 0.12 * Math.sin(a)), 0.5 * Math.sin(a)] }), { keywords: 'oval' }),

  // Stars & bursts
  shape('star-4', '4-point star', 'stars', star(4, 0.38), { keywords: 'twinkle' }),
  shape('star-5', 'Star', 'stars', star(5, 0.42), { keywords: 'rating favourite' }),
  shape('star-6', '6-point star', 'stars', star(6, 0.55)),
  shape('star-8', '8-point star', 'stars', star(8, 0.6)),
  shape('sparkle', 'Sparkle', 'stars', sample(160, t => {
    const a = t * TAU
    const r = 0.18 + 0.82 * Math.abs(Math.cos(2 * a)) ** 3
    return [r * Math.cos(a), r * Math.sin(a)]
  }), { aspect: 1, keywords: 'shine glint magic' }),
  shape('burst-12', 'Burst', 'stars', star(12, 0.78), { keywords: 'sale offer explosion' }),
  shape('burst-16', 'Sale burst', 'stars', star(16, 0.84), { keywords: 'promo offer badge' }),
  shape('burst-24', 'Starburst', 'stars', star(24, 0.88), { keywords: 'seal sticker' }),
  shape('seal', 'Seal', 'stars', scallop(18, 0.06), { aspect: 1, keywords: 'stamp certificate badge' }),
  shape('sun', 'Sun rays', 'stars', star(32, 0.7), { keywords: 'sunburst light' }),
  shape('flower-5', 'Flower', 'stars', rose(5), { keywords: 'petal floral blossom' }),
  shape('flower-8', 'Daisy', 'stars', rose(8, 0.45), { keywords: 'petal floral' }),

  // Badges & labels
  shape('shield', 'Shield', 'badges', [[0, 0.08], [0.5, 0], [1, 0.08], [1, 0.45], ...sample(40, t => [1 - t * 0.5, 0.45 + Math.sin(t * Math.PI / 2) * 0.55] as Point, 0, 1), ...sample(40, t => [0.5 - t * 0.5, 1 - (1 - Math.cos(t * Math.PI / 2)) * 0.55] as Point, 0, 1)], { aspect: 0.82, keywords: 'security crest' }),
  shape('ribbon', 'Ribbon banner', 'badges', [[0, 0], [1, 0], [0.92, 0.5], [1, 1], [0, 1], [0.08, 0.5]], { aspect: 4, keywords: 'banner title label' }),
  shape('ribbon-fold', 'Folded ribbon', 'badges', [[0, 0.25], [0.12, 0.25], [0.12, 0], [0.88, 0], [0.88, 0.25], [1, 0.25], [0.94, 0.6], [1, 0.95], [0.82, 0.95], [0.82, 0.75], [0.18, 0.75], [0.18, 0.95], [0, 0.95], [0.06, 0.6]], { aspect: 3.6, keywords: 'banner' }),
  shape('pennant', 'Pennant', 'badges', [[0, 0], [1, 0.5], [0, 1]], { aspect: 2.2, keywords: 'flag' }),
  shape('flag', 'Flag', 'badges', [[0, 0], [1, 0], [0.82, 0.5], [1, 1], [0, 1]], { aspect: 1.5 }),
  shape('price-tag', 'Price tag', 'badges', withHole([[0.28, 0], [1, 0], [1, 1], [0.28, 1], [0, 0.5]], circlePoints(28, 0.07, 0.24, 0.5)), { aspect: 2, keywords: 'label sale cost' }),
  shape('ticket', 'Ticket', 'badges', [
    [0, 0], [1, 0], [1, 0.34], ...sample(24, t => [1 - 0.08 * Math.sin(t * Math.PI), 0.34 + 0.32 * t] as Point, 0, 1),
    [1, 1], [0, 1], [0, 0.66], ...sample(24, t => [0.08 * Math.sin(t * Math.PI), 0.66 - 0.32 * t] as Point, 0, 1),
  ], { aspect: 2.2, keywords: 'coupon pass event' }),
  shape('bookmark', 'Bookmark', 'badges', [[0, 0], [1, 0], [1, 1], [0.5, 0.75], [0, 1]], { aspect: 0.65 }),
  shape('chevron-badge', 'Chevron badge', 'badges', [[0, 0], [1, 0], [1, 0.75], [0.5, 1], [0, 0.75]], { aspect: 0.85, keywords: 'rank military' }),
  shape('label', 'Label', 'badges', roundedRect(3, 1, 0.22), { keywords: 'tag rectangle' }),
  shape('hex-badge', 'Hexagon badge', 'badges', withHole(polygon(6), polygon(6).map(([x, y]) => [0.5 + (x - 0.5) * 0.82, 0.5 + (y - 0.5) * 0.82] as Point)), { aspect: 0.87 }),

  // Arrows
  shape('arrow-right', 'Arrow right', 'arrows', [[0, 0.3], [0.6, 0.3], [0.6, 0], [1, 0.5], [0.6, 1], [0.6, 0.7], [0, 0.7]], { aspect: 1.8, keywords: 'next forward' }),
  shape('arrow-left', 'Arrow left', 'arrows', [[1, 0.3], [0.4, 0.3], [0.4, 0], [0, 0.5], [0.4, 1], [0.4, 0.7], [1, 0.7]], { aspect: 1.8, keywords: 'back previous' }),
  shape('arrow-up', 'Arrow up', 'arrows', [[0.3, 1], [0.3, 0.4], [0, 0.4], [0.5, 0], [1, 0.4], [0.7, 0.4], [0.7, 1]], { aspect: 0.56 }),
  shape('arrow-down', 'Arrow down', 'arrows', [[0.3, 0], [0.3, 0.6], [0, 0.6], [0.5, 1], [1, 0.6], [0.7, 0.6], [0.7, 0]], { aspect: 0.56 }),
  shape('arrow-double', 'Double arrow', 'arrows', [[0, 0.5], [0.25, 0], [0.25, 0.3], [0.75, 0.3], [0.75, 0], [1, 0.5], [0.75, 1], [0.75, 0.7], [0.25, 0.7], [0.25, 1]], { aspect: 2.4, keywords: 'both ways swap' }),
  shape('chevron', 'Chevron', 'arrows', [[0, 0], [0.55, 0], [1, 0.5], [0.55, 1], [0, 1], [0.45, 0.5]], { aspect: 0.9, keywords: 'next step' }),
  shape('step', 'Step arrow', 'arrows', [[0, 0], [0.82, 0], [1, 0.5], [0.82, 1], [0, 1], [0.18, 0.5]], { aspect: 3, keywords: 'process timeline' }),
  shape('pointer', 'Pointer', 'arrows', [[0, 0], [1, 0.5], [0, 1], [0.25, 0.5]], { aspect: 1, keywords: 'play cursor' }),
  shape('arrow-curved', 'Curved arrow', 'arrows', [
    ...sample(40, t => { const a = Math.PI + t * Math.PI * 0.85; return [0.5 + 0.5 * Math.cos(a), 0.62 + 0.5 * Math.sin(a)] as Point }, 0, 1),
    [1.02, 0.42], [0.86, 0.66], [0.6, 0.42],
    ...sample(40, t => { const a = Math.PI * 1.85 - t * Math.PI * 0.85; return [0.5 + 0.3 * Math.cos(a), 0.62 + 0.3 * Math.sin(a)] as Point }, 0, 1),
  ], { keywords: 'turn redo bend' }),
  shape('arrow-thin', 'Thin arrow', 'arrows', [[0, 0.44], [0.86, 0.44], [0.86, 0.2], [1, 0.5], [0.86, 0.8], [0.86, 0.56], [0, 0.56]], { aspect: 5, keywords: 'line pointer' }),

  // Speech & callouts
  shape('speech', 'Speech bubble', 'callouts', (() => {
    const body = roundedRect(1.4, 0.8, 0.16, 10)
    // The tail sits on the bottom edge, between the bottom-right and bottom-left corners.
    return [...body.slice(0, 20), [0.5, 0.8], [0.26, 1.08], [0.34, 0.8], ...body.slice(20)] as Point[]
  })(), { keywords: 'chat talk message comment' }),
  shape('speech-round', 'Round speech', 'callouts', (() => {
    const ring = circlePoints(96, 0.5, 0.5, 0.45)
    // Point 60 is the lower left; the tail replaces a few points there.
    return [...ring.slice(0, 57), [0.02, 1.05], ...ring.slice(64)] as Point[]
  })(), { keywords: 'chat talk' }),
  shape('speech-right', 'Reply bubble', 'callouts', (() => {
    const body = roundedRect(1.4, 0.8, 0.16, 10)
    return [...body.slice(0, 10), [1.4, 0.55], [1.52, 1.02], [1.08, 0.8], ...body.slice(20)] as Point[]
  })(), { keywords: 'chat message answer' }),
  shape('callout-rounded', 'Rounded callout', 'callouts', (() => {
    const body = roundedRect(1.5, 0.75, 0.12, 10)
    return [...body.slice(0, 20), [0.86, 0.75], [0.75, 1], [0.64, 0.75], ...body.slice(20)] as Point[]
  })(), { keywords: 'tooltip note' }),
  shape('cloud-callout', 'Cloud callout', 'callouts', [...cloud(), [0.38, 0.82], [0.18, 1.02], [0.26, 0.82]], { keywords: 'think dream idea thought' }),
  shape('callout-box', 'Callout', 'callouts', [[0, 0], [1, 0], [1, 0.75], [0.62, 0.75], [0.5, 1], [0.38, 0.75], [0, 0.75]], { aspect: 1.5, keywords: 'tooltip note' }),

  // Nature & decor
  shape('heart', 'Heart', 'decor', heart(), { keywords: 'love valentine like' }),
  shape('cloud', 'Cloud', 'decor', cloud(), { keywords: 'weather sky' }),
  shape('drop', 'Drop', 'decor', sample(120, t => { const a = t * TAU; return [Math.sin(a) * (1 - Math.cos(a)) * 0.5, -Math.cos(a)] }), { keywords: 'water tear liquid' }),
  shape('leaf', 'Leaf', 'decor', [...sample(60, t => [t, -0.45 * Math.sin(t * Math.PI)] as Point, 0, 1), ...sample(60, t => [1 - t, 0.45 * Math.sin(t * Math.PI)] as Point, 0, 1)], { keywords: 'plant eco nature' }),
  shape('moon', 'Moon', 'decor', [
    // Outer edge: the left half of a circle, top to bottom; inner edge back up, bulging less.
    ...sample(60, t => { const a = -Math.PI / 2 - t * Math.PI; return [0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a)] as Point }, 0, 1),
    ...sample(60, t => { const a = Math.PI / 2 + t * Math.PI; return [0.5 + 0.24 * Math.cos(a), 0.5 + 0.5 * Math.sin(a)] as Point }, 0, 1).slice(1, -1),
  ], { aspect: 0.55, keywords: 'crescent night' }),
  shape('bolt', 'Lightning', 'decor', [[0.6, 0], [0.1, 0.56], [0.45, 0.56], [0.32, 1], [0.9, 0.38], [0.53, 0.38], [0.72, 0]], { aspect: 0.62, keywords: 'flash power energy thunder' }),
  shape('blob-1', 'Blob', 'decor', blob([0.12, 0.08, 0.05]), { keywords: 'organic abstract' }),
  shape('blob-2', 'Soft blob', 'decor', blob([0.07, -0.1, 0.04, 0.03]), { keywords: 'organic abstract' }),
  shape('blob-3', 'Wobble', 'decor', blob([-0.05, 0.06, 0.09, -0.04]), { keywords: 'organic abstract' }),
  shape('pin', 'Location pin', 'decor', withHole(
    [...sample(80, t => { const a = Math.PI - 0.55 + t * (Math.PI + 1.1); return [0.5 + 0.38 * Math.cos(a), 0.38 + 0.38 * Math.sin(a)] as Point }, 0, 1), [0.5, 1]],
    circlePoints(40, 0.15, 0.5, 0.38),
  ), { aspect: 0.76, keywords: 'map marker place address' }),
  shape('check', 'Check mark', 'decor', [[0, 0.55], [0.14, 0.4], [0.38, 0.64], [0.86, 0.1], [1, 0.24], [0.38, 0.92]], { aspect: 1.25, keywords: 'tick done yes' }),
  shape('x-mark', 'X mark', 'decor', [[0.15, 0], [0.5, 0.35], [0.85, 0], [1, 0.15], [0.65, 0.5], [1, 0.85], [0.85, 1], [0.5, 0.65], [0.15, 1], [0, 0.85], [0.35, 0.5], [0, 0.15]], { aspect: 1, keywords: 'close no cancel' }),
  shape('wave-band', 'Wave band', 'decor', [...sample(80, t => [t, 0.25 + 0.18 * Math.sin(t * TAU * 1.5)] as Point, 0, 1), [1, 1], [0, 1]], { aspect: 3, keywords: 'water footer header swoosh' }),
  shape('swoosh', 'Swoosh', 'decor', [
    ...sample(60, t => [t, 0.9 - 0.75 * t ** 1.6] as Point, 0, 1),
    ...sample(60, t => [1 - t, 1 - 0.85 * (1 - t) ** 1.6] as Point, 0, 1).slice(1),
  ], { aspect: 2.5, keywords: 'brush accent' }),

  // Frames
  shape('ring', 'Ring', 'frames', withHole(circlePoints(96), circlePoints(96, 0.38)), { aspect: 1, keywords: 'circle frame donut outline' }),
  shape('frame-square', 'Square frame', 'frames', withHole(SQUARE, [[0.08, 0.08], [0.92, 0.08], [0.92, 0.92], [0.08, 0.92]]), { aspect: 1, keywords: 'border photo' }),
  shape('frame-rounded', 'Rounded frame', 'frames', withHole(roundedRect(1, 1, 0.16), roundedRect(0.86, 0.86, 0.1, 10, 0.07, 0.07)), { aspect: 1, keywords: 'border photo card' }),
  shape('frame-arch', 'Arch frame', 'frames', withHole(
    [[0, 1], [0, 0.4], ...sample(48, t => [0.5 + 0.5 * Math.cos(Math.PI + t * Math.PI), 0.4 + 0.4 * Math.sin(Math.PI + t * Math.PI)] as Point, 0, 1), [1, 1]],
    [[0.08, 0.94], [0.08, 0.42], ...sample(48, t => [0.5 + 0.42 * Math.cos(Math.PI + t * Math.PI), 0.42 + 0.34 * Math.sin(Math.PI + t * Math.PI)] as Point, 0, 1), [0.92, 0.94]],
  ), { aspect: 0.75, keywords: 'door window photo' }),
  shape('frame-hexagon', 'Hexagon frame', 'frames', withHole(polygon(6, 0), polygon(6, 0).map(([x, y]) => [0.5 + (x - 0.5) * 0.84, 0.5 + (y - 0.5) * 0.84] as Point)), { keywords: 'border' }),
  shape('ring-thin', 'Thin ring', 'frames', withHole(circlePoints(120), circlePoints(120, 0.46)), { aspect: 1, keywords: 'circle outline border halo' }),

  // Lines & strokes
  shape('line', 'Line', 'lines', [[0, 0.5], [1, 0.5]], { native: 'line', aspect: 8, keywords: 'rule divider' }),
  shape('zigzag', 'Zigzag', 'lines', Array.from({ length: 9 }, (_, index) => [index / 8, index % 2 ? 0 : 1] as Point), { open: true, aspect: 4, keywords: 'squiggle' }),
  shape('wave-line', 'Wave', 'lines', sample(80, t => [t, 0.5 + 0.5 * Math.sin(t * TAU * 2)] as Point, 0, 1), { open: true, aspect: 4, keywords: 'squiggle water' }),
  shape('arc', 'Arc', 'lines', sample(60, t => [0.5 + 0.5 * Math.cos(Math.PI + t * Math.PI), 0.5 * Math.sin(Math.PI + t * Math.PI) + 0.5] as Point, 0, 1), { open: true, aspect: 2, keywords: 'curve' }),
  shape('spiral', 'Spiral', 'lines', sample(200, t => { const a = t * TAU * 3; const r = 0.05 + t * 0.95; return [r * Math.cos(a), r * Math.sin(a)] as Point }, 0, 1), { open: true, keywords: 'swirl' }),
  shape('loop', 'Loop', 'lines', sample(120, t => { const a = t * TAU * 1.2 - 0.3; return [t * 2 + 0.35 * Math.sin(a * 2.5), 0.4 * Math.cos(a * 2.5)] as Point }, 0, 1), { open: true, keywords: 'scribble doodle' }),
  // Dividers: thin filled rules to set sections of a flyer apart.
  shape('divider-diamond', 'Diamond divider', 'dividers', [[0, 0.44], [0.46, 0.44], [0.5, 0], [0.54, 0.44], [1, 0.44], [1, 0.56], [0.54, 0.56], [0.5, 1], [0.46, 0.56], [0, 0.56]], { aspect: 14, keywords: 'rule separator line ornament' }),
  shape('divider-taper', 'Tapered divider', 'dividers', [[0, 0.5], [0.5, 0], [1, 0.5], [0.5, 1]], { aspect: 40, keywords: 'rule separator line thin elegant' }),
  shape('divider-arrows', 'Arrow divider', 'dividers', [[0, 0.5], [0.04, 0.1], [0.04, 0.4], [0.96, 0.4], [0.96, 0.1], [1, 0.5], [0.96, 0.9], [0.96, 0.6], [0.04, 0.6], [0.04, 0.9]], { aspect: 16, keywords: 'rule separator arrows both ends' }),
  shape('divider-three', 'Ornament divider', 'dividers', [
    [0, 0.45], [0.36, 0.45], [0.39, 0.2], [0.42, 0.45], [0.46, 0.45], [0.5, 0], [0.54, 0.45], [0.58, 0.45], [0.61, 0.2], [0.64, 0.45], [1, 0.45],
    [1, 0.55], [0.64, 0.55], [0.61, 0.8], [0.58, 0.55], [0.54, 0.55], [0.5, 1], [0.46, 0.55], [0.42, 0.55], [0.39, 0.8], [0.36, 0.55], [0, 0.55],
  ], { aspect: 12, keywords: 'rule separator diamonds fancy' }),
  shape('divider-split', 'Split divider', 'dividers', [[0, 0.4], [0.44, 0.4], [0.44, 0.6], [0, 0.6], [0, 0.4], [0.47, 0.4], [0.53, 0.4], [0.53, 0.6], [0.47, 0.6], [0.47, 0.4], [0.56, 0.4], [1, 0.4], [1, 0.6], [0.56, 0.6], [0.56, 0.4]], { aspect: 30, keywords: 'rule separator dashes gap' }),
  shape('divider-scallop', 'Scallop divider', 'dividers', sample(160, t => [t, 0.5 - 0.5 * Math.abs(Math.sin(t * Math.PI * 8))] as Point, 0, 1), { open: true, aspect: 10, keywords: 'rule separator waves bumps' }),
  shape('divider-wave', 'Wave divider', 'dividers', sample(120, t => [t, 0.5 + 0.5 * Math.sin(t * TAU * 5)] as Point, 0, 1), { open: true, aspect: 14, keywords: 'rule separator squiggle' }),
  shape('underline', 'Brush underline', 'lines', sample(50, t => [t, 0.6 - 0.4 * Math.sin(t * Math.PI) + 0.1 * t] as Point, 0, 1), { open: true, aspect: 6, keywords: 'highlight emphasis' }),
]

export function findShape(id: string) {
  return SHAPES.find(item => item.id === id) ?? null
}

export function searchShapes(query: string) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return SHAPES
  return SHAPES.filter(item => {
    const haystack = `${item.name} ${item.keywords ?? ''} ${item.category}`.toLowerCase()
    return words.every(word => haystack.includes(word))
  })
}

/** An SVG `points` string for the picker, in a 100-tall box of the shape's aspect. */
export function shapePreviewPoints(item: LibraryShape) {
  const width = 100 * Math.min(2.4, Math.max(0.4, item.aspect))
  return { width, points: item.points.map(([x, y]) => `${round(x * width)},${round(y * 100)}`).join(' ') }
}

/**
 * Ready-made flyer pieces: a shape and its words, inserted together as one
 * group so they move as one and stay editable.
 */
export type FlyerElement = {
  id: string
  name: string
  shapeId: string
  fill: string
  text: string
  textColor: string
  /** The shape's height as a share of the artboard's shorter side. */
  size: number
  /** Where the words sit inside the shape's box, as fractions. */
  textBox?: { x: number; y: number; width: number; height: number }
  fontWeight?: string
  fontFamily?: string
}

export const FLYER_ELEMENTS: FlyerElement[] = [
  { id: 'sale-burst', name: 'Sale burst', shapeId: 'burst-16', fill: '#ff3b5c', text: 'SALE', textColor: '#ffffff', size: 0.3, textBox: { x: 0.18, y: 0.34, width: 0.64, height: 0.32 } },
  { id: 'off-circle', name: '50% off', shapeId: 'circle', fill: '#ffd23f', text: '50%\nOFF', textColor: '#111111', size: 0.26, textBox: { x: 0.15, y: 0.22, width: 0.7, height: 0.56 } },
  { id: 'new-ribbon', name: 'New ribbon', shapeId: 'ribbon', fill: '#9dfab0', text: 'NEW ARRIVAL', textColor: '#0b1210', size: 0.1, textBox: { x: 0.12, y: 0.18, width: 0.76, height: 0.64 } },
  { id: 'book-button', name: 'Button', shapeId: 'pill', fill: '#9dfab0', text: 'Book now', textColor: '#0b1210', size: 0.09, textBox: { x: 0.12, y: 0.2, width: 0.76, height: 0.6 }, fontWeight: '600' },
  { id: 'price', name: 'Price tag', shapeId: 'price-tag', fill: '#ffffff', text: '$29', textColor: '#111111', size: 0.14, textBox: { x: 0.36, y: 0.18, width: 0.56, height: 0.64 } },
  { id: 'seal-best', name: 'Best seller seal', shapeId: 'seal', fill: '#f5b800', text: 'BEST\nSELLER', textColor: '#1a1200', size: 0.24, textBox: { x: 0.18, y: 0.28, width: 0.64, height: 0.44 } },
  { id: 'free-star', name: 'Free star', shapeId: 'star-5', fill: '#ffd23f', text: 'FREE', textColor: '#1a1200', size: 0.24, textBox: { x: 0.3, y: 0.42, width: 0.4, height: 0.2 } },
  { id: 'event-ticket', name: 'Event ticket', shapeId: 'ticket', fill: '#7c5cff', text: 'ADMIT ONE', textColor: '#ffffff', size: 0.14, textBox: { x: 0.14, y: 0.26, width: 0.72, height: 0.48 } },
  { id: 'quote-bubble', name: 'Speech bubble', shapeId: 'speech', fill: '#ffffff', text: 'Hello!', textColor: '#111111', size: 0.2, textBox: { x: 0.1, y: 0.12, width: 0.8, height: 0.5 } },
  { id: 'step-arrow', name: 'Step', shapeId: 'step', fill: '#2dd4bf', text: 'STEP 1', textColor: '#04201c', size: 0.09, textBox: { x: 0.2, y: 0.2, width: 0.6, height: 0.6 } },
]
