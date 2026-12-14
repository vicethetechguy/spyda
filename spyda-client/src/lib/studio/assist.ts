/**
 * Spyda AI in ebooks and slides. The document goes out as compact JSON (no
 * media data), operations come back, and every one is checked here before it
 * touches the document: unknown pages or elements, bad values and media
 * elements the model cannot see are skipped, numbers are clamped. The result
 * is one new document, so a request is one undo step.
 */

import { EFFECTS, FONTS, TRANSITIONS, makeElement, makePage, type ElementStyle, type StudioDoc, type StudioElement, type StudioPage } from './model'

const EFFECT_IDS = new Set<string>(EFFECTS.map(effect => effect.id))
const TRANSITION_IDS = new Set<string>(TRANSITIONS.map(transition => transition.id))
const FONT_SET = new Set(FONTS)
const HEX = /^#[0-9a-f]{6}$/i

const round = (value: number) => Math.round(value * 10) / 10

function describeElement(element: StudioElement) {
  const base = { id: element.id, type: element.type, name: element.name, x: round(element.x), y: round(element.y), w: round(element.w), h: round(element.h) }
  const motion = element.animation.type !== 'none' ? { effect: element.animation.type, effectDelay: element.animation.delay } : {}
  const extras = { ...(element.rotation ? { rotation: element.rotation } : {}), ...(element.opacity !== 1 ? { opacity: element.opacity } : {}) }
  if (element.type === 'text') {
    const style = element.style
    return {
      ...base, ...extras, text: element.text, font: style.font, size: style.size, weight: style.weight, color: style.color, align: style.align, valign: style.valign,
      lineHeight: style.lineHeight, ...(style.italic ? { italic: true } : {}), ...(style.fill ? { fill: style.fill } : {}), ...(style.radius ? { radius: style.radius } : {}), ...motion,
    }
  }
  if (element.type === 'shape') {
    return { ...base, ...extras, shape: element.shape, fill: element.style.fill, ...(element.style.radius ? { radius: element.style.radius } : {}), ...(element.style.borderWidth ? { borderColor: element.style.borderColor, borderWidth: element.style.borderWidth } : {}), ...motion }
  }
  // Pictures, video and audio: the model may move or animate them, never change their media.
  return { ...base, ...extras, ...motion }
}

/** The document as Spyda AI reads it. */
export function describeStudio(doc: StudioDoc, currentPage: number) {
  return {
    kind: doc.kind,
    title: doc.title,
    pageSize: { width: doc.size.width, height: doc.size.height },
    currentPage: doc.pages[currentPage]?.id ?? doc.pages[0]?.id,
    pages: doc.pages.map((page, index) => ({
      id: page.id,
      number: index + 1,
      background: { color: page.background.color, gradient: page.background.gradient, ...(page.background.image ? { picture: true } : {}) },
      transition: page.transition.type,
      ...(page.notes ? { notes: page.notes } : {}),
      elements: page.elements.map(describeElement),
    })),
  }
}

type Operation = Record<string, unknown>
const isObject = (value: unknown): value is Operation => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const num = (value: unknown, min: number, max: number) => {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : undefined
}
const colour = (value: unknown) => (typeof value === 'string' && HEX.test(value.trim()) ? value.trim().toUpperCase() : undefined)

