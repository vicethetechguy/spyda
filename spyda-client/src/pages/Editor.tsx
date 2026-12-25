import LayoutLibrary from '../components/editor/LayoutLibrary'
import type { Reference } from '../lib/references'
import {snapshot as snapshotLayout} from '../lib/my-layouts'
import SmartResize from '../components/editor/SmartResize'
import { BrandAssetsView } from '../components/workspace/WorkspaceLibraryViews'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useDownload } from '../components/DownloadProvider'
import CreateDesignDialog from '../components/CreateDesignDialog'
import {
  ArrowLeft, ChevronDown, Link as LinkIcon, Shapes, Clapperboard, Clock, Copy, Download, Eye, Image as ImageIcon, Layers, Loader2, LogOut, Maximize2, Move, Palette, Play, Plus,
  Repeat2,
  Redo2, Sparkles, Square, Trash2, Type, Undo2, Wand2, X, type LucideIcon,
  DesignTools, Motion, Store, LayoutTemplate, SlidersHorizontal,
} from '../components/ui/icons'
import type Konva from 'konva'
import {
  adaptBreakdownToDesignDocument,
  designDocumentToLegacyBreakdown,
  type DesignDocument,
  type DesignObject,
  type PercentBox,
} from '../core/design-document'
import { CUTOUT_KINDS } from '../core/layer-extraction'
import { ARTBOARD_MAX, ARTBOARD_MIN, type DesignEditIntent } from '../core/constraint-engine'
import { putAsset } from '../lib/asset-store'
import { canCombine, makeLayer, pathFromPoints, shapeLayer, type NewLayerKind } from '../lib/editor-objects'
import { MAGIC_PRICES } from '../core/layer-plan'
import { creditLabel } from '../lib/free-period'
import { describeCanvas, isBackdrop, translateOperations } from '../lib/canvas-assist'
import MagicLayersStudio from '../components/editor/MagicLayersStudio'
import { requestCanvasAssist } from '../lib/chat'
import { spydaRequestHeaders } from '../lib/spyda-api'
import { pickedModel } from '../lib/ai-models'
import { loadSourceImage } from '../lib/cutout'
import { canvasKeyPan } from '../lib/canvas-navigation'
import { encodeCanvas, hasTransparency, loadDrawable, pictureAt4K, renderAt4K, UHD_LONG_EDGE } from '../lib/image-4k'
import { ENHANCE_PRESETS, enhanceCanvas, type EnhanceStrength } from '../lib/image-enhance'
import { vectorToSvg, type VectorizeOptions } from '../lib/vectorize'
import { vectorizeCanvas } from '../lib/vectorize-run'
import { prepareForEditing } from '../lib/editor-document'
import { collectFontRequests, preloadFonts, resolveFamily, type FontReport } from '../lib/fonts'
import {
  replaceLayers,
  canRedo,
  canUndo,
  commitIntent,
  commitStep,
  createHistory,
  currentDocument,
  nextRedoLabel,
  nextUndoLabel,
  redo,
  undo,
  type IntentHistory,
} from '../lib/intent-history'
import { PROJECTS_UPDATED_EVENT, MAX_PROJECTS, readProjects, saveProject, patchProject, readProject, type StoredProject } from '../lib/project-store'
import { addDesignPage, deleteDesignPage, designBaseName, designFileName, designPages, renameDesign } from '../lib/canvas-launch'
import DesignNameField from '../components/editor/DesignNameField'
import RefineCutout from '../components/editor/RefineCutout'
import GalleryDrawer from '../components/editor/GalleryDrawer'
import ShapesPanel from '../components/editor/ShapesPanel'
import type { ElementIcon } from '../lib/element-icons.generated'
import { gridCells, type PhotoGrid } from '../lib/photo-grids'
import { findShape, type FlyerElement, type LibraryShape } from '../lib/shape-library'
import { newMask, type PhotoMask } from '../lib/photo-masks'
import LayerCanvas from '../components/editor/LayerCanvas'
import PropertiesPanel from '../components/editor/PropertiesPanel'
import SelectionPanel, { type AlignMode } from '../components/editor/SelectionPanel'
import type { CombineMode } from '../lib/shape-combine'
import LayerList from '../components/editor/LayerList'
import AssetsPanel from '../components/editor/AssetsPanel'
import { useAssetImages } from '../components/editor/useAssetImages'
import AssistPanel, { sentAttachments, type AssistEntry } from '../components/editor/AssistPanel'
import CanvasToolbar from '../components/editor/CanvasToolbar'
import EditorMenuBar, { type EditorMenu } from '../components/editor/EditorMenuBar'
import WindowControls from '../components/editor/WindowControls'
import SellDesignDialog from '../components/marketplace/SellDesignDialog'
import { packFlyer } from '../lib/design-package'
import { ColorSourcesProvider, ColorSwatch, usePhotoPalettes } from '../components/ui/ColorPicker'
import { hasMotion, magicAnimation, playLength } from '../lib/canvas-fx'
import { exportAnimation, isMotion, type MotionFormat } from '../lib/animation-export'
import { paintWatermark, watermarkLogo } from '../lib/watermark'
import { glowBehind, glowLayer } from '../lib/color-glow'
import { isZip, picturesInZip } from '../lib/element-zip'
import { listMyElements, placeMyElement, removeMyElement, saveMyElement, unionBox, type MyElement } from '../lib/my-elements'

/**
 * The layer editor.
 *
 * Lazy-loaded from `App.tsx` so nothing here reaches the landing bundle. It is a
 * separate route rather than a rewrite of `Workspace.tsx`: the design document
 * below is canonical, and it is bridged back to the legacy breakdown shape on save
 * so existing projects keep opening in the workspace.
 *
 * The document is held inside `IntentHistory`, never beside it - one source of
 * truth, so a replay and the live view cannot disagree.
 */

type Notice = { tone: 'info' | 'warn' | 'error'; text: string }

/**
 * Edits that arrive as a stream while the pointer or the caret is down.
 * Folding them means one undo per burst of typing or one drag, instead of one
 * undo per keystroke. Structural intents stay out: two duplicates are two
 * layers, however fast they arrive.
 */
const CONTINUOUS_PROPERTIES: ReadonlySet<DesignEditIntent['property']> = new Set([
  'text', 'fill', 'stroke', 'opacity', 'fontFamily', 'fontSize', 'fontWeight', 'textAlign', 'bounds', 'rotation', 'fx', 'typography', 'lineHeight', 'letterSpacing',
])

/** Edits that turn a lifted (pixel) text layer into live text. */
const LIVE_TEXT_EDITS: ReadonlySet<DesignEditIntent['property']> = new Set([
  'text', 'fontFamily', 'fontSize', 'fontWeight', 'textAlign', 'fill', 'stroke', 'strokeWidth', 'letterSpacing', 'lineHeight', 'typography',
])

/**
 * Drops a lifted text layer's pixels and moves it to the box its live text
 * needs, keeping any move the person already made.
 */
function liveTextIntents(object: DesignObject): DesignEditIntent[] {
  const intents: DesignEditIntent[] = [{ objectId: object.id, property: 'assetRef', value: null }]
  const live = object.legacy?.liveTextBounds as PercentBox | undefined
  const lifted = object.legacy?.liftedBounds as PercentBox | undefined
  const now = object.transform.bounds
  if (live && lifted && now) {
    const x = Math.min(Math.max(0, live.x + (now.x - lifted.x)), Math.max(0, 100 - live.width))
    const y = Math.min(Math.max(0, live.y + (now.y - lifted.y)), Math.max(0, 100 - live.height))
    intents.push({ objectId: object.id, property: 'bounds', value: { ...live, x, y }, explicitGeometryChange: true })
  }
  return intents
}

function streamKey(intent: DesignEditIntent) {
  return CONTINUOUS_PROPERTIES.has(intent.property) ? `${intent.objectId}:${intent.property}` : undefined
}

type BootState = { project: StoredProject | null; history: IntentHistory | null }

/** The editor's pages, like a video editor's: one job each, the canvas always in the middle. */
type EditorPage = 'design' | 'text' | 'colour' | 'media' | 'animate' | 'ai' | 'deliver' | 'history' | 'brand'
const PAGE_ORDER: EditorPage[] = ['design', 'text', 'colour', 'media', 'animate', 'ai', 'deliver', 'history', 'brand']
type Delivery = { format: 'png' | 'jpeg' | MotionFormat; scale: number; name: string }
type LayerFilter = 'all' | 'text' | 'pictures' | 'logos' | 'shapes'

/** Each page icon's small gesture on hover, like the tool rail's: the pen tilts, the clock winds back… */
const PAGE_HOVER: Record<EditorPage, string> = {
  design: 'group-hover:-rotate-[14deg] group-hover:-translate-y-0.5 group-hover:scale-110',
  text: 'group-hover:scale-y-110 group-hover:scale-x-95 group-hover:-translate-y-0.5',
  colour: 'group-hover:rotate-[18deg] group-hover:scale-110',
  media: 'group-hover:-translate-y-0.5 group-hover:scale-110',
  animate: 'group-hover:translate-x-0.5 group-hover:scale-[1.18]',
  ai: 'group-hover:rotate-[20deg] group-hover:scale-[1.2]',
  deliver: 'group-hover:translate-y-[3px]',
  history: 'group-hover:-rotate-[50deg]',
  brand: 'group-hover:-translate-y-0.5 group-hover:-rotate-6 group-hover:scale-110',
}

const FILTERS: { id: LayerFilter; label: string }[] = [
  { id: 'all', label: 'All layers' },
  { id: 'text', label: 'Text' },
  { id: 'pictures', label: 'Pictures' },
  { id: 'logos', label: 'Logos' },
  { id: 'shapes', label: 'Shapes' },
]

// The reason a change couldn't be kept, in words, never a raw validation dump.
function rejectionMessage(error: unknown) {
  if (error instanceof Error && !/ZodError|\[/.test(error.message)) return error.message
  const issue = (error as { issues?: Array<{ message?: string }> } | null)?.issues?.find(item => item.message && !/^(Expected|Invalid|Required|Number must)/.test(item.message))
  return issue?.message ?? 'That change could not be applied to this layer.'
}

function matchesFilter(object: DesignObject, filter: LayerFilter) {
  if (filter === 'all') return true
  if (filter === 'text') return object.kind === 'text' || object.kind === 'action'
  if (filter === 'pictures') return object.kind === 'image' || object.kind === 'background'
  if (filter === 'logos') return object.kind === 'logo' || object.kind === 'icon' || object.kind === 'qr-code'
  return object.kind === 'shape' || object.kind === 'decor' || object.kind === 'group'
}

/** The icon a history step shows on the timeline, from what it changed. */
function stepIcon(intents: DesignEditIntent[]): LucideIcon {
  const property = intents[0]?.property
  if (property === 'text' || property === 'fontFamily' || property === 'fontSize' || property === 'fontWeight' || property === 'textAlign') return Type
  if (property === 'fill' || property === 'stroke' || property === 'opacity') return Palette
  if (property === 'bounds' || property === 'rotation' || property === 'zIndex') return Move
  if (property === 'assetRef') return ImageIcon
  if (property === 'duplicate') return Copy
  if (property === 'removed') return Trash2
  if (property === 'visible') return Eye
  if (property === 'create') return Plus
  return Sparkles
}

/** True for light colours, so text drawn on them should be dark. */
function isLight(colour: string | null | undefined) {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(colour?.trim() || '')?.[1]
  if (!hex) return true
  const full = hex.length === 3 ? hex.split('').map(char => char + char).join('') : hex
  const [r, g, b] = [0, 2, 4].map(index => parseInt(full.slice(index, index + 2), 16) / 255)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6
}

/** Undo or redo until `target` steps are applied: one click on the timeline. */
function jumpTo(history: IntentHistory, target: number) {
  let next = history
  while (next.cursor > target && canUndo(next)) next = undo(next)
  while (next.cursor < target && canRedo(next)) next = redo(next)
  return next
}

function newObjectId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? `layer-${crypto.randomUUID().slice(0, 8)}`
    : `layer-${Date.now().toString(36)}`
}

function documentFromProject(project: StoredProject): DesignDocument | null {
  if (!project.breakdown) return null
  try {
    const adapted = adaptBreakdownToDesignDocument(project.breakdown, {
      id: project.id,
      provider: 'spyda-editor',
      sourceAsset: { fileName: project.name, mimeType: null },
    })
    // The analyser's locks protect geometry from a rewrite; here the person is
    // the edit, so measured placement has to be movable.
    return prepareForEditing(adapted)
  } catch {
    return null
  }
}

function readEditorState(projectId: string | undefined): BootState {
  const project = projectId ? readProject(projectId) : null
  if (!project) return { project: null, history: null }
  const design = documentFromProject(project)
  return { project, history: design ? createHistory(design) : null }
}

const BACKGROUND_CHOICES = [
  { id: 'ai', label: `Rebuild with AI · ${creditLabel(MAGIC_PRICES.repair)}` },
  { id: 'local', label: 'Free quick version' },
]

