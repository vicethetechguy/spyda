import { createStore, del, set, values } from 'idb-keyval'

/**
 * Fonts the user uploads (TTF, OTF, WOFF, WOFF2). Kept in this browser's
 * storage and registered with the page on start, so any design can use them
 * and they draw on the canvas, in exports and in videos like built-in fonts.
 */
export type CustomFont = { id: string; family: string; fileName: string; data: ArrayBuffer; addedAt: number }

const store = createStore('spyda-fonts', 'fonts')
const registered = new Set<string>()
const listeners = new Set<() => void>()
let ready: Promise<void> | null = null
let cache: CustomFont[] = []

export const FONT_ACCEPT = '.ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2'
const MAX_BYTES = 15 * 1024 * 1024

/** "Gilroy-ExtraBold.otf" → "Gilroy ExtraBold"; the name shown in the font menu. */
export function familyFromFileName(fileName: string) {
  // "Font.ttf.woff2" loses both extensions.
  let base = fileName
  while (/\.(ttf|otf|woff2?|eot)$/i.test(base)) base = base.replace(/\.(ttf|otf|woff2?|eot)$/i, '')
  const spaced = base
    .replace(/[_\-.]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
  return spaced.slice(0, 60) || 'My font'
}

/** Whether a family came from an upload (so it is never fetched from Google Fonts). */
export function isCustomFamily(family: string) {
  return registered.has(family.trim())
}

async function register(font: CustomFont) {
  if (typeof document === 'undefined' || !('fonts' in document) || registered.has(font.family)) return
  try {
    const face = new FontFace(font.family, font.data.slice(0))
    await face.load()
    document.fonts.add(face)
    registered.add(font.family)
  } catch {
    // A broken file is skipped; the font menu simply won't offer it.
  }
}

/** Registers every saved font once. Awaited before a design's fonts load. */
export function customFontsReady() {
  if (!ready) {
    ready = values<CustomFont>(store)
      .then(async fonts => {
        cache = fonts.sort((a, b) => a.addedAt - b.addedAt)
        await Promise.all(cache.map(register))
        listeners.forEach(listener => listener())
      })
      .catch(() => undefined)
  }
  return ready
}

export function listCustomFonts() {
  return cache.filter(font => registered.has(font.family))
}

export function onCustomFontsChange(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Saves and registers an uploaded font. Returns its family name. */
export async function addCustomFont(file: File): Promise<string> {
  if (!/\.(ttf|otf|woff2?)$/i.test(file.name)) throw new Error('Choose a font file: TTF, OTF, WOFF or WOFF2.')
  if (file.size > MAX_BYTES) throw new Error('That font file is over 15 MB.')
  await customFontsReady()
  let family = familyFromFileName(file.name)
  // A second file with the same name (another weight) gets its own entry.
  if (cache.some(font => font.family === family)) {
    let n = 2
    while (cache.some(font => font.family === `${family} ${n}`)) n++
    family = `${family} ${n}`
  }
  const font: CustomFont = { id: `font-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, family, fileName: file.name, data: await file.arrayBuffer(), addedAt: Date.now() }
  await register(font)
  if (!registered.has(family)) throw new Error('That file could not be read as a font.')
  await set(font.id, font, store)
  cache = [...cache, font]
  listeners.forEach(listener => listener())
  return family
}

export async function removeCustomFont(id: string) {
  await del(id, store)
  cache = cache.filter(font => font.id !== id)
  listeners.forEach(listener => listener())
}
