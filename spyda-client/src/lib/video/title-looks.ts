/**
 * The premium text styles. Each draws a title's letters itself, with its own
 * entrance and movement, from nothing but the title and the time, so the
 * preview, the thumbnail and the exported video always match.
 *
 * `color` is the title's own colour and `accent` its second colour, so every
 * style can be recoloured.
 */

import type { Title } from './timeline'

export const TITLE_LOOKS = [
  { id: 'liquid-gold', name: 'Liquid gold', text: 'GOLDEN', patch: { font: 'Playfair Display', weight: 800, color: '#FFD36B', accent: '#8A4B08', size: 0.16 } },
  { id: 'neon', name: 'Neon sign', text: 'Open late', patch: { font: 'Outfit', weight: 500, color: '#FF3DAE', accent: '#38E8FF', size: 0.15 } },
  { id: 'extrude', name: '3D block', text: 'BIG DEAL', patch: { font: 'Poppins', weight: 800, color: '#FFE14D', accent: '#E8335A', size: 0.15 } },
  { id: 'chrome', name: 'Chrome', text: 'CHROME', patch: { font: 'Montserrat', weight: 700, color: '#DCE9FF', accent: '#5B2BFF', size: 0.15, italic: true } },
  { id: 'glitch', name: 'Cyber glitch', text: 'GLITCH', patch: { font: 'Space Grotesk', weight: 700, color: '#FFFFFF', accent: '#FF1F6B', size: 0.16 } },
  { id: 'holographic', name: 'Holographic', text: 'DREAMS', patch: { font: 'Poppins', weight: 800, color: '#B69CFF', accent: '#7CF5E6', size: 0.16 } },
  { id: 'fire', name: 'On fire', text: 'ON FIRE', patch: { font: 'Bebas Neue', weight: 400, color: '#FFB02E', accent: '#FF2D00', size: 0.21, letterSpacing: 0.03 } },
  { id: 'wave', name: 'Colour wave', text: 'Good vibes', patch: { font: 'Poppins', weight: 800, color: '#FF5FA2', accent: '#4D7CFF', size: 0.14 } },
  { id: 'slice', name: 'Slice', text: 'SLICED', patch: { font: 'Montserrat', weight: 700, color: '#FFFFFF', accent: '#19E3B1', size: 0.17 } },
  { id: 'marker', name: 'Marker', text: 'Read this now', patch: { font: 'Inter', weight: 800, color: '#141414', accent: '#FFE93B', size: 0.11 } },
  { id: 'echo', name: 'Echo', text: 'LOUDER', patch: { font: 'Bebas Neue', weight: 400, color: '#FFFFFF', accent: '#FF4D2E', size: 0.2, letterSpacing: 0.02 } },
  { id: 'decode', name: 'Decode', text: 'ACCESS GRANTED', patch: { font: 'Space Grotesk', weight: 700, color: '#6BFFA8', accent: '#0BD66F', size: 0.1, letterSpacing: 0.04 } },
  { id: 'cinema', name: 'Movie trailer', text: 'THE RETURN', patch: { font: 'Montserrat', weight: 600, color: '#F4F7FF', accent: '#4FA8FF', size: 0.1, letterSpacing: 0.18 } },
  { id: 'stardust', name: 'Stardust', text: 'Magic', patch: { font: 'Playfair Display', weight: 700, color: '#FFF3D1', accent: '#C79BFF', size: 0.19, italic: true } },
  { id: 'slam', name: 'Comic slam', text: 'BOOM!', patch: { font: 'Bebas Neue', weight: 400, color: '#FFFFFF', accent: '#FFD400', size: 0.25, letterSpacing: 0.02 } },
] as const satisfies ReadonlyArray<{ id: string; name: string; text: string; patch: Partial<Title> }>

export type TitleLookId = (typeof TITLE_LOOKS)[number]['id']
export const titleLook = (id: string | undefined) => (id ? TITLE_LOOKS.find(look => look.id === id) : undefined)

/** One letter (or a word or line, in scripts whose letters join) and where it sits. */
export type Glyph = { text: string; x: number; y: number; width: number; index: number; line: number }
export type LookFrame = {
  glyphs: Glyph[]
  /** The block of text: its left, middle, width and height. */
  left: number; middle: number; width: number; height: number
  size: number
  /** Seconds since the title started, and until it ends. */
  t: number; rest: number
  color: string; accent: string
}

const RIGHT_TO_LEFT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/
const JOINED = /[\u0900-\u109F\u1780-\u17FF]/
/**
 * Splits a line into letters: accents and emoji stay whole, joined scripts stay
 * in words, and a right-to-left line stays in one piece so its order is kept.
 */
export function splitGlyphs(line: string): string[] {
  if (RIGHT_TO_LEFT.test(line)) return [line]
  if (JOINED.test(line)) return line.split(/(\s+)/).filter(Boolean)
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(line), part => part.segment)
  return Array.from(line)
}

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value))
const out3 = (x: number) => 1 - (1 - clamp(x)) ** 3
const outBack = (x: number) => { const p = clamp(x) - 1; return 1 + 2.7 * p ** 3 + 1.7 * p ** 2 }
const elastic = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : 2 ** (-9 * x) * Math.sin((x * 9 - 0.75) * 2.094) + 1)
const rand = (a: number, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v) }

