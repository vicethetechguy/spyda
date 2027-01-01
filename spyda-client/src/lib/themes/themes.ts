import { useSyncExternalStore } from 'react'
import { supabase } from '../supabase'
import { devPreviewEnabled } from '../dev-preview'
import { hexToRgb, recolor, spydaGreen, type PaletteId } from './palette.js'
import { isFreePeriod } from '../free-period'

export type ThemeId = 'spyda' | PaletteId
export type Theme = { id: ThemeId; name: string; price: number; line: string; perks: string[] }

/** Lowest to highest. The prices must match `theme_price` in the database, which has the last word. */
export const THEMES: Theme[] = [
  { id: 'spyda', name: 'Spyda Green', price: 0, line: 'The look you know.', perks: ['Free for everyone'] },
  { id: 'midnight', name: 'Midnight', price: 500, line: 'Deep navy with a cool, moonlit blue.', perks: ['Full recolour of every page', 'Moonlight backdrop'] },
  { id: 'rose', name: 'Velvet Rose', price: 1_000, line: 'Dark wine and soft rose, like folded silk.', perks: ['Full recolour of every page', 'Silk backdrop'] },
  { id: 'ember', name: 'Ember', price: 1_500, line: 'Warm charcoal lit by copper.', perks: ['Full recolour of every page', 'Glowing horizon backdrop', 'Its own title font'] },
  { id: 'amethyst', name: 'Amethyst', price: 2_000, line: 'A violet night sky, full of stars.', perks: ['Full recolour of every page', 'Starfield backdrop', 'Its own title font', 'Soft glow on main buttons'] },
  { id: 'gold', name: 'Obsidian Gold', price: 3_000, line: 'Black glass, champagne gold and fine lines.', perks: ['Full recolour of every page', 'Pinstripe backdrop', 'Elegant serif titles', 'Brushed-gold buttons', 'Gold edges on cards and bars'] },
  { id: 'aurora', name: 'Aurora', price: 5_000, line: 'Northern lights that drift behind your work.', perks: ['Full recolour of every page', 'Moving northern lights in the workspace', 'Its own title font', 'Buttons that shift from teal to pink', 'Light-catching edges on cards and bars'] },
]

export const themeById = (id: string | null | undefined) => THEMES.find(theme => theme.id === id) ?? THEMES[0]
const isTheme = (id: unknown): id is ThemeId => THEMES.some(theme => theme.id === id)

const KEY = 'spyda.theme'
const PREVIEW_OWNED = 'spyda.previewThemes'
/** Pages for people who have not signed in keep Spyda's own colours. */
const PUBLIC = /^\/(auth|beta)?\/?$/

type State = {
  /** The theme this account uses. */
  chosen: ThemeId
  /** A theme being tried on. Never saved, so a reload ends it. */
  trying: ThemeId | null
  /** What is on the page now. */
  shown: ThemeId
  owned: ReadonlySet<ThemeId>
  balance: number | null
  /** off: this server has no theme shop yet. */
  shop: 'loading' | 'open' | 'off' | 'offline'
}

const read = (key: string) => { try { return window.localStorage.getItem(key) } catch { return null } }
const write = (key: string, value: string | null) => { try { if (value === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, value) } catch { /* storage off */ } }

const saved = read(KEY)
let state: State = { chosen: isTheme(saved) ? saved : 'spyda', trying: null, shown: 'spyda', owned: new Set(['spyda']), balance: null, shop: 'loading' }
let path = typeof window === 'undefined' ? '/' : window.location.pathname
const listeners = new Set<() => void>()

const FONTS: Partial<Record<ThemeId, string>> = {
  ember: 'Sora:wght@500;600;700',
  amethyst: 'Outfit:wght@500;600;700',
  gold: 'Playfair+Display:wght@500;600;700',
  aurora: 'Syne:wght@600;700',
}
/** A theme's title font downloads only when that theme is on screen. */
export function loadThemeFonts(ids: ThemeId[]) {
  for (const id of ids) {
    const family = FONTS[id]
    if (!family || document.getElementById(`theme-font-${id}`)) continue
    document.head.append(Object.assign(document.createElement('link'), { id: `theme-font-${id}`, rel: 'stylesheet', href: `https://fonts.googleapis.com/css2?family=${family}&display=swap` }))
  }
}

function set(patch: Partial<State>) {
  state = { ...state, ...patch }
  const shown = PUBLIC.test(path) ? 'spyda' : state.trying ?? state.chosen
  if (shown !== state.shown) state = { ...state, shown }
  const html = document.documentElement
  if ((html.dataset.theme ?? 'spyda') !== shown) {
    if (shown === 'spyda') delete html.dataset.theme
    else { html.dataset.theme = shown; loadThemeFonts([shown]) }
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColor('#050606'))
  }
  listeners.forEach(listener => listener())
}

