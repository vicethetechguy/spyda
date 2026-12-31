import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check } from './icons'
import { extractPalette } from '../../lib/image-colors'
import { hexToHsv, hsvToHex, isFullHex, normalizeHex, type Hsv } from '../../lib/color-code'
import { portalHost } from '../../lib/portal-host'
import { useSheetDrag } from '../../lib/useSheetDrag'

/**
 * Spyda's colour card, used everywhere a colour is chosen instead of the one
 * the phone or browser draws. It has a hex code box, the shade square and hue
 * bar, an eyedropper, the colours already in this design, the colours of every
 * picture in it, recent colours and ready ones. Beside the swatch on a
 * computer; a sheet from the bottom on a phone.
 *
 * <ColorSwatch> is the button alone; <ColorInput> adds a typed hex code.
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

const EDGE = 'inset 0 0 0 1px rgba(255,255,255,0.1)'
const NONE = 'repeating-conic-gradient(#3a3b3f 0 25%, #222326 0 50%) 50% / 8px 8px'
const isDark = (hex: string) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 < 150 }

function Swatch({ color, active, onClick, label }: { color: string; active?: boolean; onClick: () => void; label?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label ?? color} title={label ?? color} aria-pressed={Boolean(active)}
      className="grid h-9 w-9 shrink-0 place-items-center rounded-full transition-transform active:scale-90 sm:h-8 sm:w-8" style={{ background: color, boxShadow: EDGE }}>
      {active ? <Check className="h-4 w-4" style={{ color: isDark(color) ? '#fff' : '#000' }} /> : null}
    </button>
  )
}

function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="mb-2 mt-4 flex items-center justify-between"><p className="text-[12px] font-semibold text-foreground/90 sm:text-[11px]">{children}</p>{action}</div>
}

/** A hex box: a full code applies as it is typed; a short one or a colour name on Enter or leaving. */
function HexText({ value, onPick, label, className = '', autoFocus, onFocus, placeholder = '#FFFFFF' }: { placeholder?: string; value: string | null; onPick: (hex: string) => void; label: string; className?: string; autoFocus?: boolean; onFocus?: () => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    const next = parseColor(draft)
    if (next && next !== value) onPick(next)
    setDraft(null)
  }
  return (
    <input
      type="text"
      autoFocus={autoFocus}
      value={draft ?? value ?? ''}
      placeholder={placeholder}
      onFocus={event => { onFocus?.(); event.currentTarget.select() }}
      onChange={event => { setDraft(event.target.value); if (isFullHex(event.target.value)) onPick(normalizeHex(event.target.value)!) }}
      onBlur={commit}
      onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); commit(); event.currentTarget.select() } }}
      aria-label={label}
      autoCapitalize="characters"
      autoCorrect="off"
      autoComplete="off"
      spellCheck={false}
      enterKeyHint="done"
      maxLength={24}
      className={`min-w-0 bg-transparent font-mono uppercase outline-none placeholder:text-muted-foreground/60 ${className}`}
    />
  )
}

const isPhone = () => window.innerWidth < 640