function rgb(hex: string): [number, number, number] {
  const value = /^#?([0-9a-f]{6})$/i.exec(hex)?.[1] ?? 'ffffff'
  return [0, 2, 4].map(at => parseInt(value.slice(at, at + 2), 16)) as [number, number, number]
}
/** `a` towards `b` (0..1), with an optional opacity. */
export function blend(a: string, b: string, amount: number, alpha = 1) {
  const x = rgb(a), y = rgb(b)
  return `rgba(${x.map((value, index) => Math.round(value + (y[index] - value) * clamp(amount))).join(',')},${alpha})`
}
const WHITE = '#FFFFFF', BLACK = '#000000'

type C = CanvasRenderingContext2D
type Draw = (c: C, f: LookFrame) => void

/** How far letter `i` is into its entrance: they start one after another, all within about a second. */
const enter = (f: LookFrame, i: number, each: number, takes: number) => clamp((f.t - i * Math.min(each, 0.8 / Math.max(1, f.glyphs.length))) / takes)

/** Draws around a letter's own centre. */
function at(c: C, g: Glyph, draw: (x: number) => void, move: { dx?: number; dy?: number; scale?: number; scaleX?: number; rotate?: number; alpha?: number } = {}) {
  c.save()
  c.translate(g.x + g.width / 2 + (move.dx ?? 0), g.y + (move.dy ?? 0))
  if (move.rotate) c.rotate(move.rotate)
  const scale = move.scale ?? 1
  if (scale !== 1 || move.scaleX !== undefined) c.scale(scale * (move.scaleX ?? 1), scale)
  if (move.alpha !== undefined) c.globalAlpha *= clamp(move.alpha)
  draw(-g.width / 2)
  c.restore()
}
const noShadow = (c: C) => { c.shadowColor = 'transparent'; c.shadowBlur = 0; c.shadowOffsetX = 0; c.shadowOffsetY = 0 }
const glow = (c: C, colour: string, blur: number) => { c.shadowColor = colour; c.shadowBlur = blur; c.shadowOffsetX = 0; c.shadowOffsetY = 0 }

/** A four-pointed glint. */
function glint(c: C, x: number, y: number, r: number, alpha: number) {
  if (r <= 0 || alpha <= 0) return
  c.save()
  c.translate(x, y); c.globalAlpha *= clamp(alpha); c.fillStyle = WHITE; glow(c, WHITE, r * 0.9)
  c.beginPath()
  for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, d = i % 2 ? r * 0.13 : r; c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * d, Math.sin(a) * d) }
  c.closePath(); c.fill()
  c.restore()
}

/** A bright band crossing the letters every few seconds. */
function shine(c: C, f: LookFrame, text: (style: CanvasGradient) => void, every: number, strength: number) {
  const pass = ((f.t - 0.7) % every) / 0.9
  if (f.t < 0.7 || pass > 1) return
  const reach = f.width + f.size * 2, x = f.left - f.size + reach * pass
  const band = c.createLinearGradient(x - f.size * 0.45, f.middle - f.size * 0.3, x + f.size * 0.45, f.middle + f.size * 0.3)
  band.addColorStop(0, 'rgba(255,255,255,0)'); band.addColorStop(0.5, `rgba(255,255,255,${strength})`); band.addColorStop(1, 'rgba(255,255,255,0)')
  text(band)
}

const metal = (c: C, g: Glyph, size: number, stops: Array<[number, string]>) => {
  const fill = c.createLinearGradient(0, g.y - size * 0.42, 0, g.y + size * 0.42)
  for (const [stop, colour] of stops) fill.addColorStop(stop, colour)
  return fill
}

