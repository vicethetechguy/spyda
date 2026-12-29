import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Search, X } from '../ui/icons'
import {
  FLYER_ELEMENTS, SHAPES, findShape, shapePreviewPoints,
  type FlyerElement, type LibraryShape,
} from '../../lib/shape-library'
import { maskShapes } from '../../lib/photo-masks'
import { ELEMENT_ICONS, type ElementIcon } from '../../lib/element-icons.generated'
import { PHOTO_GRIDS, type PhotoGrid } from '../../lib/photo-grids'
import { GLOW_PRESETS } from '../../lib/color-glow'
import { GlowSwatch } from './GlowPanel'
import type { MyElement } from '../../lib/my-elements'
import DesignBrowser from './DesignBrowser'
import { ELEMENT_ACCEPT } from '../../lib/element-zip'

const RECENT_KEY = 'spyda.recentShapes'

function readRecent(): string[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(RECENT_KEY) || '[]')
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string' && Boolean(findShape(id))).slice(0, 8) : []
  } catch {
    return []
  }
}

export function ShapeGlyph({ item, fill = 'currentColor', className = '' }: { item: LibraryShape; fill?: string; className?: string }) {
  const { width, points } = shapePreviewPoints(item)
  const pad = 6
  const viewBox = `${-pad} ${-pad} ${width + pad * 2} ${100 + pad * 2}`
  const stroke = item.open || item.native === 'line'
  return (
    <svg viewBox={viewBox} aria-hidden="true" className={className} preserveAspectRatio="xMidYMid meet">
      {item.native === 'ellipse' ? (
        <ellipse cx={width / 2} cy={50} rx={width / 2} ry={50} fill={fill} />
      ) : item.native === 'rect' || item.native === 'rounded' ? (
        <rect width={width} height={100} rx={item.native === 'rounded' ? 18 : 0} fill={fill} />
      ) : stroke ? (
        <polyline points={points} fill="none" stroke={fill} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <polygon points={points} fill={fill} />
      )}
    </svg>
  )
}

/** A flyer element's picture in the picker: its shape with the words on it. */
function ElementGlyph({ element }: { element: FlyerElement }) {
  const item = findShape(element.shapeId)
  if (!item) return null
  const box = element.textBox ?? { x: 0.1, y: 0.1, width: 0.8, height: 0.8 }
  const lines = element.text.split('\n')
  return (
    <span className="relative block h-full w-full">
      <ShapeGlyph item={item} fill={element.fill} className="absolute inset-0 h-full w-full" />
      <span
        className="absolute flex flex-col items-center justify-center text-center font-bold leading-none"
        style={{
          // The glyph is letterboxed in its square; place the words by the shape's own box.
          left: `${50 - 50 * Math.min(1, item.aspect) + box.x * 100 * Math.min(1, item.aspect)}%`,
          width: `${box.width * 100 * Math.min(1, item.aspect)}%`,
          top: `${50 - 50 / Math.max(1, item.aspect) + (box.y * 100) / Math.max(1, item.aspect)}%`,
          height: `${(box.height * 100) / Math.max(1, item.aspect)}%`,
          color: element.textColor,
          fontSize: `${Math.max(5, Math.min(11, 30 / Math.max(...lines.map(line => line.length)) * Math.min(1.4, item.aspect)))}px`,
        }}
      >
        {lines.map(line => <span key={line}>{line}</span>)}
      </span>
    </span>
  )
}

type ShapesPanelProps = {
  onInsert: (item: LibraryShape, color: string) => void
  onInsertElement: (element: FlyerElement) => void
  /** A photo frame: choose a picture, which goes in cut to this shape. */
  onPhotoFrame?: (item: LibraryShape) => void
  onInsertIcon?: (icon: ElementIcon, color: string) => void
  onInsertGrid?: (grid: PhotoGrid) => void
  /** A colour glow: soft clouds of colour that spill across the design. */
  onInsertGlow?: (colors: string[], name: string) => void
  /** The user's saved elements, and uploading pictures, or a zip of them, as new ones. */
  myElements?: MyElement[]
  onInsertMine?: (element: MyElement) => void
  onUploadMine?: (files: File[]) => void
  /** How the latest upload is going, or how it went. */
  uploadStatus?: { tone: string; text: string } | null
  onRemoveMine?: (element: MyElement) => void
  /** Adds the Browser beside Elements: pictures brought in from design sites go here. */
  onPicture?: (file: File) => void | Promise<void>
  startOn?: 'elements' | 'browser'
  /** Outside the canvas editor: above everything, with a colour for shapes, and how the last pick went. */
  floating?: boolean
  result?: { text: string; bad?: boolean } | null
  onClose: () => void
}

