import { DesignObjectSchema, parseDesignDocument, type DesignDocument, type DesignObject, type PercentBox } from './design-document.js'
import type { LayoutIntelligenceModel } from './layout-intelligence.js'

export type ConstraintViolation = {
  code: string
  severity: 'error' | 'warning'
  objectId: string | null
  message: string
}

export type ConstraintProfile = {
  schemaVersion: '1.0'
  canvas: { width: number | null; height: number | null; lockSize: true }
  objects: Record<string, {
    lockPosition: boolean
    lockSize: boolean
    lockAspectRatio: boolean
    lockRotation: boolean
    preserveLayerOrder: boolean
    stayInsideCanvas: boolean
    protectedProperties: string[]
    originalBounds: DesignObject['transform']['bounds']
    alignmentPeers: string[]
  }>
}

/**
 * The single edit vocabulary. The canvas, the typed-instruction door, the undo
 * log and the animation sampler all speak this and nothing else.
 *
 * `bounds`, `rotation`, `zIndex` and `duplicate` change structure, so they are
 * allowed even when a layer protects its measured geometry - they still report
 * violations for locked layers.
 */
export type DesignEditIntent = {
  objectId: string
  property:
    | 'text' | 'assetRef' | 'fill' | 'stroke' | 'opacity'
    | 'removed' | 'visible' | 'bounds' | 'rotation'
    | 'fontFamily' | 'fontSize' | 'fontWeight' | 'textAlign'
    | 'zIndex' | 'duplicate' | 'create'
    | 'borderRadius' | 'strokeWidth' | 'letterSpacing' | 'lineHeight'
    | 'flipX' | 'flipY' | 'lockAspectRatio'
    /** The person's own lock: the layer keeps its place, size and angle until unlocked. */
    | 'layerLocked'
    | 'fx' | 'groupId' | 'typography'
    /** The artboard itself: `{ width, height, left?, top? }` in pixels; objectId is ignored. */
    | 'canvasSize'
  value: unknown
  explicitGeometryChange?: boolean
}

/** Intents that are not property edits on `protection.editableProperties`. */
const STRUCTURAL_PROPERTIES: ReadonlyArray<DesignEditIntent['property']> = [
  'removed', 'visible', 'bounds', 'rotation', 'zIndex', 'duplicate', 'create',
  // Orientation and the proportion lock are transform settings, like rotation.
  'flipX', 'flipY', 'lockAspectRatio',
  // Locking pins the layer where it is; it changes nothing it draws.
  'layerLocked',
  // Effects and motion sit on top of a layer's content, so every unlocked layer takes them.
  'fx',
  // Grouping only ties layers together for selection; it changes nothing they draw.
  'groupId',
  // Italic, underline, case and paragraph spacing: a partial patch, like fx.
  'typography',
]

type DuplicateSpec = { id: string; name?: string; zIndex?: number }

function readDuplicateSpec(value: unknown): DuplicateSpec | null {
  if (!value || typeof value !== 'object') return null
  const spec = value as Record<string, unknown>
  if (typeof spec.id !== 'string' || !spec.id) return null
  return {
    id: spec.id,
    name: typeof spec.name === 'string' ? spec.name : undefined,
    zIndex: typeof spec.zIndex === 'number' ? Math.round(spec.zIndex) : undefined,
  }
}

function cloneDocument(document: DesignDocument) {
  return structuredClone(document)
}

function sameBounds(left: DesignObject['transform']['bounds'], right: DesignObject['transform']['bounds'], tolerance = 0.001) {
  if (!left || !right) return left === right
  return Math.abs(left.x - right.x) <= tolerance
    && Math.abs(left.y - right.y) <= tolerance
    && Math.abs(left.width - right.width) <= tolerance
    && Math.abs(left.height - right.height) <= tolerance
}

const TEXT_ALIGNMENTS = ['left', 'center', 'right', 'justify'] as const

