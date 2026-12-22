import { SecureImage } from '../secure/SecureMedia'
import { Trash2, Plus } from '../ui/icons'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { themeColor } from '../../lib/themes/themes'
import { Circle, Ellipse, Group, Image as KonvaImage, Layer, Line, Rect, Shape, Stage, Text, TextPath, Transformer } from 'react-konva'
import { sharedRange, snapDrag, unionRect } from '../../lib/smart-guides'
import Konva from 'konva'
import { compositeOf, gradientProps, motionAt, needsFilters, playLength, shadowProps } from '../../lib/canvas-fx'
import type { DesignDocument, DesignObject, PercentBox } from '../../core/design-document'
import { resolveFamily } from '../../lib/fonts'
import { duotoneFilter, recolorFilter } from '../../lib/image-colors'
import { TextAlignControls, type HorizontalAlign, type VerticalAlign } from './TextAlignControls'
import { fitFontSize } from '../../lib/text-fit'
import { KEEP_ON_ARTBOARD } from '../../core/constraint-engine'
import { curvePath, longShadowSteps } from '../../lib/text-effects'
import { coverCrop, maskOutline, traceOutline } from '../../lib/photo-masks'
import { paintAura } from '../../lib/color-glow'
import { canvasWheel } from '../../lib/canvas-navigation'

/** Phones and tablets: a finger, not a mouse, moves the handles. */
const TOUCH_SCREEN = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true

/**
 * The editable canvas.
 *
 * Percent bounds are the document's coordinate space; everything here converts to
 * display pixels and back, so a layer keeps its meaning whatever the viewport.
 *
 * One Konva `Layer` per object would be the literal reading of the plan, but each
 * Konva Layer is its own canvas plus its own hit graph, so a ten-layer flyer would
 * pay ten canvases for no gain. Compositing order is what matters, and that comes
 * from sorting children inside a single content Layer. The Transformer lives in a
 * separate overlay Layer so its handles are never clipped by a layer's own bounds.
 */

/** The artboard's shorter side never draws smaller than this; both sides shrink together. */
const MIN_DISPLAY_SIZE = 96

export type LayerCanvasProps = {
  document: DesignDocument
  /** Resolved pixels per `content.assetRef`; missing entries render as empty. */
  images: Record<string, HTMLImageElement>
  /**
   * The flat flyer, shown until the layers have pixels of their own. Without it a
   * freshly opened project is a set of dashed boxes, which reads as broken rather
   * than as "press Make it editable".
   */
  fallbackBoxes?: Record<string, PercentBox>
  fallbackImage?: HTMLImageElement | null
  selectedId: string | null
  /** Every selected layer (the primary one last). */
  selectedIds?: string[]
  /**
   * `toggle` adds or removes (Shift-click); `exact` picks one layer inside a
   * group (Alt-click) instead of the whole group.
   */
  onSelect: (objectId: string | null, mode?: 'replace' | 'toggle', exact?: boolean) => void
  /** A selection box: every layer it touches (added to the selection with Shift). */
  onSelectMany?: (objectIds: string[], additive: boolean) => void
  /** Several layers moved, resized or rotated together: one undo step. */
  onGeometryChangeMany?: (changes: Array<{ objectId: string; bounds: PercentBox; rotation: number }>) => void
  /** `fontScale`: a text layer resized from a corner scales its type with it. */
  onGeometryChange: (objectId: string, bounds: PercentBox, rotation: number, fontScale?: number) => void
  missingFonts: ReadonlySet<string>
  className?: string
  /** Filled with the Konva stage, for exporting the design as an image. */
  stageRef?: React.MutableRefObject<Konva.Stage | null>
  viewportRef?: React.RefObject<HTMLDivElement | null>
  /** Double-click on a layer: the editor focuses its text, like Figma. */
  onEditText?: (objectId: string) => void
  /** Pen tool: while active, clicks add points instead of selecting layers. */
  penActive?: boolean
  /** The path being drawn, in canvas percent. */
  penPoints?: [number, number][]
  onPenPoint?: (point: [number, number]) => void
  /** Zoom relative to the scale set when the design opens or Fit is used. */
  zoom?: number
  /** Alt/Ctrl/Cmd + wheel or a pinch asks for a new zoom. */
  onZoomChange?: (zoom: number) => void
  /** Reports display pixels per document pixel, for the "@ 90%" readouts. */
  onDisplayScale?: (scale: number) => void
  /** The name shown above the artboard, like a design app's artboard title. */
  artboardLabel?: string
  /** Magic Layers at work: a scanning shimmer over this part of the canvas. */
  scanning?: { frame: PercentBox; label: string; progress: number } | null
  /** Playback start (performance.now()), or null when the design is still. */
  playing?: number | null
  onPlaybackEnd?: () => void
  /** Filled with a way to put the design at one moment of its animation (null: as it is when still), for exports. */
  poseRef?: { current: ((t: number | null) => void) | null }
  /** Typing in a text layer on the canvas. */
  onTextChange?: (objectId: string, text: string) => void
  /** Alignment from the floating text toolbar on the canvas. */
  onTextAlign?: (objectId: string, patch: { textAlign?: HorizontalAlign; verticalAlign?: VerticalAlign }) => void
  /** Right-click on a layer, at screen coordinates. */
  onContextMenu?: (objectId: string, x: number, y: number) => void
  /** Dragging an artboard edge: the new size in pixels, and pixels added on the left and top. */
  onArtboardResize?: (size: { width: number; height: number; left: number; top: number }) => void
  /** The design's other pages, drawn as artboards beside this one. */
  otherArtboards?: { before: SideArtboard[]; after: SideArtboard[] }
  /** The "+" tile after the last artboard. */
  onAddArtboard?: () => void
  /** Deletes this artboard (shown when the design has more than one). */
  onDeleteArtboard?: () => void
  /** Changes whenever the view should centre this artboard again (Fit). */
  recenterKey?: number
}

export type SideArtboard = { id: string; label: string; width: number; height: number; preview?: string | null; onOpen: () => void; onDelete?: () => void }

type ArtboardEdge = { x: -1 | 0 | 1; y: -1 | 0 | 1 }
const ARTBOARD_EDGES: Array<ArtboardEdge & { cursor: string; name: string }> = [
  { x: 1, y: 0, cursor: 'ew-resize', name: 'right' }, { x: -1, y: 0, cursor: 'ew-resize', name: 'left' },
  { x: 0, y: 1, cursor: 'ns-resize', name: 'bottom' }, { x: 0, y: -1, cursor: 'ns-resize', name: 'top' },
  { x: 1, y: 1, cursor: 'nwse-resize', name: 'bottom right' }, { x: -1, y: -1, cursor: 'nwse-resize', name: 'top left' },
  { x: 1, y: -1, cursor: 'nesw-resize', name: 'top right' }, { x: -1, y: 1, cursor: 'nesw-resize', name: 'bottom left' },
]
const ARTBOARD_GAP = 56

/** Room around the artboard: the padding on each side and the label above it. */
const FRAME_PADDING = 28
/** Panning stops when this much of the artboards is still in view. */
const PAN_KEEP_VISIBLE = 96
const LABEL_HEIGHT = 18

function parseAspectRatio(value: string) {
  const match = /^\s*(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)\s*$/.exec(value || '')
  if (!match) return null
  const width = Number(match[1])
  const height = Number(match[2])
  if (!width || !height) return null
  return width / height
}

function documentAspect(document: DesignDocument, backgroundImage: HTMLImageElement | undefined) {
  if (document.canvas.width && document.canvas.height) return document.canvas.width / document.canvas.height
  const declared = parseAspectRatio(document.canvas.aspectRatio)
  if (declared) return declared
  if (backgroundImage?.naturalWidth && backgroundImage.naturalHeight) {
    return backgroundImage.naturalWidth / backgroundImage.naturalHeight
  }
  return 1
}

let measuringContext: CanvasRenderingContext2D | null | undefined

function measureContext() {
  if (measuringContext === undefined) {
    measuringContext = typeof document !== 'undefined'
      ? document.createElement('canvas').getContext('2d')
      : null
  }
  return measuringContext
}

/**
 * Font size in display pixels. A declared size is the person's choice and is
 * honoured; a missing one is fitted so the whole text shows inside its box.
 */
function resolvedFontSize(
  object: DesignObject,
  box: { width: number; height: number },
  scale: number,
  fontFamily: string,
  bold: boolean,
) {
  const declared = object.style.fontSize
  if (declared && declared > 0) return declared * scale

  const text = object.content.text || ''
  const context = measureContext()
  // Without a canvas to measure on, a size from the height still renders something.
  if (!context || !text.trim()) return Math.max(8, box.height * 0.62)

  // Letter spacing is stored in design pixels, like the size; the stage is scaled.
  const letterSpacing = (object.style.letterSpacing ?? 0) * scale
  return fitFontSize({
    text,
    width: box.width,
    height: box.height,
    lineHeight: object.style.lineHeight || 1.2,
    maxSize: Math.max(8, box.height * 0.9),
    measure: (value, size) => {
      context.font = `${bold ? 'bold ' : ''}${size}px "${fontFamily}"`
      return context.measureText(value).width + letterSpacing * value.length
    },
  })
}

