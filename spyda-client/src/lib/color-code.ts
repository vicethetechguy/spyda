/** Colour codes and the numbers behind the picker's square and hue bar. */

/** `#abc`, `ABC`, `#aabbcc` or `aabbccdd` as #AABBCC, else null. */
export function normalizeHex(value: string): string | null {
  const raw = value.trim().replace(/^#/, '')
  if (/^[0-9a-f]{3}$/i.test(raw)) return `#${raw.split('').map(c => c + c).join('').toUpperCase()}`
  if (/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(raw)) return `#${raw.slice(0, 6).toUpperCase()}`
  return null
}

/** True once the whole code is there, so a half-typed one never changes the design. */
export const isFullHex = (value: string) => /^#?[0-9a-f]{6}$/i.test(value.trim())

export type Hsv = { h: number; s: number; v: number }

export function hexToHsv(hex: string): Hsv {
  const n = parseInt(hex.slice(1), 16)
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  let h = 0
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max }
}

export function hsvToHex({ h, s, v }: Hsv) {
  const f = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)) }
  return `#${[f(5), f(3), f(1)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('').toUpperCase()}`
}