const DRAW: Record<TitleLookId, Draw> = {
  'liquid-gold': (c, f) => {
    for (const g of f.glyphs) {
      const p = out3(enter(f, g.index, 0.06, 0.75))
      if (p <= 0) continue
      const flow = 0.06 * Math.sin(f.t * 1.7 + g.index * 0.6)
      const fill = metal(c, { ...g, y: 0 }, f.size, [[0, blend(f.color, WHITE, 0.75)], [clamp(0.3 + flow), f.color], [clamp(0.5 + flow), f.accent], [clamp(0.56 + flow), blend(f.color, WHITE, 0.55)], [clamp(0.8 + flow), f.color], [1, f.accent]])
      at(c, g, x => {
        c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = f.size * 0.12; c.shadowOffsetY = f.size * 0.06
        c.strokeStyle = blend(f.accent, BLACK, 0.45); c.lineWidth = f.size * 0.05; c.lineJoin = 'round'; c.strokeText(g.text, x, 0)
        noShadow(c); c.fillStyle = fill; c.fillText(g.text, x, 0)
        c.strokeStyle = blend(f.color, WHITE, 0.7, 0.75); c.lineWidth = Math.max(0.6, f.size * 0.008); c.strokeText(g.text, x, 0)
      }, { dy: (1 - p) * f.size * 0.7, scaleX: 0.3 + 0.7 * p, alpha: p })
    }
    shine(c, f, band => { c.fillStyle = band; for (const g of f.glyphs) c.fillText(g.text, g.x, g.y) }, 2.4, 0.95)
    for (let i = 0; i < 4; i++) {
      const beat = (f.t * 0.75 + i * 0.31) % 1, g = f.glyphs[Math.floor(rand(i, Math.floor(f.t * 0.75 + i * 0.31)) * f.glyphs.length)]
      if (g && f.t > 0.8) glint(c, g.x + g.width * rand(i, 4), g.y - f.size * 0.26, f.size * 0.26 * Math.sin(beat * Math.PI), Math.sin(beat * Math.PI))
    }
  },
  'neon': (c, f) => {
    for (const g of f.glyphs) {
      const since = f.t - 0.1 - rand(g.index, 7) * 0.55
      // Each tube stutters on, then hums, with a rare dip.
      const on = since < 0 ? 0 : since < 0.45 ? (rand(Math.floor(since * 24), g.index) > 0.45 ? 1 : 0.12) : 0.94 + 0.06 * Math.sin(f.t * 38 + g.index)
      const dip = rand(Math.floor(f.t * 7), g.index + 50) > 0.985 ? 0.45 : 1
      const colour = g.line % 2 ? f.accent : f.color, light = on * dip
      at(c, g, x => {
        c.lineJoin = 'round'; c.lineCap = 'round'
        c.strokeStyle = blend(colour, BLACK, 0.7, 0.9); c.lineWidth = f.size * 0.05; c.strokeText(g.text, x, 0)
        if (light <= 0) return
        c.globalAlpha *= light; c.strokeStyle = colour
        for (const [blur, width] of [[0.75, 0.05], [0.36, 0.05], [0.14, 0.045]]) { glow(c, colour, f.size * blur); c.lineWidth = f.size * width; c.strokeText(g.text, x, 0) }
        noShadow(c); c.strokeStyle = blend(colour, WHITE, 0.82); c.lineWidth = f.size * 0.02; c.strokeText(g.text, x, 0)
      })
    }
    const p = out3((f.t - 0.6) / 0.5), y = f.middle + f.height / 2 + f.size * 0.1
    if (p > 0) {
      c.save(); c.strokeStyle = f.accent; c.lineWidth = f.size * 0.035; c.lineCap = 'round'; glow(c, f.accent, f.size * 0.4)
      c.beginPath(); c.moveTo(f.left + f.width / 2 - (f.width / 2) * p, y); c.lineTo(f.left + f.width / 2 + (f.width / 2) * p, y); c.stroke(); c.stroke()
      c.restore()
    }
  },
  'extrude': (c, f) => {
    const sway = Math.sin(f.t * 1.5), depth = 13
    const poses = f.glyphs.map(g => { const p = enter(f, g.index, 0.06, 0.85); return { g, p, move: { dy: (1 - elastic(p)) * -f.size * 1.1, rotate: (1 - out3(p)) * (g.index % 2 ? 0.7 : -0.7), alpha: p * 6 } } })
    for (let layer = depth; layer >= 0; layer--) for (const { g, p, move } of poses) {
      if (p <= 0) continue
      const back = (layer / depth) * f.size * 0.2
      at(c, g, x => {
        c.lineJoin = 'round'
        if (layer === depth) { c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = f.size * 0.2; c.shadowOffsetY = f.size * 0.12 }
        if (layer) { c.fillStyle = c.strokeStyle = blend(f.accent, BLACK, 0.1 + 0.5 * (layer / depth)); c.lineWidth = f.size * 0.03; c.strokeText(g.text, x, 0); c.fillText(g.text, x, 0) }
        else {
          const face = c.createLinearGradient(0, -f.size * 0.4, 0, f.size * 0.4)
          face.addColorStop(0, blend(f.color, WHITE, 0.55)); face.addColorStop(0.5, f.color); face.addColorStop(1, blend(f.color, f.accent, 0.35))
          c.fillStyle = face; c.fillText(g.text, x, 0)
        }
      }, { ...move, dx: back * 0.65 * (0.35 + sway), dy: move.dy + back * 0.8 })
    }
  },
  'chrome': (c, f) => {
    for (const g of f.glyphs) {
      const p = out3(enter(f, g.index, 0.04, 0.6))
      if (p <= 0) continue
      const sky = 0.5 + 0.05 * Math.sin(f.t * 1.3 + g.x / f.size)
      const fill = metal(c, { ...g, y: 0 }, f.size, [[0, WHITE], [0.2, f.color], [sky - 0.06, blend(f.accent, f.color, 0.45)], [sky, blend(f.accent, BLACK, 0.7)], [sky + 0.05, blend(f.accent, WHITE, 0.25)], [0.8, f.color], [1, WHITE]])
      at(c, g, x => {
        c.lineJoin = 'round'; glow(c, f.accent, f.size * 0.3)
        c.strokeStyle = blend(f.accent, BLACK, 0.55); c.lineWidth = f.size * 0.07; c.strokeText(g.text, x, 0)
        noShadow(c); c.strokeStyle = WHITE; c.lineWidth = f.size * 0.026; c.strokeText(g.text, x, 0)
        c.fillStyle = fill; c.fillText(g.text, x, 0)
      }, { dx: (1 - p) * -f.size * 1.4, alpha: p })
    }
    shine(c, f, band => { c.fillStyle = band; for (const g of f.glyphs) c.fillText(g.text, g.x, g.y) }, 1.9, 1)
    const beat = (f.t * 0.6) % 1, first = f.glyphs[0], last = f.glyphs[f.glyphs.length - 1]
    if (first && last && f.t > 0.6) {
      glint(c, first.x + first.width * 0.3, first.y - f.size * 0.33, f.size * 0.4 * Math.sin(beat * Math.PI), 1)
      const other = (beat + 0.5) % 1; glint(c, last.x + last.width * 0.85, last.y + f.size * 0.26, f.size * 0.3 * Math.sin(other * Math.PI), 1)
    }
  },
  'glitch': (c, f) => {
    const frame = Math.floor(f.t * 15), entering = f.t < 0.55, burst = entering || rand(Math.floor(f.t * 1.5), 5) > 0.35 && (f.t * 1.5) % 1 < 0.34
    const force = entering ? 1.7 * (1 - f.t / 0.55) + 0.5 : burst ? 1 : 0.2 + 0.3 * Math.abs(Math.sin(f.t * 3.1))
    const row = (colour: string, dx: number) => { c.fillStyle = colour; for (const g of f.glyphs) c.fillText(g.text, g.x + dx, g.y) }
    const top = f.middle - f.height / 2 - f.size * 0.2, tall = f.height + f.size * 0.4, bands = burst ? 9 : 1
    for (let i = 0; i < bands; i++) {
      const shift = burst && rand(frame, i) > 0.45 ? (rand(frame + 3, i) - 0.5) * f.size * 0.75 * force : 0
      if (entering && rand(frame + 9, i) > 0.35 + f.t * 1.6) continue
      c.save()
      c.beginPath(); c.rect(f.left - f.size * 2, top + (tall * i) / bands, f.width + f.size * 4, tall / bands + 0.5); c.clip()
      const split = f.size * 0.055 * (0.35 + force)
      c.globalCompositeOperation = 'lighter'; c.save(); c.globalAlpha *= 0.9
      row(f.accent, shift - split); row('#00F0FF', shift + split); c.restore()
      c.globalCompositeOperation = 'source-over'; row(f.color, shift)
      c.restore()
    }
    if (burst) for (let i = 0; i < 5; i++) {
      c.fillStyle = i % 2 ? f.accent : '#00F0FF'
      c.fillRect(f.left + rand(frame, i + 20) * f.width, top + rand(frame, i + 30) * tall, f.size * (0.2 + rand(frame, i + 40) * 0.9), f.size * 0.035)
    }
  },
  'holographic': (c, f) => {
    const p = out3(f.t / 0.8), slide = f.t * 0.28
    const foil = (dy: number) => {
      const fill = c.createLinearGradient(f.left, f.middle - f.size + dy, f.left + Math.max(f.width, f.size), f.middle + f.size + dy)
      const colours = [f.color, f.accent, '#FFF1A8', '#FF9AD5', f.color, '#8FD0FF', f.accent]
      for (let i = 0; i <= 12; i++) {
        const v = ((i / 12) * 1.6 + slide) % 1 * colours.length, n = Math.floor(v)
        fill.addColorStop(i / 12, blend(colours[n % 7], colours[(n + 1) % 7], v - n))
      }
      return fill
    }
    for (const g of f.glyphs) {
      const q = outBack(enter(f, g.index, 0.05, 0.6))
      if (q <= 0) continue
      const bob = Math.sin(f.t * 1.8 + g.index * 0.5) * f.size * 0.025
      c.save(); c.globalAlpha *= clamp(q * 2)
      const cx = g.x + g.width / 2; c.translate(cx, g.y + bob); c.scale(Math.max(0.01, q), Math.max(0.01, q)); c.translate(-cx, -g.y)
      c.lineJoin = 'round'; glow(c, blend(f.color, WHITE, 0.2), f.size * 0.42 * p); c.strokeStyle = 'rgba(255,255,255,0.95)'; c.lineWidth = f.size * 0.055; c.strokeText(g.text, g.x, g.y)
      noShadow(c); c.fillStyle = foil(0); c.fillText(g.text, g.x, g.y)
      c.restore()
    }
    shine(c, f, band => { c.fillStyle = band; for (const g of f.glyphs) c.fillText(g.text, g.x, g.y + Math.sin(f.t * 1.8 + g.index * 0.5) * f.size * 0.025) }, 1.6, 0.9)
  },
  'fire': (c, f) => {
    const lit = out3(f.t / 0.5)
    c.save(); c.globalCompositeOperation = 'lighter'
    // Tongues of flame climb off each letter and shrink as they rise.
    for (const g of f.glyphs) for (let i = 0; i < 12; i++) {
      if (!g.text.trim()) continue
      const life = (f.t * (0.9 + rand(g.index, i) * 0.7) + rand(i, g.index + 3)) % 1, size = f.size * (0.27 + rand(i, 9) * 0.17) * (1 - life * 0.75) * lit
      const x = g.x + g.width * (0.08 + 0.84 * rand(g.index + 5, i)) + Math.sin(f.t * 6 + i * 2 + g.index) * f.size * 0.06 * life, y = g.y + f.size * (0.12 - life * 1.05)
      const flame = c.createRadialGradient(x, y, 0, x, y, Math.max(0.5, size))
      flame.addColorStop(0, blend(f.color, f.accent, life, 0.5 * (1 - life))); flame.addColorStop(0.5, blend(f.accent, f.color, 0.15, 0.3 * (1 - life))); flame.addColorStop(1, blend(f.accent, BLACK, 0.2, 0))
      c.fillStyle = flame; c.beginPath(); c.ellipse(x, y, Math.max(0.5, size * 0.62), Math.max(0.5, size), 0, 0, 7); c.fill()
    }
    c.restore()
    for (const g of f.glyphs) {
      const p = enter(f, g.index, 0.05, 0.45)
      if (p <= 0) continue
      const flick = 0.05 * Math.sin(f.t * 13 + g.index * 2.1)
      const fill = metal(c, g, f.size, [[0, f.accent], [clamp(0.38 + flick), f.color], [clamp(0.72 + flick), blend(f.color, WHITE, 0.7)], [1, WHITE]])
      c.save(); c.globalAlpha *= p; c.lineJoin = 'round'
      glow(c, f.accent, f.size * (0.42 + flick)); c.fillStyle = fill; c.fillText(g.text, g.x, g.y); glow(c, f.color, f.size * 0.12); c.fillText(g.text, g.x, g.y)
      c.restore()
    }
    for (let i = 0; i < 26; i++) {
      const life = (f.t * (0.35 + rand(i, 1) * 0.4) + rand(i, 2)) % 1, x = f.left + rand(i, 3) * f.width + Math.sin(f.t * 2 + i) * f.size * 0.22, y = f.middle + f.size * (0.3 - life * 1.7), r = f.size * 0.018 * (1.3 - life)
      c.save(); c.globalAlpha *= (1 - life) * lit; c.fillStyle = blend(f.color, WHITE, 0.4); glow(c, f.accent, r * 7); c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.restore()
    }
  },
  'wave': (c, f) => {
    for (const g of f.glyphs) {
      const p = enter(f, g.index, 0.05, 0.7)
      if (p <= 0) continue
      const beat = f.t * 4.2 - g.index * 0.55, lift = Math.sin(beat) * f.size * 0.11
      const hue = 0.5 + 0.5 * Math.sin(g.index * 0.5 - f.t * 1.8)
      at(c, g, x => {
        c.shadowColor = blend(f.accent, BLACK, 0.45, 0.65); c.shadowBlur = f.size * 0.08; c.shadowOffsetY = f.size * 0.07
        const fill = c.createLinearGradient(0, -f.size * 0.4, 0, f.size * 0.4)
        fill.addColorStop(0, blend(blend6(f.color, f.accent, hue), WHITE, 0.4)); fill.addColorStop(1, blend6(f.color, f.accent, hue))
        c.fillStyle = fill; c.fillText(g.text, x, 0)
      }, { dy: lift + (1 - outBack(p)) * f.size * 0.9, scale: Math.max(0.01, outBack(p)) * (1 + 0.05 * Math.sin(beat)), rotate: Math.cos(beat) * 0.09, alpha: p * 3 })
    }
  },
  'slice': (c, f) => {
    const p = out3(f.t / 0.7), again = f.t > 1.7 ? Math.sin(clamp(((f.t - 1.7) % 1.9) / 0.5) * Math.PI) : 0
    const lines = new Map<number, Glyph[]>()
    for (const g of f.glyphs) lines.set(g.line, [...(lines.get(g.line) ?? []), g])
    const slope = 0.12
    for (const row of lines.values()) {
      const y = row[0].y, from = f.left - f.size * 3, to = f.left + f.width + f.size * 3, cut = (x: number) => y + (f.left + f.width / 2 - x) * slope * 0.5
      for (const side of [-1, 1]) {
        const shift = side * ((1 - p) * f.width * 0.75 + (0.012 + again * 0.09 + 0.018 * Math.sin(f.t * 2.6)) * f.size * 2)
        c.save(); c.globalAlpha *= clamp(p * 1.6)
        c.beginPath(); c.moveTo(from, cut(from)); c.lineTo(to, cut(to)); c.lineTo(to, y + side * f.size); c.lineTo(from, y + side * f.size); c.closePath(); c.clip()
        c.shadowColor = 'rgba(0,0,0,0.4)'; c.shadowBlur = f.size * 0.12
        c.fillStyle = side < 0 ? f.color : blend(f.color, f.accent, 0.16)
        for (const g of row) c.fillText(g.text, g.x + shift, g.y + side * again * f.size * 0.03)
        c.restore()
      }
      const flash = Math.max(Math.sin(clamp((f.t - 0.35) / 0.55) * Math.PI), again)
      if (flash > 0.01) {
        const a = f.left - f.size * 0.5, b = f.left + f.width + f.size * 0.5
        c.save(); c.globalAlpha *= flash; c.strokeStyle = blend(f.accent, WHITE, 0.55); c.lineWidth = f.size * 0.022; glow(c, f.accent, f.size * 0.35)
        c.beginPath(); c.moveTo(a, cut(a)); c.lineTo(b, cut(b)); c.stroke(); c.stroke(); c.restore()
      }
    }
  },
  'marker': (c, f) => {
    // A highlighter runs under one word after another, and each word lands as it passes.
    const words: Glyph[][] = []
    for (const g of f.glyphs) {
      const last = words[words.length - 1], before = last?.[last.length - 1]
      if (!g.text.trim()) { words.push([]); continue }
      if (!last || (before && before.line !== g.line)) words.push([g]); else last.push(g)
    }
    words.filter(word => word.length).forEach((word, i, all) => {
      const p = out3((f.t - i * Math.min(0.24, 1.2 / all.length)) / 0.42)
      if (p <= 0) return
      const x = word[0].x - f.size * 0.16, end = word[word.length - 1], w = end.x + end.width + f.size * 0.16 - x, y = word[0].y, h = f.size * 0.6
      c.save()
      // The words keep swaying, each in its own time.
      c.translate(x + w / 2, y + Math.sin(f.t * 2.4 + i * 1.3) * f.size * 0.045 * p); c.rotate(Math.sin(f.t * 1.9 + i * 1.7) * 0.022 * p); c.translate(-x - w / 2, -y)
      c.fillStyle = i % 2 ? blend(f.accent, WHITE, 0.3) : f.accent; c.shadowColor = 'rgba(0,0,0,0.28)'; c.shadowBlur = f.size * 0.12; c.shadowOffsetY = f.size * 0.05
      c.beginPath(); c.moveTo(x, y - h * (0.94 + rand(i, 1) * 0.08)); c.lineTo(x + w * p, y - h * (1 + rand(i, 2) * 0.1)); c.lineTo(x + w * p + f.size * 0.05, y + h * (0.9 + rand(i, 3) * 0.1)); c.lineTo(x - f.size * 0.04, y + h * (0.98 + rand(i, 4) * 0.08)); c.closePath(); c.fill(); noShadow(c); c.clip()
      c.fillStyle = f.color
      for (const g of word) c.fillText(g.text, g.x, g.y + (1 - p) * f.size * 0.35)
      c.restore()
    })
  },
  'echo': (c, f) => {
    const p = out3(f.t / 0.55), spread = out3((f.t - 0.2) / 0.8) * (0.72 + 0.28 * Math.sin(f.t * 2.3))
    c.lineJoin = 'round'
    for (let i = 5; i >= 1; i--) for (const side of [-1, 1]) {
      c.save(); c.globalAlpha *= (1 - i / 6.2) * p; c.strokeStyle = i % 2 ? f.accent : blend(f.accent, f.color, 0.6); c.lineWidth = Math.max(0.7, f.size * 0.014)
      for (const g of f.glyphs) c.strokeText(g.text, g.x + Math.sin(f.t * 2.6 - i * 0.55) * f.size * 0.05 * i * 0.5, g.y + side * i * f.size * 0.2 * spread)
      c.restore()
    }
    const scale = 1 + (1 - p) * 0.9
    c.save(); c.translate(f.left + f.width / 2, f.middle); c.scale(scale, scale); c.translate(-f.left - f.width / 2, -f.middle); c.globalAlpha *= p
    c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = f.size * 0.16; c.fillStyle = f.color
    for (const g of f.glyphs) c.fillText(g.text, g.x, g.y)
    c.restore()
  },
  'decode': (c, f) => {
    const signs = '01<>/#%$&*+=ABCDEFXZ', frame = Math.floor(f.t * 22), n = f.glyphs.length
    for (const g of f.glyphs) {
      if (!g.text.trim()) continue
      const lock = 0.25 + (g.index / Math.max(1, n)) * 0.95, since = f.t - lock
      if (f.t < (g.index / Math.max(1, n)) * 0.45) continue
      // Once it is all there, a letter here and there keeps slipping back into code.
      const settled = since >= 0 && !(f.t > 1.5 && rand(Math.floor(f.t * 7), g.index + 90) > 0.93), text = settled ? g.text : signs[Math.floor(rand(frame, g.index) * signs.length)]
      const flash = settled ? Math.exp(-since * 6) + 0.12 + 0.12 * Math.sin(f.t * 4 - g.index * 0.5) : 0
      at(c, g, x => {
        glow(c, f.accent, f.size * (0.2 + flash * 0.6)); c.fillStyle = settled ? blend(f.color, WHITE, flash) : f.accent
        if (!settled) c.globalAlpha *= 0.75
        c.fillText(text, settled ? x : -c.measureText(text).width / 2, 0); if (flash > 0.1) c.fillText(text, x, 0)
      }, { scale: 1 + flash * 0.22 })
    }
    const last = f.glyphs[Math.min(n - 1, Math.floor(((f.t - 0.1) / 0.95) * n))]
    if (last && f.t % 0.7 < 0.42) { c.save(); c.fillStyle = f.color; glow(c, f.accent, f.size * 0.3); c.fillRect(last.x + last.width + f.size * 0.1, last.y - f.size * 0.38, f.size * 0.09, f.size * 0.76); c.restore() }
  },
  'cinema': (c, f) => {
    // The letters drift apart the whole time, arriving out of a blur, with a flare crossing behind.
    const middle = f.left + f.width / 2, drift = 0.93 + 0.05 * out3(f.t / 1.2) + 0.012 * f.t, sweep = clamp((f.t - 0.25) / 1.5)
    if (sweep > 0 && sweep < 1) {
      const x = f.left - f.size + (f.width + f.size * 2) * sweep, light = Math.sin(sweep * Math.PI)
      c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha *= light
      c.translate(x, f.middle); c.scale(1, 0.035)
      const streak = c.createRadialGradient(0, 0, 0, 0, 0, f.size * 5); streak.addColorStop(0, blend(f.accent, WHITE, 0.8)); streak.addColorStop(0.25, blend(f.accent, WHITE, 0.1, 0.7)); streak.addColorStop(1, blend(f.accent, WHITE, 0, 0))
      c.fillStyle = streak; c.beginPath(); c.arc(0, 0, f.size * 5, 0, 7); c.fill(); c.restore()
      c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha *= light
      const core = c.createRadialGradient(x, f.middle, 0, x, f.middle, f.size * 1.2); core.addColorStop(0, blend(f.accent, WHITE, 0.75, 0.85)); core.addColorStop(1, blend(f.accent, WHITE, 0, 0))
      c.fillStyle = core; c.fillRect(x - f.size * 1.2, f.middle - f.size * 1.2, f.size * 2.4, f.size * 2.4); c.restore()
    }
    for (const g of f.glyphs) {
      const far = Math.abs(g.x + g.width / 2 - middle) / Math.max(1, f.width / 2), p = out3((f.t - 0.15 - far * 0.45) / 0.95)
      if (p <= 0) continue
      const dx = (g.x + g.width / 2 - middle) * (drift - 1), fog = (1 - p) * f.size * 0.16
      const fill = c.createLinearGradient(0, -f.size * 0.4, 0, f.size * 0.4)
      fill.addColorStop(0, WHITE); fill.addColorStop(0.55, f.color); fill.addColorStop(1, blend(f.color, f.accent, 0.55))
      at(c, g, x => {
        c.fillStyle = fill; glow(c, f.accent, f.size * (0.18 + 0.5 * (1 - p)))
        if (fog < f.size * 0.006) { c.fillText(g.text, x, 0); return }
        c.globalAlpha *= 0.2
        for (let i = 0; i < 8; i++) c.fillText(g.text, x + Math.cos(i * 0.785) * fog, Math.sin(i * 0.785) * fog)
      }, { dx, alpha: p, scale: 1 + (1 - p) * 0.25 })
    }
  },
  'stardust': (c, f) => {
    for (const g of f.glyphs) {
      const p = enter(f, g.index, 0.09, 0.95)
      const shown = out3((p - 0.35) / 0.65)
      if (shown > 0) at(c, g, x => {
        const fill = c.createLinearGradient(0, -f.size * 0.4, 0, f.size * 0.4)
        fill.addColorStop(0, WHITE); fill.addColorStop(0.5, f.color); fill.addColorStop(1, f.accent)
        c.fillStyle = fill; glow(c, f.accent, f.size * (0.3 + 0.7 * (1 - shown))); c.fillText(g.text, x, 0)
      }, { alpha: shown })
      if (!g.text.trim()) continue
      // Dust spirals in to where the letter forms.
      if (p > 0 && p < 1) for (let i = 0; i < 22; i++) {
        const q = out3(p * 1.15 - rand(i, g.index) * 0.15), a = rand(i, 2) * 6.28 + (1 - q) * 4, far = (1 - q) * f.size * (0.9 + rand(i, 3) * 1.4)
        const x = g.x + g.width * rand(i, 5) + Math.cos(a) * far, y = g.y + (rand(i, 6) - 0.5) * f.size * 0.62 + Math.sin(a) * far
        c.save(); c.globalAlpha *= Math.sin(p * Math.PI); c.fillStyle = i % 3 ? f.color : f.accent; glow(c, f.accent, f.size * 0.1); c.beginPath(); c.arc(x, y, f.size * (0.01 + rand(i, 7) * 0.018), 0, 7); c.fill(); c.restore()
      }
    }
    for (let i = 0; i < 16; i++) {
      const beat = (f.t * (0.35 + rand(i, 1) * 0.5) + rand(i, 2)) % 1, light = Math.sin(beat * Math.PI) * clamp(f.t - 0.5)
      glint(c, f.left - f.size * 0.3 + rand(i, 3) * (f.width + f.size * 0.6), f.middle + (rand(i, 4) - 0.5) * (f.height + f.size * 0.3) - beat * f.size * 0.18, f.size * (0.05 + rand(i, 5) * 0.13) * light, light)
    }
  },
  'slam': (c, f) => {
    const hit = 0.24, p = clamp(f.t / hit), since = Math.max(0, f.t - hit), shake = Math.exp(-since * 7) * (p >= 1 ? 1 : 0)
    const cx = f.left + f.width / 2, dx = Math.sin(f.t * 90) * shake * f.size * 0.09, dy = Math.cos(f.t * 73) * shake * f.size * 0.09
    c.save(); c.translate(cx + dx, f.middle + dy); c.rotate(-0.06 + 0.012 * Math.sin(f.t * 3))
    if (p >= 1) {
      const pop = outBack(since / 0.28), rx = f.width / 2 + f.size * 0.62, ry = f.height / 2 + f.size * 0.36
      const burst = (grow: number, colour: string) => {
        c.fillStyle = colour; c.beginPath()
        for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2 + 0.05, d = (i % 2 ? 0.8 : 1.02 + rand(i, 3) * 0.2) * grow * pop * (1 + 0.012 * Math.sin(f.t * 8 + i)); c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rx * d, Math.sin(a) * ry * d) }
        c.closePath(); c.fill()
      }
      c.save(); c.shadowColor = 'rgba(0,0,0,0.45)'; c.shadowBlur = f.size * 0.16; c.shadowOffsetY = f.size * 0.07; burst(1.1, '#16121F'); c.restore()
      burst(1.03, blend(f.accent, '#FF2A00', 0.78)); burst(0.88, f.accent)
      // Printed dots, as in an old comic.
      c.save(); burst(0.88, 'rgba(0,0,0,0)'); c.clip(); c.fillStyle = blend(f.accent, '#FF2A00', 0.5, 0.55)
      const gap = f.size * 0.11
      for (let y = 0; y < ry * 1.2; y += gap) for (let x = -rx * 1.2, i = 0; x < rx * 1.2; x += gap, i++) { c.beginPath(); c.arc(x + (Math.round(y / gap) % 2) * gap * 0.5, y, gap * 0.34 * clamp(y / ry), 0, 7); c.fill() }
      c.restore()
      const ring = out3(since / 0.5)
      if (ring < 1) { c.save(); c.globalAlpha *= 1 - ring; c.strokeStyle = WHITE; c.lineWidth = f.size * 0.09 * (1 - ring); c.beginPath(); c.ellipse(0, 0, rx * (0.7 + ring), ry * (0.7 + ring), 0, 0, 7); c.stroke(); c.restore() }
    }
    const scale = p < 1 ? 3.4 - 2.4 * p ** 2 : 1 + 0.12 * Math.exp(-since * 9) * Math.cos(since * 34)
    c.scale(scale, scale); c.globalAlpha *= p < 1 ? p : 1; c.translate(-cx, -f.middle); c.lineJoin = 'round'
    for (const [offset, colour, width] of [[0.055, '#16121F', 0.16], [0, '#16121F', 0.13]] as const) { c.strokeStyle = colour; c.lineWidth = f.size * width; for (const g of f.glyphs) c.strokeText(g.text, g.x + f.size * offset, g.y + f.size * offset) }
    c.fillStyle = f.color; for (const g of f.glyphs) c.fillText(g.text, g.x, g.y)
    c.restore()
  },
}

/** Two colours by way of a brighter middle, so the blend never turns grey. */
function blend6(a: string, b: string, amount: number) {
  const x = rgb(a), y = rgb(b), lift = 1 + 0.35 * Math.sin(clamp(amount) * Math.PI)
  return `#${x.map((value, i) => Math.round(clamp((value + (y[i] - value) * amount) * lift, 0, 255)).toString(16).padStart(2, '0')).join('')}`
}

export function drawLook(context: C, id: TitleLookId, frame: LookFrame) {
  if (!frame.glyphs.length) return
  const leave = out3(frame.rest / 0.35)
  context.save()
  context.globalAlpha *= leave
  if (leave < 1) {
    const x = frame.left + frame.width / 2, scale = 1 + (1 - leave) * 0.12
    context.translate(x, frame.middle); context.scale(scale, scale); context.translate(-x, -frame.middle)
  }
  context.textAlign = 'left'
  DRAW[id](context, frame)
  context.restore()
}
