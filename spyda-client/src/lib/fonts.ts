/**
 * Font availability for canvas rendering.
 *
 * Konva draws into a canvas, so a font that has not finished loading does not
 * show a flash of unstyled text - it silently falls back and the layer renders
 * in the wrong face with wrong metrics. `document.fonts.load` is awaited here and
 * `check` is consulted afterwards, so a missing family is reported instead of
 * quietly swapped.
 *
 * Only Montserrat and Space Grotesk are declared in `index.html`. Anything else
 * in a document came from the analyser guessing, and will be substituted.
 */

import { customFontsReady, isCustomFamily } from './custom-fonts'

export const FALLBACK_FAMILY = 'Montserrat'

/** Families the app actually ships, per the Google Fonts link in `index.html`. */
export const BUNDLED_FAMILIES: ReadonlyArray<{ family: string; weights: string[] }> = [
  { family: 'Montserrat', weights: ['400', '500', '600', '700'] },
  { family: 'Space Grotesk', weights: ['500', '600', '700'] },
  { family: 'Inter', weights: ['400', '500', '600', '700', '800'] },
  { family: 'Poppins', weights: ['400', '500', '600', '700', '800'] },
  { family: 'DM Sans', weights: ['400', '500', '700'] },
  { family: 'Outfit', weights: ['400', '500', '600', '700', '800'] },
  { family: 'Playfair Display', weights: ['400', '600', '700', '800'] },
  { family: 'Bebas Neue', weights: ['400'] },
]

/** index.html already loads these two; the rest come from Google Fonts on first use. */
const PAGE_FAMILIES = new Set(['Montserrat', 'Space Grotesk'])
const requestedStylesheets = new Map<string, Promise<boolean>>()

/**
 * Fonts a design may name that Google Fonts doesn't have (they are sold, or
 * belong to an operating system), with the free family closest in look. A
 * flyer set in Gotham then edits in Montserrat, not in the browser's default.
 */
const LOOK_ALIKES: Record<string, string> = {
  'gotham': 'Montserrat', 'proxima nova': 'Montserrat', 'gilroy': 'Plus Jakarta Sans', 'avenir': 'Nunito Sans', 'avenir next': 'Nunito Sans',
  'helvetica': 'Inter', 'helvetica neue': 'Inter', 'arial': 'Arimo', 'sf pro': 'Inter', 'sf pro display': 'Inter', 'san francisco': 'Inter',
  'segoe ui': 'Open Sans', 'futura': 'Jost', 'futura pt': 'Jost', 'circular': 'DM Sans', 'circular std': 'DM Sans', 'graphik': 'Inter',
  'akzidenz grotesk': 'Inter', 'univers': 'Roboto', 'din': 'Barlow', 'din pro': 'Barlow', 'eurostile': 'Michroma', 'brandon grotesque': 'Josefin Sans',
  'franklin gothic': 'Libre Franklin', 'impact': 'Anton', 'bebas': 'Bebas Neue', 'trajan': 'Cinzel', 'garamond': 'EB Garamond',
  'adobe garamond': 'EB Garamond', 'times': 'Tinos', 'times new roman': 'Tinos', 'georgia': 'Gelasio', 'baskerville': 'Libre Baskerville',
  'didot': 'Playfair Display', 'bodoni': 'Libre Bodoni', 'caslon': 'Libre Caslon Text', 'cooper black': 'Cooper Hewitt', 'brush script': 'Pacifico',
  'brush script mt': 'Pacifico', 'lobster': 'Lobster', 'comic sans': 'Comic Neue', 'comic sans ms': 'Comic Neue', 'courier': 'Courier Prime',
  'courier new': 'Courier Prime', 'century gothic': 'Questrial', 'myriad': 'PT Sans', 'myriad pro': 'PT Sans', 'calibri': 'Carlito', 'cambria': 'Caladea',
}

/** The free family to stand in for a font Google Fonts doesn't have, if one is known. */
export function lookAlikeFor(family: string) {
  return LOOK_ALIKES[family.trim().toLowerCase().replace(/\s+(regular|bold|black|medium|light)$/i, '')] ?? null
}

/** A family name safe to put in a Google Fonts address. */
function googleName(family: string) {
  return /^[A-Za-z0-9 ]{2,60}$/.test(family) ? family.trim().replace(/ +/g, '+') : null
}

/** Adds one Google Fonts stylesheet; resolves false if Google doesn't know the family. */
function addStylesheet(href: string) {
  return new Promise<boolean>(resolve => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = href
    link.onload = () => resolve(true)
    link.onerror = () => { link.remove(); resolve(false) }
    document.head.appendChild(link)
    window.setTimeout(() => resolve(false), 5000)
  })
}

/**
 * Asks Google Fonts for every family a design uses, not only the ones Spyda
 * ships, so a flyer keeps its own typeface while it is edited. A family Google
 * doesn't have is simply not added; it is reported missing later.
 */
