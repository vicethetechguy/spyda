import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Search, X } from './icons'
import { extractPalette } from '../../lib/image-colors'

/**
 * Spyda's colour card. A swatch opens a card with: a field that takes a hex
 * code or a colour name, the colours already in this design, the colours of
 * every picture in it (photo colours), recent colours, default colours, and
 * a custom picker (shade square, hue bar, hex box, eyedropper).
 */

export type PhotoPalette = { id: string; name: string; thumb: string; colors: string[] }
export type ColorSources = { design: string[]; photos: PhotoPalette[] }

const ColorSourcesContext = createContext<ColorSources>({ design: [], photos: [] })

export function ColorSourcesProvider({ value, children }: { value: ColorSources; children: ReactNode }) {
  return <ColorSourcesContext.Provider value={value}>{children}</ColorSourcesContext.Provider>
}

const DEFAULTS = [
  '#000000', '#545454', '#737373', '#A6A6A6', '#D9D9D9', '#FFFFFF',
  '#FF3131', '#FF5757', '#FF66C4', '#CB6CE6', '#8C52FF', '#5E17EB',
  '#0097B2', '#0CC0DF', '#5CE1E6', '#38B6FF', '#5271FF', '#004AAD',
  '#00BF63', '#7ED957', '#C1FF72', '#FFDE59', '#FFBD59', '#FF914D',
  '#9DFAB0', '#12866F', '#0B1210', '#F7F3EA', '#5B2C12', '#E8590C',
]

const RECENT_KEY = 'spyda.recentColors'

/* ── colour maths ─────────────────────────────────────────────────── */

export function normalizeHex(value: string): string | null {
  const raw = value.trim().replace(/^#/, '')
  if (/^[0-9a-f]{3}$/i.test(raw)) return `#${raw.split('').map(c => c + c).join('').toUpperCase()}`
  if (/^[0-9a-f]{6}$/i.test(raw)) return `#${raw.toUpperCase()}`
  if (/^[0-9a-f]{8}$/i.test(raw)) return `#${raw.slice(0, 6).toUpperCase()}`
  return null
}

/** Any CSS colour (names, rgb(), hsl(), hex) as #RRGGBB, via the browser's own parser. */
function parseColor(value: string): string | null {
  const hex = normalizeHex(value)
  if (hex) return hex
  const probe = document.createElement('canvas').getContext('2d')
  if (!probe || !value.trim()) return null
  probe.fillStyle = '#010203'
  probe.fillStyle = value.trim().toLowerCase()
  const result = String(probe.fillStyle)
  if (result === '#010203' && value.trim().toLowerCase() !== '#010203') return null
  if (result.startsWith('#')) return result.toUpperCase()
  const match = result.match(/\d+(\.\d+)?/g)
  if (!match) return null
  return `#${match.slice(0, 3).map(n => Math.round(Number(n)).toString(16).padStart(2, '0')).join('').toUpperCase()}`
}

function hexToHsv(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  let h = 0
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max }
}

function hsvToHex(h: number, s: number, v: number) {
  const f = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)) }
  return `#${[f(5), f(3), f(1)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('').toUpperCase()}`
}

