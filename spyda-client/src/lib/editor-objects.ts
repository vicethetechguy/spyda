import type { DesignDocument, DesignObject, PercentBox } from '../core/design-document'

/**
 * New layers and blank canvases for canvas mode.
 *
 * Analysed flyers start with protective locks; layers a person draws are
 * theirs from the first frame, so they come fully editable and movable.
 */

import type { LibraryShape } from './shape-library'

export type NewLayerKind = 'text' | 'rect' | 'circle' | 'image' | 'line' | 'path'

export type CanvasPreset = { id: string; name: string; detail: string; width: number; height: number }

export const CANVAS_PRESETS: CanvasPreset[] = [
  { id: 'portrait', name: 'Instagram post', detail: '4:5 · 1080 × 1350', width: 1080, height: 1350 },
  { id: 'story', name: 'Story or reel', detail: '9:16 · 1080 × 1920', width: 1080, height: 1920 },
  { id: 'square', name: 'Square post', detail: '1:1 · 1080 × 1080', width: 1080, height: 1080 },
  { id: 'a4', name: 'A4 flyer', detail: 'Portrait · 1240 × 1754', width: 1240, height: 1754 },
  { id: 'banner', name: 'Banner', detail: '16:9 · 1920 × 1080', width: 1920, height: 1080 },
]

