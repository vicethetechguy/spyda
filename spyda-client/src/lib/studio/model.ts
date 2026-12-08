/**
 * Spyda Studio: ebooks and presentations. A document is a list of pages of
 * one size; each page has a background, a transition (how it arrives) and
 * elements (text, pictures, video, audio, shapes) placed in percentages of
 * the page, each with an entrance effect. Media files live in IndexedDB
 * (asset store); the document itself is small JSON in localStorage.
 */

export type StudioKind = 'ebook' | 'presentation'
export type ElementType = 'text' | 'image' | 'video' | 'audio' | 'shape'
export type ShapeKind = 'rect' | 'ellipse' | 'line'

export const EFFECTS = [
  { id: 'none', name: 'None' },
  { id: 'fade', name: 'Fade' },
  { id: 'rise', name: 'Rise' },
  { id: 'drop', name: 'Drop in' },
  { id: 'slide-left', name: 'Slide from right' },
  { id: 'slide-right', name: 'Slide from left' },
  { id: 'zoom-in', name: 'Zoom in' },
  { id: 'zoom-out', name: 'Zoom out' },
  { id: 'pop', name: 'Pop' },
  { id: 'blur-in', name: 'Blur in' },
  { id: 'rotate-in', name: 'Spin in' },
  { id: 'flip-in', name: 'Flip in' },
  { id: 'wipe-in', name: 'Wipe' },
  { id: 'bounce', name: 'Bounce' },
  { id: 'typewriter', name: 'Typewriter' },
] as const
export type EffectId = (typeof EFFECTS)[number]['id']

export const TRANSITIONS = [
  { id: 'none', name: 'None' },
  { id: 'fade', name: 'Fade' },
  { id: 'slide', name: 'Slide' },
  { id: 'push', name: 'Push' },
  { id: 'cover', name: 'Cover up' },
  { id: 'zoom', name: 'Zoom' },
  { id: 'flip', name: 'Flip' },
  { id: 'cube', name: 'Cube' },
  { id: 'page-turn', name: 'Page turn' },
  { id: 'blur', name: 'Blur dissolve' },
  { id: 'wipe', name: 'Wipe' },
  { id: 'iris', name: 'Iris' },
] as const
export type TransitionId = (typeof TRANSITIONS)[number]['id']

export type ElementStyle = {
  font: string
  /** Font size in pixels of the page's own width. */
  size: number
  weight: number
  italic: boolean
  underline: boolean
  color: string
  align: 'left' | 'center' | 'right' | 'justify'
  valign: 'top' | 'middle' | 'bottom'
  lineHeight: number
  letterSpacing: number
  /** Box fill (text background, shape fill); '' for none. */
  fill: string
  borderColor: string
  borderWidth: number
  radius: number
  padding: number
  shadow: boolean
  fit: 'cover' | 'contain'
}

export type StudioElement = {
  id: string
  type: ElementType
  name: string
  /** Position and size in percent of the page. */
  x: number
  y: number
  w: number
  h: number
  rotation: number
  opacity: number
  text: string
  shape: ShapeKind
  /** `asset:<id>` for pictures, video and audio. */
  src: string | null
  /** A still for video (asset ref), for PDF, PNG and readers that cannot play video. */
  poster: string | null
  media: { autoplay: boolean; loop: boolean; muted: boolean; controls: boolean }
  style: ElementStyle
  animation: { type: EffectId; duration: number; delay: number }
}

export type PageBackground = { color: string; gradient: { from: string; to: string; angle: number } | null; image: string | null; dim: number }

export type StudioPage = {
  id: string
  background: PageBackground
  elements: StudioElement[]
  transition: { type: TransitionId; duration: number }
  notes: string
}

export type StudioSize = { id: string; name: string; width: number; height: number }

export type StudioDoc = {
  id: string
  kind: StudioKind
  title: string
  size: StudioSize
  pages: StudioPage[]
  createdAt: string
  updatedAt: string
}

export const SIZES: Record<StudioKind, StudioSize[]> = {
  presentation: [
    { id: 'wide', name: 'Widescreen 16:9', width: 1920, height: 1080 },
    { id: 'standard', name: 'Standard 4:3', width: 1440, height: 1080 },
    { id: 'vertical', name: 'Vertical 9:16', width: 1080, height: 1920 },
    { id: 'square', name: 'Square 1:1', width: 1080, height: 1080 },
  ],
  ebook: [
    { id: 'trade', name: 'Ebook 6 × 9 in', width: 1200, height: 1800 },
    { id: 'a5', name: 'A5', width: 1240, height: 1754 },
    { id: 'square-book', name: 'Square book', width: 1500, height: 1500 },
    { id: 'landscape-book', name: 'Landscape book', width: 1800, height: 1200 },
  ],
}

export const FONTS = ['Space Grotesk', 'Montserrat', 'Inter', 'Poppins', 'DM Sans', 'Outfit', 'Playfair Display', 'Bebas Neue']

export const newStudioId = (prefix: string) => `${prefix}-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10)}`

const BASE_STYLE: ElementStyle = {
  font: 'Space Grotesk', size: 56, weight: 600, italic: false, underline: false, color: '#111111', align: 'left', valign: 'top',
  lineHeight: 1.3, letterSpacing: 0, fill: '', borderColor: '#111111', borderWidth: 0, radius: 0, padding: 0, shadow: false, fit: 'cover',
}

