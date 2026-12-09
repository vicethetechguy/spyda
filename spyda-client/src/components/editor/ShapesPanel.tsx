import { useEffect, useMemo, useRef, useState } from 'react'
import { X } from '../ui/icons'
import {
  FLYER_ELEMENTS, SHAPES, SHAPE_CATEGORIES, findShape, searchShapes, shapePreviewPoints,
  type FlyerElement, type LibraryShape,
} from '../../lib/shape-library'

const RECENT_KEY = 'spyda.recentShapes'

function readRecent(): string[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(RECENT_KEY) || '[]')
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string' && Boolean(findShape(id))).slice(0, 8) : []
  } catch {
    return []
  }
}

function ShapeGlyph({ item, fill = 'currentColor', className = '' }: { item: LibraryShape; fill?: string; className?: string }) {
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
  onInsert: (item: LibraryShape) => void
  onInsertElement: (element: FlyerElement) => void
  onClose: () => void
}

/** The shape library: every shape by group, a search, recent picks, and ready-made flyer pieces. */
export default function ShapesPanel({ onInsert, onInsertElement, onClose }: ShapesPanelProps) {
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<'shapes' | 'elements'>('shapes')
  const [recent, setRecent] = useState<string[]>(() => (typeof window === 'undefined' ? [] : readRecent()))
  const panelRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => { searchRef.current?.focus() }, [])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (panelRef.current && target && !panelRef.current.contains(target) && !(target as HTMLElement).closest?.('[data-shapes-toggle]')) onClose()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown, true)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('pointerdown', onDown, true) }
  }, [onClose])

  const results = useMemo(() => searchShapes(query), [query])
  const pick = (item: LibraryShape) => {
    const next = [item.id, ...recent.filter(id => id !== item.id)].slice(0, 8)
    setRecent(next)
    try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(next)) } catch { /* a full store just forgets recents */ }
    onInsert(item)
  }

  const grid = (items: LibraryShape[]) => (
    <div className="grid grid-cols-5 gap-1">
      {items.map(item => (
        <button
          key={item.id}
          type="button"
          onClick={() => pick(item)}
          title={item.name}
          aria-label={`Add ${item.name}`}
          className="group grid aspect-square place-items-center rounded-lg bg-white/[0.03] p-2 text-[#9dfab0] transition-colors hover:bg-primary/15 hover:text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-primary"
        >
          <ShapeGlyph item={item} className="h-full w-full transition-transform group-hover:scale-110" />
        </button>
      ))}
    </div>
  )

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Shapes"
      onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') onClose() }}
      className="fixed inset-x-2 bottom-16 z-40 flex max-h-[62vh] flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#141517]/[0.97] shadow-[0_24px_70px_rgba(0,0,0,0.6)] backdrop-blur-xl lg:inset-x-auto lg:bottom-auto lg:left-14 lg:top-[92px] lg:max-h-[calc(100vh-120px)] lg:w-[330px]"
    >
      <div className="flex items-center gap-2 border-b border-white/[0.06] p-2">
        <div className="flex rounded-lg bg-white/[0.04] p-0.5 text-[11px] font-medium" role="tablist">
          {(['shapes', 'elements'] as const).map(id => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`rounded-md px-2.5 py-1 transition-colors ${tab === id ? 'bg-white/[0.1] text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
            >
              {id === 'shapes' ? `Shapes · ${SHAPES.length}` : 'Flyer elements'}
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} aria-label="Close shapes" className="ml-auto grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-white/[0.06] hover:text-foreground">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {tab === 'shapes' ? (
        <>
          <div className="p-2 pb-0">
            <input
              ref={searchRef}
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="Search shapes: star, arrow, heart, frame…"
              aria-label="Search shapes"
              className="h-8 w-full rounded-lg bg-white/[0.05] px-2.5 text-[12px] outline-none placeholder:text-muted-foreground/70 focus:ring-1 focus:ring-primary/60"
            />
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-2 [scrollbar-width:thin]">
            {query.trim() ? (
              results.length ? grid(results) : <p className="px-1 py-6 text-center text-[11px] text-muted-foreground">No shape matches “{query}”.</p>
            ) : (
              <>
                {recent.length ? (
                  <section>
                    <h3 className="mb-1.5 px-0.5 text-[9px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/80">Recently used</h3>
                    {grid(recent.map(id => findShape(id)!).filter(Boolean))}
                  </section>
                ) : null}
                {SHAPE_CATEGORIES.map(category => (
                  <section key={category.id}>
                    <h3 className="mb-1.5 px-0.5 text-[9px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/80">{category.label}</h3>
                    {grid(SHAPES.filter(item => item.category === category.id))}
                  </section>
                ))}
              </>
            )}
          </div>
        </>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-2 [scrollbar-width:thin]">
          <p className="mb-2 px-0.5 text-[11px] leading-relaxed text-muted-foreground">Shapes with words on them, added as a group. Click the words to change them.</p>
          <div className="grid grid-cols-2 gap-1.5">
            {FLYER_ELEMENTS.map(element => (
              <button
                key={element.id}
                type="button"
                onClick={() => onInsertElement(element)}
                aria-label={`Add ${element.name}`}
                className="flex flex-col items-stretch gap-1 rounded-lg bg-white/[0.03] p-2 text-left transition-colors hover:bg-primary/10"
              >
                <span className="block aspect-[4/3] w-full"><ElementGlyph element={element} /></span>
                <span className="truncate text-[10px] text-muted-foreground">{element.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
