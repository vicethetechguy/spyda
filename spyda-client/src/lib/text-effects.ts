/**
 * Text effects: curved text, long (3D) shadows, sticker outlines, glows, and
 * one-click styles that set them together. The canvas draws them with Konva,
 * and exports come from the same stage, so a style looks the same in a PNG.
 */
import type { ObjectEffects, Typography } from '../core/design-document'

/**
 * The arc curved text sits on, as an SVG path across a box `width` wide.
 * `curve` 100 bends it into a half circle arching up, -100 into one dipping
 * down. The arc is centred in the box with the text's height in mind, so the
 * words stay inside the layer as it bends.
 */
export function curvePath(width: number, height: number, curve: number, fontSize: number) {
  const amount = Math.max(-100, Math.min(100, curve)) / 100
  const sag = Math.abs(amount) * width * 0.5
  const radius = (width * width / 4 + sag * sag) / (2 * Math.max(0.0001, sag))
  if (sag < 0.5) {
    const y = height / 2 + fontSize * 0.35
    return `M 0 ${y} L ${width} ${y}`
  }
  // Text sits on top of the line; the box's middle is half-way up the bend.
  const arching = amount > 0
  const baseline = arching ? height / 2 + sag / 2 + fontSize * 0.35 : height / 2 - sag / 2 + fontSize * 0.35
  const sweep = arching ? 1 : 0
  return `M 0 ${baseline} A ${radius} ${radius} 0 0 ${sweep} ${width} ${baseline}`
}

/** Offsets for the copies a long shadow is drawn from, near to far, in screen pixels. */
export function longShadowSteps(length: number, angle: number) {
  if (!(length > 0)) return []
  const radians = (angle * Math.PI) / 180
  const count = Math.max(1, Math.min(48, Math.round(length / 1.5)))
  return Array.from({ length: count }, (_, index) => {
    const distance = (length * (count - index)) / count
    return [Math.cos(radians) * distance, Math.sin(radians) * distance] as const
  })
}

/** Every effect a text style controls, so applying one clears the others. */
export type TextStyleFx = Pick<ObjectEffects, 'shadow' | 'gradient' | 'longShadow' | 'sticker'>

export type TextStylePreset = {
  id: string
  name: string
  fill: string
  stroke: string | null
  strokeWidth: number
  fx: TextStyleFx
  typography?: Pick<Typography, 'curve'>
  fontWeight?: string
  fontFamily?: string
  /** CSS for the picker's sample, close to how the canvas draws it. */
  preview: Record<string, string>
}

const none: TextStyleFx = { shadow: null, gradient: null, longShadow: null, sticker: null }