function readTextAlign(value: unknown): DesignObject['style']['textAlign'] {
  return TEXT_ALIGNMENTS.includes(value as typeof TEXT_ALIGNMENTS[number])
    ? value as DesignObject['style']['textAlign']
    : null
}

export function buildConstraintProfile(document: DesignDocument, layout: LayoutIntelligenceModel): ConstraintProfile {
  return {
    schemaVersion: '1.0',
    canvas: { width: document.canvas.width, height: document.canvas.height, lockSize: true },
    objects: Object.fromEntries(document.objects.map(object => [object.id, {
      lockPosition: object.constraints.lockPosition,
      lockSize: object.constraints.lockSize,
      lockAspectRatio: object.constraints.lockAspectRatio,
      lockRotation: object.constraints.lockRotation,
      preserveLayerOrder: object.constraints.preserveLayerOrder,
      stayInsideCanvas: object.constraints.stayInsideCanvas,
      protectedProperties: object.protection.protectedProperties,
      originalBounds: layout.measurements[object.id]?.bounds || object.transform.bounds,
      alignmentPeers: layout.measurements[object.id]?.alignmentPeers || [],
    }])),
  }
}

/** How much of a layer (percent of the canvas) always stays on the artboard. */
export const KEEP_ON_ARTBOARD = 3

/**
 * A layer may hang past the artboard's edge, like in any design app, but a
 * strip of it always stays on the artboard so it can't be lost off-screen. A
 * move that would take it further is held at that strip instead of being
 * refused. Returns null for a box that isn't a box at all.
 */
export function fitBoxToCanvas(value: unknown): PercentBox | null {
  if (!value || typeof value !== 'object') return null
  const box = value as Record<string, unknown>
  const x = Number(box.x), y = Number(box.y), width = Number(box.width), height = Number(box.height)
  if (![x, y, width, height].every(Number.isFinite)) return null
  const w = Math.min(1000, Math.max(0.1, width))
  const h = Math.min(1000, Math.max(0.1, height))
  const keepX = Math.min(w, KEEP_ON_ARTBOARD), keepY = Math.min(h, KEEP_ON_ARTBOARD)
  return {
    x: Math.min(Math.max(keepX - w, x), 100 - keepX),
    y: Math.min(Math.max(keepY - h, y), 100 - keepY),
    width: w,
    height: h,
  }
}

/** Artboard sizes, in pixels, the editor accepts. */
export const ARTBOARD_MIN = 64
export const ARTBOARD_MAX = 8000

function greatestDivisor(a: number, b: number): number {
  return b ? greatestDivisor(b, a % b) : a
}

/**
 * Resizes the artboard. Layers keep their size and place on screen, like a
 * frame in a design app: `left` and `top` are the pixels added (or, negative,
 * taken) on those sides, so pulling the left edge leaves the layers where they
 * were. A background that filled the old artboard fills the new one.
 */
function resizeArtboard(document: DesignDocument, value: unknown): string | null {
  const spec = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const width = Math.round(Number(spec.width)), height = Math.round(Number(spec.height))
  const left = Number(spec.left) || 0, top = Number(spec.top) || 0
  if (![width, height].every(size => Number.isFinite(size) && size >= ARTBOARD_MIN && size <= ARTBOARD_MAX)) {
    return `The artboard can be ${ARTBOARD_MIN} to ${ARTBOARD_MAX} pixels on each side.`
  }
  const oldWidth = document.canvas.width, oldHeight = document.canvas.height
  if (!oldWidth || !oldHeight) return 'This design has no fixed size to change.'
  for (const object of document.objects) {
    const box = object.transform.bounds
    if (!box) continue
    const fills = object.kind === 'background' && box.x <= 0.01 && box.y <= 0.01 && box.width >= 99.9 && box.height >= 99.9
    if (fills) continue
    const fitted = fitBoxToCanvas({
      x: ((box.x / 100) * oldWidth + left) / width * 100,
      y: ((box.y / 100) * oldHeight + top) / height * 100,
      width: (box.width / 100) * oldWidth / width * 100,
      height: (box.height / 100) * oldHeight / height * 100,
    })
    if (fitted) object.transform.bounds = fitted
  }
  const divisor = greatestDivisor(width, height) || 1
  document.canvas.width = width
  document.canvas.height = height
  document.canvas.aspectRatio = `${width / divisor}:${height / divisor}`
  document.canvas.orientation = height > width ? 'portrait' : height < width ? 'landscape' : 'square'
  return null
}