type Kind = 'mine' | 'glows' | 'shapes' | 'icons' | 'badges' | 'dividers' | 'frames' | 'grids' | 'flyer'
type Entry = { key: string; kind: Kind; name: string; search: string; wide?: boolean; glyph: ReactNode; insert: () => void; remove?: () => void }

const KINDS: Array<{ id: Kind; label: string }> = [
  { id: 'mine', label: 'My elements' },
  { id: 'glows', label: 'Colour glows' },
  { id: 'shapes', label: 'Shapes' },
  { id: 'icons', label: 'Icons' },
  { id: 'badges', label: 'Badges' },
  { id: 'dividers', label: 'Dividers' },
  { id: 'frames', label: 'Photo frames' },
  { id: 'grids', label: 'Grids' },
  { id: 'flyer', label: 'Flyer pieces' },
]
const ICON_COLOURS = [['#0b1210', 'Dark'], ['#ffffff', 'White'], ['#7cf08a', 'Green'], ['#f5b942', 'Gold'], ['#ef4444', 'Red']] as const
const FAVOURITES_KEY = 'spyda.favouriteElements'

function readFavourites(): string[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(FAVOURITES_KEY) || '[]')
    return Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === 'string').slice(0, 200) : []
  } catch {
    return []
  }
}

/** A five-point star, outlined or filled, for favourites. */
function Star({ className, fill }: { className?: string; fill: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path d="M12 2.8l2.8 5.7 6.3.9-4.55 4.43 1.07 6.27L12 17.15 6.38 20.1l1.07-6.27L2.9 9.4l6.3-.9z" fill={fill} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  )
}

function FrameGlyph({ item }: { item: LibraryShape }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className="h-full w-full">
      <defs>
        <linearGradient id={`frame-${item.id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#9dfab0" /><stop offset="0.55" stopColor="#38bdf8" /><stop offset="1" stopColor="#7c5cff" />
        </linearGradient>
      </defs>
      <g transform={`translate(${50 - 44 * Math.min(1, item.aspect)} ${50 - 44 / Math.max(1, item.aspect)}) scale(${0.88 * Math.min(1, item.aspect)} ${0.88 / Math.max(1, item.aspect)})`}>
        <polygon points={item.points.map(([x, y]) => `${x * 100},${y * 100}`).join(' ')} fill={`url(#frame-${item.id})`} />
      </g>
      <g fill="#ffffff" opacity="0.85"><circle cx="38" cy="40" r="5" /><path d="M24 70 40 52l10 10 9-8 17 16Z" /></g>
    </svg>
  )
}

/** A divider drawn at its real, thin proportions across the tile. */
function DividerGlyph({ item }: { item: LibraryShape }) {
  const band = Math.max(3, Math.min(14, 120 / item.aspect))
  const points = item.points.map(([x, y]) => `${4 + x * 92},${20 - band / 2 + y * band}`).join(' ')
  return (
    <svg viewBox="0 0 100 40" aria-hidden="true" className="h-full w-full">
      {item.open || item.native === 'line'
        ? <polyline points={item.native === 'line' ? '4,20 96,20' : points} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        : <polygon points={points} fill="currentColor" />}
    </svg>
  )
}

function GridGlyph({ grid }: { grid: PhotoGrid }) {
  const w = grid.aspect >= 1 ? 88 : 88 * grid.aspect, h = grid.aspect >= 1 ? 88 / grid.aspect : 88
  const x0 = (100 - w) / 2, y0 = (100 - h) / 2
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className="h-full w-full">
      {grid.cells.map(([x, y, cw, ch], i) => (
        <rect key={i} x={x0 + x * w + 1.5} y={y0 + y * h + 1.5} width={Math.max(1, cw * w - 3)} height={Math.max(1, ch * h - 3)} rx="3" fill="currentColor" opacity={0.35 + ((i * 37) % 50) / 100} />
      ))}
    </svg>
  )
}

/**
 * Elements: shapes, icons, badges, dividers, photo frames, photo grids and
 * ready-made flyer pieces in one searchable library. Star anything to keep
 * it under Favourites.
 */