/** Applies the properties the model may set; returns the element unchanged when nothing valid was given. */
function applySet(element: StudioElement, set: unknown): StudioElement {
  if (!isObject(set)) return element
  const next: StudioElement = { ...element, style: { ...element.style }, animation: { ...element.animation } }
  const style: Partial<ElementStyle> = {}
  const media = element.type === 'image' || element.type === 'video' || element.type === 'audio'

  const x = num(set.x, -50, 150); if (x !== undefined) next.x = x
  const y = num(set.y, -50, 150); if (y !== undefined) next.y = y
  const w = num(set.w ?? set.width, 1, 200); if (w !== undefined) next.w = w
  const h = num(set.h ?? set.height, 0.5, 200); if (h !== undefined) next.h = h
  const rotation = num(set.rotation, -360, 360); if (rotation !== undefined) next.rotation = rotation
  const opacity = num(set.opacity, 0, 1); if (opacity !== undefined) next.opacity = opacity
  if (typeof set.name === 'string' && set.name.trim()) next.name = set.name.trim().slice(0, 60)
  if (typeof set.effect === 'string' && EFFECT_IDS.has(set.effect)) next.animation.type = set.effect as StudioElement['animation']['type']
  const delay = num(set.effectDelay, 0, 20); if (delay !== undefined) next.animation.delay = delay

  if (!media) {
    if (element.type === 'text' && typeof set.text === 'string') next.text = set.text.slice(0, 20000)
    if (element.type === 'shape' && (set.shape === 'rect' || set.shape === 'ellipse' || set.shape === 'line')) next.shape = set.shape
    if (typeof set.font === 'string' && FONT_SET.has(set.font)) style.font = set.font
    const size = num(set.size ?? set.fontSize, 8, 400); if (size !== undefined) style.size = Math.round(size)
    const weight = num(set.weight ?? set.fontWeight, 100, 900); if (weight !== undefined) style.weight = Math.round(weight / 100) * 100
    if (typeof set.italic === 'boolean') style.italic = set.italic
    if (typeof set.underline === 'boolean') style.underline = set.underline
    const color = colour(set.color); if (color) style.color = color
    if (set.align === 'left' || set.align === 'center' || set.align === 'right' || set.align === 'justify') style.align = set.align
    if (set.valign === 'top' || set.valign === 'middle' || set.valign === 'bottom') style.valign = set.valign
    const lineHeight = num(set.lineHeight, 0.8, 3); if (lineHeight !== undefined) style.lineHeight = lineHeight
    const letterSpacing = num(set.letterSpacing, -5, 40); if (letterSpacing !== undefined) style.letterSpacing = letterSpacing
    if (set.fill === '' || set.fill === null) style.fill = ''
    else { const fill = colour(set.fill); if (fill) style.fill = fill }
    const borderColor = colour(set.borderColor); if (borderColor) style.borderColor = borderColor
    const borderWidth = num(set.borderWidth, 0, 40); if (borderWidth !== undefined) style.borderWidth = borderWidth
    const radius = num(set.radius, 0, 500); if (radius !== undefined) style.radius = radius
    const padding = num(set.padding, 0, 200); if (padding !== undefined) style.padding = padding
    if (typeof set.shadow === 'boolean') style.shadow = set.shadow
  }
  next.style = { ...next.style, ...style }
  return JSON.stringify(next) === JSON.stringify(element) ? element : next
}

function applyPageSettings(page: StudioPage, op: Operation): StudioPage {
  let next = page
  if (isObject(op.background)) {
    const color = colour(op.background.color)
    const gradient = op.background.gradient
    const parsedGradient = gradient === null
      ? null
      : isObject(gradient) && colour(gradient.from) && colour(gradient.to)
        ? { from: colour(gradient.from)!, to: colour(gradient.to)!, angle: num(gradient.angle, 0, 360) ?? 135 }
        : undefined
    if (color || parsedGradient !== undefined) {
      next = { ...next, background: { ...next.background, ...(color ? { color } : {}), ...(parsedGradient !== undefined ? { gradient: parsedGradient } : {}) } }
    }
  }
  if (typeof op.transition === 'string' && TRANSITION_IDS.has(op.transition)) next = { ...next, transition: { ...next.transition, type: op.transition as StudioPage['transition']['type'] } }
  if (typeof op.notes === 'string') next = { ...next, notes: op.notes.slice(0, 10000) }
  return next
}

/**
 * A new text, shape or picture element. Pictures come from the person's
 * uploads: `pictures[N - 1]` is the stored source of "picture": N.
 */