function ColorCard({ value, onChange, onClose, allowNone, trigger, title }: { value: string | null; onChange: (hex: string | null) => void; onClose: () => void; allowNone?: boolean; trigger: HTMLElement; title: string }) {
  const sources = useContext(ColorSourcesContext)
  const card = useRef<HTMLDivElement | null>(null)
  const [hsv, setHsvState] = useState<Hsv>(() => hexToHsv(value ?? '#FFFFFF'))
  const hsvRef = useRef(hsv)
  const setHsv = (next: Hsv) => { hsvRef.current = next; setHsvState(next) }
  const current = hsvToHex(hsv)
  const [none, setNone] = useState(!value)
  const [allPhotos, setAllPhotos] = useState(false)
  const [recent, setRecent] = useState(readRecent)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)
  const [phone, setPhone] = useState(isPhone)
  /** How much of the screen the phone's keyboard covers. */
  const [keyboard, setKeyboard] = useState(0)
  const sheet = useSheetDrag(onClose, phone)

  // Undo, or another control, changed the colour while the card is open.
  useEffect(() => {
    setNone(!value)
    if (value && value !== hsvToHex(hsvRef.current)) setHsv(hexToHsv(value))
  }, [value])

  // Next to the swatch, kept on screen.
  useLayoutEffect(() => {
    const put = () => {
      setPhone(isPhone())
      const view = window.visualViewport
      setKeyboard(view ? Math.max(0, window.innerHeight - view.height - view.offsetTop) : 0)
      const height = card.current?.offsetHeight ?? 520, width = 292, anchor = trigger.getBoundingClientRect()
      const left = anchor.left - width - 10 > 8 ? anchor.left - width - 10 : Math.min(window.innerWidth - width - 8, anchor.right + 10)
      setPlace({ left, top: Math.max(8, Math.min(anchor.top - 40, window.innerHeight - height - 8)) })
    }
    put()
    window.addEventListener('resize', put)
    window.visualViewport?.addEventListener('resize', put)
    return () => { window.removeEventListener('resize', put); window.visualViewport?.removeEventListener('resize', put) }
  }, [trigger])

  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const target = event.target as Node
      // On a phone the shade takes the tap, so it cannot also press what is underneath.
      if (isPhone()) return
      // The swatch closes the card itself; a second close here would reopen it.
      if (!card.current?.contains(target) && !(trigger.closest('label') ?? trigger).contains(target)) closeRef.current()
    }
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeRef.current(); trigger.focus() } }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', key, true)
    return () => { window.removeEventListener('pointerdown', outside, true); window.removeEventListener('keydown', key, true) }
  }, [trigger])

  const remember = (hex: string) => { pushRecent(hex); setRecent(readRecent()) }
  const pick = (hex: string, keep = true) => {
    if (hex !== hsvToHex(hsvRef.current)) setHsv(hexToHsv(hex))
    setNone(false)
    onChange(hex)
    if (keep) remember(hex)
  }
  const slide = (next: Hsv) => { setHsv(next); setNone(false); onChange(hsvToHex(next)) }

  const dragArea = (event: React.PointerEvent<HTMLDivElement>, kind: 'sv' | 'hue') => {
    const area = event.currentTarget, rect = area.getBoundingClientRect(), id = event.pointerId
    const apply = (x: number, y: number) => {
      const fx = Math.min(1, Math.max(0, (x - rect.left) / rect.width)), fy = Math.min(1, Math.max(0, (y - rect.top) / rect.height))
      slide(kind === 'sv' ? { ...hsvRef.current, s: fx, v: 1 - fy } : { ...hsvRef.current, h: Math.min(359.9, fx * 360) })
    }
    apply(event.clientX, event.clientY)
    const move = (next: PointerEvent) => { if (next.pointerId === id) apply(next.clientX, next.clientY) }
    const up = (next: PointerEvent) => {
      if (next.pointerId !== id) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      remember(hsvToHex(hsvRef.current))
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
  const nudge = (event: React.KeyboardEvent, kind: 'sv' | 'hue') => {
    const x = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0, y = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0
    if (!x && !y) return
    event.preventDefault()
    event.stopPropagation()
    const clamp = (n: number) => Math.min(1, Math.max(0, n)), now = hsvRef.current
    slide(kind === 'sv' ? { ...now, s: clamp(now.s + x * 0.02), v: clamp(now.v + y * 0.02) } : { ...now, h: Math.min(359.9, Math.max(0, now.h + (x + y) * 3)) })
  }

  const eyedrop = async () => {
    const Dropper = (window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper
    if (!Dropper) return
    try { const picked = parseColor((await new Dropper().open()).sRGBHex); if (picked) pick(picked) } catch { /* cancelled */ }
  }
  const canEyedrop = 'EyeDropper' in window

  const design = [...new Set(sources.design.map(color => normalizeHex(color)).filter((color): color is string => Boolean(color)))].slice(0, 14)
  const photos = allPhotos ? sources.photos : sources.photos.slice(0, 3)
  const swatch = (color: string, label?: string, keep = true) => <Swatch key={color} color={color} label={label} active={!none && color === current} onClick={() => pick(color, keep)} />
  const knob = 'pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-[0_1px_5px_rgba(0,0,0,0.5)] sm:h-4 sm:w-4 sm:border-2'

  return createPortal(
    <>
      {phone ? <div aria-hidden onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); onClose() }} className="spyda-color-shade fixed inset-0 z-[1199] bg-black/20" /> : null}
      <div
        ref={card}
        role="dialog"
        aria-label={title}
        className={`fixed z-[1200] flex select-none flex-col overflow-hidden bg-[#1a1b1f] text-foreground shadow-[0_24px_60px_rgba(0,0,0,0.6)] ${phone ? 'spyda-color-sheet inset-x-0 rounded-t-[26px]' : 'spyda-select-menu w-[292px] rounded-[22px]'}`}
        style={phone
          ? { bottom: keyboard, maxHeight: keyboard ? `calc(100dvh - ${keyboard + 12}px)` : '62dvh', transform: sheet.drag ? `translateY(${sheet.drag}px)` : undefined }
          : { left: place?.left ?? -9999, top: place?.top ?? -9999, maxHeight: 'min(660px, calc(100vh - 16px))' }}
        onPointerDown={event => event.stopPropagation()}
        onClick={event => event.stopPropagation()}
        onKeyDown={event => event.stopPropagation()}
      >
        <div className="shrink-0 px-4">
          <div {...sheet.handle} className={phone ? 'touch-none pt-2.5' : 'pt-3.5'}>
          {phone ? <span aria-hidden className="mx-auto mb-2 block h-1 w-10 rounded-full bg-white/20" /> : null}
          <div className="flex items-center justify-between gap-3">
            <h3 className="min-w-0 truncate text-[16px] font-semibold first-letter:uppercase sm:text-[14px]">{title}</h3>
            <button type="button" onClick={onClose} className="h-9 shrink-0 rounded-full bg-primary px-4 text-[13px] font-semibold text-primary-foreground active:scale-95 sm:h-7 sm:px-3 sm:text-[11.5px]">Done</button>
          </div>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <label className="flex h-12 min-w-0 flex-1 items-center gap-2.5 rounded-2xl bg-white/[0.07] px-2.5 focus-within:bg-white/[0.11] sm:h-10 sm:rounded-xl">
              <span className="h-7 w-7 shrink-0 rounded-full sm:h-6 sm:w-6" style={{ background: none ? NONE : current, boxShadow: EDGE }} />
              <span className="shrink-0 text-[12px] font-semibold text-muted-foreground sm:text-[11px]">HEX</span>
              <HexText value={none ? null : current} onPick={pick} label="Hex code or colour name" autoFocus={!phone} className="flex-1 text-[16px] sm:text-[13px]" />
            </label>
            {canEyedrop ? <button type="button" onClick={() => void eyedrop()} aria-label="Eyedropper" title="Eyedropper: pick any colour on screen" className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white/[0.07] hover:bg-white/[0.12] sm:h-10 sm:w-10 sm:rounded-xl"><EyedropGlyph /></button> : null}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-3" style={{ paddingBottom: phone ? 'max(1.25rem, env(safe-area-inset-bottom))' : 16 }}>
          <div
            className="relative h-40 cursor-crosshair touch-none rounded-2xl sm:h-36"
            style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h}, 100%, 50%))` }}
            onPointerDown={event => dragArea(event, 'sv')}
            onKeyDown={event => nudge(event, 'sv')}
            tabIndex={0}
            role="slider"
            aria-label="Shade"
            aria-valuenow={Math.round(hsv.v * 100)}
            aria-valuetext={current}
          >
            <span className={knob} style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: current }} />
          </div>
          {/* The bar is thin; its touch area is not. */}
          <div className="mt-2 cursor-pointer touch-none py-2.5" onPointerDown={event => dragArea(event, 'hue')} onKeyDown={event => nudge(event, 'hue')} tabIndex={0} role="slider" aria-label="Hue" aria-valuemin={0} aria-valuemax={360} aria-valuenow={Math.round(hsv.h)}>
            <div className="relative h-3.5 rounded-full sm:h-3" style={{ background: 'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)' }}>
              <span className={`${knob} top-1/2`} style={{ left: `${(hsv.h / 360) * 100}%`, background: `hsl(${hsv.h}, 100%, 50%)` }} />
            </div>
          </div>

          {design.length || allowNone ? (
            <>
              <SectionTitle>Colours in this design</SectionTitle>
              <div className="flex flex-wrap gap-2">
                {allowNone ? <button type="button" onClick={() => { setNone(true); onChange(null) }} aria-label="No colour" title="No colour" aria-pressed={none} className={`relative h-9 w-9 overflow-hidden rounded-full sm:h-8 sm:w-8 ${none ? 'shadow-[0_0_0_2px_hsl(var(--primary))]' : ''}`} style={{ background: NONE }}><span className="absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 rotate-45 bg-red-400" /></button> : null}
                {design.map(color => swatch(color))}
              </div>
            </>
          ) : null}

          {photos.length ? (
            <>
              <SectionTitle action={sources.photos.length > 3 ? <button type="button" onClick={() => setAllPhotos(all => !all)} className="text-[11px] font-semibold text-primary hover:underline">{allPhotos ? 'Show less' : 'See all'}</button> : undefined}>Photo colours</SectionTitle>
              <div className="space-y-2">
                {photos.map(photo => (
                  <div key={photo.id} className="flex items-center gap-2">
                    <img src={photo.thumb} alt="" title={photo.name} className="h-8 w-8 shrink-0 rounded-lg object-cover" />
                    <div className="flex flex-wrap gap-1.5">{photo.colors.map(color => swatch(color, `${color} from ${photo.name}`))}</div>
                  </div>
                ))}
              </div>
            </>
          ) : null}

          {recent.length ? (
            <>
              <SectionTitle>Recent</SectionTitle>
              <div className="flex flex-wrap gap-2">{recent.slice(0, phone ? 8 : 6).map(color => swatch(color, undefined, false))}</div>
            </>
          ) : null}

          <SectionTitle>Ready colours</SectionTitle>
          <div className="grid grid-cols-6 justify-items-center gap-2.5 sm:justify-items-start sm:gap-2">{DEFAULTS.map(color => swatch(color))}</div>
        </div>
      </div>
    </>,
    portalHost(trigger),
  )
}

function EyedropGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m14.5 5.5 4 4M17 3l4 4-2.5 2.5-4-4L17 3ZM15 7.5 5.5 17 4 20l3-1.5L16.5 9" />
    </svg>
  )
}

type SwatchProps = {
  value: string | null
  onChange: (hex: string | null) => void
  label: string
  allowNone?: boolean
  size?: number
  disabled?: boolean
  className?: string
  /** Called once as the card opens, before any change (one undo step for the whole visit). */
  onOpen?: () => void
}

/**
 * A colour swatch that opens the Spyda colour card: `value` in, `onChange(hex)`
 * out, always #RRGGBB (null for "no colour" when `allowNone`).
 */
export function ColorSwatch({ value, onChange, label, allowNone, size = 28, disabled, className = '', onOpen }: SwatchProps) {
  const [open, setOpen] = useState(false)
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
        aria-expanded={open}
        onClick={() => { if (!open) onOpen?.(); setOpen(!open) }}
        className={`shrink-0 rounded-md transition-[transform,box-shadow] active:scale-95 disabled:opacity-40 ${className}`}
        style={{ width: size, height: size, background: hex ?? NONE, boxShadow: open ? '0 0 0 2px hsl(var(--primary))' : EDGE }}
      />
      {open && button.current ? <ColorCard value={hex} onChange={onChange} onClose={() => setOpen(false)} allowNone={allowNone} trigger={button.current} title={label} /> : null}
    </>
  )
}

/** A swatch and its hex code in one soft box: tap the colour for the card, or type a code. */
export function ColorInput({ value, onChange, label, size = 22, disabled, className = '', onOpen, ...rest }: Omit<SwatchProps, 'allowNone' | 'onChange'> & ({ allowNone?: false; onChange: (hex: string) => void } | { allowNone: true; onChange: (hex: string | null) => void })) {
  const hex = normalizeHex(value || '')
  return (
    <span className={`inline-flex h-8 min-w-0 items-center gap-2 rounded-lg bg-white/[0.06] pl-1.5 pr-2 focus-within:bg-white/[0.1] ${disabled ? 'pointer-events-none opacity-40' : ''} ${className}`}>
      <ColorSwatch value={hex} onChange={next => { if (next) onChange(next); else if (rest.allowNone) (onChange as (hex: null) => void)(null) }} allowNone={rest.allowNone} label={label} size={size} disabled={disabled} onOpen={onOpen} />
      <HexText value={hex} onPick={onChange} placeholder={rest.allowNone ? 'None' : undefined} label={`${label} hex code`} onFocus={onOpen} className="w-[76px] !min-w-[72px] flex-1 sm:!min-w-[54px] !text-[16px] sm:!text-[11.5px]" />
    </span>
  )
}
