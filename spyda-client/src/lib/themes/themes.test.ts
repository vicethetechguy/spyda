import { readFileSync } from 'node:fs'
import postcss from 'postcss'
import { describe, expect, it } from 'vitest'
import { PALETTES, hexToRgb, oklchToRgb, recolor, recolorToken, rgbToHex, spydaGreen, spydaToken, rgbToOklch, type PaletteId, type Rgb } from './palette.js'
// @ts-expect-error a build-time plugin, in plain JavaScript
import spydaThemes from './postcss-themes.js'

const IDS = Object.keys(PALETTES) as PaletteId[]
const light = (rgb: Rgb) => { const [r, g, b] = rgb.map(v => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const contrast = (a: Rgb, b: Rgb) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }
const hsl = (value: string): Rgb => { const [h, s, l] = value.match(/[\d.]+/g)!.map(Number), k = (n: number) => (n + h / 30) % 12, a = (s / 100) * Math.min(l / 100, 1 - l / 100); return [0, 8, 4].map(n => 255 * (l / 100 - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))) as Rgb }

describe('themes', () => {
  it('converts colours there and back', () => {
    for (const hex of ['#9dfab0', '#0c0d0f', '#8bd3ff', '#ffffff']) expect(rgbToHex(oklchToRgb(rgbToOklch(hexToRgb(hex))))).toBe(hex)
  })
  it.each(IDS)('%s keeps text easy to read', id => {
    const t = (value: string) => hsl(recolorToken(id, value))
    const page = t('240 6% 2%'), card = t('220 14% 10%'), main = t('130 90% 68%')
    expect(contrast(t('60 9% 97%'), page)).toBeGreaterThan(14)
    expect(contrast(t('218 11% 62%'), card)).toBeGreaterThan(4.5)
    expect(contrast(main, card)).toBeGreaterThan(7)
    expect(contrast(t('144 80% 6%'), main)).toBeGreaterThan(7)
    expect(contrast([255, 255, 255], recolor(id, hexToRgb('#0f7a59'))!)).toBeGreaterThan(4)
  })
  it('gives every theme its own main colour, and leaves meaning alone', () => {
    expect(new Set(IDS.map(id => rgbToHex(recolor(id, hexToRgb('#9dfab0'))!))).size).toBe(IDS.length)
    for (const id of IDS) for (const hex of ['#ff5f57', '#28c840', '#ffd36e', '#1a73e8', '#ffffff', '#000000', '#721320']) expect(recolor(id, hexToRgb(hex))).toBeNull()
  })
  it('gives the free look one green: no teal, no blue beside it', () => {
    for (const hex of ['#0f7a59', '#12866f', '#0c5b86', '#8bd3ff', '#0b5a42']) expect(Math.abs(rgbToOklch(spydaGreen(hexToRgb(hex))!)[2] - 148)).toBeLessThan(4)
    // Spyda's own greens, the black page and colours that mean something stay.
    for (const hex of ['#9dfab0', '#22c55e', '#050606', '#34d399', '#ff5f57', '#1a73e8', '#ffffff', '#000000']) expect(spydaGreen(hexToRgb(hex))).toBeNull()
    expect(contrast([255, 255, 255], spydaGreen(hexToRgb('#0f7a59'))!)).toBeGreaterThan(4.5)
    expect(contrast(hsl(spydaToken('218 11% 62%')), hsl(spydaToken('220 14% 10%')))).toBeGreaterThan(4.5)
    expect(spydaToken('130 90% 68%')).toBe('130 90% 68%')
  })
  it('writes the free look as the fallback', () => {
    const css = postcss([spydaThemes()]).process('.a{color:#9dfab0;background:rgba(157, 250, 176, 0.15)}.b{color:#ff5f57}.c{background:rgb(12 13 15 / var(--o, 1))}.nft-x{color:#9dfab0}', { from: undefined }).css
    expect(css).toContain('.a{color:rgb(var(--c-9dfab0, 157 250 176));background:rgb(var(--c-9dfab0, 157 250 176) / 0.15)}')
    expect(css).toContain('.b{color:#ff5f57}')
    expect(css).toMatch(/rgb\(var\(--c-0c0d0f, \d+ \d+ \d+\) \/ var\(--o, 1\)\)/)
    expect(css).toContain('.nft-x{color:#9dfab0}')
    expect(css).not.toContain(':root')
  })
  it('asks the same prices as the database', async () => {
    const { THEMES } = await import('./themes')
    const sql = readFileSync('supabase/migrations/20270103000000_themes.sql', 'utf8')
    const paid = THEMES.filter(theme => theme.price)
    expect(paid).toHaveLength(6)
    expect(paid.map(theme => theme.price)).toEqual(paid.map(theme => theme.price).sort((a, b) => a - b))
    for (const theme of paid) expect(sql).toMatch(new RegExp(`when '${theme.id}'\\s+then ${theme.price}\\b`))
  })
})