export function applyDesignEdits(referenceInput: DesignDocument, intents: DesignEditIntent[]) {
  const reference = parseDesignDocument(referenceInput)
  const candidate = cloneDocument(reference)
  const violations: ConstraintViolation[] = []

  for (const intent of intents) {
    if (intent.property === 'canvasSize') {
      const problem = resizeArtboard(candidate, intent.value)
      if (problem) violations.push({ code: 'canvas-size-invalid', severity: 'error', objectId: null, message: problem })
      continue
    }
    // A new layer: the whole object travels in the intent, so replaying the log
    // rebuilds it exactly and undo removes it.
    if (intent.property === 'create') {
      // A layer drawn or dropped over an edge (the pen near the border, say) starts inside the canvas.
      const value: unknown = intent.value && typeof intent.value === 'object' ? structuredClone(intent.value) : intent.value
      const transform = (value as { transform?: { bounds?: unknown } } | null)?.transform
      if (transform?.bounds) transform.bounds = fitBoxToCanvas(transform.bounds) ?? transform.bounds
      const parsed = DesignObjectSchema.safeParse(value)
      if (!parsed.success || parsed.data.id !== intent.objectId) {
        violations.push({ code: 'create-invalid', severity: 'error', objectId: intent.objectId, message: 'That new layer is not a valid design object.' })
        continue
      }
      if (candidate.objects.some(item => item.id === parsed.data.id)) {
        violations.push({ code: 'create-id-taken', severity: 'error', objectId: intent.objectId, message: `Object id ${parsed.data.id} is already used.` })
        continue
      }
      const created = structuredClone(parsed.data)
      const section = candidate.sections.find(item => item.id === created.sectionId) ?? candidate.sections[0]
      if (section) {
        created.sectionId = section.id
        if (!section.objectIds.includes(created.id)) section.objectIds.push(created.id)
      }
      candidate.objects.push(created)
      continue
    }

    const object = candidate.objects.find(item => item.id === intent.objectId)
    if (!object) {
      violations.push({ code: 'unknown-object', severity: 'error', objectId: intent.objectId, message: `Unknown design object: ${intent.objectId}` })
      continue
    }
    if (object.protection.locked) {
      violations.push({ code: 'object-locked', severity: 'error', objectId: object.id, message: `${object.name} is protected and cannot be edited.` })
      continue
    }
    if ((intent.property === 'bounds' || intent.property === 'rotation') && !intent.explicitGeometryChange) {
      violations.push({ code: 'geometry-not-explicit', severity: 'error', objectId: object.id, message: `${object.name} geometry can change only through an explicit geometry edit.` })
      continue
    }
    // A layer the person locked in place keeps its box and angle until they unlock it.
    // (Measured locks from an analysis still allow an explicit move; see the note above.)
    if (object.legacy.pinned === true && (intent.property === 'bounds' || intent.property === 'rotation')) {
      violations.push({ code: 'bounds-changed', severity: 'error', objectId: object.id, message: `${object.name} is locked in place. Unlock it to move it.` })
      continue
    }
    if (!object.protection.editableProperties.includes(intent.property) && !STRUCTURAL_PROPERTIES.includes(intent.property)) {
      violations.push({ code: 'property-protected', severity: 'error', objectId: object.id, message: `${intent.property} is not editable on ${object.name}.` })
      continue
    }

    if (intent.property === 'text') object.content.text = String(intent.value ?? '')
    if (intent.property === 'assetRef') object.content.assetRef = String(intent.value ?? '') || null
    if (intent.property === 'fill') object.style.fill = String(intent.value ?? '') || null
    if (intent.property === 'stroke') object.style.stroke = String(intent.value ?? '') || null
    if (intent.property === 'opacity') object.transform.opacity = Math.min(1, Math.max(0, Number(intent.value)))
    if (intent.property === 'removed') object.status.removed = Boolean(intent.value)
    // Hiding is reversible from the layer list; removing takes the layer out of it.
    if (intent.property === 'visible') object.status.visible = Boolean(intent.value)
    if (intent.property === 'bounds' && intent.explicitGeometryChange) {
      if (intent.value === null) object.transform.bounds = null
      else {
        const fitted = fitBoxToCanvas(intent.value)
        if (!fitted) {
          violations.push({ code: 'bounds-invalid', severity: 'error', objectId: object.id, message: `${object.name} can't take that position or size.` })
          continue
        }
        object.transform.bounds = fitted
      }
    }
    if (intent.property === 'rotation' && intent.explicitGeometryChange) object.transform.rotation = Number(intent.value)
    if (intent.property === 'fontFamily') object.style.fontFamily = String(intent.value ?? '') || null
    if (intent.property === 'fontSize') object.style.fontSize = Number(intent.value) > 0 ? Number(intent.value) : null
    if (intent.property === 'fontWeight') object.style.fontWeight = String(intent.value ?? '') || null
    if (intent.property === 'textAlign') object.style.textAlign = readTextAlign(intent.value)
    if (intent.property === 'zIndex') object.zIndex = Math.round(Number(intent.value))
    if (intent.property === 'borderRadius') object.style.borderRadius = Math.max(0, Number(intent.value) || 0)
    if (intent.property === 'strokeWidth') object.style.strokeWidth = Math.max(0, Number(intent.value) || 0)
    if (intent.property === 'letterSpacing') object.style.letterSpacing = Number.isFinite(Number(intent.value)) ? Number(intent.value) : null
    if (intent.property === 'lineHeight') object.style.lineHeight = Number(intent.value) > 0 ? Number(intent.value) : null
    if (intent.property === 'flipX') object.transform.flipX = Boolean(intent.value)
    if (intent.property === 'flipY') object.transform.flipY = Boolean(intent.value)
    if (intent.property === 'lockAspectRatio') object.constraints.lockAspectRatio = Boolean(intent.value)
    if (intent.property === 'layerLocked') {
      const on = Boolean(intent.value)
      // Saved with the layer, so the lock is still there when the design is opened again.
      if (on) object.legacy.pinned = true
      else delete object.legacy.pinned
      object.constraints.lockPosition = on
      object.constraints.lockSize = on
      object.constraints.lockRotation = on
    }
    if (intent.property === 'groupId') object.relationships.groupId = typeof intent.value === 'string' && intent.value ? intent.value : null
    if (intent.property === 'fx') {
      // A partial patch: keys set to undefined are dropped, null switches an effect off.
      const patch = (intent.value && typeof intent.value === 'object' ? intent.value : {}) as Record<string, unknown>
      const next: Record<string, unknown> = { ...(object.style.fx ?? {}) }
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) delete next[key]
        else next[key] = value
      }
      object.style.fx = next as DesignObject['style']['fx']
    }

    if (intent.property === 'typography') {
      const patch = (intent.value && typeof intent.value === 'object' ? intent.value : {}) as Record<string, unknown>
      const next: Record<string, unknown> = { ...(object.style.typography ?? {}) }
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined || value === null || value === false || value === 0 || value === 'none') delete next[key]
        else next[key] = value
      }
      object.style.typography = next as DesignObject['style']['typography']
    }

    if (intent.property === 'duplicate') {
      const spec = readDuplicateSpec(intent.value)
      if (!spec) {
        violations.push({ code: 'duplicate-needs-id', severity: 'error', objectId: object.id, message: 'A duplicate needs a new object id.' })
        continue
      }
      if (candidate.objects.some(item => item.id === spec.id)) {
        violations.push({ code: 'duplicate-id-taken', severity: 'error', objectId: object.id, message: `Object id ${spec.id} is already used.` })
        continue
      }
      const copy = structuredClone(object)
      copy.id = spec.id
      copy.name = spec.name || `${object.name} copy`
      copy.zIndex = spec.zIndex ?? object.zIndex + 1
      copy.status.removed = false
      copy.status.consumed = false
      // A copy is made to be placed somewhere new, so it never starts locked.
      if (copy.legacy.pinned) {
        delete copy.legacy.pinned
        copy.constraints.lockPosition = copy.constraints.lockSize = copy.constraints.lockRotation = false
      }
      candidate.objects.push(copy)
      const section = candidate.sections.find(item => item.id === copy.sectionId)
      if (section && !section.objectIds.includes(copy.id)) section.objectIds.push(copy.id)
    }
  }

  return { document: candidate, violations }
}