export const TEXT_STYLE_PRESETS: TextStylePreset[] = [
  {
    id: 'plain', name: 'Plain', fill: '#ffffff', stroke: null, strokeWidth: 0, fx: none,
    preview: { color: '#ffffff' },
  },
  {
    id: 'neon-pink', name: 'Neon', fill: '#fff5fd', stroke: '#ff3df2', strokeWidth: 2,
    fx: { ...none, shadow: { color: '#ff3df2', blur: 28, x: 0, y: 0, opacity: 1 } },
    preview: { color: '#fff5fd', textShadow: '0 0 4px #ff3df2, 0 0 10px #ff3df2', WebkitTextStroke: '0.5px #ff3df2' },
  },
  {
    id: 'neon-green', name: 'Neon green', fill: '#effff3', stroke: '#4ade80', strokeWidth: 2,
    fx: { ...none, shadow: { color: '#4ade80', blur: 28, x: 0, y: 0, opacity: 1 } },
    preview: { color: '#effff3', textShadow: '0 0 4px #4ade80, 0 0 10px #4ade80', WebkitTextStroke: '0.5px #4ade80' },
  },
  {
    id: 'outline', name: 'Outline', fill: 'rgba(0,0,0,0)', stroke: '#ffffff', strokeWidth: 3, fx: none,
    preview: { color: 'transparent', WebkitTextStroke: '1px #ffffff' },
  },
  {
    id: 'retro', name: 'Retro 3D', fill: '#ffd23f', stroke: null, strokeWidth: 0, fontWeight: '800',
    fx: { ...none, longShadow: { color: '#c2410c', length: 28, angle: 45 } },
    preview: { color: '#ffd23f', textShadow: '1px 1px 0 #c2410c, 2px 2px 0 #c2410c, 3px 3px 0 #c2410c' },
  },
  {
    id: 'pop', name: 'Pop 3D', fill: '#ffffff', stroke: '#111111', strokeWidth: 3, fontWeight: '800',
    fx: { ...none, longShadow: { color: '#111111', length: 16, angle: 45 } },
    preview: { color: '#ffffff', WebkitTextStroke: '0.6px #111', textShadow: '1px 1px 0 #111, 2px 2px 0 #111' },
  },
  {
    id: 'sticker', name: 'Sticker', fill: '#ff3b5c', stroke: null, strokeWidth: 0, fontWeight: '800',
    fx: { ...none, sticker: { color: '#ffffff', width: 10 }, shadow: { color: '#000000', blur: 14, x: 0, y: 6, opacity: 0.35 } },
    preview: { color: '#ff3b5c', textShadow: '0 0 0 #fff, 1px 1px 0 #fff, -1px -1px 0 #fff, 1px -1px 0 #fff, -1px 1px 0 #fff, 0 3px 4px rgba(0,0,0,.4)' },
  },
  {
    id: 'mint-gradient', name: 'Mint sky', fill: '#9dfab0', stroke: null, strokeWidth: 0,
    fx: { ...none, gradient: { from: '#9dfab0', to: '#38bdf8', angle: 0 } },
    preview: { backgroundImage: 'linear-gradient(90deg,#9dfab0,#38bdf8)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' },
  },
  {
    id: 'sunset', name: 'Sunset', fill: '#ff7a18', stroke: null, strokeWidth: 0,
    fx: { ...none, gradient: { from: '#ffb347', to: '#e11d48', angle: 90 } },
    preview: { backgroundImage: 'linear-gradient(180deg,#ffb347,#e11d48)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' },
  },
  {
    id: 'gold', name: 'Gold', fill: '#f7e08a', stroke: null, strokeWidth: 0, fontWeight: '800',
    fx: { ...none, gradient: { from: '#fff3b0', to: '#b8860b', angle: 90 }, shadow: { color: '#3b2a00', blur: 6, x: 0, y: 3, opacity: 0.6 } },
    preview: { backgroundImage: 'linear-gradient(180deg,#fff3b0,#b8860b)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' },
  },
  {
    id: 'shadow', name: 'Soft shadow', fill: '#ffffff', stroke: null, strokeWidth: 0,
    fx: { ...none, shadow: { color: '#000000', blur: 16, x: 0, y: 8, opacity: 0.5 } },
    preview: { color: '#ffffff', textShadow: '0 3px 6px rgba(0,0,0,.6)' },
  },
  {
    id: 'arch', name: 'Arch', fill: '#ffffff', stroke: null, strokeWidth: 0, fx: none, typography: { curve: 45 },
    preview: { color: '#ffffff' },
  },
]

/**
 * The edits that apply a style to a text layer. Colours given here replace
 * the layer's own, except Plain and Arch, which keep the layer's colour.
 */
export function presetEdits(preset: TextStylePreset, currentFill: string | null) {
  const keepsColour = preset.id === 'plain' || preset.id === 'arch'
  const fill = keepsColour && currentFill && currentFill !== 'rgba(0,0,0,0)' ? currentFill : preset.fill
  return {
    fill,
    stroke: preset.stroke ?? '',
    strokeWidth: preset.strokeWidth,
    fx: preset.fx,
    typography: { curve: preset.typography?.curve ?? null },
    fontWeight: preset.fontWeight,
  }
}