function readRecent(): string[] {
  try { const list = JSON.parse(window.localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(list) ? list.filter(item => normalizeHex(String(item))) : [] } catch { return [] }
}
function pushRecent(hex: string) {
  try { window.localStorage.setItem(RECENT_KEY, JSON.stringify([hex, ...readRecent().filter(item => item !== hex)].slice(0, 12))) } catch { /* storage off */ }
}

/** Palettes of loaded pictures (memoised per image). */
export function usePhotoPalettes(pictures: Array<{ id: string; name: string; image: HTMLImageElement | null | undefined }>): PhotoPalette[] {
  return useMemo(() => pictures
    .filter(picture => picture.image && picture.image.complete && picture.image.naturalWidth)
    .map(picture => ({ id: picture.id, name: picture.name, thumb: picture.image!.src, colors: extractPalette(picture.image!, 6).map(color => color.hex) }))
    .filter(palette => palette.colors.length), [pictures])
}

/** Loads pictures from URLs, then gives their palettes (for places that hold URLs, like Studio). */
export function usePhotoPalettesFromUrls(items: Array<{ id: string; name: string; url: string | undefined }>): PhotoPalette[] {
  const key = items.map(item => `${item.id}:${item.url}`).join('|')
  const [images, setImages] = useState<Record<string, HTMLImageElement>>({})
  useEffect(() => {
    let active = true
    for (const item of items) {
      if (!item.url || images[item.url]) continue
      const image = new Image()
      image.onload = () => { if (active) setImages(current => ({ ...current, [item.url!]: image })) }
      image.src = item.url
    }
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the list's content
  }, [key])
  const pictures = useMemo(() => items.map(item => ({ id: item.id, name: item.name, image: item.url ? images[item.url] : null })), [images, items])
  return usePhotoPalettes(pictures)
}

/* ── the card ─────────────────────────────────────────────────────── */

function Swatch({ color, active, onClick, label }: { color: string; active?: boolean; onClick: () => void; label?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label ?? color} title={label ?? color} className={`h-8 w-8 shrink-0 rounded-full ring-inset transition-transform hover:scale-110 ${active ? 'ring-[3px] ring-primary ring-offset-2 ring-offset-[#15161a]' : 'ring-1 ring-white/15'}`} style={{ background: color }} />
  )
}

function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="mb-2 mt-3 flex items-center justify-between"><p className="text-[11px] font-semibold text-foreground/90">{children}</p>{action}</div>
}

