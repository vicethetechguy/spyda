/**
 * Photo frames and masks: a picture cut to a shape and filling it like a photo
 * in a frame. The frame is a library shape or any drawn outline.
 */
import type { ObjectEffects } from '../core/design-document'
import { findShape, type LibraryShape, type Point } from './shape-library'

export type PhotoMask = NonNullable<ObjectEffects['mask']>

/** Library shapes that make good photo frames: closed, solid, recognisable at a glance. */
export const MASK_SHAPE_IDS = [
  'circle', 'rounded-square', 'square', 'pill', 'arch', 'egg', 'triangle', 'diamond', 'pentagon', 'hexagon', 'octagon',
  'star-5', 'star-6', 'burst-12', 'burst-24', 'seal', 'flower-5', 'heart', 'drop', 'leaf', 'cloud', 'blob-1', 'blob-2', 'blob-3',
  'shield', 'speech', 'ticket', 'chevron-badge', 'bookmark', 'parallelogram', 'semicircle', 'sparkle',
] as const

export function maskShapes(): LibraryShape[] {
  return MASK_SHAPE_IDS.map(id => findShape(id)).filter((item): item is LibraryShape => Boolean(item))
}

export function newMask(shape: string | null, points?: Point[]): PhotoMask {
  return { shape, ...(points ? { points } : {}), zoom: 1, x: 0, y: 0 }
}

/** The outline a mask cuts along, as fractions of the layer's box. */
export function maskOutline(mask: PhotoMask | null | undefined): Point[] | null {
  if (!mask) return null
  if (mask.points && mask.points.length >= 3) return mask.points as Point[]
  const item = mask.shape ? findShape(mask.shape) : null
  return item && !item.open && item.native !== 'line' ? item.points : null
}

/**
 * The part of the picture shown in a box of `boxRatio` (width / height): it
 * covers the box without stretching, `zoom` closer in, slid by `x` and `y`.
 * With a focal point (fractions of the picture), the crop centres on it
 * instead, as far as the picture's edges allow.
 */
export function coverCrop(naturalWidth: number, naturalHeight: number, boxRatio: number, mask: Pick<PhotoMask, 'zoom' | 'x' | 'y'>, focus?: { x: number; y: number } | null) {
  const pictureRatio = naturalWidth / Math.max(1, naturalHeight)
  let width = naturalWidth, height = naturalHeight
  if (pictureRatio > boxRatio) width = naturalHeight * boxRatio
  else height = naturalWidth / boxRatio
  width /= mask.zoom
  height /= mask.zoom
  const slackX = naturalWidth - width, slackY = naturalHeight - height
  if (focus) {
    const clamp = (value: number, max: number) => Math.min(Math.max(0, value), Math.max(0, max))
    return {
      x: clamp(focus.x * naturalWidth - width / 2, slackX),
      y: clamp(focus.y * naturalHeight - height / 2, slackY),
      width: Math.max(1, width),
      height: Math.max(1, height),
    }
  }
  return {
    x: (slackX / 2) * (1 + mask.x),
    y: (slackY / 2) * (1 + mask.y),
    width: Math.max(1, width),
    height: Math.max(1, height),
  }
}

/** Traces an outline (fractions of a `width` × `height` box) onto a 2D context. */
export function traceOutline(context: { beginPath(): void; moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; closePath(): void }, points: Point[], width: number, height: number) {
  context.beginPath()
  points.forEach(([x, y], index) => (index ? context.lineTo(x * width, y * height) : context.moveTo(x * width, y * height)))
  context.closePath()
}