export function newLayerId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? `layer-${crypto.randomUUID().slice(0, 8)}`
    : `layer-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export const TEXT_PROPERTIES = ['text', 'fontFamily', 'fontSize', 'fontWeight', 'textAlign', 'fill', 'stroke', 'strokeWidth', 'opacity', 'letterSpacing', 'lineHeight']
export const SHAPE_PROPERTIES = ['fill', 'stroke', 'strokeWidth', 'opacity', 'borderRadius']
export const IMAGE_PROPERTIES = ['assetRef', 'opacity', 'borderRadius', 'stroke', 'strokeWidth']

export type LayerOptions = {
  id?: string
  name?: string
  bounds?: PercentBox
  text?: string
  fill?: string | null
  stroke?: string | null
  fontFamily?: string | null
  fontSize?: number | null
  fontWeight?: string | null
  textAlign?: DesignObject['style']['textAlign']
  assetRef?: string | null
  opacity?: number
  zIndex?: number
  strokeWidth?: number | null
  /** Pen paths: points as fractions of the layer's box. */
  points?: [number, number][]
  closed?: boolean
}

function topZ(document: DesignDocument) {
  return document.objects.reduce((max, object) => Math.max(max, object.zIndex), 0)
}

/** A complete, editable design object, ready for a `create` intent. */
export function makeLayer(document: DesignDocument, kind: NewLayerKind, options: LayerOptions = {}): DesignObject {
  const isText = kind === 'text'
  const isImage = kind === 'image'
  const objectKind: DesignObject['kind'] = isText ? 'text' : isImage ? 'image' : 'shape'
  const isLine = kind === 'line'
  const isPath = kind === 'path'
  const fallbackBounds: PercentBox = isText
    ? { x: 12, y: 42, width: 76, height: 12 }
    : kind === 'circle'
      ? { x: 35, y: 35, width: 30, height: 30 * ((document.canvas.width || 1) / (document.canvas.height || 1)) }
      : isLine
        ? { x: 20, y: 49, width: 60, height: 2 }
        : { x: 25, y: 38, width: 50, height: 24 }
  const names: Record<NewLayerKind, string> = { text: 'Text', image: 'Image', circle: 'Ellipse', rect: 'Rectangle', line: 'Line', path: 'Vector' }
  const geometry: DesignObject['geometry'] = kind === 'circle'
    ? { type: 'ellipse' }
    : isLine
      ? { type: 'line', points: options.points ?? [[0, 0.5], [1, 0.5]] }
      : isPath
        ? { type: 'path', points: options.points ?? [[0, 0], [1, 0], [1, 1]], closed: options.closed ?? true }
        : kind === 'rect' ? { type: 'rect' } : undefined
  const strokeFirst = isLine || (isPath && options.closed === false)

  return {
    id: options.id ?? newLayerId(),
    name: options.name ?? names[kind],
    kind: objectKind,
    sectionId: document.sections[0]?.id ?? 'main',
    zIndex: options.zIndex ?? topZ(document) + 1,
    transform: {
      bounds: options.bounds ?? fallbackBounds,
      rotation: 0,
      opacity: options.opacity ?? 1,
      coordinateSpace: 'normalized-percent',
    },
    content: {
      text: isText ? options.text ?? 'Your headline' : null,
      description: isText ? options.text ?? 'Your headline' : options.name ?? (isImage ? 'Image' : 'Shape'),
      assetRef: isImage ? options.assetRef ?? null : null,
      altText: null,
    },
    style: {
      description: isText ? 'Text layer' : isImage ? 'Image layer' : 'Shape layer',
      fill: options.fill !== undefined ? options.fill : isText ? '#ffffff' : isImage || strokeFirst ? null : '#9dfab0',
      stroke: options.stroke ?? (strokeFirst ? '#9dfab0' : null),
      fontFamily: isText ? options.fontFamily ?? 'Space Grotesk' : null,
      fontSize: isText ? options.fontSize ?? 72 : null,
      fontWeight: isText ? options.fontWeight ?? '700' : null,
      textAlign: isText ? options.textAlign ?? 'center' : null,
      lineHeight: isText ? 1.15 : null,
      letterSpacing: null,
      borderRadius: kind === 'rect' ? 24 : isImage ? 0 : null,
      strokeWidth: options.strokeWidth ?? (strokeFirst ? 8 : isPath ? 0 : null),
      effects: [],
    },
    constraints: {
      lockPosition: false,
      lockSize: false,
      // Free transform: any form the person drags it into. Shift keeps proportions.
      lockAspectRatio: false,
      lockRotation: false,
      preserveLayerOrder: false,
      stayInsideCanvas: false,
      fit: isImage ? 'contain' : 'auto',
    },
    protection: {
      locked: false,
      editableProperties: isText ? [...TEXT_PROPERTIES] : isImage ? [...IMAGE_PROPERTIES] : [...SHAPE_PROPERTIES],
      protectedProperties: [],
    },
    relationships: { parentId: null, childIds: [], anchoredToIds: [], groupId: null },
    source: { provider: 'canvas', confidence: 1, evidence: ['drawn-in-canvas-mode'] },
    status: { visible: true, removed: false, consumed: false },
    ...(geometry ? { geometry } : {}),
    legacy: { type: objectKind },
  }
}

/**
 * A pen drawing in canvas percent, turned into a path layer: the box hugs the
 * points and the points become fractions of that box.
 */
export function pathFromPoints(document: DesignDocument, canvasPoints: [number, number][], closed: boolean): DesignObject | null {
  if (canvasPoints.length < 2) return null
  // Points clicked past the artboard's edge are kept on the edge, and the box
  // around them always fits inside the canvas, even for a line along an edge.
  const clampPoint = (value: number) => Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0))
  const inside = canvasPoints.map(([x, y]) => [clampPoint(x), clampPoint(y)] as [number, number])
  const xs = inside.map(point => point[0])
  const ys = inside.map(point => point[1])
  const width = Math.max(0.5, Math.max(...xs) - Math.min(...xs))
  const height = Math.max(0.5, Math.max(...ys) - Math.min(...ys))
  const left = Math.min(Math.min(...xs), 100 - width)
  const top = Math.min(Math.min(...ys), 100 - height)
  const points = inside.map(([x, y]) => [
    Math.round(((x - left) / width) * 10000) / 10000,
    Math.round(((y - top) / height) * 10000) / 10000,
  ] as [number, number])
  return makeLayer(document, 'path', {
    bounds: { x: left, y: top, width, height },
    points,
    closed,
    fill: closed ? '#9dfab0' : null,
    stroke: closed ? null : '#9dfab0',
    strokeWidth: closed ? 0 : 8,
  })
}

/** The legacy breakdown a blank canvas is stored as, so it opens like any project. */
export function blankBreakdown(preset: CanvasPreset, background = '#ffffff') {
  const divisor = gcd(preset.width, preset.height)
  return {
    design: {
      metadata: {
        width: preset.width,
        height: preset.height,
        aspectRatio: `${preset.width / divisor}:${preset.height / divisor}`,
        orientation: preset.height > preset.width ? 'portrait' : preset.height < preset.width ? 'landscape' : 'square',
        colorSpace: 'RGB',
      },
      sections: [{ id: 'main', name: 'Canvas', bounds: { x: 0, y: 0, width: 100, height: 100 } }],
      styleTokens: {},
      editableComponents: [
        {
          id: 'background',
          name: 'Background',
          type: 'background',
          editable: true,
          content: 'Background',
          style: 'Solid background',
          fill: background,
          layerIndex: 0,
          boundingBox: { x: 0, y: 0, width: 100, height: 100 },
          sectionId: 'main',
        },
      ],
    },
  }
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a
}

/**
 * A shape from the library, centred on the artboard at a comfortable size
 * (`size` is its height as a share of the artboard's shorter side), keeping the
 * shape's own proportions.
 */
export function shapeLayer(document: DesignDocument, item: LibraryShape, options: LayerOptions & { size?: number; center?: [number, number] } = {}): DesignObject {
  const canvasW = document.canvas.width || 1080, canvasH = document.canvas.height || 1350
  const sizePx = Math.min(canvasW, canvasH) * (options.size ?? (item.native === 'line' || item.open ? 0.12 : 0.3))
  let heightPx = sizePx, widthPx = sizePx * item.aspect
  // Wide shapes (ribbons, lines) are sized by width instead, so they don't run off the artboard.
  const maxW = canvasW * 0.8
  if (widthPx > maxW) { heightPx *= maxW / widthPx; widthPx = maxW }
  const width = (widthPx / canvasW) * 100, height = (heightPx / canvasH) * 100
  const [cx, cy] = options.center ?? [50, 50]
  const bounds = options.bounds ?? { x: cx - width / 2, y: cy - height / 2, width, height }
  const shared = { ...options, bounds, name: options.name ?? item.name }
  if (item.native === 'rect' || item.native === 'rounded') {
    const layer = makeLayer(document, 'rect', shared)
    layer.style.borderRadius = item.native === 'rounded' ? Math.round(heightPx * 0.18) : 0
    return layer
  }
  if (item.native === 'ellipse') return makeLayer(document, 'circle', shared)
  if (item.native === 'line') return makeLayer(document, 'line', shared)
  return makeLayer(document, 'path', { ...shared, points: item.points, closed: !item.open })
}

/** Filled shapes that can be joined to or cut from each other: not lines, pictures or colour glows. */
export function canCombine(object: DesignObject) {
  if (object.kind !== 'shape' || !object.transform.bounds || object.style.fx?.aura) return false
  return object.geometry?.type !== 'line' && !(object.geometry?.type === 'path' && object.geometry.closed === false)
}