function ColorCard({ value, onChange, onClose, allowNone, anchor }: { value: string | null; onChange: (hex: string | null) => void; onClose: () => void; allowNone?: boolean; anchor: DOMRect }) {
  const sources = useContext(ColorSourcesContext)
  const card = useRef<HTMLDivElement | null>(null)
  const current = normalizeHex(value || '') ?? '#FFFFFF'
  const [hsv, setHsv] = useState(() => hexToHsv(current))
  const hsvRef = useRef(hsv)
  hsvRef.current = hsv
  const [query, setQuery] = useState('')
  const [hexDraft, setHexDraft] = useState(current)
  const [allPhotos, setAllPhotos] = useState(false)
  const [recent, setRecent] = useState(readRecent)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)

  useEffect(() => { setHexDraft(current) }, [current])

  // Next to the swatch, kept on screen.
  useLayoutEffect(() => {
    const height = card.current?.offsetHeight ?? 520
    const width = 292
    const left = anchor.left - width - 10 > 8 ? anchor.left - width - 10 : Math.min(window.innerWidth - width - 8, anchor.right + 10)
    const top = Math.min(Math.max(8, anchor.top - 40), window.innerHeight - height - 8)
    setPlace({ left, top })
  }, [anchor])

  useEffect(() => {
    const outside = (event: PointerEvent) => { if (!card.current?.contains(event.target as Node)) onClose() }
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', key, true)
    return () => { window.removeEventListener('pointerdown', outside, true); window.removeEventListener('keydown', key, true) }
  }, [onClose])

  const pick = useCallback((hex: string, remember = true) => {
    const next = normalizeHex(hex)
    if (!next) return
    onChange(next)
    setHsv(hexToHsv(next))
    if (remember) { pushRecent(next); setRecent(readRecent()) }
  }, [onChange])

  const dragArea = (event: React.PointerEvent<HTMLDivElement>, kind: 'sv' | 'hue') => {
    const rect = event.currentTarget.getBoundingClientRect()
    const apply = (x: number, y: number) => {
      const fx = Math.min(1, Math.max(0, (x - rect.left) / rect.width)), fy = Math.min(1, Math.max(0, (y - rect.top) / rect.height))
      const current = hsvRef.current
      const next = kind === 'sv' ? { ...current, s: fx, v: 1 - fy } : { ...current, h: fx * 360 }
      hsvRef.current = next
      setHsv(next)
      onChange(hsvToHex(next.h, next.s, next.v))
    }
    apply(event.clientX, event.clientY)
    const move = (moveEvent: PointerEvent) => apply(moveEvent.clientX, moveEvent.clientY)
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); const { h, s, v } = hsvRef.current; pushRecent(hsvToHex(h, s, v)); setRecent(readRecent()) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const eyedrop = async () => {
    const Dropper = (window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper
    if (!Dropper) return
    try { const result = await new Dropper().open(); pick(result.sRGBHex) } catch { /* cancelled */ }
  }
  const canEyedrop = typeof window !== 'undefined' && 'EyeDropper' in window

  const queryColor = query ? parseColor(query) : null
  const design = [...new Set(sources.design.map(color => normalizeHex(color)).filter((color): color is string => Boolean(color)))].slice(0, 14)
  const photos = allPhotos ? sources.photos : sources.photos.slice(0, 3)

  return createPortal(
    <div
      ref={card}
      role="dialog"
      aria-label="Colour"
      className="spyda-select-menu fixed z-[1200] flex max-h-[min(640px,calc(100vh-16px))] w-[292px] flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#15161a] text-foreground shadow-[0_24px_60px_rgba(0,0,0,0.6)] backdrop-blur-xl"
      style={{ left: place?.left ?? -9999, top: place?.top ?? -9999 }}
      onPointerDown={event => event.stopPropagation()}
    >
      <div className="flex items-center justify-between px-4 pb-2 pt-3.5">
        <h3 className="text-[14px] font-semibold">Colour</h3>
        <button type="button" onClick={onClose} aria-label="Close colour card" className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"><X className="h-4 w-4" /></button>
      </div>
      <div className="px-4">
        <label className="flex h-10 items-center gap-2 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 focus-within:border-primary/50">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter' && queryColor) { pick(queryColor); setQuery('') } }}
            placeholder='Try "blue" or "#00C4CC"'
            aria-label="Type a colour name or hex code"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent text-[12px] outline-none placeholder:text-muted-foreground/70"
          />
          {queryColor ? <button type="button" onClick={() => { pick(queryColor); setQuery('') }} className="flex shrink-0 items-center gap-1.5 rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-semibold hover:bg-white/[0.14]"><span className="h-3.5 w-3.5 rounded-full ring-1 ring-white/20" style={{ background: queryColor }} />{queryColor}</button> : null}
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3">
        <SectionTitle>Colours in this design</SectionTitle>
        <div className="flex flex-wrap gap-2">
          {allowNone ? <button type="button" onClick={() => onChange(null)} aria-label="No colour" title="No colour" className={`relative h-8 w-8 overflow-hidden rounded-full ring-1 ring-inset ring-white/20 ${value ? '' : 'ring-[3px] ring-primary'}`} style={{ background: 'repeating-conic-gradient(#3a3b3f 0 25%, #222326 0 50%) 50% / 8px 8px' }}><span className="absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 rotate-45 bg-red-400" /></button> : null}
          {canEyedrop ? <button type="button" onClick={() => void eyedrop()} aria-label="Pick a colour from the screen" title="Eyedropper: pick any colour on screen" className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] ring-1 ring-inset ring-white/15 hover:bg-white/[0.12]"><EyedropGlyph /></button> : null}
          {design.map(color => <Swatch key={color} color={color} active={color === current && Boolean(value)} onClick={() => pick(color)} />)}
          {!design.length ? <p className="text-[11px] text-muted-foreground">Colours you use will show here.</p> : null}
        </div>

        {sources.photos.length ? (
          <>
            <SectionTitle action={sources.photos.length > 3 ? <button type="button" onClick={() => setAllPhotos(all => !all)} className="text-[11px] font-semibold text-primary hover:underline">{allPhotos ? 'Show less' : 'See all'}</button> : undefined}>Photo colours</SectionTitle>
            <div className="space-y-2">
              {photos.map(photo => (
                <div key={photo.id} className="flex items-center gap-2">
                  <img src={photo.thumb} alt="" title={photo.name} className="h-8 w-8 shrink-0 rounded-lg object-cover ring-1 ring-white/15" />
                  <div className="flex flex-wrap gap-1.5">
                    {photo.colors.map(color => <Swatch key={color} color={color} active={color === current && Boolean(value)} onClick={() => pick(color)} label={`${color} from ${photo.name}`} />)}
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : null}

        {recent.length ? (
          <>
            <SectionTitle>Recent</SectionTitle>
            <div className="flex flex-wrap gap-2">{recent.slice(0, 7).map(color => <Swatch key={color} color={color} active={color === current && Boolean(value)} onClick={() => pick(color, false)} />)}</div>
          </>
        ) : null}

        <SectionTitle>Default colours</SectionTitle>
        <div className="grid grid-cols-6 gap-2">{DEFAULTS.map(color => <Swatch key={color} color={color} active={color === current && Boolean(value)} onClick={() => pick(color)} />)}</div>

        <SectionTitle>Custom colour</SectionTitle>
        <div
          className="relative h-36 cursor-crosshair overflow-hidden rounded-xl"
          style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h}, 100%, 50%))` }}
          onPointerDown={event => dragArea(event, 'sv')}
          aria-label="Shade"
          role="slider"
          aria-valuetext={current}
        >
          <span className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: current }} />
        </div>
        <div
          className="relative mt-3 h-3 cursor-pointer rounded-full"
          style={{ background: 'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)' }}
          onPointerDown={event => dragArea(event, 'hue')}
          aria-label="Hue"
          role="slider"
          aria-valuenow={Math.round(hsv.h)}
        >
          <span className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]" style={{ left: `${(hsv.h / 360) * 100}%`, background: `hsl(${hsv.h}, 100%, 50%)` }} />
        </div>
        <div className="mt-3 flex items-center gap-2">
          <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-xl border border-white/[0.1] bg-white/[0.04] px-2.5 focus-within:border-primary/60">
            <span className="h-6 w-6 shrink-0 rounded-full ring-1 ring-white/20" style={{ background: current }} />
            <input
              value={hexDraft}
              onChange={event => { setHexDraft(event.target.value); const next = normalizeHex(event.target.value); if (next) { onChange(next); setHsv(hexToHsv(next)) } }}
              onBlur={() => { const next = normalizeHex(hexDraft); if (next) { pushRecent(next); setRecent(readRecent()) } else setHexDraft(current) }}
              onKeyDown={event => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur() }}
              onFocus={event => event.currentTarget.select()}
              aria-label="Hex code"
              spellCheck={false}
              maxLength={7}
              className="min-w-0 flex-1 bg-transparent font-mono text-[13px] uppercase outline-none"
            />
          </label>
          {canEyedrop ? <button type="button" onClick={() => void eyedrop()} aria-label="Eyedropper" title="Eyedropper: pick any colour on screen" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.1]"><EyedropGlyph /></button> : null}
        </div>
      </div>
    </div>,
    document.body,
  )
}

function EyedropGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m14.5 5.5 4 4M17 3l4 4-2.5 2.5-4-4L17 3ZM15 7.5 5.5 17 4 20l3-1.5L16.5 9" />
    </svg>
  )
}

/**
 * A colour swatch that opens the Spyda colour card. Drop-in for a native
 * colour input: `value` in, `onChange(hex)` out (null for "no colour" when
 * `allowNone`).
 */
export function ColorSwatch({ value, onChange, label, allowNone, size = 28, disabled, className = '' }: {
  value: string | null
  onChange: (hex: string | null) => void
  label: string
  allowNone?: boolean
  size?: number
  disabled?: boolean
  className?: string
}) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null)
  const button = useRef<HTMLButtonElement | null>(null)
  const hex = normalizeHex(value || '')
  return (
    <>
      <button
        ref={button}
        type="button"
        disabled={disabled}
        aria-label={label}
        title={`${label}${hex ? ` · ${hex}` : ''}`}
        aria-haspopup="dialog"
        aria-expanded={Boolean(anchor)}
        onClick={() => setAnchor(anchor ? null : button.current!.getBoundingClientRect())}
        className={`shrink-0 rounded-md ring-1 ring-inset transition-shadow disabled:opacity-40 ${anchor ? 'ring-2 ring-primary' : 'ring-white/20 hover:ring-white/40'} ${className}`}
        style={{ width: size, height: size, background: hex ?? 'repeating-conic-gradient(#3a3b3f 0 25%, #222326 0 50%) 50% / 8px 8px' }}
      />
      {anchor ? <ColorCard value={hex} onChange={onChange} onClose={() => setAnchor(null)} allowNone={allowNone} anchor={anchor} /> : null}
    </>
  )
}