export function applyEditIntent(document: DesignDocument, intent: DesignEditIntent) {
  return applyDesignEdits(document, [intent])
}

export function enforceDesignConstraints(referenceInput: DesignDocument, candidateInput: DesignDocument) {
  const reference = parseDesignDocument(referenceInput)
  const candidate = cloneDocument(parseDesignDocument(candidateInput))
  const violations: ConstraintViolation[] = []

  if (reference.canvas.width !== candidate.canvas.width || reference.canvas.height !== candidate.canvas.height) {
    violations.push({ code: 'canvas-size-changed', severity: 'error', objectId: null, message: 'Canvas size was restored to the reference dimensions.' })
    candidate.canvas.width = reference.canvas.width
    candidate.canvas.height = reference.canvas.height
    candidate.canvas.aspectRatio = reference.canvas.aspectRatio
  }

  reference.objects.forEach(referenceObject => {
    const index = candidate.objects.findIndex(object => object.id === referenceObject.id)
    if (index === -1) {
      violations.push({ code: 'protected-object-missing', severity: 'error', objectId: referenceObject.id, message: `${referenceObject.name} was restored because it disappeared from the candidate design.` })
      candidate.objects.push(cloneDocument({ ...reference, objects: [referenceObject] }).objects[0])
      return
    }
    const object = candidate.objects[index]
    if (referenceObject.protection.locked) {
      if (JSON.stringify(object) !== JSON.stringify(referenceObject)) {
        violations.push({ code: 'locked-object-changed', severity: 'error', objectId: object.id, message: `${object.name} was restored because it is locked.` })
      }
      candidate.objects[index] = structuredClone(referenceObject)
      return
    }
    if ((referenceObject.constraints.lockPosition || referenceObject.constraints.lockSize) && !sameBounds(referenceObject.transform.bounds, object.transform.bounds)) {
      violations.push({ code: 'bounds-changed', severity: 'error', objectId: object.id, message: `${object.name} was returned to its measured position and size.` })
      object.transform.bounds = structuredClone(referenceObject.transform.bounds)
    }
    if (referenceObject.constraints.lockRotation && object.transform.rotation !== referenceObject.transform.rotation) {
      violations.push({ code: 'rotation-changed', severity: 'error', objectId: object.id, message: `${object.name} rotation was restored.` })
      object.transform.rotation = referenceObject.transform.rotation
    }
    if (referenceObject.constraints.preserveLayerOrder && object.zIndex !== referenceObject.zIndex) {
      violations.push({ code: 'layer-order-changed', severity: 'error', objectId: object.id, message: `${object.name} layer order was restored.` })
      object.zIndex = referenceObject.zIndex
    }
    if (referenceObject.protection.protectedProperties.includes('intrinsicColors') && object.content.assetRef === referenceObject.content.assetRef) {
      object.style.fill = referenceObject.style.fill
      object.style.stroke = referenceObject.style.stroke
    }
  })

  return { document: parseDesignDocument(candidate), violations }
}