export default function Editor() {
  const { projectId } = useParams<{ projectId: string }>()
  const [{ project }] = useState<BootState>(() => readEditorState(projectId))
  const [history, setHistory] = useState<IntentHistory | null>(() => readEditorState(projectId).history)
  const [selection, setSelection] = useState<string[]>([])
  const selectedId = selection.length ? selection[selection.length - 1] : null
  const setSelectedId = useCallback((id: string | null) => setSelection(id ? [id] : []), [])
  const [alignTo, setAlignTo] = useState<'selection' | 'frame'>('selection')
  const [notice, setNotice] = useState<Notice | null>(null)
  const [fontReport, setFontReport] = useState<FontReport | null>(null)
  const [saved, setSaved] = useState(false)
  const [flatFlyer, setFlatFlyer] = useState<HTMLImageElement | null>(null)
  const [page, setPage] = useState<EditorPage>('design')
  const [delivery, setDelivery] = useState<Delivery>({ format: 'png', scale: 1, name: '' })
  // Deliver shows the design as it will export: no selection handles.
  useEffect(() => {
    if (page === 'deliver') setSelectedId(null)
  }, [page, setSelectedId])
  const [filter, setFilter] = useState<LayerFilter>('all')
  const [assistEntries, setAssistEntries] = useState<AssistEntry[]>([])
  /** The latest "keep only the background" request, waiting for the person to choose how. */
  const [backgroundOffer, setBackgroundOffer] = useState<{ entryId: string; objectId: string; intents: DesignEditIntent[]; label: string } | null>(null)
  const [assistDraft, setAssistDraft] = useState('')
  const [assistBusy, setAssistBusy] = useState(false)
  const [exporting, setExporting] = useState(false)
  const stageRef = useRef<Konva.Stage | null>(null)
  const canvasViewport = useRef<HTMLDivElement | null>(null)
  const [penPoints, setPenPoints] = useState<[number, number][] | null>(null)
  const [pictureBusy, setPictureBusy] = useState<'background' | 'magic' | 'enhance' | 'vectorize' | null>(null)
  const [layerTarget,setLayerTarget] = useState<DesignObject | 'flyer' | null>(null)
  const autoMagic = useRef(false)
  const imageInputRef = useRef<HTMLInputElement | null>(null)
  /** Phones: the gallery drawer, with the picture it replaces when there is one. */
  const [gallery, setGallery] = useState<{ replaceId?: string } | null>(null)
  /** Asks for a picture: the gallery drawer on a phone, the file window on a computer. */
  const openPictures = useCallback(() => {
    if (window.matchMedia?.('(min-width: 1024px)').matches) imageInputRef.current?.click()
    else setGallery({})
  }, [])
  // View: zoom is a multiple of "fit"; displayScale is screen pixels per design pixel.
  const [zoom, setZoom] = useState(1)
  const [displayScale, setDisplayScale] = useState(1)
  const [dock, setDock] = useState({ layers: true, navigator: true })
  const [lowerTab, setLowerTab] = useState<'navigator' | 'history'>('navigator')
  const [layerTab, setLayerTab] = useState<'layers' | 'assets'>('layers')
  const [layerQuery, setLayerQuery] = useState('')
  const [thumbnail, setThumbnail] = useState('')
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [playing, setPlaying] = useState<number | null>(null)
  /** Puts the canvas at one moment of the animation, for exports. */
  const poseRef = useRef<((t: number | null) => void) | null>(null)
  const [contextMenu, setContextMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const clipboard = useRef<DesignObject[] | null>(null)
  const styleClipboard = useRef<DesignObject['style'] | null>(null)
  const navigate = useNavigate()
  const download = useDownload()
  const edited = useRef(false)

  // The analysed flat picture, drawn under the layers until they have pixels.
  useEffect(() => {
    const source = project?.referencePreview
    if (!source) return
    let active = true
    loadSourceImage(source)
      .then(image => { if (active) setFlatFlyer(image) })
      .catch(() => undefined)
    return () => { active = false }
  }, [project?.referencePreview])

  // `design`, not `document`: shadowing the canvas global here is a trap.
  const design = history ? currentDocument(history) : null
  const { images, missing: missingAssets } = useAssetImages(design)

  const selectedObject = useMemo(
    () => design?.objects.find(object => object.id === selectedId) ?? null,
    [design, selectedId],
  )

  // The key is the whole dependency: re-asking the browser for faces that did not
  // change would run on every keystroke, and re-running on the document would
  // never settle.
  const fontRequestKey = design
    ? collectFontRequests(design.objects)
      .map(request => `${request.family}\u0000${request.weight ?? ''}`)
      .sort()
      .join('|')
    : ''

  useEffect(() => {
    let active = true
    const requests = fontRequestKey
      ? fontRequestKey.split('|').map(entry => {
        const [family, weight] = entry.split('\u0000')
        return { family, weight: weight || null }
      })
      : []

    if (!requests.length) {
      setFontReport(null)
      return () => { active = false }
    }

    preloadFonts(requests).then(report => {
      if (active) setFontReport(report)
    })
    return () => { active = false }
  }, [fontRequestKey])

  const missingFonts = useMemo(() => new Set(fontReport?.missing ?? []), [fontReport])

  const persist = useCallback((next: DesignDocument) => {
    if (!projectId) return
    patchProject(projectId, {
      breakdown: designDocumentToLegacyBreakdown(next, project?.breakdown),
    })
    setSaved(true)
  }, [project?.breakdown, projectId])

  /** Leave canvas mode: save what is on the canvas now (not after the autosave delay), then back to Spyda AI. */
  // Pages of this design, side by side as tabs; refreshed when projects change.
  const [designTabs, setDesignTabs] = useState(() => (projectId ? designPages(projectId) : []))
  useEffect(() => {
    if (!projectId) return
    const refresh = () => setDesignTabs(designPages(projectId))
    refresh()
    window.addEventListener(PROJECTS_UPDATED_EVENT, refresh)
    return () => window.removeEventListener(PROJECTS_UPDATED_EVENT, refresh)
  }, [projectId])

  // From the tabs, which follow the project list: `project` is only read when the editor opens.
  const designName = designTabs.find(tab => tab.id === projectId)?.name ?? project?.name ?? ''
  // Naming the design: from its tab, the phone header or File > Rename.
  const [renaming, setRenaming] = useState(false)
  const finishRename = (name: string | null) => {
    setRenaming(false)
    if (!projectId || !name?.trim()) return
    if (!renameDesign(projectId, name)) setNotice({ tone: 'error', text: 'That name could not be saved. This browser may be out of storage space.' })
  }

  const exitCanvas = useCallback(() => {
    if (design && edited.current) persist(design)
    navigate('/workspace')
  }, [design, navigate, persist])

  // Deleting an artboard (a page): asked first, since it can't be undone.
  const [pageToDelete, setPageToDelete] = useState<{ id: string; label: string } | null>(null)
  const pageLabel = (id: string) => `Page ${Math.max(1, designTabs.findIndex(tab => tab.id === id) + 1)}`
  const confirmDeletePage = () => {
    if (!pageToDelete || !projectId) return
    const { id } = pageToDelete
    setPageToDelete(null)
    if (id === projectId) {
      // Nothing left to save: the page is going.
      edited.current = false
      const next = deleteDesignPage(id)
      if (next) navigate(`/editor/${encodeURIComponent(next)}`, { replace: true })
      return
    }
    deleteDesignPage(id)
  }

  /** Adds a blank page of the same size beside this one and opens it. */
  const addPage = () => {
    if (!projectId || !design) return
    if (edited.current) persist(design)
    const id = addDesignPage(projectId, { width: design.canvas.width || 1080, height: design.canvas.height || 1350 })
    if (id) navigate(`/editor/${encodeURIComponent(id)}`)
  }

  /** Leave for another route, saving first, like closing a document. */
  const leaveTo = useCallback((path: string) => {
    if (design && edited.current) persist(design)
    navigate(path)
  }, [design, navigate, persist])

  // The design's other pages, drawn beside this artboard on the canvas.
  const otherArtboards = useMemo(() => {
    if (designTabs.length < 2) return undefined
    const index = designTabs.findIndex(tab => tab.id === projectId)
    const tiles = designTabs.map((tab, number) => {
      const metadata = ((tab.breakdown as { design?: { metadata?: { width?: unknown; height?: unknown } } } | undefined)?.design?.metadata) ?? {}
      const preview = [tab.pagePreview, tab.generatedImage, tab.referencePreview].find(value => typeof value === 'string' && value) as string | undefined
      return {
        id: tab.id,
        label: `Page ${number + 1}`,
        width: Number(metadata.width) || 1080,
        height: Number(metadata.height) || 1350,
        preview,
        onOpen: () => leaveTo(`/editor/${encodeURIComponent(tab.id)}`),
        onDelete: () => setPageToDelete({ id: tab.id, label: `Page ${number + 1}` }),
      }
    })
    return { before: tiles.slice(0, Math.max(0, index)), after: index < 0 ? [] : tiles.slice(index + 1) }
  }, [designTabs, leaveTo, projectId])

  // + Create: save this design first, then choose what to make next.
  const [createOpen, setCreateOpen] = useState(false)
  const [sellOpen, setSellOpen] = useState(false)
  const openCreate = useCallback(() => {
    if (design && edited.current) persist(design)
    setCreateOpen(true)
  }, [design, persist])

  // Fit: zoom back to the window and bring this artboard to the middle of the view.
  const [fitKey, setFitKey] = useState(0)
  const fitView = useCallback(() => { setZoom(1); setFitKey(key => key + 1) }, [])
  /** Phones: the panels live in a side bar over the right of the screen; the canvas fits into the rest. */
  const [phonePanel, setPhonePanel] = useState(false)
  /** Phones, Spyda AI open: the chat fills the lower part of the screen and the design sits above it. */
  const aiPhone = phonePanel && page === 'ai'
  const phonePanelMoved = useRef(false)
  useEffect(() => {
    if (!phonePanelMoved.current) { phonePanelMoved.current = true; return }
    if (window.matchMedia?.('(min-width: 1024px)').matches) return
    // The canvas takes its new width at once; two frames later it has measured it.
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(fitView) })
    return () => cancelAnimationFrame(frame)
  }, [phonePanel, aiPhone, fitView])
  const openPhonePanel = useCallback(() => { if (!window.matchMedia?.('(min-width: 1024px)').matches) setPhonePanel(true) }, [])
  /** Shows a page of the side panel. On a phone the panel is closed until something opens it. */
  const openPage = useCallback((next: EditorPage) => { setPage(next); openPhonePanel() }, [openPhonePanel])

  const zoomBy = useCallback((factor: number) => setZoom(current => Math.min(8, Math.max(0.25, current * factor))), [])
  /** 100%: one design pixel per screen pixel. */
  const zoomActual = useCallback(() => setZoom(current => Math.min(8, Math.max(0.25, current / Math.max(0.01, displayScale)))), [displayScale])

  // The navigator's miniature: the stage without selection handles, redrawn after edits settle.
  useEffect(() => {
    if (!design || !dock.navigator) return
    const timer = window.setTimeout(() => {
      const stage = stageRef.current
      if (!stage || !stage.width()) return
      const handles = stage.find('Transformer')
      handles.forEach(node => node.visible(false))
      try {
        setThumbnail(stage.toDataURL({ pixelRatio: Math.min(1, 220 / stage.width()) }))
      } catch {
        // A cross-origin picture taints the stage; the navigator then shows the frame only.
      } finally {
        handles.forEach(node => node.visible(true))
      }
    }, 450)
    return () => window.clearTimeout(timer)
  }, [design, dock.navigator, images, flatFlyer])

  // A small picture of this page, so the design's other pages can show it beside theirs.
  useEffect(() => {
    if (!design || !projectId) return
    const timer = window.setTimeout(() => {
      const stage = stageRef.current
      if (!stage || !stage.width() || !edited.current) return
      const handles = stage.find('Transformer')
      handles.forEach(node => node.visible(false))
      try {
        patchProject(projectId, { pagePreview: stage.toDataURL({ mimeType: 'image/jpeg', quality: 0.8, pixelRatio: Math.min(1, 360 / stage.width()) }) })
      } catch {
        // A cross-origin picture taints the stage; the page then shows blank beside the others.
      } finally {
        handles.forEach(node => node.visible(true))
      }
    }, 1500)
    return () => window.clearTimeout(timer)
  }, [design, images, projectId])

  // Debounced autosave, but only once the user has actually changed something.
  useEffect(() => {
    if (!design || !edited.current || !projectId) return
    const timer = window.setTimeout(() => persist(design), 800)
    return () => window.clearTimeout(timer)
  }, [design, persist, projectId])

  const reportRejection = useCallback((message?: string) => {
    setNotice({ tone: 'error', text: message ?? 'That change is not allowed on this layer.' })
  }, [])

  const applyIntent = useCallback((intent: DesignEditIntent) => {
    setHistory(current => {
      if (!current) return current
      const key = streamKey(intent)
      let result: ReturnType<typeof commitIntent>
      try {
        const lifted = LIVE_TEXT_EDITS.has(intent.property)
          ? currentDocument(current).objects.find(object => object.id === intent.objectId && (object.kind === 'text' || object.kind === 'action') && object.content.assetRef)
          : undefined
        result = lifted
          // The first edit to text Magic Layers lifted swaps its pixels for live text in the matched font.
          ? commitStep(current, [...liveTextIntents(lifted), intent], { label: 'Edit text' })
          : commitIntent(current, intent, key ? { coalesceKey: key } : {})
      } catch (error) {
        // A change the document cannot hold is refused, never a crash.
        reportRejection(rejectionMessage(error))
        return current
      }
      if (!result.recorded) {
        reportRejection(result.violations[0]?.message)
        return current
      }
      edited.current = true
      setNotice(null)
      return result.history
    })
  }, [reportRejection])

  const applyStep = useCallback((intents: DesignEditIntent[], label: string, coalesceKey?: string) => {
    setHistory(current => {
      if (!current) return current
      let result: ReturnType<typeof commitStep>
      try {
        result = commitStep(current, intents, { label, coalesceKey })
      } catch (error) {
        reportRejection(rejectionMessage(error))
        return current
      }
      if (!result.recorded) {
        reportRejection(result.violations[0]?.message)
        return current
      }
      edited.current = true
      setNotice(null)
      return result.history
    })
  }, [reportRejection])

  /** New artboard size in pixels; `left`/`top` are pixels added on those sides, so layers stay put. */
  const resizeArtboard = useCallback((width: number, height: number, left = 0, top = 0, coalesce?: string) => {
    applyStep([{ objectId: 'canvas', property: 'canvasSize', value: { width, height, left, top } }], 'Resize artboard', coalesce)
  }, [applyStep])

  // Ask before sending a new flyer to any analysis service.
  useEffect(() => {
    if (autoMagic.current || !project || project.magicLayers !== 'pending' || !design || !flatFlyer) return
    autoMagic.current = true
    setLayerTarget('flyer')
    if (projectId) patchProject(projectId,{magicLayers:'offered'})
  }, [design, flatFlyer, project, projectId])

  const handleReplaceImage = useCallback(async (objectId: string, file: File) => {
    try {
      setNotice({ tone: 'info', text: 'Rendering the picture at 4K…' })
      const id = await putAsset((await pictureAt4K(file)).blob)
      setNotice(null)
      // The new photo keeps the box, frame and zoom; the old focal point was about the old picture, so it goes.
      const old = design?.objects.find(object => object.id === objectId)
      applyStep([
        { objectId, property: 'assetRef', value: `asset:${id}` },
        ...(old?.style.fx?.focus ? [{ objectId, property: 'fx' as const, value: { focus: null } }] : []),
      ], 'Replace photo')
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'That picture could not be stored.',
      })
    }
  }, [applyStep, design])

  const handleReorder = useCallback((objectId: string, direction: 'up' | 'down') => {
    if (!design) return
    const ordered = [...design.objects].sort((left, right) => left.zIndex - right.zIndex)
    const index = ordered.findIndex(object => object.id === objectId)
    const neighbour = ordered[direction === 'up' ? index + 1 : index - 1]
    if (index === -1 || !neighbour) return

    // A swap is two intents recorded as one step, so one undo reverses both.
    applyStep([
      { objectId, property: 'zIndex', value: neighbour.zIndex },
      { objectId: neighbour.id, property: 'zIndex', value: ordered[index].zIndex },
    ], 'Reorder layers')
  }, [applyStep, design])

  /** Behind every layer (but above the background) or in front of them all, as one step. */
  const sendLayerTo = useCallback((objectId: string, where: 'back' | 'front') => {
    if (!design) return
    const live = [...design.objects].filter(object => !object.status.removed).sort((left, right) => left.zIndex - right.zIndex)
    const moving = live.find(object => object.id === objectId)
    if (!moving) return
    const backgrounds = live.filter(object => object.kind === 'background' && object.id !== objectId)
    const rest = live.filter(object => object.kind !== 'background' && object.id !== objectId)
    const order = where === 'back' ? [...backgrounds, moving, ...rest] : [...backgrounds, ...rest, moving]
    const intents = order.flatMap((object, index) => (object.zIndex === index ? [] : [{ objectId: object.id, property: 'zIndex' as const, value: index }]))
    if (intents.length) applyStep(intents, where === 'back' ? 'Send to back' : 'Bring to front')
  }, [applyStep, design])

  /** A soft colour glow that wraps a layer, just behind it. */
  const addGlowBehind = useCallback((target: DesignObject, colors: string[]) => {
    if (!design) return
    const { layer, shifted } = glowBehind(design, target, colors)
    applyStep([
      ...shifted.map(item => ({ objectId: item.objectId, property: 'zIndex' as const, value: item.zIndex })),
      { objectId: layer.id, property: 'create', value: layer },
    ], 'Add colour glow')
    setSelectedId(layer.id)
  }, [applyStep, design, setSelectedId])

  /**
   * A colour glow from the Elements library, centred, just above the
   * background so it colours it behind everything. "Over everything" with
   * Tint or Light then spills it onto people and shapes too.
   */
  const insertGlow = useCallback((colors: string[], name: string) => {
    if (!design) return
    const live = design.objects.filter(object => !object.status.removed)
    const above = live.filter(object => object.kind !== 'background')
    const lowest = above.length ? Math.min(...above.map(object => object.zIndex)) : null
    const layer = glowLayer(design, colors, `${name} glow`, lowest === null ? {} : { zIndex: lowest })
    const shifted = lowest === null ? [] : above.filter(object => object.zIndex >= lowest)
      .map(object => ({ objectId: object.id, property: 'zIndex' as const, value: object.zIndex + 1 }))
    applyStep([...shifted, { objectId: layer.id, property: 'create', value: layer }], 'Add colour glow')
    setSelectedId(layer.id)
  }, [applyStep, design, setSelectedId])

  const handleDuplicate = useCallback((objectId: string) => {
    applyIntent({ objectId, property: 'duplicate', value: { id: newObjectId(), name: 'Copy' } })
  }, [applyIntent])

  const handleToggleVisibility = useCallback((object: DesignObject) => {
    applyIntent({ objectId: object.id, property: 'visible', value: !object.status.visible })
  }, [applyIntent])

  /** Pin a layer where it is, so editing everything around it never moves it; one step to undo. */
  const handleToggleLock = useCallback((object: DesignObject) => {
    const locking = !object.constraints.lockPosition
    applyStep([{ objectId: object.id, property: 'layerLocked', value: locking }], locking ? 'Lock layer' : 'Unlock layer')
  }, [applyStep])

  /** A new layer from the toolbar or a shortcut, selected and ready to edit. */
  const addLayer = useCallback((kind: NewLayerKind, options: Parameters<typeof makeLayer>[2] = {}) => {
    if (!design) return
    if (kind === 'image' && !options.assetRef) {
      pendingFrame.current = null
      openPictures()
      return
    }
    // New text contrasts with the background it lands on.
    const backdrop = design.objects.find(object => object.kind === 'background' && !object.status.removed)?.style.fill
    const textFill = kind === 'text' && options.fill === undefined ? (isLight(backdrop) ? '#0b1210' : '#ffffff') : options.fill
    const layer = makeLayer(design, kind, { ...options, fill: textFill })
    applyStep([{ objectId: layer.id, property: 'create', value: layer }], `Add ${layer.name.toLowerCase()}`)
    setSelectedId(layer.id)
  }, [applyStep, design, openPictures, setSelectedId])

  // The shape library: any shape, or a ready-made flyer piece (a shape and its words, grouped).
  const [layoutsOpen,setLayoutsOpen]=useState(false)
  const [smartResize,setSmartResize] = useState(false)
  const [refining, setRefining] = useState(false)
  const [merging, setMerging] = useState(false)
  // Back from another app's Share menu (/shared): the Browser opens with what was shared.
  const browserFirst = useRef(new URLSearchParams(window.location.search).has('browser'))
  const [shapesOpen, setShapesOpen] = useState(browserFirst.current)
  useEffect(() => { if (browserFirst.current) window.history.replaceState(window.history.state, '', window.location.pathname) }, [])
  const [myElements, setMyElements] = useState<MyElement[]>([])
  // How an element upload is going: in the Elements panel, or over the canvas if that was closed meanwhile.
  const [elementUpload, setElementUpload] = useState<Notice & { busy: boolean } | null>(null)
  useEffect(() => {
    if (shapesOpen) void listMyElements().then(setMyElements)
    else setElementUpload(current => (current?.busy ? current : null))
  }, [shapesOpen])
  const shownNotice = notice ?? (shapesOpen ? null : elementUpload)
  /** Where the next new shape goes: the middle, stepped down-right past any shape already sitting there. */
  const nextCenter = useCallback((): [number, number] => {
    const centres = (design?.objects ?? []).filter(object => !object.status.removed && object.kind !== 'background' && object.transform.bounds)
      .map(object => { const b = object.transform.bounds!; return [b.x + b.width / 2, b.y + b.height / 2] })
    let step = 0
    while (step < 8 && centres.some(([x, y]) => Math.abs(x - (50 + step * 4)) < 1 && Math.abs(y - (50 + step * 4)) < 1)) step++
    return [50 + step * 4, 50 + step * 4]
  }, [design])
  const insertShape = useCallback((item: LibraryShape) => {
    if (!design) return
    const layer = shapeLayer(design, item, { center: nextCenter() })
    applyStep([{ objectId: layer.id, property: 'create', value: layer }], `Add ${item.name.toLowerCase()}`)
    setSelectedId(layer.id)
  }, [applyStep, design, nextCenter, setSelectedId])
  const insertFlyerElement = useCallback((element: FlyerElement) => {
    const item = findShape(element.shapeId)
    if (!design || !item) return
    const canvasW = design.canvas.width || 1080, canvasH = design.canvas.height || 1350
    const base = shapeLayer(design, item, { size: element.size, fill: element.fill, name: element.name, center: nextCenter() })
    const box = base.transform.bounds!
    const inner = element.textBox ?? { x: 0.1, y: 0.1, width: 0.8, height: 0.8 }
    const textBounds = { x: box.x + box.width * inner.x, y: box.y + box.height * inner.y, width: box.width * inner.width, height: box.height * inner.height }
    const lines = element.text.split(/\r?\n/)
    const boxW = (textBounds.width / 100) * canvasW, boxH = (textBounds.height / 100) * canvasH
    const longest = Math.max(...lines.map(line => line.length))
    const fontSize = Math.round(Math.max(10, Math.min(boxH / lines.length / 1.15, boxW / (longest * 0.62))))
    const text = makeLayer(design, 'text', {
      text: element.text, bounds: textBounds, fill: element.textColor, fontSize, fontWeight: element.fontWeight ?? '800',
      fontFamily: element.fontFamily ?? 'Space Grotesk', textAlign: 'center', zIndex: base.zIndex + 1, name: `${element.name} text`,
    })
    const groupId = `group-${newObjectId().slice(6)}`
    base.relationships.groupId = groupId
    text.relationships.groupId = groupId
    applyStep([
      { objectId: base.id, property: 'create', value: base },
      { objectId: text.id, property: 'create', value: text },
    ], `Add ${element.name.toLowerCase()}`)
    setSelectedId(base.id)
  }, [applyStep, design, nextCenter, setSelectedId])

  /**
   * A photo on its way into a frame: the next picture chosen goes into this
   * shape (a library frame, or the shape layer it replaces) instead of being
   * placed as a plain picture.
   */
  /** The tool rail opens into labelled pills; the choice is remembered. */
  const [railOpen, setRailOpen] = useState(() => { try { return window.localStorage.getItem('spyda.toolRailOpen') === '1' } catch { return false } })
  const toggleRail = useCallback(() => setRailOpen(open => {
    try { window.localStorage.setItem('spyda.toolRailOpen', open ? '0' : '1') } catch { /* storage off */ }
    return !open
  }), [])
  const pendingFrame = useRef<{ mask: PhotoMask; bounds: PercentBox; replace?: DesignObject } | null>(null)
  const choosePhotoFor = useCallback((frame: { mask: PhotoMask; bounds: PercentBox; replace?: DesignObject }) => {
    pendingFrame.current = frame
    openPictures()
  }, [openPictures])
  const openPhotoFrame = useCallback((item: LibraryShape) => {
    if (!design) return
    const bounds = shapeLayer(design, item, { size: 0.45, center: nextCenter() }).transform.bounds!
    choosePhotoFor({ mask: newMask(item.id), bounds })
  }, [choosePhotoFor, design, nextCenter])
  /** An icon from the Elements library: a crisp SVG picture in the chosen colour. */
  const insertIcon = useCallback(async (icon: ElementIcon, color: string) => {
    if (!design) return
    try {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="512" height="512" color="${color}">${icon.svg}</svg>`
      const ref = await putAsset(new Blob([svg], { type: 'image/svg+xml' }))
      const canvasW = design.canvas.width || 1080, canvasH = design.canvas.height || 1350
      const sizePx = Math.min(canvasW, canvasH) * 0.16
      const [cx, cy] = nextCenter()
      const width = (sizePx / canvasW) * 100, height = (sizePx / canvasH) * 100
      const layer = makeLayer(design, 'image', { name: icon.name, assetRef: `asset:${ref}`, bounds: { x: cx - width / 2, y: cy - height / 2, width, height } })
      layer.kind = 'icon'
      layer.constraints.lockAspectRatio = true
      applyStep([{ objectId: layer.id, property: 'create', value: layer }], `Add ${icon.name.toLowerCase()} icon`)
      setSelectedId(layer.id)
    } catch {
      setNotice({ tone: 'error', text: 'That icon could not be added.' })
    }
  }, [applyStep, design, nextCenter, setSelectedId])
  /** A photo grid: placeholder cells, grouped, each ready for "Fill this shape with a photo". */
  const insertGrid = useCallback((grid: PhotoGrid) => {
    const cell = findShape('rounded-square')
    if (!design || !cell) return
    const canvasW = design.canvas.width || 1080, canvasH = design.canvas.height || 1350
    let widthPx = canvasW * 0.8, heightPx = widthPx / grid.aspect
    if (heightPx > canvasH * 0.75) { heightPx = canvasH * 0.75; widthPx = heightPx * grid.aspect }
    const width = (widthPx / canvasW) * 100, height = (heightPx / canvasH) * 100
    const [cx, cy] = nextCenter()
    const box = { x: cx - width / 2, y: cy - height / 2, width, height }
    const gap = Math.round(Math.min(canvasW, canvasH) * 0.012)
    const groupId = `group-${newObjectId().slice(6)}`
    const layers = gridCells(grid, box, canvasW, canvasH, gap).map((bounds, index) => {
      const layer = shapeLayer(design, cell, { bounds, fill: index % 2 ? '#d7dbe0' : '#e4e7eb', name: `Photo cell ${index + 1}` })
      layer.style.borderRadius = Math.round(gap * 1.2)
      layer.zIndex += index
      layer.relationships.groupId = groupId
      return layer
    })
    applyStep(layers.map(layer => ({ objectId: layer.id, property: 'create' as const, value: layer })), `Add ${grid.name.toLowerCase()} grid`)
    setSelectedId(layers[0].id)
    setNotice({ tone: 'info', text: 'Grid added. Select a cell, then Fill this shape with a photo.' })
  }, [applyStep, design, nextCenter, setSelectedId])
  const fillShapeWithPhoto = useCallback((object: DesignObject) => {
    if (!object.transform.bounds) return
    const geometry = object.geometry
    const rounded = geometry?.type === 'rect' && (object.style.borderRadius ?? 0) > 0
    const mask = geometry?.type === 'ellipse' ? newMask('circle')
      : geometry?.type === 'path' && geometry.points?.length ? newMask(null, geometry.points as [number, number][])
        : newMask(rounded ? 'rounded-square' : 'square')
    choosePhotoFor({ mask, bounds: object.transform.bounds, replace: object })
  }, [choosePhotoFor])

  const galleryPictures = useMemo(() => {
    if (!gallery) return []
    const seen = new Map<string, { ref: string; name: string; src: string }>()
    for (const object of design?.objects ?? []) {
      const ref = object.content.assetRef, src = ref ? images[ref]?.src : undefined
      if (ref?.startsWith('asset:') && src && !object.status.removed && !seen.has(ref)) seen.set(ref, { ref, name: object.name || 'Picture', src })
    }
    return [...seen.values()]
  }, [design, gallery, images])

  const handleImageFile = useCallback(async (file: File) => {
    if (!design) return
    const frame = pendingFrame.current
    pendingFrame.current = null
    try {
      // Every picture placed on the canvas is rendered at 4K, so it stays sharp at any zoom or export size.
      setNotice({ tone: 'info', text: 'Rendering the picture at 4K…' })
      const rendered = await pictureAt4K(file)
      const id = await putAsset(rendered.blob)
      const size = { width: rendered.width, height: rendered.height }
      setNotice(null)
      // As large as fits in 90% of the canvas, at the picture's own proportions,
      // centred: big enough to read its text and details without resizing it.
      const canvasRatio = (design.canvas.width || 1) / (design.canvas.height || 1)
      const pictureRatio = size.width / Math.max(1, size.height)
      if (frame) {
        // Into the frame: the photo fills the shape, cut to its outline.
        const layer = makeLayer(design, 'image', {
          assetRef: `asset:${id}`,
          name: frame.replace ? `${frame.replace.name} photo` : 'Photo frame',
          bounds: frame.bounds,
          zIndex: frame.replace?.zIndex,
        })
        layer.style.fx = { ...(frame.replace?.style.fx ?? {}), mask: frame.mask }
        if (frame.replace) {
          layer.transform.rotation = frame.replace.transform.rotation
          layer.transform.opacity = frame.replace.transform.opacity
          // A shape's outline carries over as the frame's border.
          if (frame.replace.style.stroke) { layer.style.stroke = frame.replace.style.stroke; layer.style.strokeWidth = frame.replace.style.strokeWidth ?? 4 }
          layer.relationships.groupId = frame.replace.relationships.groupId
        }
        applyStep([
          ...(frame.replace ? [{ objectId: frame.replace.id, property: 'removed' as const, value: true }] : []),
          { objectId: layer.id, property: 'create', value: layer },
        ], frame.replace ? 'Fill shape with photo' : 'Add photo frame')
        setSelectedId(layer.id)
        return
      }
      // On a phone a picture that fills the canvas leaves nothing to grab
      // around it, so it lands at about half the canvas there.
      const small = window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 768
      const most = small ? 55 : 90
      let width = most
      let height = (width * canvasRatio) / pictureRatio
      if (height > most) { height = most; width = (height * pictureRatio) / canvasRatio }
      addLayer('image', {
        assetRef: `asset:${id}`,
        name: file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 40) || 'Image',
        bounds: { x: (100 - width) / 2, y: (100 - height) / 2, width, height },
      })
      // Show the whole design with the new picture in it, even if the view was zoomed in.
      if (small) fitView()
    } catch (error) {
      setNotice({ tone: 'error', text: error instanceof Error ? error.message : 'That picture could not be added.' })
    }
  }, [addLayer, applyStep, design, fitView, setSelectedId])

  /** The design's animation as a file, drawn frame by frame off its own canvas layer. */
  const renderAnimation = useCallback(async (format: MotionFormat, report: (progress: number, label?: string) => void, watermark: boolean) => {
    const stage = stageRef.current
    const layer = stage?.getLayers()[0]
    if (!stage || !layer || !design || !poseRef.current) throw new Error('The canvas is not ready yet. Try again in a moment. Nothing was charged.')
    setSelectedId(null)
    setPlaying(null)
    // Let the selection and any playback clear first.
    await new Promise(resolve => window.setTimeout(resolve, 80))
    const mark = watermark ? (await watermarkLogo()).bitmap : null
    const surface = layer.getCanvas()
    const previous = surface.getPixelRatio()
    const label = format === 'mp4' ? 'Making your video…' : 'Making your GIF…'
    try {
      const width = design.canvas.width || stage.width()
      const height = design.canvas.height || stage.height()
      surface.setPixelRatio(Math.max(0.5, (width * Math.min(1, (format === 'mp4' ? 1920 : 720) / Math.max(width, height))) / stage.width()))
      return await exportAnimation(format, {
        width,
        height,
        length: playLength(design.objects),
        moving: hasMotion(design.objects),
        paint: (context, w, h, t) => {
          poseRef.current?.(t)
          layer.draw()
          context.fillStyle = '#ffffff'
          context.fillRect(0, 0, w, h)
          context.drawImage(layer.getNativeCanvasElement(), 0, 0, w, h)
          if (mark) paintWatermark(context, w, h, mark)
        },
      }, progress => report(progress, label))
    } finally {
      poseRef.current?.(null)
      surface.setPixelRatio(previous)
      layer.draw()
    }
  }, [design, setSelectedId])

  const handleExport = useCallback(async (options: Delivery = { format: 'png', scale: 1, name: '' }) => {
    const stage = stageRef.current
    if (!stage || !design) return
    const base = designFileName(options.name.trim() || designName, 'spyda-design')
    setExporting(true)
    try {
      // The download card charges for it once the picture is ready.
      await download({
        name: `${base}.${options.format === 'jpeg' ? 'jpg' : 'png'}`,
        kind: 'image',
        format: isMotion(options.format) ? options.format : options.format === 'jpeg' ? 'jpg' : 'png',
        animation: { moving: hasMotion(design.objects), seconds: playLength(design.objects), produce: renderAnimation },
        title: 'Download your design',
        preview: () => {
          const handles = stage.find('Transformer').filter(node => node.visible())
          handles.forEach(node => node.hide())
          try { return stage.toDataURL({ pixelRatio: Math.min(2, 640 / stage.width()) }) } finally { handles.forEach(node => node.show()) }
        },
        project: projectId ? `flyer:${projectId}` : undefined,
        unlocks: projectId ? [`project:${projectId}`] : undefined,
        produce: async () => {
          setSelectedId(null)
          // Let the selection handles disappear before the frame is captured.
          await new Promise(resolve => window.setTimeout(resolve, 80))
          // Render a little over size, then draw into a canvas of exactly the
          // design's pixels: the on-screen stage is rounded, so its ratio is not.
          const width = Math.round((design.canvas.width || stage.width()) * options.scale)
          const height = Math.round((design.canvas.height || stage.height()) * options.scale)
          const rendered = stage.toCanvas({ pixelRatio: Math.max(1, width / stage.width()) })
          const output = document.createElement('canvas')
          output.width = width
          output.height = height
          const context = output.getContext('2d')
          if (!context) throw new Error('No canvas context')
          context.imageSmoothingQuality = 'high'
          context.drawImage(rendered, 0, 0, width, height)
          const mimeType = options.format === 'jpeg' ? 'image/jpeg' : 'image/png'
          const blob = await new Promise<Blob | null>(resolve => output.toBlob(resolve, mimeType, 0.92))
          if (!blob) throw new Error('This design could not be exported. Remove any picture that failed to load and try again.')
          return blob
        },
      })
    } finally {
      setExporting(false)
    }
  }, [design, download, designName, projectId, renderAnimation, setSelectedId])

  /** The marketplace cover: the design as buyers will see it, without selection handles. */
  const makeCover = useCallback(async (size = 900, type: 'image/jpeg' | 'image/png' = 'image/jpeg') => {
    const stage = stageRef.current
    if (!stage || !design) throw new Error('The canvas is not ready yet.')
    setSelectedId(null)
    await new Promise(resolve => window.setTimeout(resolve, 80))
    const width = size
    const height = Math.round(width * ((design.canvas.height || stage.height()) / (design.canvas.width || stage.width())))
    const rendered = stage.toCanvas({ pixelRatio: Math.max(1, width / stage.width()) })
    const output = document.createElement('canvas')
    output.width = width
    output.height = height
    output.getContext('2d')?.drawImage(rendered, 0, 0, width, height)
    const blob = await new Promise<Blob | null>(resolve => output.toBlob(resolve, type, 0.88))
    if (!blob) throw new Error('The cover could not be made.')
    return blob
  }, [design, setSelectedId])

  /** Photo page: the design, at full size, goes into the video studio as a clip. */
  const [sending, setSending] = useState(false)
  const sendToVideo = useCallback(async () => {
    if (!design || !project) return
    setSending(true)
    try {
      const still = await makeCover(Math.max(720, Math.min(3840, design.canvas.width || 1080)), 'image/png')
      const key = await putAsset(still)
      persist(design)
      try { window.sessionStorage.setItem('spyda.lastCanvas', window.location.pathname) } catch { /* storage off */ }
      navigate(`/video?still=${encodeURIComponent(key)}&name=${encodeURIComponent(designName.slice(0, 60))}`)
    } catch (error) {
      setNotice({ tone: 'error', text: error instanceof Error ? error.message : 'The design could not be sent to the video.' })
    } finally {
      setSending(false)
    }
  }, [design, designName, makeCover, navigate, persist, project])

  /** The editable design for the marketplace: saved first, then packed with its pictures. */
  const makePackage = useCallback(async () => {
    if (!projectId || !design) throw new Error('Nothing to sell yet.')
    persist(design)
    const saved = readProject(projectId)
    if (!saved) throw new Error('This design could not be read.')
    return packFlyer(saved)
  }, [design, persist, projectId])

  /** Pen tool: points in canvas percent until the path closes or Enter ends it. */
  const finishPen = useCallback((points: [number, number][], closed: boolean) => {
    setPenPoints(null)
    if (!design || points.length < 2) return
    const layer = pathFromPoints(design, points, closed && points.length >= 3)
    if (!layer) return
    applyStep([{ objectId: layer.id, property: 'create', value: layer }], closed ? 'Draw shape' : 'Draw path')
    setSelectedId(layer.id)
  }, [applyStep, design, setSelectedId])

  // Decided from the current points, never inside a state updater: updaters
  // must stay pure, and creating the layer there could run it twice.
  const addPenPoint = useCallback((point: [number, number]) => {
    const points = penPoints ?? []
    const first = points[0]
    // Clicking the first point again closes the shape.
    if (first && points.length >= 3 && Math.hypot(point[0] - first[0], point[1] - first[1]) < 2.2) {
      finishPen(points, true)
      return
    }
    setPenPoints([...points, point])
  }, [finishPen, penPoints])

  /** The pixels of a picture layer: its own asset, or its region of the flat flyer. */
  const pictureBlob = useCallback(async (object: DesignObject): Promise<Blob> => {
    const own = object.content.assetRef ? images[object.content.assetRef] : undefined
    if (own) return (await fetch(own.src)).blob()
    const bounds = object.transform.bounds
    if (!flatFlyer || !bounds) throw new Error('This picture has no pixels to work with yet.')
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round((bounds.width / 100) * flatFlyer.naturalWidth))
    canvas.height = Math.max(1, Math.round((bounds.height / 100) * flatFlyer.naturalHeight))
    canvas.getContext('2d')?.drawImage(
      flatFlyer,
      (bounds.x / 100) * flatFlyer.naturalWidth, (bounds.y / 100) * flatFlyer.naturalHeight, canvas.width, canvas.height,
      0, 0, canvas.width, canvas.height,
    )
    return new Promise((resolve, reject) => canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('The picture could not be read.'))), 'image/png'))
  }, [flatFlyer, images])

  const handleRemoveBackground = useCallback(async (object: DesignObject) => {
    setPictureBusy('background')
    setNotice({ tone: 'info', text: 'Removing the background. The first time, the cut-out model downloads once.' })
    try {
      const source = await pictureBlob(object)
      const { removePictureBackground } = await import('../lib/background-removal')
      const cutout = await removePictureBackground(source)
      const id = await putAsset((await pictureAt4K(cutout)).blob)
      applyStep([{ objectId: object.id, property: 'assetRef', value: `asset:${id}` }], 'Remove background')
      setNotice({ tone: 'info', text: 'Background removed. Undo brings it back.' })
    } catch (error) {
      setNotice({ tone: 'error', text: error instanceof Error ? error.message : 'The background could not be removed.' })
    } finally {
      setPictureBusy(null)
    }
  }, [applyStep, pictureBlob])

  /**
   * Image Enhancer: restores the picture's clarity, detail and colour (and
   * brings a small picture up to 4K first). One undo puts the original back.
   */
  const handleEnhance = useCallback(async (object: DesignObject, strength: EnhanceStrength = 'balanced') => {
    setPictureBusy('enhance')
    setNotice({ tone: 'info', text: 'Enhancing the picture: cleaning noise, sharpening details and restoring colour…' })
    try {
      const drawable = await loadDrawable(await pictureBlob(object))
      const canvas = renderAt4K(drawable)
      if ('close' in drawable) drawable.close()
      await enhanceCanvas(canvas, ENHANCE_PRESETS[strength])
      const id = await putAsset(await encodeCanvas(canvas, hasTransparency(canvas)))
      applyStep([{ objectId: object.id, property: 'assetRef', value: `asset:${id}` }], 'Enhance picture')
      setNotice({ tone: 'info', text: `Picture enhanced (${strength}). Undo puts the original back.` })
    } catch (error) {
      setNotice({ tone: 'error', text: error instanceof Error ? error.message : 'The picture could not be enhanced.' })
    } finally {
      setPictureBusy(null)
    }
  }, [applyStep, pictureBlob])

  /**
   * Vectorize: renders the layer on its own (picture, logo, icon, shape or
   * text, with its effects), traces it into flat colour shapes and puts them
   * in its place as one group, with the original kept hidden underneath. Or
   * downloads the trace as an SVG file. One undo puts the layer back.
   */
  const handleVectorize = useCallback(async (object: DesignObject, options: VectorizeOptions, output: 'layers' | 'svg') => {
    const stage = stageRef.current
    const node = stage?.findOne((candidate: Konva.Node) => candidate.id() === object.id)
    const bounds = object.transform.bounds
    if (!stage || !node || !bounds || !design) { setNotice({ tone: 'error', text: 'Select a layer on the artboard to vectorize it.' }); return }
    setPictureBusy('vectorize')
    setNotice({ tone: 'info', text: 'Vectorizing: finding the colours and tracing every shape…' })
    const rotation = node.rotation()
    const handles = stage.find('Transformer')
    try {
      // Traced upright and without the selection handles, then cropped to the layer's own box.
      node.rotation(0)
      handles.forEach(handle => handle.visible(false))
      const at = node.getAbsolutePosition()
      const width = node.width() || (bounds.width / 100) * stage.width()
      const height = node.height() || (bounds.height / 100) * stage.height()
      const target = 600 + options.detail * 600
      const canvas = node.toCanvas({ x: at.x, y: at.y, width, height, pixelRatio: Math.min(8, Math.max(0.25, target / Math.max(width, height))) })
      node.rotation(rotation)
      handles.forEach(handle => handle.visible(true))
      const result = await vectorizeCanvas(canvas, options)
      if (!result.shapes.length) throw new Error('Nothing to trace here: try more colours, or switch off "Leave out the background".')

      if (output === 'svg') {
        const size = { width: Math.round((bounds.width / 100) * (design.canvas.width || 1080)), height: Math.round((bounds.height / 100) * (design.canvas.height || 1350)) }
        const file = new Blob([vectorToSvg(result, size)], { type: 'image/svg+xml' })
        const saved = await download({
          kind: 'file',
          gratis: true,
          produce: async () => file,
          name: `${(object.name || 'vector').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'vector'}.svg`,
        })
        if (saved) setNotice({ tone: 'info', text: `SVG downloaded: ${result.shapes.length} shapes in ${result.palette.length} colours.` })
        return
      }

      // Room in the stacking order: the shapes take the original's place, everything above moves up.
      const count = result.shapes.length
      const groupId = `group-${newObjectId().slice(6)}`
      const seam = Math.max(0.5, Math.max(design.canvas.width || 1080, design.canvas.height || 1350) / 1400)
      const layers = result.shapes.map((shape, index) => {
        const layer = makeLayer(design, 'path', {
          bounds: {
            x: bounds.x + shape.box.x * bounds.width,
            y: bounds.y + shape.box.y * bounds.height,
            width: Math.max(0.01, shape.box.width * bounds.width),
            height: Math.max(0.01, shape.box.height * bounds.height),
          },
          points: shape.points,
          closed: true,
          name: `${object.name || 'Vector'} · ${index + 1}`,
          zIndex: object.zIndex + 1 + index,
        })
        layer.style.fill = shape.color
        // A hairline of the same colour closes the seams between neighbouring shapes.
        layer.style.stroke = shape.color
        layer.style.strokeWidth = seam
        layer.transform.opacity = object.transform.opacity
        layer.relationships.groupId = groupId
        return layer
      })
      applyStep([
        ...design.objects
          .filter(other => other.id !== object.id && other.zIndex > object.zIndex)
          .map(other => ({ objectId: other.id, property: 'zIndex' as const, value: other.zIndex + count })),
        { objectId: object.id, property: 'visible', value: false },
        ...layers.map(layer => ({ objectId: layer.id, property: 'create' as const, value: layer })),
      ], 'Vectorize')
      setSelectedId(layers[0].id)
      setNotice({ tone: 'info', text: `Vectorized into ${count} shapes in ${result.palette.length} colours. The original is hidden under them; undo puts it back.${rotation ? ' The shapes are upright: rotate the group to match.' : ''}` })
    } catch (error) {
      node.rotation(rotation)
      handles.forEach(handle => handle.visible(true))
      setNotice({ tone: 'error', text: error instanceof Error ? error.message : 'The layer could not be vectorized.' })
    } finally {
      setPictureBusy(null)
    }
  }, [applyStep, design, setSelectedId])

  /** Manual splits stay in a review dialog until the user applies the new layers. */
  const handleMagicLayers = (object: DesignObject) => {
    if (!layerTarget && design) setLayerTarget(object.kind === 'background' ? 'flyer' : object)
  }
  const openLayerStudio = () => { if (!layerTarget && design) setLayerTarget('flyer') }

  const applyLayers = (layers: DesignObject[], selected?: string) => {
    if (!design || !layerTarget || !history) return
    if (layerTarget === 'flyer') {
      const ids = layers.map(layer => layer.id)
      const next = { ...design, objects:layers,
        sections:design.sections.map((section,i) => ({ ...section,objectIds:i ? [] : ids })) }
      edited.current = true
      setHistory(replaceLayers(history,next))
      if (projectId) patchProject(projectId,{ magicLayers:'done' })
    } else {
      const result = commitStep(history,[
        { objectId:layerTarget.id, property:'removed', value:true },
        ...layers.map(layer => ({ objectId:layer.id, property:'create' as const, value:{...layer,sectionId:layerTarget.sectionId} })),
      ],'Magic Layers')
      if (!result.recorded || result.violations.length) throw new Error(result.violations[0]?.message || 'Unlock the picture before splitting it.')
      edited.current = true
      // Keep existing overlays above the picture instead of covering them with its new backdrop.
      const order = [...design.objects].sort((a,b)=>a.zIndex-b.zIndex)
        .flatMap(o=>o.id===layerTarget.id ? [o.id,...layers.map(l=>l.id)] : [o.id])
      const objects = result.document.objects.map(o=>({...o,zIndex:order.indexOf(o.id)}))
      setHistory(replaceLayers(history,{...result.document,objects}))
    }
    setLayerTarget(null)
    setSelectedId(selected ?? null)
    setLayerTab('layers')
    setNotice({tone:'info',text:'Created '+layers.length+' layers. Undo restores the previous design.'})
  }

  /** Only the background of a flattened flyer: rebuilt by the image model, or on this device for free. */
  const extractBackground = useCallback(async (object: DesignObject, how: 'ai' | 'local') => {
    const frame = object.transform.bounds
    if (!design || !frame) throw new Error('This picture has no pixels to work with yet.')
    setNotice({ tone: 'info', text: how === 'ai' ? 'Rebuilding the background. This takes up to a minute.' : 'Finding the background. The first time, the cut-out model downloads once.' })
    const source = await loadDrawable(await pictureBlob(object))
    try {
      let picture: HTMLCanvasElement | null | undefined
      let credits = 0
      if (how === 'ai') {
        const { rebuildBackground } = await import('../lib/layer-review')
        ;({ picture, credits } = await rebuildBackground(source))
      } else {
        const [{ runMagicLayers }, { backgroundOnly }] = await Promise.all([import('../lib/magic-layers'), import('../lib/background-fill')])
        // The lifted pieces only show where to fill, so they are not stored.
        const pieces = new Map<string, Blob>()
        const { objects } = await runMagicLayers({
          source, frame, document: design, analysed: [], wholeFlyer: false,
          saveAsset: async blob => { const id = `piece-${pieces.size}`; pieces.set(id, blob); return id },
          onProgress: label => setNotice({ tone: 'info', text: `${label}…` }),
        })
        picture = await backgroundOnly(source, objects.filter(layer => !isBackdrop(layer)), pieces, frame)
      }
      if (!picture) throw new Error('The background could not be separated. The flyer is unchanged.')
      const id = await putAsset((await pictureAt4K(await encodeCanvas(picture, false))).blob)
      const layer = makeLayer(design, 'image', { assetRef: `asset:${id}`, name: 'Flyer background', bounds: { ...frame }, zIndex: object.zIndex })
      layer.sectionId = object.sectionId
      layer.source = { provider: 'magic-layers', confidence: 1, evidence: ['inpainted-background'] }
      return { layer, credits }
    } finally {
      if ('close' in source) source.close()
      setNotice(null)
    }
  }, [design, pictureBlob])

  /** Spyda AI: the canvas as layers out, validated operations back in, one undo step. */
  const runAssist = useCallback(async (instruction: string, attached: Reference[] = []) => {
    if (!design || assistBusy) return
    const entry = (role: AssistEntry['role'], text: string, error = false): AssistEntry => ({ id: `${Date.now()}-${Math.random()}`, role, text, error })
    setAssistEntries(current => [...current, { ...entry('user', instruction), attachments: sentAttachments(attached) }])
    setAssistDraft('')
    setAssistBusy(true)
    try {
      const result = await requestCanvasAssist(
        { instruction, ...describeCanvas(design), attached },
        await spydaRequestHeaders({ openai: '', groq: '' }, pickedModel('tools')),
      )
      const { intents, skipped, extract } = translateOperations(design, result.operations, instruction)
      if (extract) {
        // Never spend credits unasked: the choice and its price come first.
        const offer = entry('assistant', `This flyer is one flat picture, so its background has to be rebuilt behind the text and pictures. AI does this properly. The free version runs on your device and suits simple flyers; busy ones can keep some leftovers.`)
        setBackgroundOffer({ entryId: offer.id, objectId: extract.id, intents, label: `Spyda AI: ${instruction.slice(0, 40)}` })
        setAssistEntries(current => [...current.map(item => ({ ...item, actions: undefined })), { ...offer, actions: BACKGROUND_CHOICES }])
        return
      }
      if (intents.length) applyStep(intents, `Spyda AI: ${instruction.slice(0, 40)}`)
      const note = !intents.length
        ? ' No changes could be applied.'
        : skipped ? ` (${skipped} change${skipped > 1 ? 's' : ''} skipped.)` : ''
      setAssistEntries(current => [...current, { ...entry('assistant', `${result.reply}${note}`), by: result.by }])
    } catch (error) {
      setAssistEntries(current => [...current, entry('assistant', error instanceof Error ? error.message : 'Spyda AI could not change the design.', true)])
    } finally {
      setAssistBusy(false)
    }
  }, [applyStep, assistBusy, design])

  const chooseBackground = async (entryId: string, how: string) => {
    const offer = backgroundOffer
    if (!design || assistBusy || offer?.entryId !== entryId) return
    const say = (text: string, error = false) => setAssistEntries(current => [...current, { id: `${Date.now()}-${Math.random()}`, role: 'assistant', text, error }])
    const setActions = (actions?: AssistEntry['actions']) => setAssistEntries(current => current.map(item => item.id === entryId ? { ...item, actions } : item))
    const present = (id: string) => design.objects.find(object => object.id === id && !object.status.removed)
    const flyer = present(offer.objectId)
    setActions(undefined)
    if (!flyer) { say('That flyer is no longer on the canvas. Undo to bring it back, then ask again.', true); return }
    setAssistBusy(true)
    try {
      const { layer, credits } = await extractBackground(flyer, how === 'ai' ? 'ai' : 'local')
      applyStep([
        ...offer.intents.filter(intent => intent.property === 'create' || present(intent.objectId)),
        { objectId: flyer.id, property: 'removed', value: true },
        { objectId: layer.id, property: 'create', value: layer },
      ], offer.label)
      say(credits
        ? `Done. Only the background is left. ${credits} credits used. Undo brings the flyer back.`
        : 'Done, using the free version. If anything is left over, undo and ask again to rebuild it with AI.')
    } catch (error) {
      say(error instanceof Error ? error.message : 'The background could not be rebuilt. The flyer is unchanged.', true)
      setActions(BACKGROUND_CHOICES)
    } finally {
      setAssistBusy(false)
    }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      const target = event.target as HTMLElement | null
      const typing = Boolean(target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        setHistory(current => {
          if (!current) return current
          return event.shiftKey ? redo(current) : undo(current)
        })
        return
      }
      if (typing) return
      const pan = canvasKeyPan(event)
      if (pan && canvasViewport.current && !target?.isContentEditable && !showShortcuts) {
        event.preventDefault()
        canvasViewport.current.scrollBy(pan)
        return
      }
      // While drawing, the pen owns Enter, Escape and Backspace.
      if (penPoints) {
        if (event.key === 'Enter') { event.preventDefault(); finishPen(penPoints, false); return }
        if (event.key === 'Escape') { event.preventDefault(); setPenPoints(null); return }
        if (event.key === 'Backspace' || event.key === 'Delete') { event.preventDefault(); setPenPoints(penPoints.slice(0, -1)); return }
      }
      const selected = selectedId ? design?.objects.find(object => object.id === selectedId) : null
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'd' && selectedId) {
        event.preventDefault()
        duplicateSelection()
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') { event.preventDefault(); selectAll(); return }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'g') { event.preventDefault(); if (event.shiftKey) ungroupSelection(); else groupSelection(); return }
      if (event.metaKey || event.ctrlKey) {
        if (event.key === '=' || event.key === '+') { event.preventDefault(); zoomBy(1.25); return }
        if (event.key === '-') { event.preventDefault(); zoomBy(0.8); return }
        if (event.key === '0') { event.preventDefault(); fitView(); return }
        if (event.key === '1') { event.preventDefault(); zoomActual(); return }
      }
      if (event.metaKey || event.ctrlKey) {
        const key = event.key.toLowerCase()
        if (key === 'c' && event.shiftKey) { event.preventDefault(); copyStyle(); return }
        if (key === 'v' && event.shiftKey) { event.preventDefault(); pasteStyle(); return }
        if (key === 'c') { if (copySelected()) event.preventDefault(); return }
        if (key === 'x' && selectedId) { event.preventDefault(); if (copySelected()) deleteSelection(); return }
        if (key === 'v' && clipboard.current) { event.preventDefault(); pasteClipboard(); return }
        if (event.key === ']' && selectedId) { event.preventDefault(); if (event.shiftKey) moveToEdge(selectedId, 'front'); else handleReorder(selectedId, 'up'); return }
        if (event.key === '[' && selectedId) { event.preventDefault(); if (event.shiftKey) moveToEdge(selectedId, 'back'); else handleReorder(selectedId, 'down'); return }
        if (event.key === 'Enter') { event.preventDefault(); if (playing != null) setPlaying(null); else play(); return }
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === '?') { setShowShortcuts(value => !value); return }
      const pageIndex = event.shiftKey ? Number(event.code.replace('Digit', '')) - 1 : -1
      if (pageIndex >= 0 && pageIndex < PAGE_ORDER.length) {
        event.preventDefault()
        setPage(PAGE_ORDER[pageIndex])
        return
      }
      if (event.key === 'Escape') { setSelectedId(null); setContextMenu(null); setPlaying(null) }
      if ((event.key === 'Delete' || event.key === 'Backspace') && selectedId) {
        event.preventDefault()
        deleteSelection()
        return
      }
      if (event.key.toLowerCase() === 's' && !event.altKey) { event.preventDefault(); setShapesOpen(open => !open); return }
      const tool = ({ v: 'select', t: 'text', r: 'rect', o: 'circle', i: 'image', l: 'line', p: 'pen' } as const)[event.key.toLowerCase() as 'v' | 't' | 'r' | 'o' | 'i' | 'l' | 'p']
      if (tool) {
        event.preventDefault()
        if (tool === 'select') { setSelectedId(null); setPenPoints(null) }
        else if (tool === 'pen') { setSelectedId(null); setPenPoints(current => (current ? null : [])) }
        else addLayer(tool)
        return
      }
      // Nudge in artboard pixels so the step stays the same at every zoom.
      const step = event.shiftKey ? 10 : 1
      const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key as 'ArrowLeft']
      if (delta && selection.length) {
        event.preventDefault()
        nudgeSelection(delta[0], delta[1])
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  /** A grouped layer brings its whole group, unless `exact` (Alt-click) picks just it. */
  const groupOf = (objectId: string) => {
    const group = design?.objects.find(object => object.id === objectId)?.relationships.groupId
    return group && design
      ? design.objects.filter(object => object.relationships.groupId === group && !object.status.removed).map(object => object.id)
      : [objectId]
  }

  const selectLayer = (objectId: string | null, mode: 'replace' | 'toggle' = 'replace', exact = false) => {
    setContextMenu(null)
    if (!objectId) { setSelection([]); return }
    const members = exact ? [objectId] : groupOf(objectId)
    const ordered = [...members.filter(id => id !== objectId), objectId]
    if (mode === 'toggle') {
      setSelection(current => (members.every(id => current.includes(id))
        ? current.filter(id => !members.includes(id))
        : [...current.filter(id => !members.includes(id)), ...ordered]))
    } else setSelection(ordered)
  }

  const selectMany = (objectIds: string[], additive: boolean) => {
    setContextMenu(null)
    const expanded = [...new Set(objectIds.flatMap(id => groupOf(id)))]
    setSelection(current => (additive ? [...new Set([...current, ...expanded])] : expanded))
  }

  const selectAll = () => {
    if (!design) return
    setSelection(design.objects.filter(object => !object.status.removed && object.status.visible && object.kind !== 'background' && !object.protection.locked).map(object => object.id))
  }

  const selectedObjects = (design?.objects ?? []).filter(object => selection.includes(object.id) && !object.status.removed)
  const editableSelection = selectedObjects.filter(object => !object.protection.locked && object.kind !== 'background')
  const multi = selectedObjects.length > 1

  /* ── many layers at once ──────────────────────────────────────────── */

  const unionOf = (objects: DesignObject[]) => {
    const boxes = objects.map(object => object.transform.bounds).filter((box): box is PercentBox => Boolean(box))
    const x0 = Math.min(...boxes.map(box => box.x)), y0 = Math.min(...boxes.map(box => box.y))
    const x1 = Math.max(...boxes.map(box => box.x + box.width)), y1 = Math.max(...boxes.map(box => box.y + box.height))
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
  }

  const alignMany = (mode: AlignMode) => {
    const movable = editableSelection.filter(object => object.transform.bounds && !object.constraints.lockPosition)
    if (!movable.length) return
    const frame = alignTo === 'frame' || movable.length === 1 ? { x: 0, y: 0, width: 100, height: 100 } : unionOf(movable)
    const intents: DesignEditIntent[] = movable.map(object => {
      const b = object.transform.bounds!
      const next = {
        left: { x: frame.x }, center: { x: frame.x + (frame.width - b.width) / 2 }, right: { x: frame.x + frame.width - b.width },
        top: { y: frame.y }, middle: { y: frame.y + (frame.height - b.height) / 2 }, bottom: { y: frame.y + frame.height - b.height },
      }[mode]
      return { objectId: object.id, property: 'bounds', value: { ...b, ...next }, explicitGeometryChange: true }
    })
    applyStep(intents, `Align ${mode}`)
  }

  /** Equal gaps between the layers, keeping the outermost two where they are. */
  const distribute = (axis: 'x' | 'y') => {
    const movable = editableSelection.filter(object => object.transform.bounds && !object.constraints.lockPosition)
    if (movable.length < 3) return
    const size = (b: PercentBox) => (axis === 'x' ? b.width : b.height)
    const start = (b: PercentBox) => (axis === 'x' ? b.x : b.y)
    const sorted = [...movable].sort((a, b) => start(a.transform.bounds!) + size(a.transform.bounds!) / 2 - (start(b.transform.bounds!) + size(b.transform.bounds!) / 2))
    const first = sorted[0].transform.bounds!, last = sorted[sorted.length - 1].transform.bounds!
    const span = start(last) + size(last) - start(first)
    const gap = (span - sorted.reduce((sum, object) => sum + size(object.transform.bounds!), 0)) / (sorted.length - 1)
    let cursor = start(first)
    const intents: DesignEditIntent[] = sorted.map(object => {
      const b = object.transform.bounds!
      const value = axis === 'x' ? { ...b, x: cursor } : { ...b, y: cursor }
      cursor += size(b) + gap
      return { objectId: object.id, property: 'bounds', value, explicitGeometryChange: true }
    })
    applyStep(intents, axis === 'x' ? 'Spread across' : 'Spread down')
  }

  const groupSelection = () => {
    if (editableSelection.length < 2) return
    const groupId = `group-${newObjectId().slice(6)}`
    applyStep(editableSelection.map(object => ({ objectId: object.id, property: 'groupId' as const, value: groupId })), 'Group')
  }

  const ungroupSelection = () => {
    const grouped = editableSelection.filter(object => object.relationships.groupId)
    if (grouped.length) applyStep(grouped.map(object => ({ objectId: object.id, property: 'groupId' as const, value: null })), 'Ungroup')
  }

  /** One new shape in place of the chosen ones, as a single step to undo. */
  const combineSelection = async (mode: CombineMode) => {
    const layers = editableSelection.filter(canCombine)
    if (!design || layers.length < 2) return
    try {
      const { COMBINE_LABELS, combineShapes } = await import('../lib/shape-combine')
      const layer = combineShapes(design, layers, mode)
      if (!layer) { setNotice({ tone: 'info', text: 'Those shapes leave nothing behind. Move them so they overlap, then try again.' }); return }
      applyStep([
        ...layers.map(object => ({ objectId: object.id, property: 'removed' as const, value: true })),
        { objectId: layer.id, property: 'create', value: layer },
      ], COMBINE_LABELS[mode])
      setSelection([layer.id])
    } catch {
      setNotice({ tone: 'error', text: 'Those shapes could not be combined. Check your connection and try again.' })
    }
  }

  /** Copies of every selected layer; grouped copies form a new group of their own. */
  const duplicateSelection = () => {
    if (!editableSelection.length) return
    const groups = new Map<string, string>()
    const intents: DesignEditIntent[] = []
    const created: string[] = []
    for (const object of editableSelection) {
      const id = newObjectId()
      created.push(id)
      intents.push({ objectId: object.id, property: 'duplicate', value: { id, name: `${object.name} copy`.slice(0, 60) } })
      const group = object.relationships.groupId
      if (group) {
        if (!groups.has(group)) groups.set(group, `group-${newObjectId().slice(6)}`)
        intents.push({ objectId: id, property: 'groupId', value: groups.get(group) })
      }
    }
    applyStep(intents, editableSelection.length > 1 ? `Duplicate ${editableSelection.length} layers` : 'Duplicate')
    setSelection(created)
  }

  const deleteSelection = () => {
    if (!editableSelection.length) return
    applyStep(editableSelection.map(object => ({ objectId: object.id, property: 'removed' as const, value: true })), editableSelection.length > 1 ? `Delete ${editableSelection.length} layers` : 'Delete layer')
    setSelection([])
  }

  const nudgeSelection = (pixelsX: number, pixelsY: number) => {
    const movable = editableSelection.filter(object => object.transform.bounds && !object.constraints.lockPosition)
    if (!movable.length) return
    // Layers may hang past the artboard edge; the engine keeps a strip of each on it.
    const sx = (pixelsX * 100) / (design?.canvas.width || 1080)
    const sy = (pixelsY * 100) / (design?.canvas.height || 1350)
    applyStep(movable.map(object => {
      const b = object.transform.bounds!
      return {
        objectId: object.id,
        property: 'bounds' as const,
        value: {
          ...b,
          x: b.x + sx,
          y: b.y + sy,
        },
        explicitGeometryChange: true,
      }
    }), 'Nudge layers', `move:${movable.map(object => object.id).join(',')}`)
  }

  /* ── arrange, clipboard and style ─────────────────────────────────── */

  const moveToEdge = (objectId: string, edge: 'front' | 'back') => {
    if (!design) return
    const others = design.objects.filter(object => object.id !== objectId && object.kind !== 'background' && !object.status.removed)
    const z = edge === 'front'
      ? Math.max(0, ...others.map(object => object.zIndex)) + 1
      : Math.min(...others.map(object => object.zIndex), 1) - 1
    applyIntent({ objectId, property: 'zIndex', value: z })
  }

  /** Saves the selected layers to My elements, with a picture of just them for the library. */
  const saveSelectionAsElement = async () => {
    const chosen = editableSelection.length ? editableSelection : selectedObjects.filter(object => object.kind !== 'background')
    const stage = stageRef.current
    const union = unionBox(chosen)
    if (!design || !chosen.length || !union) return
    let preview = ''
    if (stage) {
      const keep = new Set(chosen.map(object => object.id))
      const hidden: Konva.Node[] = []
      for (const node of stage.find((node: Konva.Node) => node.getType() !== 'Layer' && (node.getClassName() === 'Transformer' || Boolean(node.id() && objects.some(object => object.id === node.id()) && !keep.has(node.id()))))) {
        if (node.visible()) { node.visible(false); hidden.push(node) }
      }
      const pad = 2
      const x = Math.max(0, ((union.x - pad) / 100) * stage.width()), y = Math.max(0, ((union.y - pad) / 100) * stage.height())
      const width = Math.min(stage.width() - x, ((union.width + pad * 2) / 100) * stage.width())
      const height = Math.min(stage.height() - y, ((union.height + pad * 2) / 100) * stage.height())
      try {
        preview = stage.toDataURL({ x, y, width, height, pixelRatio: Math.min(4, 240 / Math.max(1, width, height)) })
      } catch { /* a picture from another site can block the preview; the element still saves */ }
      hidden.forEach(node => node.visible(true))
      stage.batchDraw()
    }
    const name = (chosen.length === 1 ? chosen[0].name : `${chosen[0].name} and ${chosen.length - 1} more`).slice(0, 60)
    await saveMyElement({ name, preview, objects: chosen.map(object => structuredClone(object)), canvas: { width: design.canvas.width || 1080, height: design.canvas.height || 1350 } })
    setMyElements(await listMyElements())
    setNotice({ tone: 'info', text: `Saved to My elements. Find it under Elements in any design.` })
  }

  const insertMyElement = (element: MyElement) => {
    if (!design) return
    const copies = placeMyElement(element, { width: design.canvas.width || 1080, height: design.canvas.height || 1350 }, Math.max(0, ...design.objects.map(object => object.zIndex)), newObjectId)
    if (!copies.length) return
    applyStep(copies.map(copy => ({ objectId: copy.id, property: 'create' as const, value: copy })), `Add ${element.name}`)
    setSelection(copies.map(copy => copy.id))
  }

  /** An uploaded picture (PNG, SVG, WebP or JPEG) kept as a reusable element. */
  const savePictureElement = async (file: File, base: DesignDocument, createdAt: number) => {
    if (!/^image\/(png|svg\+xml|webp|jpeg|gif)$/.test(file.type)) throw new Error('Choose PNG, SVG, WebP or JPEG pictures, or a zip file of them.')
    const url = URL.createObjectURL(file)
    try {
      const picture = new Image(); picture.src = url
      await picture.decode().catch(() => { throw new Error(`${file.name} could not be read as a picture.`) })
      const ref = await putAsset(file)
      const naturalW = picture.naturalWidth || 512, naturalH = picture.naturalHeight || 512
      const canvasW = base.canvas.width || 1080, canvasH = base.canvas.height || 1350
      const side = Math.min(canvasW, canvasH) * 0.4
      const scale = side / Math.max(naturalW, naturalH)
      const width = ((naturalW * scale) / canvasW) * 100, height = ((naturalH * scale) / canvasH) * 100
      const layer = makeLayer(base, 'image', { name: file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 40) || 'My element', assetRef: `asset:${ref}`, bounds: { x: 50 - width / 2, y: 50 - height / 2, width, height } })
      const thumb = document.createElement('canvas')
      const t = 240 / Math.max(naturalW, naturalH)
      thumb.width = Math.max(1, Math.round(naturalW * t)); thumb.height = Math.max(1, Math.round(naturalH * t))
      thumb.getContext('2d')?.drawImage(picture, 0, 0, thumb.width, thumb.height)
      await saveMyElement({ name: layer.name, preview: thumb.toDataURL('image/png'), objects: [layer], canvas: { width: canvasW, height: canvasH } }, createdAt)
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  /** Pictures, and every picture inside any zip among them, become elements. */
  const uploadMyElements = async (files: File[]) => {
    if (!design) return
    const problems: string[] = []
    const pictures: File[] = []
    let other = 0, tooBig = 0
    for (const file of files) {
      if (!isZip(file)) { pictures.push(file); continue }
      setElementUpload({ tone: 'info', text: `Unzipping ${file.name}…`, busy: true })
      try {
        const found = await picturesInZip(file)
        pictures.push(...found.pictures)
        other += found.other
        tooBig += found.tooBig
        if (!found.pictures.length) problems.push(`${file.name} has no PNG, SVG, WebP or JPEG pictures Spyda can add.`)
      } catch (error) {
        problems.push(error instanceof Error ? error.message : `${file.name} could not be opened.`)
      }
    }
    // The library shows the newest first, so each picture is stamped a little older than the one before it.
    const now = Date.now()
    let added = 0, unreadable = 0
    for (const [index, picture] of pictures.entries()) {
      if (pictures.length > 1) setElementUpload({ tone: 'info', text: `Adding element ${index + 1} of ${pictures.length}…`, busy: true })
      try {
        await savePictureElement(picture, design, now - index)
        added += 1
        if (added % 12 === 0) setMyElements(await listMyElements())
      } catch (error) {
        if (error instanceof DOMException && error.name === 'QuotaExceededError') {
          problems.push('This browser is out of storage space, so the rest were not added.')
          break
        }
        unreadable += 1
        if (pictures.length === 1) problems.push(error instanceof Error ? error.message : 'That picture could not be saved.')
      }
    }
    setMyElements(await listMyElements())
    const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`
    if (unreadable && pictures.length > 1) problems.push(`${plural(unreadable, 'picture', 'pictures')} could not be read.`)
    if (tooBig) problems.push(`${plural(tooBig, 'picture was', 'pictures were')} over the limit of 300 pictures or 30 MB each.`)
    const summary = [
      added ? `Added ${plural(added, 'element', 'elements')} to My elements.` : '',
      ...problems,
      other && added ? `Skipped ${plural(other, 'other file', 'other files')} that Spyda can't add as a picture.` : '',
    ].filter(Boolean).join(' ')
    setElementUpload({ tone: added ? (problems.length ? 'warn' : 'info') : 'error', text: summary, busy: false })
  }

  const copySelected = () => {
    const objects = editableSelection.length ? editableSelection : selectedObjects.filter(object => object.kind !== 'background')
    if (objects.length) clipboard.current = objects.map(object => structuredClone(object))
    return objects.length > 0
  }

  const pasteClipboard = () => {
    const sources = clipboard.current
    if (!design || !sources?.length) return
    let z = Math.max(0, ...design.objects.map(object => object.zIndex))
    const groups = new Map<string, string>()
    const copies = sources.map(source => {
      const copy: DesignObject = structuredClone(source)
      copy.id = newObjectId()
      copy.name = `${source.name} copy`.slice(0, 60)
      copy.zIndex = ++z
      copy.status = { visible: true, removed: false, consumed: false }
      copy.protection = { ...copy.protection, locked: false }
      // A pasted copy goes somewhere new, so it never arrives locked in place.
      delete copy.legacy.pinned
      copy.constraints = { ...copy.constraints, lockPosition: false, lockSize: false, lockRotation: false }
      const group = source.relationships.groupId
      if (group) {
        if (!groups.has(group)) groups.set(group, `group-${newObjectId().slice(6)}`)
        copy.relationships = { ...copy.relationships, groupId: groups.get(group)! }
      }
      const bounds = source.transform.bounds
      if (bounds) {
        copy.transform.bounds = {
          ...bounds,
          x: Math.min(Math.max(0, bounds.x + 2), Math.max(0, 100 - bounds.width)),
          y: Math.min(Math.max(0, bounds.y + 2), Math.max(0, 100 - bounds.height)),
        }
      }
      return copy
    })
    applyStep(copies.map(copy => ({ objectId: copy.id, property: 'create' as const, value: copy })), copies.length > 1 ? `Paste ${copies.length} layers` : 'Paste')
    setSelection(copies.map(copy => copy.id))
    // The next paste lands a step further on.
    clipboard.current = copies
  }

  const copyStyle = () => {
    const object = design?.objects.find(item => item.id === selectedId)
    if (object) {
      styleClipboard.current = structuredClone(object.style)
      setNotice({ tone: 'info', text: `Copied the style of ${object.name}. Select a layer and paste it with Ctrl+Shift+V.` })
    }
  }

  const pasteStyle = () => {
    const style = styleClipboard.current
    const target = design?.objects.find(item => item.id === selectedId)
    if (!style || !target || target.protection.locked) return
    const can = (property: string) => target.protection.editableProperties.includes(property)
    const isText = target.kind === 'text' || target.kind === 'action'
    const intents: DesignEditIntent[] = [{ objectId: target.id, property: 'fx', value: { ...(style.fx ?? {}) } }]
    if (can('fill') && style.fill) intents.push({ objectId: target.id, property: 'fill', value: style.fill })
    if (can('stroke')) intents.push({ objectId: target.id, property: 'stroke', value: style.stroke ?? '' })
    if (can('strokeWidth') && style.strokeWidth != null) intents.push({ objectId: target.id, property: 'strokeWidth', value: style.strokeWidth })
    if (can('borderRadius') && style.borderRadius != null) intents.push({ objectId: target.id, property: 'borderRadius', value: style.borderRadius })
    if (isText) {
      if (can('fontFamily') && style.fontFamily) intents.push({ objectId: target.id, property: 'fontFamily', value: style.fontFamily })
      if (can('fontWeight') && style.fontWeight) intents.push({ objectId: target.id, property: 'fontWeight', value: style.fontWeight })
      if (can('letterSpacing') && style.letterSpacing != null) intents.push({ objectId: target.id, property: 'letterSpacing', value: style.letterSpacing })
      if (can('lineHeight') && style.lineHeight != null) intents.push({ objectId: target.id, property: 'lineHeight', value: style.lineHeight })
    }
    applyStep(intents, 'Paste style')
  }

  /* ── motion ───────────────────────────────────────────────────────── */

  const play = () => {
    if (!design) return
    setSelectedId(null)
    setContextMenu(null)
    setPlaying(performance.now())
  }
  const stopPlaying = useCallback(() => setPlaying(null), [])

  const magicAnimate = () => {
    if (!design) return
    const plan = magicAnimation(design.objects)
    const intents: DesignEditIntent[] = []
    for (const [objectId, motion] of plan) {
      const object = design.objects.find(item => item.id === objectId)
      if (!object || object.protection.locked) continue
      intents.push({ objectId, property: 'fx', value: motion })
    }
    if (!intents.length) return
    applyStep(intents, 'Magic Animate')
    window.setTimeout(() => { setSelectedId(null); setPlaying(performance.now()) }, 60)
  }

  const clearAnimations = () => {
    if (!design) return
    const intents = design.objects
      .filter(object => !object.protection.locked && (object.style.fx?.enter || object.style.fx?.loop))
      .map(object => ({ objectId: object.id, property: 'fx' as const, value: { enter: null, loop: null } }))
    if (intents.length) applyStep(intents, 'Remove animations')
    setPlaying(null)
  }

  const editText = (objectId: string) => {
    const object = design?.objects.find(item => item.id === objectId)
    if (!object || !matchesFilter(object, 'text')) return
    setSelectedId(objectId)
    setPage(current => (current === 'animate' ? current : 'design'))
  }

  // Colours for the colour card: every colour in the design, and the palettes of its pictures.
  const liveObjects = (design?.objects ?? []).filter(object => !object.status.removed)
  const designColours = [...new Set(liveObjects.flatMap(object => [object.style.fill, object.style.stroke, object.style.fx?.gradient?.from, object.style.fx?.gradient?.to, ...(object.style.fx?.recolor ?? []).map(swap => swap.to)])
    .filter((value): value is string => typeof value === 'string' && /^#[0-9a-f]{3,8}$/i.test(value))
    .map(value => value.toUpperCase()))].slice(0, 18)
  const photoPalettes = usePhotoPalettes(useMemo(() => liveObjects
    .filter(object => (object.kind === 'image' || object.kind === 'background' || object.kind === 'logo') && object.content.assetRef)
    .map(object => ({ id: object.id, name: object.name, image: images[object.content.assetRef!] })), // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the pictures in use
  [liveObjects.map(object => `${object.id}:${object.content.assetRef ?? ''}:${object.name}`).join('|'), images]))
  const colorSources = useMemo(() => ({ design: designColours, photos: photoPalettes }), [designColours.join(), photoPalettes]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!project) {
    return (
      <main className="mx-auto flex min-h-[70vh] max-w-lg flex-col items-center justify-center gap-4 px-6 text-center">
        <Layers className="h-8 w-8 text-muted-foreground" aria-hidden />
        <h1 className="font-heading text-xl font-semibold">This project is not on this device</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Saved projects live in this browser. Open Spyda AI and import the flyer to edit it here.
        </p>
        <Link
          to="/workspace"
          className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
          Back to Spyda AI
        </Link>
      </main>
    )
  }

  const objects = design?.objects ?? []
  const live = objects.filter(object => !object.status.removed)
  const cutoutTargets = objects.filter(object => CUTOUT_KINDS.includes(object.kind))
  const extracted = objects.some(object => object.content.assetRef)
  const size = design?.canvas.width && design.canvas.height
    ? `${design.canvas.width} × ${design.canvas.height}`
    : design?.canvas.aspectRatio || ''
  const steps = history?.steps ?? []
  const cursor = history?.cursor ?? 0
  const filtered = objects.filter(object => matchesFilter(object, filter))
  const background = live.find(object => object.kind === 'background')
  const textLayers = live.filter(object => matchesFilter(object, 'text')).sort((left, right) => right.zIndex - left.zIndex)
  const imageLayers = live.filter(object => object.kind !== 'background' && (matchesFilter(object, 'pictures') || matchesFilter(object, 'logos')))
  const selectedFillable = selectedObject && !selectedObject.protection.locked && selectedObject.protection.editableProperties.includes('fill')
  const blankCanvas = live.every(object => object.kind === 'background')

  const pages: { id: EditorPage; label: string; icon: LucideIcon }[] = [
    { id: 'design', label: 'Design', icon: DesignTools },
    { id: 'text', label: 'Text', icon: Type },
    { id: 'colour', label: 'Colour', icon: Palette },
    { id: 'media', label: 'Media', icon: ImageIcon },
    { id: 'animate', label: 'Animate', icon: Motion },
    { id: 'ai', label: 'Spyda AI', icon: Sparkles },
    { id: 'deliver', label: 'Deliver', icon: Download },
    { id: 'history', label: 'History', icon: Clock },
    { id: 'brand', label: 'Brand Kit', icon: Store },
  ]

  const canRefine = (o: DesignObject) => ['image','logo','icon','qr-code'].includes(o.kind)
    && !o.protection.locked && o.protection.editableProperties.includes('assetRef')
    && !!o.content.assetRef && !!images[o.content.assetRef] && o.source.provider === 'magic-layers'
  const mergeCutouts = async () => {
    const stage = stageRef.current
    if (!design || !stage || merging) return
    setMerging(true)
    try {
      const ordered = [...selectedObjects].sort((a,b) => a.zIndex - b.zIndex)
      const nodes = ordered.map(o => stage.findOne((n: Konva.Node) => n.getAttr('cutoutLayerId') === o.id))
      if (nodes.some(n => !n)) throw new Error('Wait until all selected cutouts are visible.')
      const boxes = nodes.map(n => n!.getClientRect())
      const x = Math.max(0, Math.min(...boxes.map(b => b.x))), y = Math.max(0, Math.min(...boxes.map(b => b.y)))
      const w = Math.min(stage.width(), Math.max(...boxes.map(b => b.x + b.width))) - x
      const h = Math.min(stage.height(), Math.max(...boxes.map(b => b.y + b.height))) - y
      if (w <= 0 || h <= 0) throw new Error('The selected cutouts are outside the artboard.')
      const pixelRatio = Math.min(UHD_LONG_EDGE / Math.max(w,h), Math.max(1, (design.canvas.width || stage.width()) / stage.width()))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.ceil(w * pixelRatio)); canvas.height = Math.max(1, Math.ceil(h * pixelRatio))
      const ctx = canvas.getContext('2d')!
      for (const node of nodes) ctx.drawImage(node!.toCanvas({x,y,width:w,height:h,pixelRatio}),0,0)
      const blob = await new Promise<Blob>((ok,fail) => canvas.toBlob(b => b ? ok(b) : fail(Error('Could not merge cutouts.')), 'image/png'))
      const top = ordered[ordered.length - 1]
      const layer = makeLayer(design, 'image', { name: 'Merged cutout', assetRef: 'asset:' + await putAsset(blob), bounds: { x:x/stage.width()*100, y:y/stage.height()*100, width:w/stage.width()*100, height:h/stage.height()*100 }, zIndex:top.zIndex })
      layer.source = { provider:'magic-layers', confidence:null, evidence:['merged-cutouts'] }
      layer.sectionId = top.sectionId
      applyStep([...ordered.map(o => ({ objectId:o.id, property:'removed' as const, value:true })), { objectId:layer.id, property:'create', value:layer }], 'Merge cutouts')
      setSelectedId(layer.id)
    } catch (e) { reportRejection(e instanceof Error ? e.message : 'Could not merge cutouts.') }
    finally { setMerging(false) }
  }

  const selectionPanel = multi ? (
    <>{selectedObjects.every(o => canRefine(o) && o.status.visible) && <button className="mb-2 rounded-md bg-white/10 px-3 py-2 text-xs" disabled={merging} onClick={() => void mergeCutouts()}>{merging ? 'Merging�' : 'Merge cutouts into one layer'}</button>}
    <SelectionPanel
      objects={selectedObjects}
      onAlign={alignMany}
      onDistribute={distribute}
      onGroup={groupSelection}
      onUngroup={ungroupSelection}
      onCombine={mode => void combineSelection(mode)}
      onDuplicate={duplicateSelection}
      onDelete={deleteSelection}
      onOpacity={value => applyStep(editableSelection.map(object => ({ objectId: object.id, property: 'opacity' as const, value })), 'Opacity', 'opacity:selection')}
      onFx={patch => applyStep(editableSelection.map(object => ({ objectId: object.id, property: 'fx' as const, value: patch })), 'Effects', `fx:${selection.join(',')}`)}
      onPreview={play}
      alignTo={alignTo}
      onAlignTo={setAlignTo}
    /></>
  ) : null

  const inspector = selectedObject ? (
    <>{canRefine(selectedObject) && <button className="mb-2 w-full rounded-md bg-primary/15 px-3 py-2 text-xs font-semibold text-primary" onClick={() => setRefining(true)}>Refine Cutout</button>}
    <PropertiesPanel
      object={selectedObject}
      image={selectedObject.content.assetRef ? images[selectedObject.content.assetRef] : undefined}
      canvas={{ width: design?.canvas.width || 1080, height: design?.canvas.height || 1350 }}
      onIntent={applyIntent}
      onReplaceImage={file => handleReplaceImage(selectedObject.id, file)}
      onBrowsePictures={() => {
        if (window.matchMedia?.('(min-width: 1024px)').matches) return false
        setGallery({ replaceId: selectedObject.id })
        return true
      }}
      onRemoveBackground={() => handleRemoveBackground(selectedObject)}
      onEnhance={strength => handleEnhance(selectedObject, strength)}
      onVectorize={(options, output) => handleVectorize(selectedObject, options, output)}
      onMagicLayers={() => handleMagicLayers(selectedObject)}
      onDuplicate={() => handleDuplicate(selectedObject.id)}
      onDelete={() => applyIntent({ objectId: selectedObject.id, property: 'removed', value: true })}
      onReorder={direction => handleReorder(selectedObject.id, direction)}
      pictureBusy={pictureBusy}
      onPreview={play}
      onFillWithPhoto={() => fillShapeWithPhoto(selectedObject)}
      onGlowBehind={colors => addGlowBehind(selectedObject, colors)}
      onSaveElement={() => { void saveSelectionAsElement() }}
      onSendTo={where => sendLayerTo(selectedObject.id, where)}
      onIntents={(intents, label, coalesceKey) => {
        // A style on text Magic Layers lifted turns its pixels into live text first.
        const lifted = (selectedObject.kind === 'text' || selectedObject.kind === 'action') && selectedObject.content.assetRef
        applyStep(lifted ? [...liveTextIntents(selectedObject), ...intents] : intents, label, lifted ? undefined : coalesceKey)
      }}
    /></>
  ) : null

  const sectionLabel = (text: string) => (
    <p className="mb-1.5 px-0.5 text-[9px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/80">{text}</p>
  )

  const quickAdd = (kinds: ReadonlyArray<readonly [NewLayerKind, string]>) => (
    <div className="grid grid-cols-2 gap-1.5">
      {kinds.map(([kind, label]) => (
        <button
          key={kind}
          type="button"
          onClick={() => addLayer(kind)}
          className="inline-flex h-7 items-center justify-center gap-1 rounded-md bg-white/[0.05] text-[11px] font-medium transition-colors hover:bg-white/[0.09]"
        >
          <Plus className="h-3 w-3" /> {label}
        </button>
      ))}
    </div>
  )

  const backgroundControl = background && !background.protection.locked && background.protection.editableProperties.includes('fill') ? (
    <div className="flex items-center justify-between gap-2 rounded-md bg-white/[0.03] px-2 py-1.5">
      <span className="text-[11px] text-muted-foreground">Background</span>
      <span className="flex items-center gap-1.5">
        <span className="font-mono text-[10px] text-muted-foreground">{background.style.fill || '#FFFFFF'}</span>
        <ColorSwatch label="Background colour" size={24} value={background.style.fill || '#FFFFFF'} onChange={hex => hex && applyIntent({ objectId: background.id, property: 'fill', value: hex })} />
      </span>
    </div>
  ) : null

  const panels: Record<EditorPage, React.ReactNode> = {
    brand: <BrandAssetsView key={projectId} scope={projectId || 'editor'}
      hint={a => a.kind === 'color' && (!selectedFillable || multi) ? 'Select one layer with an editable fill' :
        a.kind === 'font' && (multi || !selectedObject || selectedObject.protection.locked || !selectedObject.protection.editableProperties.includes('fontFamily')) ? 'Select one editable text layer' : undefined}
      onUseAsset={async a => {
        if (a.kind === 'image' && design) {
          const image = new Image(); image.src = a.value; await image.decode()
          const ratio = image.naturalWidth / image.naturalHeight
          const board = (design.canvas.width || 1080) / (design.canvas.height || 1350)
          const w = Math.min(32,32*ratio/board), h = w*board/ratio
          const ref = await putAsset(await (await fetch(a.value)).blob())
          addLayer('image',{name:a.name,assetRef:'asset:'+ref,bounds:{x:50-w/2,y:50-h/2,width:w,height:h}})
        } else if (a.kind === 'contact') addLayer('text',{name:a.name,text:a.value})
        else if (selectedObject && a.kind === 'font') applyIntent({objectId:selectedObject.id,property:'fontFamily',value:a.value})
        else if (selectedObject && a.kind === 'color') applyIntent({objectId:selectedObject.id,property:'fill',value:a.value})
      }}/>,
    design: multi ? (
      <div>
        {sectionLabel('Selection')}
        {selectionPanel}
      </div>
    ) : selectedObject ? (
      <div>
        {sectionLabel('Properties')}
        {inspector}
      </div>
    ) : (
      <div className="space-y-3">
        <div>
          {sectionLabel('Frame')}
          {design?.canvas.width && design.canvas.height ? (
            <ArtboardSizeFields
              key={`${design.canvas.width}x${design.canvas.height}`}
              width={design.canvas.width}
              height={design.canvas.height}
              onResize={resizeArtboard}
            />
          ) : <p className="text-[11px] text-muted-foreground">This design has no fixed size.</p>}
        </div>
        <div>
          {sectionLabel('Fill')}
          {backgroundControl ?? <p className="text-[11px] text-muted-foreground">This flyer's background is part of the picture.</p>}
        </div>
        <div>
          {sectionLabel('Insert')}
          {quickAdd([['text', 'Text'], ['rect', 'Rectangle'], ['circle', 'Circle'], ['image', 'Image']])}
          <button
            type="button"
            data-shapes-toggle
            onClick={() => setShapesOpen(open => !open)}
            className="mt-1.5 inline-flex h-7 w-full items-center justify-center gap-1.5 rounded-md bg-primary/15 text-[11px] font-medium text-primary transition-colors hover:bg-primary/25"
          >
            <Shapes className="h-3.5 w-3.5" /> All shapes & flyer elements
          </button>
        </div>
        <div className="border-t border-white/[0.06] pt-3">
          <div className="flex items-center justify-between">
            {sectionLabel('Export')}
            <button type="button" onClick={() => openPage('deliver')} aria-label="Export settings" className="-mt-1.5 flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"><Plus className="h-3 w-3" /></button>
          </div>
          <p className="text-[10px] leading-4 text-muted-foreground">Select a layer to edit it. Double-click text to change its words.</p>
        </div>
      </div>
    ),
    text: (
      <div className="space-y-3">
        <div>
          {sectionLabel(`Text layers · ${textLayers.length}`)}
          <div className="space-y-1">
            {textLayers.map(object => (
              <button
                key={object.id}
                type="button"
                onClick={() => selectLayer(object.id)}
                className={`block w-full rounded-md px-2 py-1.5 text-left transition-colors ${object.id === selectedId ? 'bg-primary/15' : 'bg-white/[0.03] hover:bg-white/[0.06]'}`}
              >
                <span className="block truncate text-[12px] font-medium">{object.content.text || object.name}</span>
                <span className="block truncate text-[10px] text-muted-foreground">{object.style.fontFamily || 'Default'} · {object.style.fontSize ? `${object.style.fontSize}px` : 'auto'}</span>
              </button>
            ))}
            {!textLayers.length ? <p className="px-0.5 text-[11px] text-muted-foreground">No text yet.</p> : null}
          </div>
          <div className="mt-2">{quickAdd([['text', 'Add text']])}</div>
        </div>
        <div className="border-t border-white/[0.06] pt-3">
          {sectionLabel('Typography')}
          {selectedObject && matchesFilter(selectedObject, 'text') ? inspector : <p className="px-0.5 text-[11px] text-muted-foreground">Select a text layer to set its font, size, weight and alignment.</p>}
        </div>
      </div>
    ),
    colour: (
      <div className="space-y-3">
        {backgroundControl}
        <div>
          {sectionLabel('Colours in this design')}
          <div className="flex flex-wrap gap-1.5">
            {designColours.map(colour => (
              <button
                key={colour}
                type="button"
                title={selectedFillable ? `Apply ${colour} to ${selectedObject!.name}` : colour}
                onClick={() => { if (selectedFillable) applyIntent({ objectId: selectedObject!.id, property: 'fill', value: colour }) }}
                className="group flex flex-col items-center gap-0.5"
              >
                <span className="h-7 w-7 rounded-md border border-white/15 transition-transform group-hover:scale-110" style={{ backgroundColor: colour }} />
                <span className="font-mono text-[8px] text-muted-foreground">{colour}</span>
              </button>
            ))}
            {!designColours.length ? <p className="text-[11px] text-muted-foreground">No colours yet.</p> : null}
          </div>
          <p className="mt-1.5 text-[10px] leading-4 text-muted-foreground">
            {selectedFillable ? `Click a swatch to apply it to ${selectedObject!.name}.` : 'Select a layer, then click a swatch to apply it.'}
          </p>
        </div>
        {selectedFillable ? (
          <div className="flex items-center justify-between gap-2 rounded-md bg-white/[0.03] px-2 py-1.5">
            <span className="truncate text-[11px] text-muted-foreground">{selectedObject!.name} fill</span>
            <ColorSwatch label={`${selectedObject!.name} fill`} size={24} value={selectedObject!.style.fill || '#FFFFFF'} onChange={hex => hex && applyIntent({ objectId: selectedObject!.id, property: 'fill', value: hex })} />
          </div>
        ) : null}
        <div>
          {sectionLabel('Ask Spyda AI')}
          <div className="space-y-1">
            {['Give it a bold, modern colour palette', 'Make it feel warm and inviting', 'Raise the contrast so the text is easy to read'].map(idea => (
              <button
                key={idea}
                type="button"
                onClick={() => { setPage('ai'); runAssist(idea) }}
                disabled={assistBusy}
                className="block w-full rounded-md bg-white/[0.04] px-2 py-1.5 text-left text-[11px] text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground disabled:opacity-50"
              >
                {idea}
              </button>
            ))}
          </div>
        </div>
      </div>
    ),
    media: (
      <div className="space-y-3">
        {quickAdd([['image', 'Add image']])}
        <div>
          {sectionLabel(`Pictures · ${imageLayers.length}`)}
          <div className="grid grid-cols-3 gap-1.5">
            {imageLayers.map(object => {
              const source = object.content.assetRef ? images[object.content.assetRef]?.src : undefined
              return (
                <button
                  key={object.id}
                  type="button"
                  onClick={() => selectLayer(object.id)}
                  title={object.name}
                  className={`spyda-glass aspect-square overflow-hidden rounded-md transition-colors ${object.id === selectedId ?'bg-primary/15':''}`}
                >
                  {source
                    ? <img src={source} alt={object.name} className="h-full w-full object-contain" />
                    : <span className="flex h-full items-center justify-center px-1 text-[9px] text-muted-foreground">{object.name}</span>}
                </button>
              )
            })}
          </div>
          {!imageLayers.length ? <p className="px-0.5 text-[11px] text-muted-foreground">No pictures yet.</p> : null}
        </div>
        {project.referencePreview ? (
          <div className="rounded-md bg-white/[0.03] p-2">
            {sectionLabel('Cut-outs')}
            <p className="text-[10px] leading-4 text-muted-foreground">Split the flyer into live text, its subject, its logos and a filled-in background, so each part moves and edits on its own.</p>
            <button
              type="button"
              onClick={openLayerStudio}
              disabled={Boolean(layerTarget) || !design}
              className="mt-2 inline-flex h-7 items-center gap-1.5 rounded-md bg-primary px-2.5 text-[11px] font-semibold text-primary-foreground disabled:opacity-50"
            >
              <Wand2 className="h-3 w-3" />
              {extracted ? 'Run Magic Layers again' : 'Magic Layers'}
            </button>
            {!cutoutTargets.length ? <p className="mt-1.5 text-[10px] text-muted-foreground">No pictures to cut out on this flyer.</p> : null}
          </div>
        ) : null}
        {selectedObject && imageLayers.some(object => object.id === selectedObject.id) ? (
          <div className="border-t border-white/[0.06] pt-3">{sectionLabel('Selected picture')}{inspector}</div>
        ) : null}
      </div>
    ),
    ai: (
      <AssistPanel entries={assistEntries} draft={assistDraft} setDraft={setAssistDraft} onSend={runAssist} onAction={chooseBackground} busy={assistBusy} blank={blankCanvas} />
    ),
    animate: (
      <div className="space-y-3">
        <div className="rounded-lg border border-primary/25 bg-[linear-gradient(140deg,rgba(157,250,176,0.12),rgba(18,134,111,0.05))] p-3">
          <p className="text-[12px] font-semibold">Magic Animate</p>
          <p className="mt-0.5 text-[10px] leading-4 text-muted-foreground">One click choreographs the whole design: the background settles, the subject rises, the headline pops, small print fades in, top to bottom.</p>
          <button type="button" onClick={magicAnimate} disabled={!design} className="mt-2.5 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-primary text-[11px] font-semibold text-primary-foreground disabled:opacity-50">
            <Sparkles className="h-3.5 w-3.5" /> Animate everything
          </button>
          <button type="button" className="mt-2 w-full rounded-md bg-white/10 py-2 text-xs" onClick={()=>{
            if(!projectId||!design)return
            persist(design)
            navigate('/motion/animator?design='+encodeURIComponent(projectId))
          }}>Open in Flyer Animator</button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" onClick={() => (playing != null ? setPlaying(null) : play())} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-white/[0.06] text-[11px] font-semibold hover:bg-white/[0.12]">
            {playing != null ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />} {playing != null ? 'Stop' : 'Play'}
          </button>
          <button type="button" onClick={clearAnimations} disabled={!hasMotion(objects)} className="inline-flex h-8 items-center justify-center rounded-md bg-white/[0.06] text-[11px] font-semibold hover:bg-white/[0.12] disabled:opacity-40">Remove all</button>
        </div>
        <div>
          {sectionLabel('Timeline')}
          <div className="space-y-1">
            {[...live].filter(object => object.kind !== 'background').sort((a, b) => (a.style.fx?.enter?.delay ?? 99) - (b.style.fx?.enter?.delay ?? 99)).map(object => {
              const enter = object.style.fx?.enter
              const total = Math.max(1, playLength(objects))
              return (
                <button key={object.id} type="button" onClick={() => selectLayer(object.id)} className={`block w-full rounded-md px-2 py-1.5 text-left transition-colors ${object.id === selectedId ? 'bg-primary/15' : 'bg-white/[0.03] hover:bg-white/[0.06]'}`}>
                  <span className="flex items-center justify-between gap-2 text-[11px]"><span className="truncate">{object.name}</span><span className="shrink-0 text-[9px] capitalize text-muted-foreground">{enter ? enter.type.replace('-', ' ') : 'still'}{object.style.fx?.loop ? ` · ${object.style.fx.loop}` : ''}</span></span>
                  <span className="relative mt-1 block h-1 rounded-full bg-white/[0.06]">
                    {enter ? <span className="absolute inset-y-0 rounded-full bg-primary" style={{ left: `${(enter.delay / total) * 100}%`, width: `${Math.max(2, (enter.duration / total) * 100)}%` }} /> : null}
                  </span>
                </button>
              )
            })}
          </div>
          <p className="mt-1.5 text-[10px] leading-4 text-muted-foreground">Select a layer to choose its entrance, timing and loop in Properties.</p>
        </div>
        {multi ? <div className="border-t border-white/[0.06] pt-2">{selectionPanel}</div> : selectedObject && selectedObject.kind !== 'background' ? <div className="border-t border-white/[0.06] pt-2">{inspector}</div> : null}
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" onClick={() => { void handleExport({ ...delivery, format: 'mp4' }) }} disabled={exporting || !hasMotion(objects)} className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-white text-[12px] font-semibold text-[#0b1210] disabled:opacity-40"><Clapperboard className="h-3.5 w-3.5" /> Export MP4</button>
          <button type="button" onClick={() => { void handleExport({ ...delivery, format: 'gif' }) }} disabled={exporting || !hasMotion(objects)} className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-white/[0.08] text-[12px] font-semibold disabled:opacity-40"><Repeat2 className="h-3.5 w-3.5" /> Export GIF</button>
        </div>
      </div>
    ),
    history: steps.length ? (
      <ol className="space-y-0.5">
        <li>
          <button
            type="button"
            onClick={() => setHistory(current => (current ? jumpTo(current, 0) : current))}
            className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11px] transition-colors hover:bg-white/[0.05] ${cursor === 0 ? 'text-primary' : 'text-muted-foreground'}`}
          >
            <Clock className="h-3 w-3" /> Original
          </button>
        </li>
        {steps.map((step, index) => {
          const Icon = stepIcon(step.intents)
          const applied = index < cursor
          return (
            <li key={index}>
              <button
                type="button"
                onClick={() => setHistory(current => (current ? jumpTo(current, index + 1) : current))}
                className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11px] transition-colors hover:bg-white/[0.05] ${
                  index === cursor - 1 ? 'bg-primary/15 text-primary' : applied ? 'text-foreground/90' : 'text-muted-foreground/50 line-through'
                }`}
              >
                <Icon className="h-3 w-3 shrink-0" /> <span className="truncate">{step.label}</span>
              </button>
            </li>
          )
        })}
      </ol>
    ) : <p className="px-0.5 text-[11px] text-muted-foreground">Every edit lands here. Click one to go back to it.</p>,
    deliver: (
      <div className="space-y-3">
        <button type="button" onClick={() => setSellOpen(true)} disabled={!design} className="spyda-glass flex w-full items-center gap-2.5 rounded-lg bg-primary/[0.07] px-3 py-2.5 text-left transition-colors hover:bg-primary/[0.12] disabled:opacity-40">
          <Store className="h-4 w-4 shrink-0 text-primary" />
          <span className="min-w-0">
            <span className="block text-[12px] font-semibold">Sell on the marketplace</span>
            <span className="block text-[10px] leading-4 text-muted-foreground">Buyers get this design editable, every layer, and you earn credits.</span>
          </span>
        </button>
        <div>
          {sectionLabel('Format')}
          <div className="grid grid-cols-2 gap-1.5">
            {(['png', 'jpeg', 'mp4', 'gif'] as const).map(format => (
              <button
                key={format}
                type="button"
                onClick={() => setDelivery(current => ({ ...current, format }))}
                aria-pressed={delivery.format === format}
                className={`h-8 rounded-md text-[11px] font-semibold ${delivery.format === format ? 'bg-white text-[#0b1210]' : 'bg-white/[0.05] text-muted-foreground hover:text-foreground'}`}
              >
                {{ png: 'PNG · sharpest', jpeg: 'JPEG · smaller', mp4: 'MP4 · video', gif: 'GIF · loops' }[format]}
              </button>
            ))}
          </div>
        </div>
        {isMotion(delivery.format) ? null : <div>
          {sectionLabel('Size')}
          <div className="grid grid-cols-2 gap-1.5">
            {[1, 2, UHD_LONG_EDGE / Math.max(1, design?.canvas.width || 0, design?.canvas.height || 0)].map((scale, index) => (
              <button
                key={scale}
                type="button"
                onClick={() => setDelivery(current => ({ ...current, scale }))}
                aria-pressed={delivery.scale === scale}
                className={`h-8 rounded-md text-[11px] font-semibold ${delivery.scale === scale ? 'bg-white text-[#0b1210]' : 'bg-white/[0.05] text-muted-foreground hover:text-foreground'}`}
              >
                {index === 2 ? '4K' : `${scale}×`} · {Math.round((design?.canvas.width || 0) * scale)} × {Math.round((design?.canvas.height || 0) * scale)}
              </button>
            ))}
          </div>
        </div>}
        <label className="block">
          {sectionLabel('File name')}
          <input
            value={delivery.name}
            onChange={event => setDelivery(current => ({ ...current, name: event.target.value }))}
            placeholder={designName}
            className="h-8 w-full rounded-md border border-white/10 bg-[#08090a] px-2 text-[12px] outline-none focus:border-primary/50"
          />
        </label>
        <button
          type="button"
          onClick={() => handleExport(delivery)}
          disabled={exporting || !design}
          className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-md bg-primary text-[12px] font-semibold text-primary-foreground transition-transform active:scale-[0.99] disabled:opacity-50"
        >
          {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
          Export {delivery.format.toUpperCase()}
        </button>
        <p className="text-[10px] leading-4 text-muted-foreground">{!isMotion(delivery.format) ? 'Exports exactly what is on the canvas, at the size you pick.' : hasMotion(objects) ? `Plays every animation, ${Math.round(playLength(objects) * 10) / 10}s long.` : 'Nothing moves yet. Add animation on the Animate page, or use Magic Animate.'}</p>
      </div>
    ),
  }

  const pageTitle = pages.find(item => item.id === page)?.label

  const movable = Boolean(selectedObject?.transform.bounds && !selectedObject.protection.locked && !selectedObject.constraints.lockPosition && selectedObject.kind !== 'background')
  const selectedPicture = Boolean(selectedObject && ['image', 'logo', 'icon'].includes(selectedObject.kind))
  const alignSelected = (where: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') => {
    const bounds = selectedObject?.transform.bounds
    if (!selectedObject || !bounds || !movable) return
    const next = {
      left: { x: 0 }, center: { x: (100 - bounds.width) / 2 }, right: { x: 100 - bounds.width },
      top: { y: 0 }, middle: { y: (100 - bounds.height) / 2 }, bottom: { y: 100 - bounds.height },
    }[where]
    applyStep([{ objectId: selectedObject.id, property: 'bounds', value: { ...bounds, ...next }, explicitGeometryChange: true }], `Align ${where}`)
  }
  const flipSelected = (axis: 'flipX' | 'flipY') => {
    if (!selectedObject || selectedObject.protection.locked) return
    applyIntent({ objectId: selectedObject.id, property: axis, value: !selectedObject.transform[axis] })
  }
  const exportAs = (format: Delivery['format']) => {
    const next = { ...delivery, format }
    setDelivery(next)
    handleExport(next)
  }
  const choosePen = () => { setSelectedId(null); setPenPoints(current => (current ? null : [])) }
  const zoomPercent = Math.round(displayScale * 100)
  const noSelection = !selectedObject

  const menus: EditorMenu[] = [
    {
      label: 'File',
      items: [
        { label: 'New design…', onSelect: openCreate },
        { label: 'Rename design…', onSelect: () => setRenaming(true) },
        { label: 'Place image…', shortcut: 'I', onSelect: openPictures },
        { separator: true },
        { label: 'Export PNG', onSelect: () => exportAs('png'), disabled: !design || exporting },
        { label: 'Export JPEG', onSelect: () => exportAs('jpeg'), disabled: !design || exporting },
        { label: 'Export MP4 video', onSelect: () => exportAs('mp4'), disabled: !design || exporting },
        { label: 'Export GIF', onSelect: () => exportAs('gif'), disabled: !design || exporting },
        { label: 'Export settings…', onSelect: () => openPage('deliver') },
        { label: 'Sell on the marketplace…', onSelect: () => setSellOpen(true), disabled: !design },
        { label: 'Send to video', onSelect: () => { void sendToVideo() }, disabled: !design || sending },
        { separator: true },
        { label: 'Save and close', onSelect: exitCanvas },
      ],
    },
    {
      label: 'Edit',
      items: [
        { label: history && canUndo(history) ? `Undo ${nextUndoLabel(history) ?? ''}`.trim() : 'Undo', shortcut: 'Ctrl+Z', onSelect: () => setHistory(current => (current ? undo(current) : current)), disabled: !history || !canUndo(history) },
        { label: history && canRedo(history) ? `Redo ${nextRedoLabel(history) ?? ''}`.trim() : 'Redo', shortcut: 'Ctrl+Shift+Z', onSelect: () => setHistory(current => (current ? redo(current) : current)), disabled: !history || !canRedo(history) },
        { separator: true },
        { label: 'Cut', shortcut: 'Ctrl+X', onSelect: () => { if (copySelected()) deleteSelection() }, disabled: noSelection },
        { label: 'Copy', shortcut: 'Ctrl+C', onSelect: () => { copySelected() }, disabled: noSelection },
        { label: 'Select all', shortcut: 'Ctrl+A', onSelect: selectAll },
        { label: 'Paste', shortcut: 'Ctrl+V', onSelect: pasteClipboard, disabled: !clipboard.current },
        { label: 'Copy style', shortcut: 'Ctrl+Shift+C', onSelect: copyStyle, disabled: noSelection },
        { label: 'Paste style', shortcut: 'Ctrl+Shift+V', onSelect: pasteStyle, disabled: noSelection || !styleClipboard.current },
        { separator: true },
        { label: 'Duplicate', shortcut: 'Ctrl+D', onSelect: duplicateSelection, disabled: noSelection },
        { label: 'Delete', shortcut: 'Del', onSelect: deleteSelection, disabled: noSelection },
        { label: 'Deselect', shortcut: 'Esc', onSelect: () => setSelectedId(null), disabled: noSelection },
      ],
    },
    {
      label: 'Layer',
      items: [
        { label: 'Group', shortcut: 'Ctrl+G', onSelect: groupSelection, disabled: editableSelection.length < 2 },
        { label: 'Ungroup', shortcut: 'Ctrl+Shift+G', onSelect: ungroupSelection, disabled: !editableSelection.some(object => object.relationships.groupId) },
        { separator: true },
        { label: 'Bring to front', shortcut: 'Ctrl+Shift+]', onSelect: () => selectedObject && moveToEdge(selectedObject.id, 'front'), disabled: noSelection },
        { label: 'Bring forward', shortcut: 'Ctrl+]', onSelect: () => selectedObject && handleReorder(selectedObject.id, 'up'), disabled: noSelection },
        { label: 'Send backward', shortcut: 'Ctrl+[', onSelect: () => selectedObject && handleReorder(selectedObject.id, 'down'), disabled: noSelection },
        { label: 'Send to back', shortcut: 'Ctrl+Shift+[', onSelect: () => selectedObject && moveToEdge(selectedObject.id, 'back'), disabled: noSelection },
        { separator: true },
        { label: 'Flip horizontal', onSelect: () => flipSelected('flipX'), disabled: noSelection, checked: selectedObject ? Boolean(selectedObject.transform.flipX) : undefined },
        { label: 'Flip vertical', onSelect: () => flipSelected('flipY'), disabled: noSelection, checked: selectedObject ? Boolean(selectedObject.transform.flipY) : undefined },
        { label: 'Hide / show', onSelect: () => selectedObject && handleToggleVisibility(selectedObject), disabled: noSelection },
        { label: selectedObject?.constraints.lockPosition ? 'Unlock layer' : 'Lock layer', onSelect: () => selectedObject && handleToggleLock(selectedObject), disabled: noSelection || !selectedObject || selectedObject.protection.locked || selectedObject.kind === 'background' },
        { separator: true },
        { label: 'Remove background', onSelect: () => selectedObject && handleRemoveBackground(selectedObject), disabled: !selectedPicture || Boolean(pictureBusy) },
        { label: 'Enhance picture', onSelect: () => selectedObject && handleEnhance(selectedObject), disabled: !selectedPicture || Boolean(pictureBusy) },
        { label: 'Vectorize', onSelect: () => selectedObject && handleVectorize(selectedObject, { colors: 6, detail: 0.6, smooth: true, dropBackground: selectedObject.kind !== 'shape' }, 'layers'), disabled: !selectedObject || selectedObject.kind === 'background' || Boolean(pictureBusy) },
        { label: 'Magic layers', onSelect: () => selectedObject && handleMagicLayers(selectedObject), disabled: !selectedPicture || Boolean(pictureBusy) },
        { label: 'Magic Layers for the whole flyer', onSelect: openLayerStudio, disabled: !project.referencePreview || Boolean(layerTarget) || !design },
      ],
    },
    {
      label: 'Vector',
      items: [
        { label: 'Rectangle', shortcut: 'R', onSelect: () => addLayer('rect') },
        { label: 'Ellipse', shortcut: 'O', onSelect: () => addLayer('circle') },
        { label: 'Line', shortcut: 'L', onSelect: () => addLayer('line') },
        { label: 'Pen', shortcut: 'P', onSelect: choosePen, checked: penPoints !== null },
        { label: 'Shapes library…', shortcut: 'S', onSelect: () => setShapesOpen(true) },
      ],
    },
    {
      label: 'Text',
      items: [
        { label: 'Add text', shortcut: 'T', onSelect: () => addLayer('text') },
        { label: 'Edit selected text', onSelect: () => selectedObject && editText(selectedObject.id), disabled: !selectedObject || !matchesFilter(selectedObject, 'text') },
        { label: 'Typography', onSelect: () => openPage('text') },
      ],
    },
    {
      label: 'Arrange',
      items: [
        ...(['left', 'center', 'right', 'top', 'middle', 'bottom'] as const).map(where => ({
          label: multi ? `Align ${where}` : `Align ${where} to frame`,
          onSelect: () => (multi ? alignMany(where) : alignSelected(where)),
          disabled: multi ? false : !movable,
        })),
        { separator: true as const },
        { label: 'Spread across', onSelect: () => distribute('x'), disabled: editableSelection.length < 3 },
        { label: 'Spread down', onSelect: () => distribute('y'), disabled: editableSelection.length < 3 },
      ],
    },
    {
      label: 'View',
      items: [
        { label: 'Zoom in', shortcut: 'Ctrl++', onSelect: () => zoomBy(1.25) },
        { label: 'Zoom out', shortcut: 'Ctrl+-', onSelect: () => zoomBy(0.8) },
        { label: 'Fit artboard', shortcut: 'Ctrl+0', onSelect: () => fitView() },
        { label: 'Add artboard', onSelect: addPage, disabled: !projectId },
        { label: 'Delete this artboard', onSelect: () => projectId && setPageToDelete({ id: projectId, label: pageLabel(projectId) }), disabled: !projectId || designTabs.length < 2 },
        { label: playing != null ? 'Stop animation' : 'Play animation', shortcut: 'Ctrl+Enter', onSelect: () => (playing != null ? setPlaying(null) : play()) },
        { label: 'Actual pixels (100%)', shortcut: 'Ctrl+1', onSelect: zoomActual },
        { separator: true },
        { label: 'Layers panel', onSelect: () => setDock(current => ({ ...current, layers: !current.layers })), checked: dock.layers },
        { label: 'Navigator panel', onSelect: () => setDock(current => ({ ...current, navigator: !current.navigator })), checked: dock.navigator },
      ],
    },
    {
      label: 'Help',
      items: [
        { label: 'Keyboard shortcuts', shortcut: '?', onSelect: () => setShowShortcuts(true) },
        { label: 'Ask Spyda AI', onSelect: () => openPage('ai') },
      ],
    },
  ]

  const statusHint = penPoints
    ? <><b>Click</b> to add points. <b>Click the first point</b> to close. <b>Enter</b> finishes an open path, <b>Esc</b> cancels.</>
    : selectedObject
      ? selectedObject.protection.locked
        ? <>This layer is protected. <b>Esc</b> to deselect.</>
        : <><b>Drag</b> to move. <b>Drag a handle</b> to resize, <b>Shift</b> keeps proportions. <b>Arrows</b> move 1 px, <b>Shift+arrows</b> move 10 px. Hold <b>Alt</b> while dragging a layer to skip snapping.{matchesFilter(selectedObject, 'text') ? <> <b>Double-click</b> to edit text.</> : null}</>
      : <><b>Alt + scroll</b> to zoom. <b>Scroll</b> up or down, <b>Shift + scroll</b> sideways. <b>Shift + Alt + arrows</b> to pan. <b>?</b> shows all shortcuts.</>

  const panelHeader = (label: string, open: boolean, onToggle: () => void, extra?: React.ReactNode) => (
    <div className="flex h-8 shrink-0 items-center gap-2 border-b border-white/[0.06] bg-[#141518] px-2">
      <span className="h-3.5 w-1 rounded-full bg-white/10" aria-hidden />
      <span className="text-[11px] font-semibold">{label}</span>
      {extra}
      <button type="button" onClick={onToggle} aria-label={`${open ? 'Collapse' : 'Expand'} ${label}`} aria-expanded={open} className="spyda-glass ml-auto flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:text-foreground">
        <ChevronDown className={`h-3 w-3 transition-transform ${open ? '' : '-rotate-90'}`} />
      </button>
    </div>
  )

  const historyList = steps.length ? (
    <ol className="space-y-0.5">
      <li>
        <button
          type="button"
          onClick={() => setHistory(current => (current ? jumpTo(current, 0) : current))}
          className={`flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[11px] transition-colors hover:bg-white/[0.05] ${cursor === 0 ? 'text-primary' : 'text-muted-foreground'}`}
        >
          <Clock className="h-3 w-3" /> Original
        </button>
      </li>
      {steps.map((step, index) => {
        const Icon = stepIcon(step.intents)
        return (
          <li key={index}>
            <button
              type="button"
              onClick={() => setHistory(current => (current ? jumpTo(current, index + 1) : current))}
              className={`flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[11px] transition-colors hover:bg-white/[0.05] ${
                index === cursor - 1 ? 'bg-primary/15 text-primary' : index < cursor ? 'text-foreground/90' : 'text-muted-foreground/50 line-through'
              }`}
            >
              <Icon className="h-3 w-3 shrink-0" /> <span className="truncate">{step.label}</span>
            </button>
          </li>
        )
      })}
    </ol>
  ) : <p className="px-1 text-[11px] text-muted-foreground">Every edit lands here. Click one to go back to it.</p>

  const iconButton = 'flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground disabled:opacity-30'

  return (
    <ColorSourcesProvider value={colorSources}>
    <main className="figma-editor mac-ui flex h-[100dvh] flex-col overflow-hidden bg-[#0b0c0e] text-foreground">
      {sellOpen ? <SellDesignDialog kind="flyer" defaultName={designName} makePreview={() => makeCover()} makePackage={makePackage} onClose={() => setSellOpen(false)} /> : null}
      <CreateDesignDialog open={createOpen} onClose={() => setCreateOpen(false)} current={null} onChat={() => { setCreateOpen(false); exitCanvas() }} />
      {/* Menu bar */}
      <header className="mac-menubar flex h-9 shrink-0 items-center gap-1 border-b border-white/[0.06] bg-[#111214] px-1.5">
        <WindowControls onClose={exitCanvas} onFit={() => fitView()} fitLabel="Fit the artboard to the window" />
        <button
          type="button"
          onClick={exitCanvas}
          aria-label="Close canvas mode and go back to Spyda AI"
          title="Back to Spyda AI"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-white/[0.08]"
        >
          <img src="/assets/spyda-logo.png" alt="" className="h-5 w-5 object-contain" />
        </button>
        <button
          type="button"
          onClick={openCreate}
          title="Create a new design"
          aria-label="Create a new design"
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-primary/15 px-2.5 text-[11px] font-semibold text-primary ring-1 ring-inset ring-primary/30 transition-colors hover:bg-primary/25"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden /><span className="hidden sm:inline">Create</span>
        </button>
        <div className="hidden lg:block"><EditorMenuBar menus={menus} /></div>
        <div className="min-w-0 flex-1 px-2 lg:hidden">
          <h1 className="text-[12px] font-semibold">
            <button type="button" onClick={() => setRenaming(true)} title="Rename this design" className="block max-w-full truncate">{designName}</button>
          </h1>
        </div>
        <div className="flex shrink-0 items-center lg:hidden">
          <button type="button" onClick={() => setHistory(current => (current ? undo(current) : current))} disabled={!history || !canUndo(history)} title={(history && nextUndoLabel(history)) || 'Nothing to undo'} aria-label="Undo" className="flex h-8 w-8 items-center justify-center rounded-md text-foreground transition-colors hover:bg-white/[0.08] disabled:opacity-30"><Undo2 className="h-4 w-4" aria-hidden /></button>
          <button type="button" onClick={() => setHistory(current => (current ? redo(current) : current))} disabled={!history || !canRedo(history)} title={(history && nextRedoLabel(history)) || 'Nothing to redo'} aria-label="Redo" className="flex h-8 w-8 items-center justify-center rounded-md text-foreground transition-colors hover:bg-white/[0.08] disabled:opacity-30"><Redo2 className="h-4 w-4" aria-hidden /></button>
        </div>
        <div role="tablist" aria-label="Editor" className="mx-auto hidden shrink-0 items-center gap-0.5 rounded-lg bg-black/30 p-0.5 sm:flex">
          <button type="button" role="tab" aria-selected="true" className="inline-flex h-6 items-center gap-1.5 rounded-md bg-white/[0.1] px-2.5 text-[11px] font-semibold text-foreground">
            <Palette className="h-3 w-3 text-primary" aria-hidden /> Design
          </button>
          <button type="button" role="tab" aria-selected="false" onClick={() => { try { window.sessionStorage.setItem('spyda.lastCanvas', window.location.pathname) } catch { /* storage off */ } leaveTo('/video') }} title="Save this design and open the video editor" className="inline-flex h-6 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground">
            <Clapperboard className="h-3 w-3" aria-hidden /> Video
          </button>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:ml-0">
          <button type="button" onClick={() => { void sendToVideo() }} disabled={!design || sending} title="Put this design into the video studio as a clip (Photo page)" className="spyda-glass hidden h-7 items-center gap-1.5 rounded-md bg-primary/[0.08] px-2.5 text-[11px] font-semibold text-primary transition-colors hover:bg-primary/[0.15] disabled:opacity-40 md:inline-flex">
            {sending ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : <Clapperboard className="h-3 w-3" aria-hidden />} Send to video
          </button>
          <button type="button" onClick={exitCanvas} title="Save and leave canvas mode" aria-label="Save and leave canvas mode" className="spyda-glass inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-semibold text-foreground/90 transition-colors hover:bg-white/[0.08]">
            <LogOut className="h-3 w-3" aria-hidden /><span className="hidden sm:inline">Done</span>
          </button>
          <div className="flex h-7 overflow-hidden rounded-md bg-primary text-primary-foreground">
            <button type="button" onClick={() => handleExport(delivery)} disabled={exporting || !design} aria-label={`Export ${delivery.format.toUpperCase()}`} className="inline-flex items-center gap-1.5 pl-3 pr-2 text-[11px] font-semibold disabled:opacity-50">
              {exporting ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : <Download className="h-3 w-3" aria-hidden />}
              <span className="hidden sm:inline">Export</span> {delivery.format.toUpperCase()}
            </button>
            <button type="button" onClick={() => openPage('deliver')} aria-label="Export settings" title="Export settings" className="flex w-9 items-center justify-center border-l border-black/15 hover:bg-black/10 lg:w-6">
              <ChevronDown className="h-3 w-3" />
            </button>
          </div>
        </div>
      </header>

      {/* Context bar: studio pages, the selection, undo and zoom */}
      <div className="mac-toolbar flex h-10 shrink-0 items-center gap-2 overflow-x-auto border-b border-white/[0.06] bg-[#0f1012] px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div role="tablist" aria-label="Canvas pages" className="flex shrink-0 items-center gap-0.5 rounded-lg bg-black/30 p-0.5">
          {pages.map((item, index) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={page === item.id}
              onClick={() => { setPage(item.id); openPhonePanel() }}
              title={`${item.label} (Shift+${index + 1})`}
              className={`group flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[11px] transition-colors ${
                page === item.id
                  ? item.id === 'ai' ? 'bg-primary font-semibold text-primary-foreground' : 'bg-white/[0.1] font-semibold text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <span key={page === item.id ? 'on' : 'off'} className={`rail-tool grid place-items-center transition-transform duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] group-active:scale-[0.82] group-active:duration-100 ${PAGE_HOVER[item.id]} ${page === item.id ? 'rail-tool--pop' : ''}`}>
                <item.icon className={`h-3.5 w-3.5 ${page === item.id && item.id !== 'ai' ? 'text-primary' : ''}`} />
              </span>
              {item.label}
            </button>
          ))}
        </div>
        <span className="hidden h-5 w-px shrink-0 bg-white/10 md:block" />
        <p className="hidden min-w-0 shrink truncate text-[11px] md:block">
          {multi ? (
            <span className="font-semibold">{selectedObjects.length} layers selected{selectedObjects.every(object => object.relationships.groupId && object.relationships.groupId === selectedObjects[0].relationships.groupId) ? ' · Group' : ''}</span>
          ) : selectedObject ? (
            <>
              <span className="font-semibold">{selectedObject.name}</span>
              {selectedObject.transform.bounds && design?.canvas.width && design.canvas.height ? (
                <span className="ml-2 font-mono text-[10px] text-muted-foreground">
                  X {Math.round((selectedObject.transform.bounds.x / 100) * design.canvas.width)} · Y {Math.round((selectedObject.transform.bounds.y / 100) * design.canvas.height)} · {Math.round((selectedObject.transform.bounds.width / 100) * design.canvas.width)} × {Math.round((selectedObject.transform.bounds.height / 100) * design.canvas.height)}
                  {selectedObject.transform.rotation ? ` · ${Math.round(selectedObject.transform.rotation)}°` : ''}
                </span>
              ) : null}
            </>
          ) : <span className="text-muted-foreground">No selection</span>}
        </p>
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          <button type="button" onClick={() => setHistory(current => (current ? undo(current) : current))} disabled={!history || !canUndo(history)} title={(history && nextUndoLabel(history)) || 'Nothing to undo'} aria-label="Undo" className={`${iconButton} hidden lg:flex`}>
            <Undo2 className="h-3.5 w-3.5" aria-hidden />
          </button>
          <button type="button" onClick={() => setHistory(current => (current ? redo(current) : current))} disabled={!history || !canRedo(history)} title={(history && nextRedoLabel(history)) || 'Nothing to redo'} aria-label="Redo" className={`${iconButton} hidden lg:flex`}>
            <Redo2 className="h-3.5 w-3.5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => (playing != null ? setPlaying(null) : play())}
            title={playing != null ? 'Stop (Ctrl+Enter)' : hasMotion(objects) ? 'Play the animation (Ctrl+Enter)' : 'Play (add animation on the Animate page)'}
            aria-label={playing != null ? 'Stop animation' : 'Play animation'}
            className={`ml-1 inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-semibold transition-colors ${playing != null ? 'bg-primary text-primary-foreground' : 'bg-white/[0.06] text-foreground/90 hover:bg-white/[0.12]'}`}
          >
            {playing != null ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            {playing != null ? 'Stop' : 'Play'}
          </button>
          <span className="mx-1 h-5 w-px bg-white/10" />
          <button type="button" onClick={() => zoomBy(0.8)} aria-label="Zoom out" title="Zoom out (Ctrl -)" className={iconButton}><span className="text-[14px] leading-none">−</span></button>
          <button type="button" onClick={zoomActual} title="Actual pixels (Ctrl 1)" className="h-7 min-w-[46px] rounded-md bg-black/30 px-1.5 font-mono text-[10px] text-foreground/90 hover:bg-white/[0.08]">{zoomPercent}%</button>
          <button type="button" onClick={() => zoomBy(1.25)} aria-label="Zoom in" title="Zoom in (Ctrl +)" className={iconButton}><Plus className="h-3.5 w-3.5" /></button>
          <button type="button" onClick={() => fitView()} aria-label="Fit artboard" title="Fit artboard (Ctrl 0)" className={iconButton}><Maximize2 className="h-3.5 w-3.5" /></button>
        </div>
      </div>

      <div className="mac-workspace relative flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Tool column */}
        <nav aria-label="Tools" className={`hidden shrink-0 flex-col py-2 pl-2.5 pr-1 transition-[width] duration-200 lg:flex ${railOpen ? 'w-[158px]' : 'w-[64px]'}`}>
          <CanvasToolbar
            orientation="vertical"
            expanded={railOpen}
            onToggleExpanded={toggleRail}
            onHome={() => leaveTo('/canvas')}
            onSelectTool={() => { setSelectedId(null); setPenPoints(null) }}
            onAdd={kind => addLayer(kind)}
            onPen={choosePen}
            penActive={penPoints !== null}
            onAssist={() => setPage('ai')}
            assistActive={page === 'ai'}
            onShapes={() => setShapesOpen(open => !open)}
            shapesActive={shapesOpen}
          />
        </nav>

        {/* Document */}
        <section className={`mac-window relative flex min-h-0 min-w-0 flex-1 flex-col lg:mr-0 lg:h-auto lg:flex-1 ${aiPhone ? 'h-[42%] flex-none' : phonePanel ? 'mr-[min(62vw,300px)]' : ''}`}>
          <div className="mac-tabs flex h-7 shrink-0 items-end gap-1 border-b border-white/[0.06] bg-[#0d0e10] px-2">
            {designTabs.map(page => {
              const active = page.id === projectId
              return (
                <div key={page.id} className={`editor-doc-tab flex h-6 min-w-0 ${active ? 'max-w-[340px]' : 'max-w-[220px]'} items-center gap-2 rounded-t-md border border-b-0 pl-2.5 pr-1 text-[11px] ${active ? 'border-white/[0.08] bg-[#16171a]' : 'border-transparent text-muted-foreground hover:bg-white/[0.04]'}`} data-active={active || undefined}>
                  {active ? (
                    renaming
                      ? <DesignNameField name={designBaseName(designName)} onDone={finishRename} />
                      : (
                        <button type="button" onClick={() => setRenaming(true)} title="Click to rename this design" aria-label={`Rename ${designName}`} className="-ml-1 flex min-w-0 cursor-text items-center gap-1 rounded px-1 text-foreground/90 hover:bg-white/[0.1]">
                          <span className="truncate">{designName}</span>
                          <Type className="h-2.5 w-2.5 shrink-0 text-muted-foreground" aria-hidden />
                        </button>
                      )
                  ) : (
                    <button type="button" onClick={() => leaveTo(`/editor/${encodeURIComponent(page.id)}`)} title={`Open ${page.name}`} className="truncate text-left hover:text-foreground">{page.name}</button>
                  )}
                  {active ? <span className="shrink-0 text-muted-foreground">@ {zoomPercent}%{saved ? '' : '*'}</span> : null}
                  {active ? (
                    <button type="button" onClick={exitCanvas} aria-label="Save and close this document" title="Save and close" className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-white/[0.1] hover:text-foreground">
                      <X className="h-3 w-3" />
                    </button>
                  ) : null}
                </div>
              )
            })}
            <button
              type="button"
              onClick={addPage}
              disabled={!design}
              aria-label="Add a page to this design"
              title={`Add a page (${size || 'same size'}) to this design. + Create starts a new design.`}
              className="editor-add-page mb-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.1] hover:text-foreground disabled:opacity-30"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            {missingFonts.size ? (
              <p className="mb-1 ml-auto max-w-[45%] truncate text-[10px] text-amber-200">{[...missingFonts].filter(family => resolveFamily(family, missingFonts) !== family).map(family => `${family} → ${resolveFamily(family, missingFonts)}`).join(' · ')} (closest available font)</p>
            ) : null}
          </div>

          <div className="editor-stage relative min-h-0 flex-1 overflow-hidden">
            {shownNotice ? (
              <div
                role="status"
                className={[
                  'absolute inset-x-3 top-3 z-20 mx-auto flex max-w-xl items-center gap-2 rounded-lg border px-3 py-1.5 text-[11px] shadow-lg',
                  shownNotice.tone === 'error'
                    ? 'border-destructive/30 bg-[#2a1214] text-red-200'
                    : shownNotice.tone === 'warn'
                      ? 'border-amber-400/25 bg-[#2a2210] text-amber-200'
                      : 'border-white/[0.08] bg-[#17181b] text-muted-foreground',
                ].join(' ')}
              >
                <Sparkles className="h-3 w-3 shrink-0" aria-hidden />
                <span className="line-clamp-3 flex-1">{shownNotice.text}</span>
                <button type="button" onClick={() => { setNotice(null); setElementUpload(null) }} className="shrink-0 underline">Dismiss</button>
              </div>
            ) : null}
            <input
              ref={imageInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={event => {
                const file = event.target.files?.[0]
                if (file) handleImageFile(file)
                event.target.value = ''
              }}
            />
            {design ? (
              <LayerCanvas
                document={design}
                images={images}
                fallbackImage={flatFlyer}
                selectedId={selectedId}
                selectedIds={selection}
                onSelect={selectLayer}
                onSelectMany={selectMany}
                onGeometryChangeMany={changes => applyStep(changes.flatMap(change => [
                  { objectId: change.objectId, property: 'bounds' as const, value: change.bounds, explicitGeometryChange: true },
                  { objectId: change.objectId, property: 'rotation' as const, value: change.rotation, explicitGeometryChange: true },
                ]), `Move ${changes.length} layers`)}
                onEditText={editText}
                penActive={penPoints !== null}
                penPoints={penPoints ?? []}
                onPenPoint={addPenPoint}
                onGeometryChange={(objectId, bounds, rotation, fontScale) => {
                  const object = design.objects.find(item => item.id === objectId)
                  const intents: DesignEditIntent[] = [
                    { objectId, property: 'bounds', value: bounds, explicitGeometryChange: true },
                    { objectId, property: 'rotation', value: rotation, explicitGeometryChange: true },
                  ]
                  // A text layer pulled from a corner grows or shrinks its type with the box.
                  if (fontScale && object && object.style.fontSize && object.protection.editableProperties.includes('fontSize')) {
                    intents.push({ objectId, property: 'fontSize', value: Math.round(object.style.fontSize * fontScale * 10) / 10 })
                    if (object.style.letterSpacing) intents.push({ objectId, property: 'letterSpacing', value: Math.round(object.style.letterSpacing * fontScale * 100) / 100 })
                  }
                  applyStep(intents, fontScale ? 'Resize text' : 'Move layer', fontScale ? undefined : `move:${objectId}`)
                }}
                playing={playing}
                poseRef={poseRef}
                onPlaybackEnd={stopPlaying}
                onTextChange={(objectId, text) => applyIntent({ objectId, property: 'text', value: text })}
                onContextMenu={(id, x, y) => setContextMenu({ id, x, y })}
                missingFonts={missingFonts}
                stageRef={stageRef}
                viewportRef={canvasViewport}
                zoom={zoom}
                onZoomChange={setZoom}
                onDisplayScale={setDisplayScale}
                artboardLabel={`${designTabs.length > 1 ? `Page ${Math.max(1, designTabs.findIndex(tab => tab.id === projectId) + 1)}` : 'Artboard'} · ${size}`}
                onArtboardResize={({ width, height, left, top }) => resizeArtboard(width, height, left, top)}
                otherArtboards={otherArtboards}
                onAddArtboard={projectId ? addPage : undefined}
                onDeleteArtboard={projectId && designTabs.length > 1 ? () => setPageToDelete({ id: projectId, label: pageLabel(projectId) }) : undefined}
                recenterKey={fitKey}
                className="absolute inset-x-0 bottom-14 top-0 lg:bottom-0"
              />
            ) : project.referencePreview ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
                <img src={project.referencePreview} alt="Reference flyer" className="max-h-[60vh] w-auto rounded-lg border border-white/10" />
                <p className="max-w-xs text-[11px] leading-relaxed text-muted-foreground">
                  This flyer is still a flat picture. Open it from Spyda AI again so its parts become layers.
                </p>
              </div>
            ) : null}
            {penPoints ? (
              <p className="absolute inset-x-0 bottom-14 z-10 mx-auto w-fit rounded-full bg-black/75 px-3 py-1 text-[10px] text-white backdrop-blur lg:hidden" role="status">
                Tap to add points · tap the first point to close
              </p>
            ) : null}
            <button
              type="button"
              onClick={() => setPhonePanel(open => !open)}
              aria-expanded={phonePanel}
              aria-label={phonePanel ? 'Hide the panels' : 'Show the panels'}
              title={phonePanel ? 'Hide the panels' : 'Show the panels'}
              className={`spyda-glass absolute right-2 top-2 z-20 flex h-9 items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur transition-colors lg:hidden ${phonePanel ?'bg-primary text-primary-foreground':'bg-[#121316]/95 text-foreground'}`}
            >
              {phonePanel ? <X className="h-3.5 w-3.5" aria-hidden /> : <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />}
              {phonePanel ? 'Close' : 'Edit'}
            </button>
            {/* Phones keep the floating tool pill; desktop has the tool column. */}
            <div className={`absolute inset-x-0 bottom-3 z-10 justify-center px-2 lg:hidden ${phonePanel ? 'hidden' : 'flex'}`}>
              <CanvasToolbar
                onSelectTool={() => { setSelectedId(null); setPenPoints(null) }}
                onAdd={kind => addLayer(kind)}
                onPen={choosePen}
                penActive={penPoints !== null}
                onAssist={() => { setPage('ai'); openPhonePanel() }}
                assistActive={page === 'ai'}
                onShapes={() => setShapesOpen(open => !open)}
                shapesActive={shapesOpen}
              />
            </div>
          </div>
        </section>

        {/* Dock: the studio page, layers, navigator and history */}
        <aside aria-label="Panels" className={`mac-sidebar absolute z-30 flex flex-col overflow-y-auto border-white/[0.06] lg:border-l lg:border-t-0 ${aiPhone ? 'inset-x-0 bottom-0 top-[42%] w-full border-t' : 'inset-y-0 right-0 w-[min(62vw,300px)] border-l'} bg-[#111214] shadow-[-18px_0_40px_rgba(0,0,0,0.45)] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] lg:static lg:z-auto lg:h-full lg:w-[288px] lg:translate-x-0 lg:overflow-visible lg:shadow-none ${phonePanel ? 'translate-x-0' : 'pointer-events-none translate-x-full lg:pointer-events-auto'}`}>
          {/* Quick tools: templates, resizing and the brand kit, one tap each. (Hidden while chatting on a phone, so the chat has the room.) */}
          <div className={`shrink-0 grid-cols-3 gap-1.5 border-b border-white/[0.06] p-2 lg:grid ${aiPhone ? 'hidden' : 'grid'}`}>
            {([
              { label: 'Templates', title: 'Templates and My Layouts', icon: LayoutTemplate, onClick: () => setLayoutsOpen(true), disabled: !design || !!layerTarget, active: layoutsOpen },
              { label: 'Resize', title: 'Smart Resize: this design in a new size', icon: Maximize2, onClick: () => setSmartResize(true), disabled: !design?.canvas.width || !design.canvas.height || !!layerTarget, active: smartResize },
              { label: 'Brand Kit', title: 'Brand Kit: logos, colours, fonts and contacts', icon: Palette, onClick: () => openPage(page === 'brand' ? 'design' : 'brand'), disabled: false, active: page === 'brand' },
            ]).map(tool => (
              <button
                key={tool.label}
                type="button"
                title={tool.title}
                aria-pressed={tool.active}
                disabled={tool.disabled}
                onClick={tool.onClick}
                className="group flex h-[52px] flex-col items-center justify-center gap-1 rounded-xl bg-white/[0.03] text-[10.5px] font-medium text-muted-foreground ring-1 ring-white/[0.06] transition-colors hover:bg-primary/[0.08] hover:text-foreground hover:ring-primary/25 disabled:pointer-events-none disabled:opacity-40 aria-pressed:bg-primary/[0.12] aria-pressed:text-primary aria-pressed:ring-primary/30"
              >
                <tool.icon className="h-4 w-4 transition-transform duration-200 group-hover:-translate-y-px group-active:scale-90" />
                {tool.label}
              </button>
            ))}
          </div>
          <div className="flex min-h-[320px] flex-1 flex-col lg:min-h-0">
            {panelHeader(pageTitle || 'Design', true, () => setPage('design'), page === 'design' && selectedObject ? <span className="min-w-0 truncate text-[10px] text-muted-foreground">{selectedObject.name}</span> : null)}
            <div className={`min-h-0 flex-1 p-2.5 ${page === 'ai' ? 'flex flex-col overflow-hidden' : 'overflow-y-auto'}`}>
              {panels[page]}
            </div>
          </div>

          {/* The Spyda AI chat takes the whole column; Layers and Navigator come back when it closes. */}
          <div className={`flex flex-col border-t border-white/[0.06] ${page === 'ai' ? 'hidden' : ''} ${dock.layers ? 'lg:h-[30%] lg:min-h-[160px]' : ''}`}>
            {panelHeader(
              layerTab === 'layers' ? 'Layers' : 'Assets',
              dock.layers,
              () => setDock(current => ({ ...current, layers: !current.layers })),
              <span role="tablist" aria-label="Layers or assets" className="flex items-center gap-0.5">
                {missingAssets.length ? <span className="mr-1 text-[10px] text-amber-300">{missingAssets.length} loading</span> : null}
                {(['layers', 'assets'] as const).map(tab => (
                  <button key={tab} type="button" role="tab" aria-selected={layerTab === tab} onClick={() => { setLayerTab(tab); setDock(current => ({ ...current, layers: true })) }} className={`h-5 rounded px-1.5 text-[10px] capitalize ${layerTab === tab ? 'bg-white/[0.1] text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
                    {tab}{tab === 'layers' ? ` ${live.length}` : ''}
                  </button>
                ))}
              </span>,
            )}
            {dock.layers ? (
              <div className="flex min-h-0 flex-1 flex-col px-1.5 pb-1.5 pt-1">
                {layerTab === 'layers' ? (
                  <>
                    <input
                      type="search"
                      value={layerQuery}
                      onChange={event => setLayerQuery(event.target.value)}
                      onKeyDown={event => event.stopPropagation()}
                      placeholder="Find a layer…"
                      aria-label="Find a layer"
                      className="mx-0.5 mb-1 h-6 rounded-md bg-white/[0.05] px-2 text-[11px] outline-none placeholder:text-muted-foreground focus:ring-1 focus:ring-primary/60"
                    />
                    <div className="mb-1 flex flex-wrap gap-1 px-0.5">
                      {FILTERS.map(item => {
                        const count = live.filter(object => matchesFilter(object, item.id)).length
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setFilter(item.id)}
                            aria-pressed={filter === item.id}
                            className={`h-5 rounded px-1.5 text-[9px] font-medium transition-colors ${filter === item.id ? 'bg-white/[0.12] text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                          >
                            {item.label} <span className="opacity-60">{count}</span>
                          </button>
                        )
                      })}
                    </div>
                    <div className="editor-dense max-h-[40vh] min-h-0 flex-1 overflow-y-auto lg:max-h-none">
                      <LayerList
                        objects={filtered}
                        selectedId={selectedId}
                        selectedIds={selection}
                        onSelect={selectLayer}
                        onReorder={handleReorder}
                        onToggleVisibility={handleToggleVisibility}
                        onToggleLock={handleToggleLock}
                        onDuplicate={handleDuplicate}
                        onRemove={objectId => applyIntent({ objectId, property: 'removed', value: true })}
                        thumbnail={object => (object.content.assetRef ? images[object.content.assetRef]?.src : undefined)}
                        query={layerQuery}
                      />
                    </div>
                  </>
                ) : (
                  <div className="max-h-[40vh] min-h-0 flex-1 overflow-y-auto lg:max-h-none">
                    <AssetsPanel objects={objects} images={images} selectedIds={selection} onSelect={selectMany} onAddPicture={openPictures} />
                  </div>
                )}
              </div>
            ) : null}
          </div>

          <div className={`flex flex-col border-t border-white/[0.06] ${page === 'ai' ? 'hidden' : ''} ${dock.navigator ? 'lg:h-[24%] lg:min-h-[150px]' : ''}`}>
            {panelHeader(
              lowerTab === 'navigator' ? 'Navigator' : 'History',
              dock.navigator,
              () => setDock(current => ({ ...current, navigator: !current.navigator })),
              <span role="tablist" aria-label="Navigator or history" className="flex gap-0.5">
                {(['navigator', 'history'] as const).map(tab => (
                  <button key={tab} type="button" role="tab" aria-selected={lowerTab === tab} onClick={() => { setLowerTab(tab); setDock(current => ({ ...current, navigator: true })) }} className={`h-5 rounded px-1.5 text-[10px] capitalize ${lowerTab === tab ? 'bg-white/[0.1] text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
                    {tab}
                  </button>
                ))}
              </span>,
            )}
            {dock.navigator ? (
              lowerTab === 'navigator' ? (
                <div className="flex min-h-0 flex-1 flex-col gap-2 p-2.5">
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => zoomBy(0.8)} aria-label="Zoom out" className="spyda-glass flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:text-foreground">−</button>
                    <input
                      type="range"
                      min={-2}
                      max={3}
                      step={0.01}
                      value={Math.log2(zoom)}
                      onChange={event => setZoom(2 ** Number(event.target.value))}
                      aria-label="Zoom"
                      className="h-1 min-w-0 flex-1 cursor-pointer accent-[#9dfab0]"
                    />
                    <button type="button" onClick={() => zoomBy(1.25)} aria-label="Zoom in" className="spyda-glass flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:text-foreground">+</button>
                    <span className="w-11 rounded bg-black/30 px-1 py-0.5 text-right font-mono text-[10px]">{zoomPercent}%</span>
                  </div>
                  <button type="button" onClick={() => fitView()} title="Fit artboard" className="flex min-h-0 flex-1 items-center justify-center rounded-md bg-black/30 p-2">
                    {thumbnail
                      ? <img src={thumbnail} alt="Whole design" className={`max-h-full max-w-full object-contain ${zoom > 1.01 ? 'outline outline-1 outline-primary' : ''}`} />
                      : <span className="text-[10px] text-muted-foreground">Preview appears after the first render</span>}
                  </button>
                </div>
              ) : (
                <div className="min-h-0 flex-1 overflow-y-auto p-1.5">{historyList}</div>
              )
            ) : null}
          </div>
        </aside>
      </div>

      {/* Status bar */}
      <footer className="mac-statusbar hidden h-6 shrink-0 items-center gap-3 border-t border-white/[0.06] bg-[#111214] px-3 text-[10px] text-muted-foreground sm:flex">
        <span className="shrink-0">Page {Math.max(1, designTabs.findIndex(page => page.id === projectId) + 1)} of {Math.max(1, designTabs.length)}</span>
        <span className="shrink-0">{live.length} layers</span>
        <span className="h-3 w-px shrink-0 bg-white/10" />
        <span className="min-w-0 flex-1 truncate [&_b]:font-semibold [&_b]:text-foreground/90">{statusHint}</span>
        <span className="shrink-0 font-mono">{size}</span>
        <span className={`shrink-0 ${saved ? 'text-primary' : ''}`}>{saved ? 'Saved' : 'Not saved yet'}</span>
      </footer>

      {contextMenu ? (() => {
        const target = objects.find(object => object.id === contextMenu.id)
        if (!target) return null
        const picture = ['image', 'logo', 'icon'].includes(target.kind)
        const items: Array<[string, string, () => void, boolean?] | null> = [
          ['Copy', 'Ctrl+C', () => { copySelected() }],
          ['Paste', 'Ctrl+V', pasteClipboard, !clipboard.current],
          ['Duplicate', 'Ctrl+D', duplicateSelection],
          ['Delete', 'Del', deleteSelection],
          ...(target.protection.locked || target.kind === 'background' ? [] : [[target.constraints.lockPosition ? 'Unlock' : 'Lock in place', '', () => handleToggleLock(target)]] as Array<[string, string, () => void]>),
          ...(multi || target.relationships.groupId ? [null, ['Group', 'Ctrl+G', groupSelection, editableSelection.length < 2], ['Ungroup', 'Ctrl+Shift+G', ungroupSelection, !editableSelection.some(object => object.relationships.groupId)]] as Array<[string, string, () => void, boolean?] | null> : []),
          null,
          ['Bring to front', 'Ctrl+Shift+]', () => moveToEdge(target.id, 'front')],
          ['Bring forward', 'Ctrl+]', () => handleReorder(target.id, 'up')],
          ['Send backward', 'Ctrl+[', () => handleReorder(target.id, 'down')],
          ['Send to back', 'Ctrl+Shift+[', () => moveToEdge(target.id, 'back')],
          null,
          ['Save as my element', '', () => { void saveSelectionAsElement() }],
          ['Copy style', 'Ctrl+Shift+C', copyStyle],
          ['Paste style', 'Ctrl+Shift+V', pasteStyle, !styleClipboard.current],
          ['Flip horizontal', '', () => applyIntent({ objectId: target.id, property: 'flipX', value: !target.transform.flipX })],
          ['Animate…', '', () => openPage('animate')],
          ...(picture ? [null, ['Remove background', '', () => handleRemoveBackground(target)], ['Magic layers', '', () => handleMagicLayers(target)]] as Array<[string, string, () => void] | null> : []),
        ]
        return (
          <div className="fixed inset-0 z-[70]" onPointerDown={() => setContextMenu(null)} onContextMenu={event => { event.preventDefault(); setContextMenu(null) }}>
            <div
              role="menu"
              aria-label={`${target.name} actions`}
              onPointerDown={event => event.stopPropagation()}
              className="absolute min-w-[210px] rounded-lg border border-white/[0.1] bg-[#1b1c1f] p-1 shadow-[0_18px_50px_rgba(0,0,0,0.6)]"
              style={{ left: Math.min(contextMenu.x, window.innerWidth - 230), top: Math.min(contextMenu.y, window.innerHeight - 420) }}
            >
              {items.map((item, index) => item ? (
                <button
                  key={item[0]}
                  type="button"
                  role="menuitem"
                  disabled={item[3]}
                  onClick={() => { setContextMenu(null); item[2]() }}
                  className="flex h-7 w-full items-center justify-between gap-4 rounded-md px-2 text-left text-[12px] text-foreground/90 hover:bg-primary hover:text-primary-foreground disabled:pointer-events-none disabled:opacity-40"
                >
                  <span>{item[0]}</span>
                  <span className="font-mono text-[10px] opacity-60">{item[1]}</span>
                </button>
              ) : <div key={`sep-${index}`} role="separator" className="my-1 h-px bg-white/[0.07]" />)}
            </div>
          </div>
        )
      })() : null}

      {layoutsOpen && design && <LayoutLibrary source={design} title={designName} onClose={()=>setLayoutsOpen(false)}
        onSave={async locks=>{
          const doc=snapshotLayout(design,locks)
          for(const o of doc.objects){
            if(o.status.removed || o.content.assetRef || !['image','icon','logo'].includes(o.kind) || !o.transform.bounds || !project.referencePreview) continue
            o.content.assetRef='asset:'+await putAsset(await pictureBlob(o))
          }
          let preview=''
          const stage=stageRef.current
          if(stage?.width()){
            const handles=stage.find('Transformer'), visible=handles.map(n=>n.visible())
            try{handles.forEach(n=>n.hide());preview=stage.toDataURL({mimeType:'image/jpeg',quality:0.8,pixelRatio:Math.min(1,320/stage.width())})}
            catch{ /* A thumbnail is optional when external images cannot be exported. */ }
            finally{handles.forEach((n,i)=>n.visible(visible[i]))}
          }
          return {doc,preview}
        }} onOpen={(doc,name)=>{
          if(readProjects().length>=MAX_PROJECTS) throw Error('Your local project list is full. Free a project slot to open a copy.')
          if(edited.current) persist(design)
          const id='spyda-'+crypto.randomUUID(), now=new Date().toISOString(), copy=structuredClone(doc)
          copy.id=id
          saveProject({id,name,createdAt:now,updatedAt:now,breakdown:designDocumentToLegacyBreakdown(copy),magicLayers:'done'})
          if(!readProject(id)) throw Error('Could not save the new design. Check the available browser storage.')
          setLayoutsOpen(false);navigate('/editor/'+encodeURIComponent(id))
        }}/>}
      {smartResize && design && <SmartResize source={design} images={images} fallback={flatFlyer} missingFonts={missingFonts}
        onClose={()=>setSmartResize(false)} onCreate={async(next,label)=>{
          if(readProjects().length >= MAX_PROJECTS) throw new Error('Your local project list is full. Free a project slot before creating another copy.')
          const copy=structuredClone(next), id='spyda-'+crypto.randomUUID(), now=new Date().toISOString()
          copy.id=id
          for(const o of copy.objects){
            if(o.content.assetRef || !['image','icon','logo'].includes(o.kind) || !o.transform.bounds || !project.referencePreview) continue
            const original=design.objects.find(item=>item.id===o.id)!
            o.content.assetRef='asset:'+await putAsset(await pictureBlob(original))
          }
          if(edited.current) persist(design)
          const name=designName+' · '+label+' '+copy.canvas.width+'×'+copy.canvas.height
          saveProject({id,name,createdAt:now,updatedAt:now,breakdown:designDocumentToLegacyBreakdown(copy),magicLayers:'done'})
          if(!readProject(id)) throw new Error('The resized copy could not be saved. Check the available browser storage.')
          navigate('/editor/'+encodeURIComponent(id))
        }}/>}
      {layerTarget && design && <MagicLayersStudio target={layerTarget} design={design} flyer={flatFlyer}
        pictureBlob={pictureBlob} apply={applyLayers} close={() => setLayerTarget(null)} />}
      {refining && selectedObject && canRefine(selectedObject) && (
        <RefineCutout key={selectedObject.id} name={selectedObject.name} image={images[selectedObject.content.assetRef!]}
          sourceRef={typeof selectedObject.legacy.refineSource === 'string' ? selectedObject.legacy.refineSource : undefined}
          onClose={() => setRefining(false)}
          onSave={async (blob, part) => {
            const changes: DesignEditIntent[] = [{objectId:selectedObject.id, property:'assetRef', value:'asset:' + await putAsset(blob)}]
            if (part) {
              const copy = structuredClone(selectedObject)
              copy.id = newObjectId(); copy.name += ' (split)'; copy.content.assetRef = 'asset:' + await putAsset(part)
              copy.relationships = {parentId:null,childIds:[],anchoredToIds:[],groupId:null}
              changes.push({objectId:copy.id, property:'create', value:copy})
            }
            applyStep(changes, part ? 'Split cutout' : 'Refine cutout')
          }} />
      )}
      {gallery ? (
        <GalleryDrawer
          title={gallery.replaceId ? 'Replace photo' : 'Gallery'}
          designPictures={galleryPictures}
          onPick={file => { if (gallery.replaceId) void handleReplaceImage(gallery.replaceId, file); else void handleImageFile(file) }}
          onClose={() => { pendingFrame.current = null; setGallery(null) }}
        />
      ) : null}
      {shapesOpen ? (
        <ShapesPanel
          onInsert={insertShape}
          onInsertElement={insertFlyerElement}
          onPhotoFrame={item => { setShapesOpen(false); openPhotoFrame(item) }}
          onInsertIcon={(icon, color) => void insertIcon(icon, color)}
          onInsertGrid={insertGrid}
          onPicture={file => { pendingFrame.current = null; return handleImageFile(file) }}
          startOn={browserFirst.current ? 'browser' : 'elements'}
          onInsertGlow={insertGlow}
          myElements={myElements}
          onInsertMine={element => insertMyElement(element)}
          uploadStatus={elementUpload}
          onUploadMine={files => void uploadMyElements(files)}
          onRemoveMine={element => { void removeMyElement(element.id).then(listMyElements).then(setMyElements) }}
          onClose={() => { browserFirst.current = false; setShapesOpen(false) }}
        />
      ) : null}
      {pageToDelete ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="alertdialog" aria-modal="true" aria-labelledby="delete-artboard-title" onClick={() => setPageToDelete(null)}>
          <div
            className="w-full max-w-sm rounded-xl border border-white/[0.1] bg-[#16171a] p-4 shadow-2xl"
            onClick={event => event.stopPropagation()}
            onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') setPageToDelete(null) }}
          >
            <h2 id="delete-artboard-title" className="text-[13px] font-semibold">Delete {pageToDelete.label}?</h2>
            <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
              The artboard and everything on it will be removed. This can't be undone. The other pages are renumbered.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" autoFocus onClick={() => setPageToDelete(null)} className="h-8 rounded-md bg-white/[0.06] px-3 text-[11px] font-medium transition-colors hover:bg-white/[0.1]">Cancel</button>
              <button type="button" onClick={confirmDeletePage} className="h-8 rounded-md bg-red-500/90 px-3 text-[11px] font-semibold text-white transition-colors hover:bg-red-500">Delete artboard</button>
            </div>
          </div>
        </div>
      ) : null}
      {showShortcuts ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onClick={() => setShowShortcuts(false)}>
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-xl border border-white/[0.1] bg-[#16171a] p-4 shadow-2xl" onClick={event => event.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[13px] font-semibold">Keyboard shortcuts</h2>
              <button type="button" onClick={() => setShowShortcuts(false)} aria-label="Close" className={iconButton}><X className="h-3.5 w-3.5" /></button>
            </div>
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-[11px]">
              {[
                ['Select', 'V'], ['Text', 'T'], ['Shapes library', 'S'], ['Rectangle', 'R'], ['Ellipse', 'O'], ['Line', 'L'], ['Pen', 'P'], ['Place image', 'I'],
                ['Undo / redo', 'Ctrl+Z / Ctrl+Shift+Z'], ['Duplicate', 'Ctrl+D'], ['Delete', 'Del'], ['Nudge', 'Arrows: 1 px / Shift + arrows: 10 px'],
                ['Select several', 'Shift-click, or drag a box'], ['Select all', 'Ctrl+A'], ['Group / ungroup', 'Ctrl+G / Ctrl+Shift+G'], ['Pick inside a group', 'Alt-click'],
                ['Cut / copy / paste', 'Ctrl+X / C / V'], ['Copy / paste style', 'Ctrl+Shift+C / V'], ['Forward / backward', 'Ctrl+] / Ctrl+['], ['Play animation', 'Ctrl+Enter'],
                ['Edit text on the canvas', 'Double-click, or select and type'], ['Pan up / down', 'Scroll'], ['Pan left / right', 'Shift + scroll'],
                ['Pan in any direction', 'Shift + Alt + arrows or middle-mouse drag'],
                ['Resize the artboard', 'Drag its edge (Shift: keep shape, Alt: from centre)'], ['Move a layer along one axis', 'Hold Shift during drag'], ['Skip snapping for a layer', 'Hold Alt during drag'],
                ['Zoom at pointer', 'Alt or Ctrl/Cmd + scroll'], ['Zoom in / out', 'Ctrl+ / Ctrl−'], ['Fit / 100%', 'Ctrl+0 / Ctrl+1'], ['Studio pages', 'Shift+1 … Shift+7'], ['Deselect', 'Esc'],
              ].map(([label, keys]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="text-right font-mono text-[10px] text-foreground/90">{keys}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      ) : null}
    </main>
    </ColorSourcesProvider>
  )
}

const ARTBOARD_PRESETS: ReadonlyArray<readonly [string, number, number]> = [
  ['Post 4:5', 1080, 1350], ['Square', 1080, 1080], ['Story', 1080, 1920], ['Wide 16:9', 1920, 1080], ['A4', 2480, 3508], ['Banner', 1500, 500],
]

/** The artboard's width and height, typed or picked from a preset; the lock keeps its shape. */
function ArtboardSizeFields({ width, height, onResize }: { width: number; height: number; onResize: (width: number, height: number) => void }) {
  const [w, setW] = useState(String(width))
  const [h, setH] = useState(String(height))
  const [linked, setLinked] = useState(false)
  const commit = (nextW: number, nextH: number) => {
    const clean = (value: number) => Math.round(Math.min(ARTBOARD_MAX, Math.max(ARTBOARD_MIN, value)))
    if (!Number.isFinite(nextW) || !Number.isFinite(nextH)) { setW(String(width)); setH(String(height)); return }
    const cw = clean(nextW), ch = clean(nextH)
    setW(String(cw)); setH(String(ch))
    if (cw !== width || ch !== height) onResize(cw, ch)
  }
  const field = (label: string, value: string, set: (value: string) => void, onDone: (value: number) => void) => (
    <label className="flex h-7 items-center justify-between gap-1 rounded-md bg-white/[0.04] px-2 text-[11px] focus-within:ring-1 focus-within:ring-primary/60">
      <span className="text-muted-foreground">{label}</span>
      <input
        inputMode="numeric"
        aria-label={`Artboard ${label === 'W' ? 'width' : 'height'} in pixels`}
        value={value}
        onChange={event => set(event.target.value.replace(/[^0-9]/g, ''))}
        onBlur={() => onDone(Number(value))}
        onKeyDown={event => {
          event.stopPropagation()
          if (event.key === 'Enter') (event.target as HTMLInputElement).blur()
          if (event.key === 'Escape') { setW(String(width)); setH(String(height)) }
        }}
        className="w-full min-w-0 bg-transparent text-right tabular-nums outline-none"
      />
    </label>
  )
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1">
        {field('W', w, setW, value => commit(value, linked ? (value * height) / width : Number(h)))}
        <button
          type="button"
          aria-pressed={linked}
          title={linked ? 'Width and height change together' : 'Keep the artboard shape'}
          onClick={() => setLinked(value => !value)}
          className={`grid h-7 w-6 place-items-center rounded-md text-[11px] transition-colors ${linked ? 'bg-primary/20 text-primary' : 'text-muted-foreground hover:bg-white/[0.06]'}`}
        >
          <LinkIcon className={`h-3 w-3 ${linked ? '' : 'opacity-50'}`} />
        </button>
        {field('H', h, setH, value => commit(linked ? (value * width) / height : Number(w), value))}
      </div>
      <div className="flex flex-wrap gap-1">
        {ARTBOARD_PRESETS.map(([label, pw, ph]) => (
          <button
            key={label}
            type="button"
            onClick={() => commit(pw, ph)}
            title={`${pw} × ${ph}`}
            className={`rounded-md px-1.5 py-0.5 text-[10px] transition-colors ${pw === width && ph === height ? 'bg-primary/20 text-primary' : 'bg-white/[0.04] text-muted-foreground hover:bg-white/[0.08] hover:text-foreground'}`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}