/** Before the first paint, so a themed page never flashes green. */
export const startTheme = () => set({})
export function themePath(next: string) { if (next !== path) { path = next; set({}) } }
export const tryTheme = (id: ThemeId | null) => set({ trying: id === state.chosen ? null : id })

function keep(chosen: ThemeId, patch: Partial<State> = {}) {
  write(KEY, chosen === 'spyda' ? null : chosen)
  set({ ...patch, chosen })
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const useThemes = () => useSyncExternalStore(subscribe, () => state)

/** A Spyda colour as the theme on screen shows it, for colours drawn by script. */
export function themeColor(hex: string, alpha?: number) {
  const rgb = hexToRgb(hex)
  const next = (state.shown === 'spyda' ? spydaGreen(rgb) : recolor(state.shown, rgb)) || rgb
  return alpha === undefined ? `rgb(${next.join(', ')})` : `rgba(${next.join(', ')}, ${alpha})`
}
export function useThemeColor(hex: string, alpha?: number) {
  useSyncExternalStore(subscribe, () => state.shown)
  return themeColor(hex, alpha)
}

type Row = { owned?: string[] | null; active?: string | null; wallet_balance?: number | null; credits_charged?: number | null }
const rowOf = (data: unknown) => (Array.isArray(data) ? data[0] : data) as Row | null
const ownedOf = (row: Row | null) => new Set<ThemeId>(['spyda', ...(row?.owned ?? []).filter(isTheme)])
const notInstalled = (message: string) => /could not find the function|does not exist/i.test(message)

/** What this account owns and uses. The server decides; a theme it does not own goes back to the free look. */
export async function loadThemes(userId: string | null) {
  if (!userId) {
    if (devPreviewEnabled()) {
      const owned = ownedOf({ owned: (read(PREVIEW_OWNED) ?? '').split(',') })
      set({ owned, balance: 6_000, shop: 'open' })
      return
    }
    keep('spyda', { owned: new Set(['spyda']), balance: null, trying: null, shop: 'loading' })
    return
  }
  const { data, error } = await supabase.rpc('my_themes')
  if (error) {
    // No signal keeps the look this device remembers; a server without themes cannot have sold one.
    if (notInstalled(error.message)) keep('spyda', { shop: 'off' })
    else set({ shop: 'offline' })
    return
  }
  const row = rowOf(data), owned = ownedOf(row)
  // In the free period any theme can be worn, on this device, without owning it.
  const borrowed = isFreePeriod() && !owned.has(state.chosen)
  keep(borrowed ? state.chosen : isTheme(row?.active) && owned.has(row.active) ? row.active : 'spyda', { owned, balance: row?.wallet_balance ?? null, shop: 'open' })
}

/** Pays for a theme once and puts it on. */
export async function buyTheme(id: ThemeId) {
  const theme = themeById(id)
  if (devPreviewEnabled()) {
    const owned = new Set([...state.owned, id])
    write(PREVIEW_OWNED, [...owned].join(','))
    keep(id, { owned, trying: null, balance: (state.balance ?? 0) - theme.price })
    return
  }
  const { data, error } = await supabase.rpc('buy_theme', { p_theme: id, p_price: theme.price })
  if (error) {
    if (/not enough/i.test(error.message)) throw new Error(`${theme.name} costs ${theme.price.toLocaleString()} credits and your wallet does not have enough. Nothing was charged.`)
    if (notInstalled(error.message)) throw new Error('Themes are not on sale yet. Nothing was charged.')
    if (/price has changed/i.test(error.message)) throw new Error('The price of this theme has changed. Reload Spyda to see the new one. Nothing was charged.')
    // The answer can get lost after the payment went through, so look before saying anything.
    await loadThemes('check')
    if (state.owned.has(id)) { set({ trying: null }); return }
    throw new Error('We could not reach the wallet. Check your connection and try again. You are never charged twice for a theme.')
  }
  const row = rowOf(data)
  keep(id, { owned: ownedOf(row), balance: row?.wallet_balance ?? state.balance, trying: null })
  if (row?.wallet_balance != null) window.dispatchEvent(new CustomEvent('spyda:wallet', { detail: { balance: row.wallet_balance } }))
}

/** Switches to a theme the account owns, on every device it is signed in to. */
export async function wearTheme(id: ThemeId) {
  const before = state.chosen
  keep(id, { trying: null })
  if (devPreviewEnabled() || (isFreePeriod() && !state.owned.has(id))) return
  const { error } = await supabase.rpc('use_theme', { p_theme: id })
  if (error) { keep(before); throw new Error('That theme could not be saved to your account. Check your connection and try again.') }
}
