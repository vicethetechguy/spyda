export type PaletteId = 'midnight' | 'rose' | 'ember' | 'amethyst' | 'gold' | 'aurora'
export type Rgb = [number, number, number]
export const PALETTES: Record<PaletteId, { h: number; c: number; accent: { h: number; c: number; l: number }; accent2: number }>
export function hexToRgb(hex: string): Rgb
export function rgbToHex(rgb: Rgb): string
export function rgbToOklch(rgb: Rgb): Rgb
export function oklchToRgb(lch: Rgb): Rgb
export function recolor(id: PaletteId, rgb: Rgb, options?: { tint?: boolean }): Rgb | null
export function spydaGreen(rgb: Rgb): Rgb | null
export function recolorToken(id: PaletteId, value: string): string
export function spydaToken(value: string): string