function createElement(spec: Operation, pictures: string[] = []): StudioElement | null {
  if (spec.kind === 'image') {
    const number = typeof spec.picture === 'number' ? spec.picture : Number(spec.picture)
    const src = Number.isInteger(number) ? pictures[number - 1] : undefined
    if (!src) return null
    const name = typeof spec.name === 'string' && spec.name.trim() ? spec.name.trim().slice(0, 60) : 'Picture'
    return applySet(makeElement('image', { name, src }), spec.set)
  }
  const kind = spec.kind === 'shape' ? 'shape' : spec.kind === 'text' ? 'text' : null
  if (!kind) return null
  const name = typeof spec.name === 'string' && spec.name.trim() ? spec.name.trim().slice(0, 60) : kind === 'text' ? 'Text' : 'Shape'
  const fresh = makeElement(kind, { name, ...(kind === 'text' ? { text: '' } : {}) })
  return applySet(fresh, spec.set)
}

/** The picture numbers Spyda AI's operations place, so only those get stored. */
export function picturesUsed(operations: unknown[]) {
  const used = new Set<number>()
  const visit = (spec: unknown) => {
    if (!isObject(spec) || spec.kind !== 'image') return
    const number = Number(spec.picture)
    if (Number.isInteger(number) && number > 0) used.add(number)
  }
  for (const op of operations) {
    visit(op)
    if (isObject(op) && Array.isArray(op.elements)) op.elements.forEach(visit)
  }
  return [...used].sort((a, b) => a - b)
}

/** Validates and applies Spyda AI's operations; the input document is never changed. */
export function applyStudioOperations(doc: StudioDoc, operations: unknown[], pictures: string[] = []) {
  let pages = doc.pages.slice()
  const refs = new Map<string, string>()
  let applied = 0
  let skipped = 0
  const resolve = (value: unknown) => (typeof value === 'string' ? refs.get(value) ?? value : '')
  const indexOf = (value: unknown) => pages.findIndex(page => page.id === resolve(value))

  for (const raw of operations) {
    if (!isObject(raw)) { skipped++; continue }
    const op = raw
    switch (op.op) {
      case 'update': {
        const index = indexOf(op.page)
        const page = pages[index]
        const element = page?.elements.find(item => item.id === op.id)
        if (!page || !element) { skipped++; break }
        const updated = applySet(element, op.set)
        if (updated === element) { skipped++; break }
        pages[index] = { ...page, elements: page.elements.map(item => (item.id === element.id ? updated : item)) }
        applied++
        break
      }
      case 'create': {
        const index = indexOf(op.page)
        const element = createElement(op, pictures)
        if (index === -1 || !element) { skipped++; break }
        pages[index] = { ...pages[index], elements: [...pages[index].elements, element] }
        applied++
        break
      }
      case 'delete': {
        const index = indexOf(op.page)
        const page = pages[index]
        if (!page || !page.elements.some(item => item.id === op.id)) { skipped++; break }
        pages[index] = { ...page, elements: page.elements.filter(item => item.id !== op.id) }
        applied++
        break
      }
      case 'page': {
        const index = indexOf(op.page)
        if (index === -1) { skipped++; break }
        const updated = applyPageSettings(pages[index], op)
        if (updated === pages[index]) { skipped++; break }
        pages[index] = updated
        applied++
        break
      }
      case 'addPage': {
        if (pages.length >= 300) { skipped++; break }
        const elements = Array.isArray(op.elements) ? op.elements.filter(isObject).map(spec => createElement(spec, pictures)).filter((item): item is StudioElement => Boolean(item)) : []
        const page = applyPageSettings(makePage(doc.kind, { elements }), op)
        const after = op.after === undefined || op.after === null ? -2 : indexOf(op.after)
        const at = after === -2 || after === -1 ? pages.length : after + 1
        pages = [...pages.slice(0, at), page, ...pages.slice(at)]
        if (typeof op.ref === 'string') refs.set(op.ref, page.id)
        applied++
        break
      }
      case 'deletePage': {
        const index = indexOf(op.page)
        if (index === -1 || pages.length <= 1) { skipped++; break }
        pages = pages.filter((_, i) => i !== index)
        applied++
        break
      }
      default:
        skipped++
    }
  }

  return { doc: applied ? { ...doc, pages } : doc, applied, skipped, addedPageIds: [...refs.values()] }
}
