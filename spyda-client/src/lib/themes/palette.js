/**
 * Spyda's themes, and the one rule that recolours the app for each of them.
 *
 * Plain JavaScript because two readers share it: postcss.config.js, which
 * writes every theme's colours into the CSS at build time, and the app, for
 * the few colours drawn by script. The free look goes through `spydaGreen`: one
 * pure green, as on the landing page. Themes start from the colours as written.
 *
 * h/c: the tint of dark surfaces. accent: what Spyda green becomes (hue, colour
 * strength, brightness). accent2: the hue the sky-blue partner colour becomes.
 */
export const PALETTES = {
  midnight: { h: 262, c: 0.024, accent: { h: 238, c: 0.8, l: 0.94 }, accent2: 290 },
  rose: { h: 8, c: 0.02, accent: { h: 8, c: 0.95, l: 0.87 }, accent2: 60 },
  ember: { h: 48, c: 0.015, accent: { h: 58, c: 1, l: 0.88 }, accent2: 25 },
  amethyst: { h: 300, c: 0.032, accent: { h: 305, c: 1.05, l: 0.85 }, accent2: 350 },
  gold: { h: 85, c: 0.007, accent: { h: 88, c: 0.68, l: 0.94 }, accent2: 65 },
  aurora: { h: 268, c: 0.032, accent: { h: 188, c: 0.85, l: 0.97 }, accent2: 335 },
}

const toLinear = v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const toGamma = v => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

export function rgbToOklch([r, g, b]) {
  const [lr, lg, lb] = [r, g, b].map(v => toLinear(v / 255))
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, bb), ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360]
}

/** Back to RGB; colour strength drops until the screen can show it. */
export function oklchToRgb([L, C, h]) {
  for (let c = C; ; c -= 0.004) {
    const a = Math.max(0, c) * Math.cos((h * Math.PI) / 180), b = Math.max(0, c) * Math.sin((h * Math.PI) / 180)
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
    const rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ]
    if (c <= 0 || rgb.every(v => v > -0.0005 && v < 1.0005)) return rgb.map(v => Math.round(255 * Math.min(1, Math.max(0, toGamma(Math.max(0, v))))))
  }
}

export const hexToRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
export const rgbToHex = rgb => `#${rgb.map(v => v.toString(16).padStart(2, '0')).join('')}`

/** Spyda's blue partner colours. Other blues (documents, file types) mean something, so they stay. */
const PARTNERS = new Set(['#8bd3ff', '#88a8ff', '#5ec7ff', '#0c5b86'])
/** The window's traffic-light green and the "all good" greens stay as they are. */
const FIXED = new Set(['#28c840', '#28c73f', '#34d399', '#10b981', '#6ee7b7', '#a7f3d0', '#059669', '#000000'])

/** A colour in a theme, or null when the theme leaves it alone. */
export function recolor(id, rgb, { tint = false } = {}) {
  const theme = PALETTES[id]
  const hex = rgbToHex(rgb)
  if (!theme || FIXED.has(hex)) return null
  const [L, C, h] = rgbToOklch(rgb)
  if (PARTNERS.has(hex)) return oklchToRgb([L, C, theme.accent2])
  const green = h > 128 && h < 186
  if (L < 0.34) {
    // Dark surfaces: neutrals and deep greens take the theme's tint; a dark red or amber keeps its meaning.
    if (C > 0.022 && !green) return null
    return oklchToRgb([L, Math.max(C > 0.022 ? C * 0.75 : 0, theme.c * (0.55 + L * 1.8)), theme.h])
  }
  if (green && C > 0.012) return oklchToRgb([L > 0.6 ? L * theme.accent.l : L, C * theme.accent.c, theme.accent.h])
  if (tint) return oklchToRgb([L, Math.min(C + 0.004, 0.024), theme.h])
  return null
}

/** The landing page's green, as a hue. */
const GREEN = 148
/** Blues that only ever decorate beside the green; the free look has one colour. */
const DECOR = new Set([...PARTNERS, '#082f48'])

/** A colour in the free look: teal and blue decoration becomes the landing page's green. Null when it stays. */
export function spydaGreen(rgb) {
  const hex = rgbToHex(rgb)
  if (FIXED.has(hex)) return null
  const [L, C, h] = rgbToOklch(rgb)
  if (DECOR.has(hex)) return oklchToRgb([L, L < 0.6 ? C * 1.45 : C, GREEN])
  // Teals turn to green, a little stronger so they glow as the ring of light does.
  if (C > 0.022 && h > 153 && h < 196) return oklchToRgb([L, C * 1.45, GREEN])
  // Grey surfaces take a breath of green; the black page stays black.
  if (L > 0.125 && L < 0.34 && C <= 0.022) return oklchToRgb([L, 0.007 + L * 0.03, GREEN])
  return null
}

/** The colour tokens, "hue saturation% lightness%" as index.css writes them. */
export function recolorToken(id, value) {
  return retoken(value, rgb => recolor(id, rgb, { tint: true }))
}
/** The same tokens in the free look: blue-greys become green-greys. */
export function spydaToken(value) {
  return retoken(value, rgb => {
    const [L, C, h] = rgbToOklch(rgb)
    return spydaGreen(rgb) ?? (C > 0.004 && C < 0.04 && h > 200 && h < 300 && L > 0.34 ? oklchToRgb([L, 0.014, GREEN]) : null)
  })
}
function retoken(value, change) {
  const [H, S, Li] = value.match(/[\d.]+/g).map(Number)
  const s = S / 100, l = Li / 100, k = n => (n + H / 30) % 12, a = s * Math.min(l, 1 - l)
  const rgb = [0, 8, 4].map(n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))))
  const next = change(rgb)
  if (!next) return value
  const [r, g, b] = next.map(v => v / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, mid = (max + min) / 2
  const hue = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * mid - 1))
  return `${(hue * 60).toFixed(1)} ${(sat * 100).toFixed(1)}% ${(mid * 100).toFixed(1)}%`
}