export default function ShapesPanel({ onInsert, onInsertElement, onPhotoFrame, onInsertIcon, onInsertGrid, onInsertGlow, myElements = [], onInsertMine, onUploadMine, uploadStatus, onRemoveMine, onPicture, startOn = 'elements', floating = false, result, onClose }: ShapesPanelProps) {
  const [query, setQuery] = useState('')
  const [view, setView] = useState(startOn)
  const [kind, setKind] = useState<Kind | 'all' | 'favourites'>('all')
  const [favourites, setFavourites] = useState<string[]>(() => (typeof window === 'undefined' ? [] : readFavourites()))
  const [recent, setRecent] = useState<string[]>(() => (typeof window === 'undefined' ? [] : readRecent()))
  const [iconColour, setIconColour] = useState<string>(floating ? '#7cf08a' : ICON_COLOURS[0][0])
  const panelRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const uploadRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => { if (window.matchMedia('(hover: hover)').matches) searchRef.current?.focus() }, [])
  // On desktop the library opens just right of the tool rail, however wide the rail is.
  const [left, setLeft] = useState<number | null>(null)
  useEffect(() => {
    const rail = floating ? null : document.querySelector('[data-shapes-toggle]')?.closest('nav')
    const update = () => {
      const box = rail?.getBoundingClientRect()
      setLeft(window.innerWidth >= 1024 && box && box.width > 0 ? Math.round(box.right + 8) : null)
    }
    update()
    const observer = rail ? new ResizeObserver(update) : null
    if (rail) observer?.observe(rail)
    window.addEventListener('resize', update)
    return () => { observer?.disconnect(); window.removeEventListener('resize', update) }
  }, [floating])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    // The click that brings the person back from another window should not close what they came back to.
    let returned = -1000
    const onFocus = () => { returned = performance.now() }
    const onDown = (event: PointerEvent) => {
      if (performance.now() - returned < 400) return
      const target = event.target as Node | null
      if (panelRef.current && target && !panelRef.current.contains(target) && !(target as HTMLElement).closest?.('[data-shapes-toggle]')) onClose()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('focus', onFocus)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('focus', onFocus) }
  }, [onClose])

  const pickShape = (item: LibraryShape) => {
    const next = [item.id, ...recent.filter(id => id !== item.id)].slice(0, 8)
    setRecent(next)
    try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(next)) } catch { /* a full store just forgets recents */ }
    onInsert(item, iconColour)
  }
  const toggleFavourite = (key: string) => setFavourites(current => {
    const next = current.includes(key) ? current.filter(item => item !== key) : [key, ...current]
    try { window.localStorage.setItem(FAVOURITES_KEY, JSON.stringify(next)) } catch { /* favourites are a convenience */ }
    return next
  })

  const entries = useMemo<Entry[]>(() => {
    const shapeEntry = (item: LibraryShape, as: Kind): Entry => ({
      key: `shape:${item.id}`, kind: as, name: item.name, search: `${item.name} ${item.keywords ?? ''} ${item.category}`, wide: item.aspect >= 4,
      glyph: as === 'dividers' || item.category === 'lines' ? <DividerGlyph item={item} /> : <ShapeGlyph item={item} className="h-full w-full" />, insert: () => pickShape(item),
    })
    return [
      ...(onUploadMine ? [{
        key: 'mine:upload', kind: 'mine' as const, name: 'elements from pictures or a zip file', search: 'upload my element sticker logo png svg zip pack',
        glyph: <span className="flex h-full w-full flex-col items-center justify-center gap-0.5 rounded-lg border border-dashed border-current/40 text-[9.5px] font-semibold leading-tight"><span className="text-[18px] font-bold leading-none">+</span>Upload or zip</span>,
        insert: () => uploadRef.current?.click(),
      }] : []),
      ...(onInsertMine ? myElements.map((element): Entry => ({
        key: `mine:${element.id}`, kind: 'mine', name: element.name, search: `${element.name} my element saved mine`,
        glyph: element.preview
          ? <img src={element.preview} alt="" className="h-full w-full object-contain" draggable={false} />
          : <span className="grid h-full w-full place-items-center text-[9px] text-muted-foreground">{element.name}</span>,
        insert: () => onInsertMine(element),
        remove: onRemoveMine ? () => onRemoveMine(element) : undefined,
      })) : []),
      ...(onInsertGlow ? GLOW_PRESETS.map((preset): Entry => ({
        key: `glow:${preset.id}`, kind: 'glows', name: `${preset.name} glow`, search: `${preset.name} colour color glow gradient aura blur light haze mesh`,
        glyph: <GlowSwatch colors={preset.colors} className="h-full w-full" />, insert: () => onInsertGlow(preset.colors, preset.name),
      })) : []),
      ...SHAPES.filter(item => !['badges', 'dividers', 'frames'].includes(item.category)).map(item => shapeEntry(item, 'shapes')),
      ...(onInsertIcon ? ELEMENT_ICONS.map((icon): Entry => ({
        key: `icon:${icon.id}`, kind: 'icons', name: icon.name, search: `${icon.name} ${icon.tags} icon`,
        glyph: <svg viewBox="0 0 24 24" aria-hidden="true" className="h-full w-full" dangerouslySetInnerHTML={{ __html: icon.svg }} />,
        insert: () => onInsertIcon(icon, iconColour),
      })) : []),
      ...SHAPES.filter(item => item.category === 'badges').map(item => shapeEntry(item, 'badges')),
      ...SHAPES.filter(item => item.category === 'dividers' || item.category === 'frames').map(item => shapeEntry(item, item.category === 'frames' ? 'shapes' : 'dividers')),
      ...(onPhotoFrame ? maskShapes().map((item): Entry => ({
        key: `frame:${item.id}`, kind: 'frames', name: `${item.name} frame`, search: `${item.name} photo frame picture mask ${item.keywords ?? ''}`,
        glyph: <FrameGlyph item={item} />, insert: () => onPhotoFrame(item),
      })) : []),
      ...(onInsertGrid ? PHOTO_GRIDS.map((grid): Entry => ({
        key: `grid:${grid.id}`, kind: 'grids', name: grid.name, search: `${grid.name} ${grid.keywords} grid photo layout collage`,
        glyph: <GridGlyph grid={grid} />, insert: () => onInsertGrid(grid),
      })) : []),
      ...FLYER_ELEMENTS.map((element): Entry => ({
        key: `flyer:${element.id}`, kind: 'flyer', name: element.name, search: `${element.name} ${element.text} badge sticker label flyer`, wide: true,
        glyph: <ElementGlyph element={element} />, insert: () => onInsertElement(element),
      })),
    ]
    // pickShape reads `recent`; rebuilding on it keeps recents in order.
  }, [onInsertIcon, onPhotoFrame, onInsertGrid, onInsertElement, onInsertGlow, onInsertMine, onUploadMine, onRemoveMine, myElements, iconColour, recent]) // eslint-disable-line react-hooks/exhaustive-deps

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const matching = words.length ? entries.filter(entry => words.every(word => entry.search.toLowerCase().includes(word))) : entries
  const byKey = new Map(entries.map(entry => [entry.key, entry]))
  const favouriteEntries = favourites.map(key => byKey.get(key)).filter((entry): entry is Entry => Boolean(entry))
  const recentEntries = recent.map(id => byKey.get(`shape:${id}`)).filter((entry): entry is Entry => Boolean(entry))
  const kinds = KINDS.filter(item => entries.some(entry => entry.kind === item.id))
  const showIcons = floating ? !['glows', 'flyer', 'mine'].includes(kind) : kind === 'icons' || (kind === 'all' && (words.length ? matching.some(entry => entry.kind === 'icons') : false))

  const tile = (entry: Entry) => {
    const starred = favourites.includes(entry.key)
    return (
      <div key={entry.key} className={`group relative ${entry.wide ? 'col-span-2' : ''}`}>
        <button
          type="button"
          onClick={entry.insert}
          title={entry.name}
          aria-label={`Add ${entry.name}`}
          className={`grid w-full place-items-center rounded-xl bg-white/[0.03] p-2 ring-1 ring-white/[0.04] transition-colors hover:bg-primary/[0.12] hover:ring-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${entry.wide ? 'aspect-[2/1]' : 'aspect-square'} ${entry.kind === 'icons' ? 'p-3 text-foreground/90 hover:text-primary' : 'text-[#9dfab0] hover:text-primary'}`}
        >
          <span className="block h-full w-full transition-transform duration-200 group-hover:scale-110">{entry.glyph}</span>
        </button>
        {entry.remove ? (
          <button type="button" onClick={entry.remove} aria-label={`Delete ${entry.name} from My elements`} title="Delete from My elements"
            className="absolute right-0.5 top-0.5 grid h-5 w-5 place-items-center rounded-full bg-black/60 text-white/85 opacity-0 transition-opacity hover:text-red-300 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
            <X className="h-3 w-3" />
          </button>
        ) : entry.kind === 'mine' ? null : <button
          type="button"
          onClick={() => toggleFavourite(entry.key)}
          aria-pressed={starred}
          aria-label={starred ? `Remove ${entry.name} from favourites` : `Add ${entry.name} to favourites`}
          title={starred ? 'Remove from favourites' : 'Add to favourites'}
          className={`absolute right-0.5 top-0.5 grid h-5 w-5 place-items-center rounded-full transition-opacity focus-visible:opacity-100 [@media(hover:none)]:opacity-100 ${starred ? 'text-amber-300 opacity-100' : 'bg-black/40 text-white/80 opacity-0 hover:text-amber-200 group-hover:opacity-100'}`}
        >
          <Star className="h-3 w-3" fill={starred ? 'currentColor' : 'none'} />
        </button>}
      </div>
    )
  }
  const grid = (items: Entry[]) => <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5">{items.map(tile)}</div>
  const heading = (label: string, more?: () => void, count?: number) => (
    <div className="mb-1.5 flex items-center justify-between px-0.5">
      <h3 className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">{label}</h3>
      {more ? <button type="button" onClick={more} className="text-[10.5px] text-primary hover:underline">See all{count ? ` ${count}` : ''}</button> : null}
    </div>
  )
  const chip = (id: Kind | 'all' | 'favourites', label: ReactNode) => (
    <button key={id} type="button" role="tab" aria-selected={kind === id} aria-pressed={kind === id} onClick={() => setKind(id)}
      className="flex h-7 shrink-0 items-center gap-1 rounded-full px-3 text-[11px] font-medium text-muted-foreground ring-1 ring-white/[0.08] transition-colors hover:text-foreground aria-pressed:bg-primary/[0.15] aria-pressed:text-primary aria-pressed:ring-primary/30">
      {label}
    </button>
  )

  let content: ReactNode
  if (kind === 'favourites') {
    const items = favouriteEntries.filter(entry => matching.includes(entry))
    content = items.length ? grid(items) : (
      <p className="px-4 py-10 text-center text-[11.5px] leading-5 text-muted-foreground">{favourites.length ? 'No favourites match that search.' : 'Tap the star on any element to keep it here.'}</p>
    )
  } else if (kind !== 'all') {
    const items = matching.filter(entry => entry.kind === kind)
    content = items.length ? (
      <>
        {kind === 'frames' ? <p className="mb-2 px-0.5 text-[11px] leading-relaxed text-muted-foreground">Pick a frame, then a photo: it goes in cut to the shape.</p> : null}
        {kind === 'mine' ? <p className="mb-2 px-0.5 text-[11px] leading-relaxed text-muted-foreground">Upload logos, stickers or pictures, or a zip file full of them, or select layers in a design and choose Save as my element. They are kept on this device for every design.</p> : null}
        {kind === 'mine' && uploadStatus ? <p role="status" className={`mb-2 rounded-lg px-2.5 py-2 text-[11px] leading-relaxed ${uploadStatus.tone === 'error' ? 'bg-destructive/15 text-red-200' : uploadStatus.tone === 'warn' ? 'bg-amber-400/10 text-amber-200' : 'bg-primary/10 text-primary'}`}>{uploadStatus.text}</p> : null}
        {kind === 'glows' ? <p className="mb-2 px-0.5 text-[11px] leading-relaxed text-muted-foreground">Soft colour that lands behind everything, colouring the background. Move and stretch it like any layer; choose Over everything with Tint or Light to spill it onto people and shapes.</p> : null}
        {kind === 'grids' ? <p className="mb-2 px-0.5 text-[11px] leading-relaxed text-muted-foreground">Adds a grid of placeholders. Select a cell, then Fill this shape with a photo.</p> : null}
        {grid(items)}
      </>
    ) : <p className="px-4 py-10 text-center text-[11.5px] text-muted-foreground">Nothing matches “{query}”.</p>
  } else if (words.length) {
    content = matching.length ? kinds.map(item => {
      const items = matching.filter(entry => entry.kind === item.id)
      return items.length ? <section key={item.id}>{heading(item.label)}{grid(items)}</section> : null
    }) : <p className="px-4 py-10 text-center text-[11.5px] text-muted-foreground">Nothing matches “{query}”. Try star, phone, frame or divider.</p>
  } else {
    content = (
      <>
        {favouriteEntries.length ? <section>{heading('Favourites', () => setKind('favourites'), favouriteEntries.length)}{grid(favouriteEntries.slice(0, 10))}</section> : null}
        {recentEntries.length ? <section>{heading('Recently used')}{grid(recentEntries.slice(0, 5))}</section> : null}
        {kinds.map(item => {
          const items = entries.filter(entry => entry.kind === item.id)
          return <section key={item.id}>{heading(item.label, () => setKind(item.id), items.length)}{grid(items.slice(0, item.id === 'flyer' ? 4 : 10))}</section>
        })}
      </>
    )
  }

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={view === 'browser' ? 'Browser' : 'Elements'}
      style={left !== null ? { left } : undefined}
      onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') onClose() }}
      className={`fixed inset-x-2 flex max-h-[70dvh] flex-col overflow-hidden rounded-[20px] bg-[#0f1012]/[0.97] shadow-[0_24px_70px_rgba(0,0,0,0.6)] ring-1 ring-white/[0.08] backdrop-blur-xl lg:inset-x-auto lg:bottom-auto lg:top-[92px] lg:max-h-[calc(100vh-120px)] lg:w-[360px] ${floating ? 'bottom-2 z-[140] lg:right-6' : 'bottom-16 z-40 lg:left-14'} ${view === 'browser' ? 'h-[70dvh] lg:h-[calc(100vh-120px)]' : ''}`}
    >
      <div className={view === 'browser' ? 'px-3 pt-3' : 'space-y-2.5 border-b border-white/[0.06] p-3 pb-2.5'}>
        <div className="flex items-center gap-2">
          {onPicture ? (
            <div role="tablist" aria-label="Elements or Browser" className="flex rounded-full bg-white/[0.06] p-1">
              {(['elements', 'browser'] as const).map(id => (
                <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)}
                  className={`h-8 rounded-full px-3.5 font-heading text-[13px] font-semibold transition-colors ${view === id ? 'bg-primary/20 text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>{id === 'elements' ? 'Elements' : 'Browser'}</button>
              ))}
            </div>
          ) : <h2 className="font-heading text-[14px] font-semibold">Elements</h2>}
          {view === 'elements' ? <span className="text-[10.5px] text-muted-foreground">{entries.length} items</span> : null}
          <button type="button" onClick={onClose} aria-label="Close" className="ml-auto grid h-7 w-7 place-items-center rounded-full bg-white/[0.05] text-muted-foreground hover:bg-white/[0.1] hover:text-foreground">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        {view === 'browser' ? null : <>
        {result ? <p role="status" className={`rounded-lg px-3 py-2 text-[11.5px] ${result.bad ? 'bg-red-500/10 text-red-200' : 'bg-primary/10'}`}>{result.text}</p> : null}
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={searchRef}
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search icons, badges, frames, dividers…"
            aria-label="Search elements"
            className="h-9 w-full rounded-full bg-white/[0.05] pl-8 pr-3 text-[12px] outline-none ring-1 ring-white/[0.07] placeholder:text-muted-foreground/70 focus:ring-primary/50"
          />
        </label>
        <div role="tablist" aria-label="Element types" className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {chip('all', 'All')}
          {chip('favourites', <><Star className="h-3 w-3" fill={favourites.length ? 'currentColor' : 'none'} />Favourites</>)}
          {kinds.map(item => chip(item.id, item.label))}
        </div>
        {showIcons && onInsertIcon ? (
          <div className="flex items-center gap-1.5">
            <span className="text-[10.5px] text-muted-foreground">{floating ? 'Colour' : 'Icon colour'}</span>
            {ICON_COLOURS.map(([value, label]) => (
              <button key={value} type="button" onClick={() => setIconColour(value)} aria-pressed={iconColour === value} aria-label={`${label} icons`} title={label}
                className="h-5 w-5 rounded-full ring-1 ring-white/25 transition-transform hover:scale-110 aria-pressed:ring-2 aria-pressed:ring-primary aria-pressed:ring-offset-2 aria-pressed:ring-offset-[#0f1012]" style={{ backgroundColor: value }} />
            ))}
          </div>
        ) : null}
        </>}
      </div>
      {view === 'browser' && onPicture ? <DesignBrowser onPicture={onPicture} /> : <>
      <input ref={uploadRef} type="file" multiple accept={ELEMENT_ACCEPT} className="hidden" onChange={event => {
        const files = [...(event.target.files ?? [])]
        event.target.value = ''
        if (!files.length) return
        setQuery('')
        setKind('mine')
        onUploadMine?.(files)
      }} />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] [scrollbar-color:rgba(255,255,255,0.22)_transparent] [scrollbar-width:thin]">{content}</div>
      </>}
    </div>
  )
}