/** The text as shown: letter case is a display setting, the words stay as typed. */
function shownText(object: DesignObject) {
  const text = object.content.text || ''
  switch (object.style.typography?.case) {
    case 'upper': return text.toUpperCase()
    case 'lower': return text.toLowerCase()
    case 'title': return text.toLowerCase().replace(/(^|[\s\-/(])(\p{L})/gu, (_, lead: string, letter: string) => lead + letter.toUpperCase())
    default: return text
  }
}

/**
 * Typewriter playback: shows the first `fraction` of the text, across every
 * paragraph block when paragraph spacing splits it into several.
 */
function revealText(group: Konva.Group, object: DesignObject, fraction: number) {
  const nodes = group.find('Text') as Konva.Text[]
  if (!nodes.length) return
  const shown = shownText(object)
  const parts = nodes.length > 1 ? shown.split('\n') : [shown]
  let budget = Math.round(shown.replace(/\n/g, '').length * fraction)
  nodes.forEach((node, index) => {
    const part = parts[index] ?? ''
    node.text(part.slice(0, Math.max(0, budget)))
    budget -= part.replace(/\n/g, '').length
  })
}

/** Konva's fontStyle: italic and the weight together ("italic 700"). */
function konvaFontStyle(object: DesignObject, bold: boolean) {
  const weight = /^\d{3}$/.test(object.style.fontWeight || '') ? object.style.fontWeight! : bold ? 'bold' : 'normal'
  return object.style.typography?.italic ? `italic ${weight}` : weight
}

function textDecoration(object: DesignObject) {
  const typography = object.style.typography
  return [typography?.underline ? 'underline' : '', typography?.strike ? 'line-through' : ''].filter(Boolean).join(' ')
}

/**
 * Konva draws pictures with the canvas's default (low) smoothing, which turns a
 * 4K picture shown at a few hundred pixels soft and jagged. Asking for high
 * quality resampling keeps its text and edges crisp on screen and in exports.
 */
function smoothImage(context: Konva.Context, shape: Konva.Shape) {
  const native = (context as unknown as { _context: CanvasRenderingContext2D })._context
  native.imageSmoothingEnabled = true
  native.imageSmoothingQuality = 'high'
  ;(shape as unknown as { _sceneFunc: (context: Konva.Context) => void })._sceneFunc(context)
}

/**
 * The layer's drawing, with pixel filters (blur, brightness, contrast,
 * saturation, black and white) when it has any. Filters need a cached bitmap,
 * so it is re-cached whenever what it draws changes.
 */
function FilteredGroup({ object, pixelScale: scale, children, ...rest }: { object: DesignObject; pixelScale: number; children: React.ReactNode } & Konva.ContainerConfig) {
  const ref = useRef<Konva.Group | null>(null)
  const fx = object.style.fx
  const active = needsFilters(fx)
  useEffect(() => {
    const node = ref.current
    if (!node) return
    if (!active) { node.clearCache(); node.filters([]); node.getLayer()?.batchDraw(); return }
    const filters: Array<typeof Konva.Filters.Blur> = []
    if ((fx?.blur ?? 0) > 0) filters.push(Konva.Filters.Blur)
    if (fx?.brightness) filters.push(Konva.Filters.Brighten)
    if (fx?.contrast) filters.push(Konva.Filters.Contrast)
    if (fx?.saturation) filters.push(Konva.Filters.HSL)
    if (fx?.grayscale) filters.push(Konva.Filters.Grayscale)
    // Picture colours: swaps first, then duotone over the result.
    if (fx?.recolor?.length) filters.push(recolorFilter as unknown as typeof Konva.Filters.Blur)
    if (fx?.duotone && fx.duotone.amount > 0) filters.push(duotoneFilter as unknown as typeof Konva.Filters.Blur)
    node.setAttr('spydaRecolor', fx?.recolor ?? [])
    node.setAttr('spydaRecolorRange', fx?.recolorRange ?? 60)
    node.setAttr('spydaDuotone', fx?.duotone ?? null)
    node.filters(filters)
    node.blurRadius(Math.round((fx?.blur ?? 0) * scale))
    node.brightness(fx?.brightness ?? 0)
    node.contrast(fx?.contrast ?? 0)
    node.saturation(fx?.saturation ?? 0)
    // Room around the drawing so a blur or a shadow is not clipped by the cache.
    const pad = Math.ceil((fx?.blur ?? 0) * scale * 2 + (fx?.shadow ? (fx.shadow.blur + Math.abs(fx.shadow.x) + Math.abs(fx.shadow.y)) * scale : 0)) + 4
    // Recoloured pictures cache at a higher resolution so exports stay sharp.
    const colourWork = Boolean(fx?.recolor?.length || fx?.duotone)
    try { node.cache({ offset: pad, pixelRatio: colourWork ? Math.min(3, Math.max(2, (window.devicePixelRatio || 1) * 1.5)) : Math.min(2, window.devicePixelRatio || 1) }) } catch { /* an empty group has nothing to cache */ }
    node.getLayer()?.batchDraw()
  })
  return <Group ref={ref} {...rest}>{children}</Group>
}

function usesTextMetrics(object: DesignObject) {
  return object.kind === 'text' || object.kind === 'action'
}

function isVisible(object: DesignObject) {
  return !object.status.removed && object.status.visible
}

function drawOrder(document: DesignDocument) {
  return [...document.objects]
    .filter(isVisible)
    .sort((left, right) => {
      if (left.kind === 'background' && right.kind !== 'background') return -1
      if (right.kind === 'background' && left.kind !== 'background') return 1
      return left.zIndex - right.zIndex
    })
}

function isLocked(object: DesignObject) {
  return object.protection.locked
}

/** Protected, or pinned in place by the person (the lock in the layer list). */
function isPinned(object: DesignObject) {
  return object.protection.locked || object.constraints.lockPosition
}

/** The layer frame in artboard coordinates, including its rotation. */
function frameRect(node: Konva.Group) {
  const transform = node.getTransform()
  const w = node.width(), h = node.height()
  const corners = [
    transform.point({ x: 0, y: 0 }),
    transform.point({ x: w, y: 0 }),
    transform.point({ x: 0, y: h }),
    transform.point({ x: w, y: h }),
  ]
  const xs = corners.map(point => point.x)
  const ys = corners.map(point => point.y)
  const x = Math.min(...xs), y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

export default function LayerCanvas({
  document,
  images,
  fallbackImage, fallbackBoxes,
  selectedId,
  selectedIds: selectedIdsProp,
  onSelect,
  onSelectMany,
  onGeometryChangeMany,
  onGeometryChange,
  missingFonts,
  className,
  stageRef,
  viewportRef,
  onEditText,
  penActive = false,
  penPoints = [],
  onPenPoint,
  zoom = 1,
  onArtboardResize,
  otherArtboards,
  onAddArtboard,
  recenterKey = 0,
  onDeleteArtboard,
  onZoomChange,
  onDisplayScale,
  artboardLabel,
  scanning = null,
  playing = null,
  poseRef,
  onPlaybackEnd,
  onTextChange,
  onTextAlign,
  onContextMenu,
}: LayerCanvasProps) {
  const localViewport = useRef<HTMLDivElement | null>(null)
  const containerRef = viewportRef ?? localViewport
  const transformerRef = useRef<Konva.Transformer | null>(null)
  const nodeRefs = useRef(new Map<string, Konva.Group>())
  const motionRefs = useRef(new Map<string, Konva.Group>())
  const [viewport, setViewport] = useState({ width: 0, height: 0 })
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  // How the on-canvas text box opens: double-click selects all the text; a
  // click on a selected box or typing puts the caret at the end (after the
  // typed character).
  const editStartRef = useRef<{ caret: 'all' | 'end'; seed?: string }>({ caret: 'all' })
  const [guides, setGuides] = useState<{ v: number[]; h: number[] }>({ v: [], h: [] })
  const anchorRef = useRef<string | null>(null)
  const selectedIds = useMemo(() => selectedIdsProp ?? (selectedId ? [selectedId] : []), [selectedId, selectedIdsProp])
  const many = selectedIds.length > 1
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number; additive: boolean } | null>(null)
  const lastGroupCommit = useRef(0)

  const backgroundImage = useMemo(() => {
    const background = document.objects.find(object => object.kind === 'background' && isVisible(object))
    return background?.content.assetRef ? images[background.content.assetRef] : undefined
  }, [document.objects, images])

  const aspect = documentAspect(document, backgroundImage ?? fallbackImage ?? undefined)

  useLayoutEffect(() => {
    const element = containerRef.current
    if (!element) return

    const measure = () => setViewport({ width: element.clientWidth, height: element.clientHeight })
    measure()

    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // Keep the editor's scale when the window, panels or artboard are resized.
  // The Smart Resize preview continues to fit its preview panel automatically.
  const baseWidth = document.canvas.width || backgroundImage?.naturalWidth || fallbackImage?.naturalWidth || 1000
  const fittedScale = useMemo(() => {
    // A container that has not been given a height yet still has a width, and
    // falling back to the ratio keeps the Stage mounted instead of leaving an
    // empty panel that never recovers.
    const roomX = Math.max(0, viewport.width - FRAME_PADDING * 2)
    const roomY = Math.max(0, viewport.height - FRAME_PADDING * 2 - (artboardLabel ? LABEL_HEIGHT : 0))
    const available = roomY || (roomX ? roomX / aspect : 0)
    return Math.min(roomX, available * aspect) / baseWidth
  }, [artboardLabel, aspect, baseWidth, viewport.height, viewport.width])

  const [fit, setFit] = useState<{ id: string; key: number; scale: number } | null>(null)
  const currentFit = fit?.id === document.id && fit.key === recenterKey ? fit : null
  useLayoutEffect(() => {
    if (onZoomChange && !currentFit && fittedScale > 0) {
      setFit({ id: document.id, key: recenterKey, scale: fittedScale })
    }
  }, [onZoomChange, currentFit, fittedScale, document.id, recenterKey])

  const scale = (onZoomChange ? currentFit?.scale ?? fittedScale : fittedScale) * zoom
  // Clamping width and height separately squashed a zoomed-out page into a
  // square and cropped its content; one floor for the scale keeps its shape.
  const shownScale = scale > 0 ? Math.max(scale, MIN_DISPLAY_SIZE / Math.min(baseWidth, baseWidth / aspect)) : 0
  const display = shownScale > 0 ? {
    width: Math.floor(baseWidth * shownScale),
    height: Math.floor(baseWidth * shownScale / aspect),
    scale: shownScale,
  } : { width: 0, height: 0, scale: 1 }

  useEffect(() => {
    if (display.width) onDisplayScale?.(display.scale)
  }, [display.scale, display.width, onDisplayScale])

  // Measure relative to the active artboard, independent of padding and neighbouring pages.
  const artboardRef = useRef<HTMLDivElement | null>(null)
  const wheelAnchor = useRef<{ x: number; y: number; clientX: number; clientY: number } | null>(null)
  const centre = useRef({ x: 0.5, y: 0.5 })
  // Only scrolling the person does moves the remembered centre. When the
  // panels settle and the view resizes, the browser clamps the scroll on its
  // own; taking that as a pan is what opened designs off-centre.
  const lastInput = useRef(0)
  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const mark = () => { lastInput.current = performance.now() }
    const markDrag = (event: PointerEvent) => { if (event.buttons) mark() }
    element.addEventListener('wheel', mark, { passive: true })
    element.addEventListener('pointerdown', mark)
    element.addEventListener('pointermove', markDrag)
    element.addEventListener('touchmove', mark, { passive: true })
    window.addEventListener('keydown', mark)
    return () => {
      element.removeEventListener('wheel', mark)
      element.removeEventListener('pointerdown', mark)
      element.removeEventListener('pointermove', markDrag)
      element.removeEventListener('touchmove', mark)
      window.removeEventListener('keydown', mark)
    }
  }, [containerRef])
  const rememberCentre = useCallback(() => {
    const element = containerRef.current, box = artboardRef.current?.getBoundingClientRect()
    if (!element || !box?.width || !box.height) return
    const view = element.getBoundingClientRect()
    centre.current = {
      x: (view.left + element.clientWidth / 2 - box.left) / box.width,
      y: (view.top + element.clientHeight / 2 - box.top) / box.height,
    }
  }, [containerRef])
  useLayoutEffect(() => {
    const element = containerRef.current, box = artboardRef.current?.getBoundingClientRect()
    if (!element || !box) return
    const view = element.getBoundingClientRect()
    const anchor = wheelAnchor.current
    wheelAnchor.current = null
    const point = anchor ?? centre.current
    element.scrollLeft += box.left + point.x * box.width - (anchor?.clientX ?? view.left + element.clientWidth / 2)
    element.scrollTop += box.top + point.y * box.height - (anchor?.clientY ?? view.top + element.clientHeight / 2)
    rememberCentre()
  }, [display.width, display.height, zoom, viewport.width, viewport.height, rememberCentre, containerRef])

  // Opening a page, or Fit, puts this artboard in the middle of the view.
  useLayoutEffect(() => {
    const element = containerRef.current, board = artboardRef.current
    if (!element || !board) return
    const view = element.getBoundingClientRect(), box = board.getBoundingClientRect()
    element.scrollLeft += box.left + box.width / 2 - (view.left + element.clientWidth / 2)
    element.scrollTop += box.top + box.height / 2 - (view.top + element.clientHeight / 2)
    rememberCentre()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recenterKey, document.id, Boolean(display.width), otherArtboards?.before.length])

  // The middle mouse button pans the view without moving layers.
  const [panning, setPanning] = useState(false)
  const startPan = useCallback((event: React.PointerEvent) => {
    const element = containerRef.current
    if (!element) return
    event.preventDefault()
    event.stopPropagation()
    const start = { x: event.clientX, y: event.clientY, left: element.scrollLeft, top: element.scrollTop }
    setPanning(true)
    const move = (next: PointerEvent) => {
      element.scrollLeft = start.left - (next.clientX - start.x)
      element.scrollTop = start.top - (next.clientY - start.y)
    }
    const end = () => {
      setPanning(false)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }, [])

  // Pulling an artboard edge: a live outline with its size, applied on release.
  const [artboardDraft, setArtboardDraft] = useState<{ width: number; height: number; left: number; top: number } | null>(null)
  const startArtboardResize = useCallback((event: React.PointerEvent, edge: ArtboardEdge) => {
    if (!onArtboardResize || !document.canvas.width || !document.canvas.height) return
    event.preventDefault()
    event.stopPropagation()
    const startW = document.canvas.width, startH = document.canvas.height
    const ratio = startW / startH
    const start = { x: event.clientX, y: event.clientY }
    let draft = { width: startW, height: startH, left: 0, top: 0 }
    const move = (next: PointerEvent) => {
      const dx = (next.clientX - start.x) / display.scale, dy = (next.clientY - start.y) / display.scale
      let width = edge.x ? startW + dx * edge.x * (next.altKey ? 2 : 1) : startW
      let height = edge.y ? startH + dy * edge.y * (next.altKey ? 2 : 1) : startH
      if (next.shiftKey && edge.x && edge.y) {
        if (Math.abs(width / startW) > Math.abs(height / startH)) height = width / ratio
        else width = height * ratio
      }
      width = Math.round(Math.min(8000, Math.max(64, width)))
      height = Math.round(Math.min(8000, Math.max(64, height)))
      // Alt grows both sides; otherwise the opposite edge stays where it is.
      const left = next.altKey && edge.x ? Math.round((width - startW) / 2) : edge.x === -1 ? width - startW : 0
      const top = next.altKey && edge.y ? Math.round((height - startH) / 2) : edge.y === -1 ? height - startH : 0
      draft = { width, height, left, top }
      setArtboardDraft(draft)
    }
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      setArtboardDraft(null)
      if (draft.width !== startW || draft.height !== startH) onArtboardResize(draft)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }, [display.scale, document.canvas.height, document.canvas.width, onArtboardResize])

  // Pinch arrives as Ctrl + wheel. Keep the design point beneath the cursor stationary.
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  useEffect(() => {
    const element = containerRef.current
    if (!element || !onZoomChange) return
    const onWheel = (event: WheelEvent) => {
      if (event.defaultPrevented) return
      const action = canvasWheel(event, zoomRef.current, element.clientWidth)
      if (!action) return
      if (action.kind === 'pan') {
        event.preventDefault()
        element.scrollLeft += action.left
        return
      }
      event.preventDefault()
      if (action.zoom === zoomRef.current) return
      const box = artboardRef.current?.getBoundingClientRect()
      if (box?.width && box.height && event.clientX >= box.left && event.clientX <= box.right
          && event.clientY >= box.top && event.clientY <= box.bottom) {
        wheelAnchor.current = {
          x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height,
          clientX: event.clientX, clientY: event.clientY,
        }
      } else wheelAnchor.current = null
      zoomRef.current = action.zoom
      onZoomChange(action.zoom)
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [onZoomChange, containerRef])

  const toPercent = useCallback((pixels: number, total: number) => {
    if (!total) return 0
    // Layers may sit partly past the artboard edge, so this is not clamped.
    return (pixels / total) * 100
  }, [])

  const selectedObject = selectedId
    ? document.objects.find(object => object.id === selectedId && isVisible(object)) ?? null
    : null

  /**
   * Reattaching on every render keeps the handles on the right node, and removing
   * them entirely for a locked layer is the point: a protected layer must not
   * look like something you can drag.
   */
  useEffect(() => {
    const transformer = transformerRef.current
    if (!transformer) return
    const nodes = selectedIds
      .map(id => document.objects.find(object => object.id === id && isVisible(object)))
      .filter((object): object is DesignObject => Boolean(object) && !isPinned(object!) && object!.kind !== 'background')
      .map(object => nodeRefs.current.get(object.id))
      .filter((node): node is Konva.Group => Boolean(node))
    transformer.nodes(nodes)
    transformer.getLayer()?.batchDraw()
  }, [selectedIds, document.objects, display.width])

  const commitGeometry = useCallback((object: DesignObject, node: Konva.Group) => {
    const bounds = object.transform.bounds
    if (!bounds) return

    const scaleX = node.scaleX()
    const scaleY = node.scaleY()
    node.scaleX(1)
    node.scaleY(1)

    const widthPx = Math.max(1, node.width() * scaleX)
    const heightPx = Math.max(1, node.height() * scaleY)
    const rotation = node.rotation()

    // A corner drag on text scales the type (like Canva); a side drag reflows it.
    const corner = /^(top|bottom)-(left|right)$/.test(anchorRef.current ?? '')
    const fontScale = usesTextMetrics(object) && corner && Math.abs(scaleX - scaleY) < 0.02 && Math.abs(scaleY - 1) > 0.005 ? scaleY : undefined
    anchorRef.current = null
    onGeometryChange(object.id, {
      x: toPercent(node.x(), display.width),
      y: toPercent(node.y(), display.height),
      width: toPercent(widthPx, display.width),
      height: toPercent(heightPx, display.height),
    }, rotation, fontScale)

    // Snap the node back to the document before React re-renders. If the intent is
    // rejected by a constraint the props never change, and the node would
    // otherwise keep the position the pointer left it in.
    node.position({ x: (bounds.x / 100) * display.width, y: (bounds.y / 100) * display.height })
    node.width((bounds.width / 100) * display.width)
    node.height((bounds.height / 100) * display.height)
    node.rotation(object.transform.rotation)
  }, [display.height, display.width, onGeometryChange, toPercent])

  /** Several layers changed together (a group drag or a multi-layer transform). */
  const commitMany = useCallback(() => {
    // Konva reports the end of a group drag once per layer; record it once.
    const now = performance.now()
    if (now - lastGroupCommit.current < 120) return
    lastGroupCommit.current = now
    const changes: Array<{ objectId: string; bounds: PercentBox; rotation: number }> = []
    for (const id of selectedIds) {
      const object = document.objects.find(item => item.id === id)
      const node = nodeRefs.current.get(id)
      const bounds = object?.transform.bounds
      if (!object || !node || !bounds || isPinned(object) || object.kind === 'background') continue
      const scaleX = node.scaleX(), scaleY = node.scaleY()
      node.scaleX(1); node.scaleY(1)
      changes.push({
        objectId: id,
        bounds: {
          x: toPercent(node.x(), display.width),
          y: toPercent(node.y(), display.height),
          width: toPercent(Math.max(1, node.width() * scaleX), display.width),
          height: toPercent(Math.max(1, node.height() * scaleY), display.height),
        },
        rotation: node.rotation(),
      })
      node.position({ x: (bounds.x / 100) * display.width, y: (bounds.y / 100) * display.height })
      node.width((bounds.width / 100) * display.width)
      node.height((bounds.height / 100) * display.height)
      node.rotation(object.transform.rotation)
    }
    if (changes.length) onGeometryChangeMany?.(changes)
  }, [display.height, display.width, document.objects, onGeometryChangeMany, selectedIds, toPercent])

  const clampWithinCanvas = useCallback((object: DesignObject) => {
    const bounds = object.transform.bounds
    return (position: { x: number; y: number }) => {
      if (!bounds || object.transform.rotation) return position
      const widthPx = (bounds.width / 100) * display.width
      const heightPx = (bounds.height / 100) * display.height
      if (object.constraints.stayInsideCanvas) {
        return {
          x: Math.min(Math.max(0, position.x), Math.max(0, display.width - widthPx)),
          y: Math.min(Math.max(0, position.y), Math.max(0, display.height - heightPx)),
        }
      }
      // Other layers may hang past the edge, but a strip always stays on the artboard.
      const keepX = Math.min(widthPx, (KEEP_ON_ARTBOARD / 100) * display.width)
      const keepY = Math.min(heightPx, (KEEP_ON_ARTBOARD / 100) * display.height)
      return {
        x: Math.min(Math.max(keepX - widthPx, position.x), display.width - keepX),
        y: Math.min(Math.max(keepY - heightPx, position.y), display.height - keepY),
      }
    }
  }, [display.height, display.width])

  /**
   * One layer or a whole selection, dragged with smart guides. Konva drags every
   * selected layer on its own, so the pressed one leads and the rest are placed
   * from it: the block keeps its shape and snaps as one.
   */
  const dragLeader = useRef<{ id: string; delta: { x: number; y: number } } | null>(null)
  const dragWithGuides = useCallback((object: DesignObject, event: MouseEvent | TouchEvent) => {
    const together = selectedIds.length > 1 && selectedIds.includes(object.id)
    const members = document.objects.flatMap(item => {
      const node = nodeRefs.current.get(item.id)
      const bounds = item.transform.bounds
      const moves = together ? selectedIds.includes(item.id) && isVisible(item) && !isPinned(item) && item.kind !== 'background' : item.id === object.id
      return node && bounds && moves ? [{ item, node, bounds, from: { x: (bounds.x / 100) * display.width, y: (bounds.y / 100) * display.height } }] : []
    })
    const own = members.find(member => member.item.id === object.id)
    if (!own) return
    dragLeader.current ??= { id: object.id, delta: { x: 0, y: 0 } }
    const leader = dragLeader.current
    if (leader.id === object.id) {
      const moving = new Set(members.map(member => member.item.id))
      const others = document.objects.flatMap(item => {
        const node = nodeRefs.current.get(item.id)
        return node && item.transform.bounds && isVisible(item) && item.kind !== 'background' && !moving.has(item.id) ? [frameRect(node)] : []
      })
      const { delta, guides: found } = snapDrag({
        start: unionRect(members.map(({ node, from }) => {
          const rect = frameRect(node)
          return { ...rect, x: rect.x - node.x() + from.x, y: rect.y - node.y() + from.y }
        })),
        raw: { x: own.node.x() - own.from.x, y: own.node.y() - own.from.y },
        others,
        artboard: display,
        range: sharedRange(members.map(({ item, from }) => {
          // The clamp's own limits, read by asking for a position far past each edge.
          const clamp = clampWithinCanvas(item), low = clamp({ x: -1e6, y: -1e6 }), high = clamp({ x: 1e6, y: 1e6 })
          return { minX: low.x - from.x, maxX: high.x - from.x, minY: low.y - from.y, maxY: high.y - from.y }
        })),
        axisOnly: event.shiftKey,
        free: event.altKey,
      })
      leader.delta = delta
      setGuides(found)
    }
    for (const { node, from } of members) node.position({ x: from.x + leader.delta.x, y: from.y + leader.delta.y })
  }, [clampWithinCanvas, display, document.objects, selectedIds])

  // Playback: every layer's motion group follows its entrance and loop.
  const pose = useCallback((t: number | null) => {
    if (t == null) {
      for (const [id, group] of motionRefs.current) {
        group.setAttrs({ x: group.offsetX(), y: group.offsetY(), scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 })
        const object = document.objects.find(item => item.id === id)
        if (object?.style.fx?.enter?.type === 'typewriter') revealText(group, object, 1)
      }
      return
    }
    const travel = Math.max(24, display.height * 0.08)
    for (const object of document.objects) {
      const group = motionRefs.current.get(object.id)
      if (!group) continue
      const m = motionAt(object.style.fx, t, travel)
      group.setAttrs({ x: group.offsetX() + m.dx, y: group.offsetY() + m.dy, scaleX: m.scaleX, scaleY: m.scaleY, rotation: m.rotation, opacity: m.opacity })
      if (object.style.fx?.enter?.type === 'typewriter') revealText(group, object, m.reveal)
    }
  }, [display.height, document.objects])
  useEffect(() => {
    if (!poseRef) return
    poseRef.current = pose
    return () => { poseRef.current = null }
  }, [pose, poseRef])

  useEffect(() => {
    if (playing == null) {
      pose(null)
      motionRefs.current.values().next().value?.getLayer()?.batchDraw()
      return
    }
    const length = playLength(document.objects)
    let frame = 0
    const tick = () => {
      const t = (performance.now() - playing) / 1000
      pose(t)
      motionRefs.current.values().next().value?.getLayer()?.batchDraw()
      if (t >= length) { onPlaybackEnd?.(); return }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [document.objects, onPlaybackEnd, playing, pose])

  // A selection box released outside the canvas is cancelled, never left hanging.
  useEffect(() => {
    if (!marquee) return
    const up = (event: MouseEvent) => { if ((event.target as HTMLElement | null)?.tagName !== 'CANVAS') setMarquee(null) }
    window.addEventListener('mouseup', up)
    return () => window.removeEventListener('mouseup', up)
  }, [marquee])

  // Leaving the layer being typed into ends the editing.
  useEffect(() => {
    if (editingId && editingId !== selectedId) setEditingId(null)
  }, [editingId, selectedId])

  // With one text box selected, typing writes into it straight away (Enter
  // opens it too), rather than reaching the editor's one-key shortcuts.
  const typingTarget = !many && selectedId ? document.objects.find(object => object.id === selectedId) ?? null : null
  const typingTargetId = typingTarget && usesTextMetrics(typingTarget) && !isLocked(typingTarget) && onTextChange ? typingTarget.id : null
  useEffect(() => {
    if (!typingTargetId || editingId) return
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return
      const printable = event.key.length === 1
      if (!printable && event.key !== 'Enter') return
      event.preventDefault()
      event.stopImmediatePropagation()
      editStartRef.current = { caret: 'end', seed: printable ? event.key : undefined }
      setEditingId(typingTargetId)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [typingTargetId, editingId])

  if (!display.width || !display.height) {
    return <div ref={containerRef} className={className} aria-busy="true" />
  }

  const editingObject = editingId ? document.objects.find(object => object.id === editingId) ?? null : null
  const hoveredObject = hoveredId && !selectedIds.includes(hoveredId) ? document.objects.find(object => object.id === hoveredId && isVisible(object)) ?? null : null

  return (
    <div
      ref={containerRef}
      onScroll={() => { if (panning || performance.now() - lastInput.current < 1000) rememberCentre() }}
      onPointerDownCapture={event => {
        if (event.button === 1) startPan(event)
      }}
      onAuxClick={event => event.preventDefault()}
      onPointerDown={event => {
        // The grey workspace around the artboard (anything that is not the canvas
        // itself or the text being typed) clears the selection, like any design app.
        const target = event.target as HTMLElement
        if (target.tagName !== 'CANVAS' && target.tagName !== 'TEXTAREA') { setEditingId(null); onSelect(null) }
      }}
      onContextMenu={event => event.preventDefault()}
      className={`${onZoomChange ? 'overflow-auto [scrollbar-gutter:stable] [scrollbar-width:thin] [overflow-anchor:none]' : 'overflow-hidden'} overscroll-contain ${panning ? 'cursor-grabbing [&_*]:!cursor-grabbing' : ''} ${className ?? ''}`}
    >
      {/* Give the editor room to pan even when the entire artboard fits. Half a view
          of padding left only the artboard's own width to scroll, so a zoomed-out
          flyer could barely move; this lets it travel until PAN_KEEP_VISIBLE is left. */}
      <div className="flex h-max min-h-full w-max min-w-full" style={{
        paddingInline: onZoomChange ? Math.max(FRAME_PADDING, viewport.width - PAN_KEEP_VISIBLE) : FRAME_PADDING,
        paddingBlock: onZoomChange ? Math.max(FRAME_PADDING, viewport.height - PAN_KEEP_VISIBLE) : FRAME_PADDING,
      }}>
      <div className="m-auto flex items-start" style={{ gap: ARTBOARD_GAP }}>
      {otherArtboards?.before.map(board => <SideArtboardTile key={board.id} board={board} scale={display.scale} />)}
      <div>
      {artboardLabel ? (
        <div className="flex items-center gap-1" style={{ height: LABEL_HEIGHT, width: display.width }}>
          <p className="min-w-0 flex-1 truncate text-[10px] font-medium text-primary/90">
            {artboardDraft ? `Artboard · ${artboardDraft.width} × ${artboardDraft.height}` : artboardLabel}
          </p>
          {onDeleteArtboard ? (
            <button
              type="button"
              onClick={onDeleteArtboard}
              onPointerDown={event => event.stopPropagation()}
              aria-label="Delete this artboard"
              title="Delete this artboard"
              className="-mt-1 grid h-4 w-4 shrink-0 place-items-center rounded text-muted-foreground transition-colors hover:bg-red-500/15 hover:text-red-300"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          ) : null}
          {onAddArtboard ? (
            // Opposite the label, at the artboard's top-right corner: a new page the same size.
            <button
              type="button"
              onClick={onAddArtboard}
              onPointerDown={event => event.stopPropagation()}
              aria-label="Add an artboard"
              title="Add an artboard (a new page the same size)"
              className="-mt-1 ml-1 grid h-7 w-7 shrink-0 place-items-center text-primary transition-[color,transform] hover:scale-110 hover:text-white active:scale-95 [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9"
            >
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="h-[18px] w-[18px]"><path d="M12 4.5v15M4.5 12h15" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" /></svg>
            </button>
          ) : null}
        </div>
      ) : null}
      <div ref={artboardRef} className="group/artboard relative touch-none rounded-[14px] shadow-[0_0_0_1px_rgba(255,255,255,0.07),0_24px_70px_rgba(0,0,0,0.55)] [&_.konvajs-content]:overflow-hidden [&_.konvajs-content]:rounded-[14px]" style={{ width: display.width, height: display.height }}>
      <Stage
        ref={node => { if (stageRef) stageRef.current = node }}
        width={display.width}
        height={display.height}
        onMouseDown={event => {
          const stage = event.target.getStage()
          if (penActive && stage) {
            const pointer = stage.getPointerPosition()
            if (pointer) onPenPoint?.([toPercent(pointer.x, display.width), toPercent(pointer.y, display.height)])
            return
          }
          if (event.target === stage && stage) {
            setEditingId(null)
            const pointer = stage.getPointerPosition()
            // A press on empty canvas starts a selection box; a plain click (no drag) still deselects.
            if (pointer && event.evt.button === 0) setMarquee({ x0: pointer.x, y0: pointer.y, x1: pointer.x, y1: pointer.y, additive: event.evt.shiftKey })
            else onSelect(null)
          }
        }}
        onMouseMove={event => {
          if (!marquee) return
          const pointer = event.target.getStage()?.getPointerPosition()
          if (pointer) setMarquee(current => (current ? { ...current, x1: pointer.x, y1: pointer.y } : current))
        }}
        onMouseUp={() => {
          if (!marquee) return
          const box = { x0: Math.min(marquee.x0, marquee.x1), y0: Math.min(marquee.y0, marquee.y1), x1: Math.max(marquee.x0, marquee.x1), y1: Math.max(marquee.y0, marquee.y1) }
          setMarquee(null)
          if (box.x1 - box.x0 < 4 && box.y1 - box.y0 < 4) { if (!marquee.additive) onSelect(null); return }
          const hit = document.objects.filter(object => {
            const b = object.transform.bounds
            if (!b || !isVisible(object) || object.kind === 'background' || isPinned(object)) return false
            const x = (b.x / 100) * display.width, y = (b.y / 100) * display.height
            const w = (b.width / 100) * display.width, h = (b.height / 100) * display.height
            return x < box.x1 && x + w > box.x0 && y < box.y1 && y + h > box.y0
          }).map(object => object.id)
          onSelectMany?.(hit, marquee.additive)
        }}
        onTouchStart={event => {
          const stage = event.target.getStage()
          if (penActive && stage) {
            const pointer = stage.getPointerPosition()
            if (pointer) onPenPoint?.([toPercent(pointer.x, display.width), toPercent(pointer.y, display.height)])
            return
          }
          if (event.target === stage) onSelect(null)
        }}
      >
        <Layer>
          {drawOrder(document).map(object => {
            const bounds = object.transform.bounds
            if (!bounds) return null

            const widthPx = (bounds.width / 100) * display.width
            const heightPx = (bounds.height / 100) * display.height
            const isBackground = object.kind === 'background'
            const locked = isLocked(object)
            const movable = !locked && !object.constraints.lockPosition && !isBackground
            const image = object.content.assetRef ? images[object.content.assetRef] : undefined
            const holdsPixels = object.kind === 'image' || object.kind === 'logo' || object.kind === 'icon'
            // Roundness and stroke are stored in document pixels; the stage is scaled.
            const radiusPx = Math.min((object.style.borderRadius ?? 0) * display.scale, widthPx / 2, heightPx / 2)
            const strokePx = object.style.strokeWidth != null ? object.style.strokeWidth * display.scale : 1
            // Until a layer has pixels of its own, its own region of the flat flyer
            // stands in. Cropping per layer rather than laying the whole flyer
            // underneath keeps every pixel drawn exactly once: a text layer over a
            // full-frame backdrop would appear twice, at the analyser's box and at
            // the source's original position, which reads as a broken editor.
            const source = image ?? (holdsPixels ? fallbackImage ?? undefined : undefined)
            const sample = fallbackBoxes?.[object.id] ?? bounds
            const crop = source && !image
              ? {
                x: (sample.x / 100) * source.naturalWidth,
                y: (sample.y / 100) * source.naturalHeight,
                width: Math.max(1, (sample.width / 100) * source.naturalWidth),
                height: Math.max(1, (sample.height / 100) * source.naturalHeight),
              }
              : image && object.legacy.resizeCover ? coverCrop(image.naturalWidth,image.naturalHeight,widthPx/heightPx,{zoom:1,x:Number(object.legacy.resizeFocus)||0,y:Number(object.legacy.resizeFocus)||0},object.style.fx?.focus)
              // A photo fills its box like a frame, never stretched: a swapped picture keeps the box, centred on its focal point.
              : image && object.kind === 'image' ? coverCrop(image.naturalWidth,image.naturalHeight,widthPx/Math.max(1,heightPx),{zoom:1,x:0,y:0},object.style.fx?.focus)
              : undefined

            return (
              <Group
                key={object.id}
                id={object.id}
                cutoutLayerId={object.id}
                x={(bounds.x / 100) * display.width}
                y={(bounds.y / 100) * display.height}
                width={widthPx}
                height={heightPx}
                rotation={object.transform.rotation}
                opacity={object.transform.opacity}
                draggable={movable}
                // A selection is kept on the artboard as one block instead.
                dragBoundFunc={many && selectedIds.includes(object.id) ? undefined : clampWithinCanvas(object)}
                listening={!isBackground && !penActive}
                ref={node => {
                  if (node) nodeRefs.current.set(object.id, node)
                  else nodeRefs.current.delete(object.id)
                }}
                onMouseDown={event => {
                  if (event.evt.button === 2) return
                  if (event.evt.shiftKey || event.evt.metaKey || event.evt.ctrlKey) { onSelect(object.id, 'toggle'); return }
                  // Pressing a layer that is already part of the selection keeps the selection, so it drags together.
                  if (!selectedIds.includes(object.id)) onSelect(object.id, 'replace', event.evt.altKey)
                }}
                onClick={event => {
                  // A click (no drag) on one layer of a multi-selection narrows it to that layer.
                  if (many && selectedIds.includes(object.id) && !event.evt.shiftKey && !event.evt.metaKey && !event.evt.ctrlKey) onSelect(object.id, 'replace', event.evt.altKey)
                }}
                onTouchStart={() => { if (!selectedIds.includes(object.id)) onSelect(object.id) }}
                onMouseEnter={() => { setHoveredId(object.id); const stage = nodeRefs.current.get(object.id)?.getStage(); if (stage) stage.container().style.cursor = movable ? 'move' : 'default' }}
                onMouseLeave={() => { setHoveredId(current => (current === object.id ? null : current)); const stage = nodeRefs.current.get(object.id)?.getStage(); if (stage) stage.container().style.cursor = 'default' }}
                onContextMenu={event => {
                  event.evt.preventDefault()
                  if (!selectedIds.includes(object.id)) onSelect(object.id)
                  onContextMenu?.(object.id, event.evt.clientX, event.evt.clientY)
                }}
                onDblClick={() => {
                  if (usesTextMetrics(object) && !locked) { editStartRef.current = { caret: 'all' }; setEditingId(object.id) }
                  onEditText?.(object.id)
                }}
                onDblTap={() => {
                  if (usesTextMetrics(object) && !locked) { editStartRef.current = { caret: 'all' }; setEditingId(object.id) }
                  onEditText?.(object.id)
                }}
                onDragMove={event => dragWithGuides(object, event.evt)}
                onDragEnd={() => {
                  dragLeader.current = null
                  setGuides({ v: [], h: [] })
                  if (many && selectedIds.includes(object.id)) { commitMany(); return }
                  const node = nodeRefs.current.get(object.id)
                  if (node) commitGeometry(object, node)
                }}
                onTransformEnd={() => {
                  if (many) return
                  const node = nodeRefs.current.get(object.id)
                  if (node) commitGeometry(object, node)
                }}
              >
                {/* Motion: playback moves this group about the layer's centre; at rest it changes nothing. */}
                <Group
                  ref={node => {
                    if (node) motionRefs.current.set(object.id, node)
                    else motionRefs.current.delete(object.id)
                  }}
                  x={widthPx / 2}
                  y={heightPx / 2}
                  offsetX={widthPx / 2}
                  offsetY={heightPx / 2}
                  opacity={editingId === object.id ? 0 : 1}
                >
                <FilteredGroup
                  object={object}
                  pixelScale={display.scale}
                  x={object.transform.flipX ? widthPx : 0}
                  y={object.transform.flipY ? heightPx : 0}
                  scaleX={object.transform.flipX ? -1 : 1}
                  scaleY={object.transform.flipY ? -1 : 1}
                  globalCompositeOperation={compositeOf(object.style.fx)}
                >
                {usesTextMetrics(object) && image ? (
                  // Text lifted by Magic Layers keeps its own pixels until its words or style are edited.
                  <KonvaImage image={image} width={widthPx} height={heightPx} sceneFunc={smoothImage} {...shadowProps(object.style.fx, display.scale)} />
                ) : usesTextMetrics(object) ? (() => {
                  const fontFamily = resolveFamily(object.style.fontFamily, missingFonts)
                  const bold = Number(object.style.fontWeight) >= 600
                  const text = shownText(object)
                  const base = {
                    width: widthPx,
                    wrap: 'word',
                    align: object.style.textAlign || 'left',
                    fontFamily,
                    fontSize: resolvedFontSize(object, { width: widthPx, height: heightPx }, display.scale, fontFamily, bold),
                    fontStyle: konvaFontStyle(object, bold),
                    textDecoration: textDecoration(object),
                    lineHeight: object.style.lineHeight || 1.2,
                    // Stored in design pixels, so it scales with the view, the same as the text box you type in.
                    letterSpacing: (object.style.letterSpacing ?? 0) * display.scale,
                  }
                  const paint = {
                    fill: object.style.fill || '#ffffff',
                    stroke: object.style.stroke || undefined,
                    strokeWidth: object.style.stroke ? strokePx : 0,
                    fillAfterStrokeEnabled: true,
                    ...shadowProps(object.style.fx, display.scale),
                    ...gradientProps(object.style.fx, widthPx, heightPx),
                  }
                  const gap = (object.style.typography?.paragraphSpacing ?? 0) * display.scale
                  const paragraphs = text.split('\n')
                  const curve = object.style.typography?.curve ?? 0
                  /** The words, drawn with `look` (the real paint, or a shadow or sticker copy's). */
                  const words = (look: Record<string, unknown>, key: string) => {
                    if (Math.abs(curve) >= 1) {
                      // Curved text: one line along an arc across the box.
                      return (
                        <TextPath
                          key={key}
                          {...base}
                          {...look}
                          width={undefined}
                          text={paragraphs.join(' ')}
                          align="center"
                          data={curvePath(widthPx, heightPx, curve, Number(base.fontSize))}
                        />
                      )
                    }
                    if (gap > 0 && paragraphs.length > 1) {
                      // Paragraph spacing: one block per paragraph, measured by Konva itself, centred as a whole.
                      const heights = paragraphs.map(paragraph => new Konva.Text({ ...base, text: paragraph || ' ' }).height())
                      const total = heights.reduce((sum, height) => sum + height, 0) + gap * (paragraphs.length - 1)
                      const place = object.style.typography?.verticalAlign ?? 'middle'
                      let y = place === 'top' ? 0 : place === 'bottom' ? heightPx - total : (heightPx - total) / 2
                      return (
                        <Group key={key}>
                          {paragraphs.map((paragraph, index) => {
                            const top = y
                            y += heights[index] + gap
                            return <Text key={index} {...base} {...look} y={top} text={paragraph} />
                          })}
                        </Group>
                      )
                    }
                    return <Text key={key} {...base} {...look} text={text} height={heightPx} verticalAlign={object.style.typography?.verticalAlign ?? 'middle'} />
                  }
                  const fx = object.style.fx
                  const flat = { shadowEnabled: false, fillPriority: 'color', fillLinearGradientColorStops: undefined }
                  const copies: ReactNode[] = []
                  if (fx?.longShadow && fx.longShadow.length > 0) {
                    const shade = fx.longShadow.color
                    for (const [index, [dx, dy]] of longShadowSteps(fx.longShadow.length * display.scale, fx.longShadow.angle).entries()) {
                      copies.push(<Group key={`long${index}`} x={dx} y={dy} listening={false}>{words({ ...flat, fill: shade, stroke: object.style.stroke ? shade : undefined, strokeWidth: paint.strokeWidth }, 'w')}</Group>)
                    }
                  }
                  if (fx?.sticker && fx.sticker.width > 0) {
                    // A die-cut outline behind the words; it carries the drop shadow, so the words sit on it cleanly.
                    copies.push(
                      <Group key="sticker" listening={false}>
                        {words({ ...flat, ...shadowProps(fx, display.scale), fill: fx.sticker.color, stroke: fx.sticker.color, strokeWidth: fx.sticker.width * 2 * display.scale + paint.strokeWidth, lineJoin: 'round' }, 'w')}
                      </Group>,
                    )
                  }
                  if (!copies.length) return words(paint, 'main')
                  return <Group>{copies}{words(fx?.sticker ? { ...paint, shadowEnabled: false } : paint, 'main')}</Group>
                })() : source ? (() => {
                  const outline = image ? maskOutline(object.style.fx?.mask) : null
                  if (!outline || !object.style.fx?.mask) {
                    return (
                      <KonvaImage
                        sceneFunc={smoothImage}
                        image={source}
                        width={widthPx}
                        height={heightPx}
                        crop={crop}
                        cornerRadius={radiusPx}
                        stroke={object.style.stroke || undefined}
                        strokeWidth={object.style.stroke ? strokePx : 0}
                        {...shadowProps(object.style.fx, display.scale)}
                      />
                    )
                  }
                  // A photo in a frame: the picture covers the shape without stretching, cut to its outline.
                  const cut = coverCrop(source.naturalWidth, source.naturalHeight, widthPx / Math.max(1, heightPx), object.style.fx.mask, object.style.fx.focus)
                  const trace = (context: Konva.Context) => traceOutline(context, outline, widthPx, heightPx)
                  return (
                    <Group>
                      {object.style.fx.shadow ? (
                        // The shadow follows the frame's outline, outside the cut.
                        <Shape listening={false} fill="#000000" sceneFunc={(context, shape) => { trace(context); context.fillStrokeShape(shape) }} {...shadowProps(object.style.fx, display.scale)} />
                      ) : null}
                      <Group clipFunc={trace}>
                        <KonvaImage sceneFunc={smoothImage} image={source} width={widthPx} height={heightPx} crop={cut} />
                      </Group>
                      {object.style.stroke ? (
                        <Shape listening={false} stroke={object.style.stroke} strokeWidth={strokePx} lineJoin="round" sceneFunc={(context, shape) => { trace(context); context.strokeShape(shape) }} />
                      ) : null}
                    </Group>
                  )
                })() : holdsPixels ? (
                  // Found by the analyser, not cut out yet: keep the region
                  // clickable and visibly a layer, without pretending to hold
                  // pixels of its own.
                  <Rect
                    width={widthPx}
                    height={heightPx}
                    fill="rgba(0,0,0,0)"
                    stroke="rgba(255,255,255,0.28)"
                    strokeWidth={1}
                    dash={[4, 4]}
                    cornerRadius={4}
                  />
                ) : object.style.fx?.aura ? (
                  // A colour glow: blended clouds of colour; clicking grabs its middle, not its faded edges.
                  <Shape
                    width={widthPx}
                    height={heightPx}
                    fill="#000000"
                    sceneFunc={context => paintAura(context._context, widthPx, heightPx, object.style.fx!.aura!)}
                    hitFunc={(context, shape) => {
                      context.beginPath()
                      context.ellipse(widthPx / 2, heightPx / 2, widthPx * 0.3, heightPx * 0.3, 0, 0, Math.PI * 2)
                      context.closePath()
                      context.fillStrokeShape(shape)
                    }}
                  />
                ) : object.geometry?.type === 'ellipse' ? (
                  <Ellipse
                    x={widthPx / 2}
                    y={heightPx / 2}
                    radiusX={widthPx / 2}
                    radiusY={heightPx / 2}
                    fill={object.style.fill || undefined}
                    stroke={object.style.stroke || undefined}
                    strokeWidth={object.style.stroke ? strokePx : 0}
                    {...shadowProps(object.style.fx, display.scale)}
                    {...gradientProps(object.style.fx, widthPx, heightPx)}
                    fillLinearGradientStartPoint={object.style.fx?.gradient ? { x: (gradientProps(object.style.fx, widthPx, heightPx).fillLinearGradientStartPoint?.x ?? 0) - widthPx / 2, y: (gradientProps(object.style.fx, widthPx, heightPx).fillLinearGradientStartPoint?.y ?? 0) - heightPx / 2 } : undefined}
                    fillLinearGradientEndPoint={object.style.fx?.gradient ? { x: (gradientProps(object.style.fx, widthPx, heightPx).fillLinearGradientEndPoint?.x ?? 0) - widthPx / 2, y: (gradientProps(object.style.fx, widthPx, heightPx).fillLinearGradientEndPoint?.y ?? 0) - heightPx / 2 } : undefined}
                  />
                ) : object.geometry?.type === 'line' || object.geometry?.type === 'path' ? (
                  <Line
                    points={(object.geometry.points ?? []).flatMap(([px, py]) => [px * widthPx, py * heightPx])}
                    closed={object.geometry.type === 'path' && object.geometry.closed !== false}
                    fill={object.geometry.type === 'path' && object.geometry.closed !== false ? object.style.fill || undefined : undefined}
                    stroke={object.style.stroke || undefined}
                    strokeWidth={object.style.stroke ? Math.max(1, strokePx) : 0}
                    lineCap="round"
                    lineJoin="round"
                    hitStrokeWidth={Math.max(18, strokePx)}
                    {...shadowProps(object.style.fx, display.scale)}
                    {...gradientProps(object.style.fx, widthPx, heightPx)}
                  />
                ) : (
                  <Rect
                    width={widthPx}
                    height={heightPx}
                    fill={object.style.fill || (isBackground ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.08)')}
                    stroke={object.style.stroke || undefined}
                    strokeWidth={object.style.stroke ? strokePx : 0}
                    cornerRadius={radiusPx}
                    {...shadowProps(object.style.fx, display.scale)}
                    {...gradientProps(object.style.fx, widthPx, heightPx)}
                  />
                )}
                </FilteredGroup>
                </Group>
              </Group>
            )
          })}
        </Layer>
        <Layer>
          {penPoints.length ? (
            <Group listening={false}>
              <Line
                points={penPoints.flatMap(([px, py]) => [(px / 100) * display.width, (py / 100) * display.height])}
                stroke={themeColor('#9dfab0')}
                strokeWidth={2}
                dash={[6, 4]}
                lineJoin="round"
              />
              {penPoints.map(([px, py], index) => (
                <Circle
                  key={index}
                  x={(px / 100) * display.width}
                  y={(py / 100) * display.height}
                  radius={index === 0 ? 6 : 4}
                  fill={index === 0 ? themeColor('#9dfab0') : '#050606'}
                  stroke={themeColor('#9dfab0')}
                  strokeWidth={1.5}
                />
              ))}
            </Group>
          ) : null}
          {hoveredObject?.transform.bounds ? (
            <Rect
              listening={false}
              x={(hoveredObject.transform.bounds.x / 100) * display.width}
              y={(hoveredObject.transform.bounds.y / 100) * display.height}
              width={(hoveredObject.transform.bounds.width / 100) * display.width}
              height={(hoveredObject.transform.bounds.height / 100) * display.height}
              rotation={hoveredObject.transform.rotation}
              stroke={themeColor('#9dfab0', 0.7)}
              strokeWidth={1.5}
            />
          ) : null}
          {marquee ? (
            <Rect
              listening={false}
              x={Math.min(marquee.x0, marquee.x1)}
              y={Math.min(marquee.y0, marquee.y1)}
              width={Math.abs(marquee.x1 - marquee.x0)}
              height={Math.abs(marquee.y1 - marquee.y0)}
              fill={themeColor('#9dfab0', 0.08)}
              stroke={themeColor('#9dfab0', 0.9)}
              strokeWidth={1}
              dash={[4, 3]}
            />
          ) : null}
          {guides.v.map(x => <Line key={`v${x}`} listening={false} points={[x, 0, x, display.height]} stroke="#ff4fd8" strokeWidth={1} dash={[4, 3]} />)}
          {guides.h.map(y => <Line key={`h${y}`} listening={false} points={[0, y, display.width, y]} stroke="#ff4fd8" strokeWidth={1} dash={[4, 3]} />)}
          {/* Corners keep text and pictures in proportion (text scales with them); sides reshape freely. Rotation snaps every 45 degrees. */}
          <Transformer
            ref={transformerRef}
            rotateEnabled={!selectedObject?.constraints.lockRotation}
            resizeEnabled={!selectedObject?.constraints.lockSize}
            keepRatio={many || Boolean(selectedObject?.constraints.lockAspectRatio) || Boolean(selectedObject && (usesTextMetrics(selectedObject) || ['image', 'logo', 'icon', 'qr-code'].includes(selectedObject.kind)))}
            onTransformStart={() => { anchorRef.current = transformerRef.current?.getActiveAnchor() ?? null }}
            onTransformEnd={() => { if (many) commitMany() }}
            rotationSnaps={[0, 45, 90, 135, 180, 225, 270, 315]}
            rotationSnapTolerance={5}
            padding={TOUCH_SCREEN ? 4 : 0}
            flipEnabled={false}
            borderStroke={themeColor('#9dfab0', 0.85)}
            borderStrokeWidth={1}
            anchorStroke={themeColor('#9dfab0', 0.95)}
            anchorFill="#050606"
            // Fingers need bigger, round handles than a mouse does.
            anchorSize={TOUCH_SCREEN ? 18 : 8}
            anchorCornerRadius={TOUCH_SCREEN ? 9 : 2}
            rotateAnchorOffset={TOUCH_SCREEN ? 30 : 20}
            enabledAnchors={many || selectedObject?.constraints.lockAspectRatio
              ? ['top-left', 'top-right', 'bottom-left', 'bottom-right']
              : undefined}
          />
        </Layer>
      </Stage>
      {editingObject?.transform.bounds && usesTextMetrics(editingObject) ? (() => {
        const b = editingObject.transform.bounds
        const w = (b.width / 100) * display.width, h = (b.height / 100) * display.height
        const family = resolveFamily(editingObject.style.fontFamily, missingFonts)
        const bold = Number(editingObject.style.fontWeight) >= 600
        const size = resolvedFontSize(editingObject, { width: w, height: h }, display.scale, family, bold)
        const lineHeight = editingObject.style.lineHeight || 1.2
        const text = editingObject.content.text || ''
        const lines = Math.max(1, text.split('\n').length)
        return (
          <textarea
            autoFocus
            spellCheck={false}
            aria-label={`Edit ${editingObject.name}`}
            defaultValue={text}
            onChange={event => onTextChange?.(editingObject.id, event.target.value)}
            onBlur={() => setEditingId(null)}
            onKeyDown={event => {
              event.stopPropagation()
              if (event.key === 'Escape' || ((event.metaKey || event.ctrlKey) && event.key === 'Enter')) setEditingId(null)
            }}
            onFocus={event => {
              const field = event.currentTarget
              const start = editStartRef.current
              editStartRef.current = { caret: 'all' }
              if (start.seed) {
                field.value += start.seed
                onTextChange?.(editingObject.id, field.value)
              }
              if (start.caret === 'end') field.setSelectionRange(field.value.length, field.value.length)
              else field.select()
            }}
            className="absolute z-10 resize-none overflow-hidden border-0 bg-transparent p-0 outline outline-1 outline-dashed outline-[#9dfab0] [caret-color:#9dfab0]"
            style={{
              left: (b.x / 100) * display.width,
              top: (b.y / 100) * display.height,
              width: w,
              height: h,
              transform: editingObject.transform.rotation ? `rotate(${editingObject.transform.rotation}deg)` : undefined,
              transformOrigin: 'top left',
              paddingTop: (() => {
                const room = Math.max(0, h - lines * size * lineHeight)
                const place = editingObject.style.typography?.verticalAlign ?? 'middle'
                return place === 'top' ? 0 : place === 'bottom' ? room : room / 2
              })(),
              fontFamily: family,
              fontWeight: /^\d{3}$/.test(editingObject.style.fontWeight || '') ? Number(editingObject.style.fontWeight) : bold ? 700 : 400,
              fontSize: size,
              fontStyle: editingObject.style.typography?.italic ? 'italic' : undefined,
              textDecoration: textDecoration(editingObject) || undefined,
              textTransform: ({ upper: 'uppercase', lower: 'lowercase', title: 'capitalize' } as const)[editingObject.style.typography?.case as 'upper'] ?? undefined,
              lineHeight,
              letterSpacing: (editingObject.style.letterSpacing ?? 0) * display.scale,
              textAlign: editingObject.style.textAlign || 'left',
              color: editingObject.style.fill || '#ffffff',
            }}
          />
        )
      })() : null}
      {/* Floating text toolbar: alignment right above the selected text box. */}
      {onTextAlign && !many && !editingObject && selectedObject && usesTextMetrics(selectedObject) && selectedObject.transform.bounds && !selectedObject.protection.locked ? (() => {
        const b = selectedObject.transform.bounds
        const left = ((b.x + b.width / 2) / 100) * display.width
        const top = (b.y / 100) * display.height
        return (
          <div
            className="pointer-events-auto absolute z-20 -translate-x-1/2 rounded-xl border border-white/[0.12] bg-[#15161a]/95 p-1 shadow-[0_12px_32px_rgba(0,0,0,0.5)] backdrop-blur-xl"
            style={{ left: Math.min(Math.max(left, 150), Math.max(150, display.width - 150)), top: Math.max(4, top - 48) }}
            onPointerDown={event => event.stopPropagation()}
          >
            <TextAlignControls
              variant="toolbar"
              textAlign={(selectedObject.style.textAlign as HorizontalAlign | null) ?? 'left'}
              verticalAlign={selectedObject.style.typography?.verticalAlign ?? 'middle'}
              onChange={patch => onTextAlign(selectedObject.id, patch)}
            />
          </div>
        )
      })() : null}
      {scanning ? (
        <div
          role="status"
          aria-live="polite"
          className="magic-scan pointer-events-none absolute overflow-hidden"
          style={{
            left: `${scanning.frame.x}%`,
            top: `${scanning.frame.y}%`,
            width: `${scanning.frame.width}%`,
            height: `${scanning.frame.height}%`,
          }}
        >
          <span className="magic-scan__sweep" />
          <span className="absolute inset-x-3 bottom-3 flex items-center gap-2 rounded-full bg-black/70 px-3 py-1.5 text-[11px] text-white backdrop-blur">
            <span className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-white/15">
              <span className="block h-full rounded-full bg-[#9dfab0] transition-[width] duration-300" style={{ width: `${Math.round(scanning.progress * 100)}%` }} />
            </span>
            <span className="shrink-0">{scanning.label}</span>
          </span>
        </div>
      ) : null}
      {onArtboardResize && !editingObject && !penActive && !playing ? ARTBOARD_EDGES.map(edge => {
        const corner = edge.x && edge.y
        const style: React.CSSProperties = {
          cursor: edge.cursor,
          left: edge.x === 1 ? '100%' : edge.x === -1 ? undefined : 12,
          right: edge.x === -1 ? '100%' : edge.x === 0 ? 12 : undefined,
          top: edge.y === 1 ? '100%' : edge.y === -1 ? undefined : 12,
          bottom: edge.y === -1 ? '100%' : edge.y === 0 ? 12 : undefined,
          width: edge.x ? 12 : undefined,
          height: edge.y ? 12 : undefined,
        }
        return (
          <div
            key={edge.name}
            role="separator"
            aria-label={`Resize the artboard from its ${edge.name} ${corner ? 'corner' : 'edge'}`}
            title="Drag to resize the artboard · Shift keeps its shape · Alt resizes from the centre"
            onPointerDown={event => startArtboardResize(event, edge)}
            className="absolute z-30 flex items-center justify-center"
            style={style}
          >
            <span className={`rounded-full bg-primary opacity-0 shadow-[0_0_0_2px_rgba(10,12,11,0.9)] transition-opacity group-hover/artboard:opacity-60 hover:!opacity-100 ${corner ? 'h-2 w-2' : edge.x ? 'h-8 w-1' : 'h-1 w-8'}`} />
          </div>
        )
      }) : null}
      {artboardDraft ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-30 rounded-[14px] border-2 border-dashed border-primary bg-primary/[0.04]"
          style={{
            left: -artboardDraft.left * display.scale,
            top: -artboardDraft.top * display.scale,
            width: artboardDraft.width * display.scale,
            height: artboardDraft.height * display.scale,
          }}
        >
          <span className="absolute -bottom-7 left-1/2 -translate-x-1/2 rounded-md bg-primary px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-primary-foreground">
            {artboardDraft.width} × {artboardDraft.height}
          </span>
        </div>
      ) : null}
      </div>
      </div>
      {otherArtboards?.after.map(board => <SideArtboardTile key={board.id} board={board} scale={display.scale} />)}
      </div>
      </div>
    </div>
  )
}

/** Another page of the design, shown beside this one; clicking it opens it. */
function SideArtboardTile({ board, scale }: { board: SideArtboard; scale: number }) {
  return (
    <div className="shrink-0">
      <div className="flex items-center gap-1" style={{ height: LABEL_HEIGHT, maxWidth: board.width * scale }}>
        <p className="min-w-0 flex-1 truncate text-[10px] font-medium text-muted-foreground">{board.label}</p>
        {board.onDelete ? (
          <button
            type="button"
            onClick={board.onDelete}
            onPointerDown={event => event.stopPropagation()}
            aria-label={`Delete ${board.label}`}
            title={`Delete ${board.label}`}
            className="-mt-1 grid h-4 w-4 shrink-0 place-items-center rounded text-muted-foreground transition-colors hover:bg-red-500/15 hover:text-red-300"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        ) : null}
      </div>
      <button
        type="button"
        onClick={board.onOpen}
        onPointerDown={event => event.stopPropagation()}
        aria-label={`Open ${board.label}`}
        title={`Open ${board.label}`}
        className="block overflow-hidden rounded-[14px] bg-white opacity-80 shadow-[0_0_0_1px_rgba(255,255,255,0.07),0_24px_70px_rgba(0,0,0,0.45)] transition-[opacity,box-shadow] hover:opacity-100 hover:shadow-[0_0_0_2px_rgba(74,222,128,0.7),0_24px_70px_rgba(0,0,0,0.45)]"
        style={{ width: board.width * scale, height: board.height * scale }}
      >
        {board.preview ? <SecureImage clean src={board.preview} alt="" className="h-full w-full object-cover" /> : null}
      </button>
    </div>
  )
}
