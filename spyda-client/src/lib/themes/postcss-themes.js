import { PALETTES, hexToRgb, recolor, recolorToken, rgbToHex, spydaGreen, spydaToken } from './palette.js'

const IDS = Object.keys(PALETTES)
const HEX = /#[0-9a-fA-F]{6}(?![0-9a-fA-F])/g
const RGB = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*(?:[,/]\s*((?:[^()]|\([^()]*\))+?)\s*)?\)/g
/** Art with colours of its own, public pages, and the theme rules themselves. */
const SKIP = /pricing-texture|nft-|spyda-coin|hero-|landing-|data-theme/
const TOKENS = new Set(['background', 'foreground', 'card', 'card-foreground', 'popover', 'popover-foreground', 'primary', 'primary-foreground', 'secondary', 'secondary-foreground', 'muted', 'muted-foreground', 'accent', 'accent-foreground', 'border', 'input', 'ring'])

/**
 * Runs after Tailwind. Each colour a theme changes becomes a variable whose
 * fallback is the free look, and every theme gets a rule that sets them. With no
 * theme on the page nothing is set, so the fallbacks show.
 */
export default function spydaThemes() {
  return {
    postcssPlugin: 'spyda-themes',
    OnceExit(root, { Rule }) {
      const used = new Map(), tokens = new Map()
      const swap = (rgb, alpha) => {
        const hex = rgbToHex(rgb)
        if (!used.has(hex)) used.set(hex, Boolean(spydaGreen(rgb)) || IDS.some(id => recolor(id, rgb)))
        if (!used.get(hex)) return null
        return `rgb(var(--c-${hex.slice(1)}, ${(spydaGreen(rgb) ?? rgb).join(' ')})${alpha ? ` / ${alpha}` : ''})`
      }
      root.walkDecls(decl => {
        const selector = decl.parent?.selector ?? ''
        if (decl.parent?.type === 'atrule' && decl.parent.name === 'property') return
        if (SKIP.test(selector) || decl.value.includes('url(')) return
        const token = decl.prop.slice(2)
        if ((selector === '.dark' || selector === ':root') && decl.prop.startsWith('--') && TOKENS.has(token)) {
          if (selector === '.dark') tokens.set(token, decl.value)
          decl.value = spydaToken(decl.value)
          return
        }
        if (!decl.value.includes('#') && !decl.value.includes('rgb')) return
        decl.value = decl.value
          .replace(RGB, (all, r, g, b, alpha) => swap([+r, +g, +b], alpha) ?? all)
          .replace(HEX, all => swap(hexToRgb(all)) ?? all)
      })
      const hexes = [...used].filter(([, themed]) => themed).map(([hex]) => hex)
      if (!hexes.length && !tokens.size) return
      // "spyda" is the free look, for its picture in the theme shop while another theme is on.
      for (const id of ['spyda', ...IDS]) {
        const rule = new Rule({ selector: `[data-theme="${id}"]` })
        for (const [name, value] of tokens) rule.append({ prop: `--${name}`, value: id === 'spyda' ? spydaToken(value) : recolorToken(id, value) })
        for (const hex of hexes) {
          const rgb = hexToRgb(hex)
          rule.append({ prop: `--c-${hex.slice(1)}`, value: ((id === 'spyda' ? spydaGreen(rgb) : recolor(id, rgb)) || rgb).join(' ') })
        }
        root.append(rule)
      }
    },
  }
}
spydaThemes.postcss = true