export function makeElement(type: ElementType, patch: Partial<StudioElement> = {}): StudioElement {
  const defaults: Record<ElementType, Partial<StudioElement>> = {
    text: { name: 'Text', x: 10, y: 10, w: 80, h: 14, text: 'Click to write' },
    image: { name: 'Picture', x: 20, y: 25, w: 60, h: 40 },
    video: { name: 'Video', x: 15, y: 25, w: 70, h: 45 },
    audio: { name: 'Audio', x: 25, y: 70, w: 50, h: 9 },
    shape: { name: 'Shape', x: 30, y: 30, w: 40, h: 30, style: { ...BASE_STYLE, fill: '#9DFAB0' } },
  }
  return {
    id: newStudioId('el'),
    type,
    name: 'Element',
    x: 10, y: 10, w: 40, h: 20,
    rotation: 0,
    opacity: 1,
    text: '',
    shape: 'rect',
    src: null,
    poster: null,
    media: { autoplay: type === 'audio' ? false : true, loop: false, muted: type === 'video', controls: true },
    style: { ...BASE_STYLE },
    animation: { type: 'none', duration: 0.7, delay: 0 },
    ...defaults[type],
    ...patch,
  }
}

export function makePage(kind: StudioKind, patch: Partial<StudioPage> = {}): StudioPage {
  return {
    id: newStudioId('page'),
    background: { color: '#FFFFFF', gradient: null, image: null, dim: 0 },
    elements: [],
    transition: { type: kind === 'presentation' ? 'fade' : 'page-turn', duration: 0.7 },
    notes: '',
    ...patch,
  }
}

/** A starting document: a title page and a content page, styled for the kind. */
export function makeDoc(kind: StudioKind, size: StudioSize = SIZES[kind][0]): StudioDoc {
  const now = new Date().toISOString()
  const dark = kind === 'presentation'
  const title = makePage(kind, {
    background: { color: dark ? '#0B1210' : '#F7F3EA', gradient: dark ? { from: '#0B1210', to: '#173A2C', angle: 135 } : null, image: null, dim: 0 },
    elements: [
      makeElement('text', { name: 'Title', text: kind === 'ebook' ? 'Your book title' : 'Your presentation', x: 8, y: kind === 'ebook' ? 32 : 30, w: 84, h: kind === 'ebook' ? 16 : 20, style: { ...BASE_STYLE, size: kind === 'ebook' ? 120 : 130, weight: 800, color: dark ? '#FFFFFF' : '#111111', align: 'center', valign: 'middle', font: kind === 'ebook' ? 'Playfair Display' : 'Space Grotesk', lineHeight: 1.1 }, animation: { type: 'rise', duration: 0.8, delay: 0.1 } }),
      makeElement('text', { name: 'Subtitle', text: kind === 'ebook' ? 'by Your Name' : 'A short line about what is inside', x: 15, y: kind === 'ebook' ? 52 : 54, w: 70, h: 8, style: { ...BASE_STYLE, size: 52, weight: 400, color: dark ? '#9DFAB0' : '#555555', align: 'center', valign: 'middle' }, animation: { type: 'fade', duration: 0.8, delay: 0.5 } }),
    ],
  })
  const content = makePage(kind, {
    background: { color: dark ? '#0F1513' : '#FFFFFF', gradient: null, image: null, dim: 0 },
    elements: [
      makeElement('text', { name: 'Heading', text: kind === 'ebook' ? 'Chapter 1' : 'Your first point', x: 8, y: 8, w: 84, h: 10, style: { ...BASE_STYLE, size: 84, weight: 700, color: dark ? '#FFFFFF' : '#111111', font: kind === 'ebook' ? 'Playfair Display' : 'Space Grotesk' }, animation: { type: 'slide-right', duration: 0.6, delay: 0 } }),
      makeElement('text', { name: 'Body', text: kind === 'ebook' ? 'Start writing your story here. Add pictures, a video or audio from the toolbar, and give each page its own transition.' : 'Add text, pictures, video and audio from the toolbar.\nGive every element an entrance effect, and every slide a transition.', x: 8, y: 22, w: 84, h: 40, style: { ...BASE_STYLE, size: 44, weight: 400, color: dark ? '#D8E3DE' : '#333333', lineHeight: 1.5 }, animation: { type: 'fade', duration: 0.7, delay: 0.3 } }),
    ],
  })
  return { id: newStudioId('doc'), kind, title: kind === 'ebook' ? 'Untitled ebook' : 'Untitled presentation', size, pages: [title, content], createdAt: now, updatedAt: now }
}

/* ── storage ───────────────────────────────────────────────────────── */

const KEY = 'spyda.studio.v1'

export function readDocs(): StudioDoc[] {
  try {
    const raw = window.localStorage.getItem(KEY)
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list.filter(doc => doc && typeof doc.id === 'string' && Array.isArray(doc.pages)) : []
  } catch {
    return []
  }
}

export function readDoc(id: string) {
  return readDocs().find(doc => doc.id === id) ?? null
}

export function saveDoc(doc: StudioDoc) {
  const next = { ...doc, updatedAt: new Date().toISOString() }
  const others = readDocs().filter(item => item.id !== doc.id)
  window.localStorage.setItem(KEY, JSON.stringify([next, ...others]))
  return next
}

export function deleteDoc(id: string) {
  window.localStorage.setItem(KEY, JSON.stringify(readDocs().filter(doc => doc.id !== id)))
}

/** Every media reference a document uses (for exports and cleanup). */
export function mediaRefs(doc: StudioDoc) {
  const refs = new Set<string>()
  for (const page of doc.pages) {
    if (page.background.image) refs.add(page.background.image)
    for (const element of page.elements) {
      if (element.src) refs.add(element.src)
      if (element.poster) refs.add(element.poster)
    }
  }
  return [...refs]
}