function ensureStylesheet(families: string[]) {
  if (typeof document === 'undefined') return Promise.resolve()
  // Uploaded fonts are already registered with the page; never ask Google for them.
  const waits = families.filter(family => !PAGE_FAMILIES.has(family) && !isCustomFamily(family)).map(family => {
    const known = requestedStylesheets.get(family)
    if (known) return known
    const name = googleName(family)
    if (!name) return Promise.resolve(false)
    const bundled = BUNDLED_FAMILIES.find(item => item.family === family)
    const base = 'https://fonts.googleapis.com/css2?family='
    const wait = bundled
      ? addStylesheet(`${base}${name}:wght@${bundled.weights.join(';')}&display=swap`)
      // Weights a family lacks make Google refuse the whole request, so ask
      // broadly first and fall back to the family's regular face.
      : addStylesheet(`${base}${name}:ital,wght@0,400;0,700;1,400&display=swap`)
        .then(ok => ok || addStylesheet(`${base}${name}&display=swap`))
    requestedStylesheets.set(family, wait)
    return wait
  })
  return Promise.all(waits).then(() => undefined)
}

/**
 * Whether the browser can really draw `family`. `document.fonts.check` says
 * yes to any name it has never heard of, so instead a loaded face counts, or
 * (for fonts installed on the computer) text that measures differently from
 * the generic fallbacks.
 */
export function isFamilyAvailable(family: string) {
  if (typeof document === 'undefined') return false
  const name = family.trim()
  for (const face of document.fonts) {
    if (face.status === 'loaded' && face.family.replace(/^["']|["']$/g, '') === name) return true
  }
  const context = measureCanvas()
  if (!context) return true
  const sample = 'mmmmmmmmmmlli WQ@#'
  return ['monospace', 'serif', 'sans-serif'].some(generic => {
    context.font = `72px ${generic}`
    const plain = context.measureText(sample).width
    context.font = `72px "${name}", ${generic}`
    return context.measureText(sample).width !== plain
  })
}

let probe: CanvasRenderingContext2D | null | undefined
function measureCanvas() {
  if (probe === undefined) probe = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  return probe
}

export type FontRequest = { family: string; weight?: string | null }

export type FontReport = {
  loaded: string[]
  /** Families that will render as the fallback because no face is available. */
  missing: string[]
}

export function hasFontFaceSet() {
  return typeof document !== 'undefined' && Boolean(document.fonts) && typeof document.fonts.load === 'function'
}

/**
 * Waits for every requested face before the first frame is drawn.
 *
 * `document.fonts.load` resolves with the matched faces, so an empty result plus
 * a failed `check` is the signal that the family does not exist at all - that is
 * the case that used to fail silently.
 */
export async function preloadFonts(requests: FontRequest[]): Promise<FontReport> {
  if (!hasFontFaceSet()) return { loaded: [], missing: [] }
  // The user's own fonts register first, so a design set in one finds it.
  await customFontsReady()

  const unique = new Map<string, { family: string; weight: string }>()
  const add = (family: string, weight: string) => {
    const key = `${family}|${weight}`
    if (!unique.has(key)) unique.set(key, { family, weight })
  }
  for (const request of requests) {
    const family = request.family?.trim()
    if (!family) continue
    const weight = (request.weight || '400').toString()
    add(family, weight)
    // Load the look-alike too, in case the family itself can't be had.
    const alike = lookAlikeFor(family)
    if (alike) add(alike, weight)
  }

  await ensureStylesheet([...new Set([...unique.values()].map(item => item.family))])

  const loaded = new Set<string>()
  const missing = new Set<string>()

  await Promise.all([...unique.values()].map(async ({ family, weight }) => {
    const spec = `${weight} 16px "${family}"`
    try {
      await document.fonts.load(spec)
    } catch {
      // A rejected load is the same outcome as a missing face.
    }
    if (isFamilyAvailable(family)) loaded.add(family)
    else missing.add(family)
  }))

  // The fallback has to be ready too, otherwise every substituted layer flickers.
  await document.fonts.load(`400 16px "${FALLBACK_FAMILY}"`).catch(() => undefined)
  loaded.delete(FALLBACK_FAMILY)

  return { loaded: [...loaded], missing: [...missing] }
}

/** The family to actually draw with, given what turned out to be available. */
export function resolveFamily(family: string | null | undefined, missing: ReadonlySet<string>) {
  const candidate = family?.trim()
  if (!candidate) return FALLBACK_FAMILY
  if (!missing.has(candidate)) return candidate
  // The closest free family, when it loaded, before the plain fallback.
  const alike = lookAlikeFor(candidate)
  return alike && !missing.has(alike) ? alike : FALLBACK_FAMILY
}

export function collectFontRequests(objects: Array<{ style: { fontFamily: string | null; fontWeight: string | null } }>) {
  const requests: FontRequest[] = []
  for (const object of objects) {
    if (!object.style.fontFamily) continue
    requests.push({ family: object.style.fontFamily, weight: object.style.fontWeight })
  }
  return requests
}

let previewsLoaded = false
/** Loads every bundled family once, so font menus preview each typeface. */
export function loadFontPreviews() {
  if (previewsLoaded) return
  previewsLoaded = true
  void preloadFonts(BUNDLED_FAMILIES.map(font => ({ family: font.family, weight: '400' })))
}

/** CSS for previewing a family, with a sans-serif stand-in while it loads. */
export const previewFamily = (family: string) => `"${family}", system-ui, sans-serif`
