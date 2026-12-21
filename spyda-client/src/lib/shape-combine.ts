import paper from 'paper/dist/paper-core'
import type { DesignDocument, DesignObject } from '../core/design-document'
import { makeLayer } from './editor-objects'

/**
 * Joins, cuts, overlaps or splits shape layers into one new shape (Paper.js does
 * the geometry). Import this file on demand: it brings Paper.js with it.
 *
 * A path layer holds one list of points, so a result with holes or separate
 * pieces is stored as one outline that walks to each piece and back along the
 * same line. The walk has no area, and Paper.js winds holes the other way round,
 * which the canvas's non-zero fill cuts out.
 */

export type CombineMode = 'unite' | 'subtract' | 'intersect' | 'exclude'

export const COMBINE_LABELS: Record<CombineMode, string> = {
  unite: 'Join shapes', subtract: 'Cut out shapes', intersect: 'Keep the overlap', exclude: 'Remove the overlap',
}

/** The document allows 400 points in a path. */
const MAX_POINTS = 400

type Outline = InstanceType<typeof paper.PathItem>
type Contour = InstanceType<typeof paper.Path>

let ready = false
function start() {
  if (!ready) { paper.setup(new paper.Size(1, 1)); ready = true }
  paper.settings.insertItems = false
}

const cornerSize = (radius: number, w: number, h: number) => {
  const r = Math.min(radius, w / 2, h / 2)
  return new paper.Size(r, r)
}

/** The layer's outline in artboard pixels. Layers turn around their top-left corner, as on the canvas. */
function outlineOf(object: DesignObject, canvasW: number, canvasH: number): Outline {
  const box = object.transform.bounds!
  const x = (box.x / 100) * canvasW, y = (box.y / 100) * canvasH
  const w = (box.width / 100) * canvasW, h = (box.height / 100) * canvasH
  const frame = new paper.Rectangle(x, y, w, h)
  let outline: Outline
  if (object.geometry?.type === 'ellipse') outline = new paper.Path.Ellipse(frame)
  else if (object.geometry?.type === 'path') {
    const path = new paper.Path({ segments: (object.geometry.points ?? []).map(([px, py]) => [x + px * w, y + py * h]), closed: true })
    // Library shapes with holes, and earlier results, cross themselves by design.
    outline = path.unite(undefined as never) as Outline
  } else outline = new paper.Path.Rectangle(frame, cornerSize(object.style.borderRadius ?? 0, w, h))
  if (object.transform.rotation) outline.rotate(object.transform.rotation, new paper.Point(x, y))
  return outline
}

function contoursOf(item: Outline): Contour[] {
  const list = (item instanceof paper.CompoundPath ? item.children : [item]) as Contour[]
  return list.filter(path => path.segments.length > 2 && Math.abs(path.area) > 0.5)
}

/** Straight-line points for every contour, as fine as the point limit allows. */
function pointsOf(contours: Contour[]): [number, number][] | null {
  for (let tolerance = 0.15; tolerance < 40; tolerance *= 1.5) {
    const rings = contours.map(contour => {
      const flat = contour.clone() as Contour
      flat.flatten(tolerance)
      return flat.segments.map(segment => [segment.point.x, segment.point.y] as [number, number])
    }).filter(ring => ring.length > 2)
    if (!rings.length) return null
    const [first, ...rest] = rings
    const points = rest.length ? [...first, first[0]] : first
    for (const ring of rest) points.push(...ring, ring[0], first[0])
    if (points.length <= MAX_POINTS) return points
  }
  return null
}

export function combineShapes(document: DesignDocument, layers: DesignObject[], mode: CombineMode): DesignObject | null {
  if (layers.length < 2) return null
  start()
  const canvasW = document.canvas.width || 1080, canvasH = document.canvas.height || 1350
  const stack = [...layers].sort((a, b) => a.zIndex - b.zIndex)
  const outlines = stack.map(layer => outlineOf(layer, canvasW, canvasH))
  const result = outlines.slice(1).reduce((shape, next) => shape[mode](next) as Outline, outlines[0])
  const contours = contoursOf(result).sort((a, b) => Math.abs(b.area) - Math.abs(a.area))
  if (!contours.length) return null
  const points = pointsOf(contours)
  if (!points) return null

  const xs = points.map(point => point[0]), ys = points.map(point => point[1])
  const left = Math.min(...xs), top = Math.min(...ys)
  const width = Math.max(1, Math.max(...xs) - left), height = Math.max(1, Math.max(...ys) - top)
  const fraction = (value: number) => Math.round(value * 10000) / 10000

  // Cutting keeps the look of the shape that is cut; otherwise the front shape's.
  const look = mode === 'subtract' ? stack[0] : stack[stack.length - 1]
  const layer = makeLayer(document, 'path', {
    name: COMBINE_LABELS[mode],
    bounds: { x: (left / canvasW) * 100, y: (top / canvasH) * 100, width: (width / canvasW) * 100, height: (height / canvasH) * 100 },
    points: points.map(([x, y]) => [fraction((x - left) / width), fraction((y - top) / height)]),
    closed: true,
    fill: look.style.fill,
    opacity: look.transform.opacity,
    zIndex: stack[stack.length - 1].zIndex,
  })
  layer.sectionId = look.sectionId
  // An outline would also draw the walk between pieces, so only a single piece keeps it.
  const onePiece = contours.length === 1
  layer.style = { ...layer.style, fx: look.style.fx, stroke: onePiece ? look.style.stroke : null, strokeWidth: onePiece ? look.style.strokeWidth : 0 }
  return layer
}
