import { useCallback, useEffect, useState, type ComponentType, type PointerEvent as ReactPointerEvent } from 'react'
import { ChevronDown, X } from '../ui/icons'

/**
 * The studio's frame: one card with a large picture and what you are working
 * on under it. Tools live in a slim dock and open beside the picture on a
 * computer, or in a sheet under it on a phone, so the picture is never covered.
 */

const STORE = 'spyda.video.panels'
type Side = 'left' | 'right'

function useMedia(query: string) {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches)
  useEffect(() => {
    const list = window.matchMedia(query)
    const update = () => setMatches(list.matches)
    update()
    list.addEventListener('change', update)
    return () => list.removeEventListener('change', update)
  }, [query])
  return matches
}

function savedPanels(): Record<Side, boolean> {
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORE) ?? 'null') as Partial<Record<Side, boolean>> | null
    return { left: saved?.left ?? true, right: saved?.right ?? true }
  } catch { return { left: true, right: true } }
}

/** Which panels show. Computers remember both sides; phones show one sheet at a time, closed to begin with. */
export function useStudioPanels() {
  const compact = useMedia('(max-width: 1023px)')
  /** Room for one side panel only. */
  const narrow = useMedia('(max-width: 1279px)')
  const [panels, setPanels] = useState(savedPanels)
  const [sheet, setSheet] = useState<Side | null>(null)
  useEffect(() => { try { window.localStorage.setItem(STORE, JSON.stringify(panels)) } catch { /* storage off */ } }, [panels])

  const set = useCallback((side: Side, open: boolean) => {
    if (compact) { setSheet(current => (open ? side : current === side ? null : current)); return }
    setPanels(current => ({ ...current, [side]: open, ...(open && narrow ? { [side === 'left' ? 'right' : 'left']: false } : {}) }))
  }, [compact, narrow])
  const closeSheet = useCallback(() => setSheet(null), [])
  return { compact, narrow, left: compact ? sheet === 'left' : panels.left, right: compact ? sheet === 'right' : panels.right, set, closeSheet }
}

export type DockItem = { id: string; label: string; icon: ComponentType<{ className?: string }>; active: boolean; onClick: () => void; hint?: string; badge?: boolean; /** Starts a new group. */ divide?: boolean; accent?: boolean }

/** The tools of a page: a slim column beside the picture, or a row under the timeline on phones. */
export function StudioDock({ items, label }: { items: DockItem[]; label: string }) {
  return (
    <nav aria-label={label} className="studio-dock">
      {items.map(item => (
        <button key={item.id} type="button" aria-expanded={item.active} onClick={item.onClick} title={item.hint ?? item.label} data-accent={item.accent || undefined} className={`studio-dock-item ${item.divide ? 'studio-dock-divide' : ''}`}>
          <span className="relative"><item.icon className="h-[18px] w-[18px]" />{item.badge ? <span className="absolute -right-1 -top-0.5 h-1.5 w-1.5 rounded-full bg-primary" /> : null}</span>
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  )
}

/** A panel's title and close button. On phones it is also the sheet's handle: drag it down to close. */
export function PanelHead({ title, onClose, inset }: { title: string; onClose: () => void; /** The panel has its own padding. */ inset?: boolean }) {
  const drag = (event: ReactPointerEvent<HTMLElement>) => {
    if ((event.target as HTMLElement).closest('button') || !window.matchMedia('(max-width: 1023px)').matches) return
    const head = event.currentTarget
    const panel = head.closest('aside')
    if (!panel) return
    head.setPointerCapture(event.pointerId)
    const from = event.clientY
    let last = from, at = event.timeStamp, speed = 0
    panel.style.transition = 'none'
    const move = (next: PointerEvent) => {
      const elapsed = Math.max(1, next.timeStamp - at)
      speed = (next.clientY - last) / elapsed
      last = next.clientY; at = next.timeStamp
      panel.style.transform = `translateY(${Math.max(0, next.clientY - from)}px)`
    }
    const up = (next: PointerEvent) => {
      head.removeEventListener('pointermove', move)
      head.removeEventListener('pointerup', up)
      head.removeEventListener('pointercancel', up)
      panel.style.transition = ''
      panel.style.transform = ''
      if (next.type === 'pointerup' && (next.clientY - from > 90 || (speed > 0.5 && next.clientY - from > 20))) onClose()
    }
    head.addEventListener('pointermove', move)
    head.addEventListener('pointerup', up)
    head.addEventListener('pointercancel', up)
  }
  return (
    <header onPointerDown={drag} className={`studio-panel-head ${inset ? '-mx-3 -mt-3 mb-2 !-top-3' : ''}`}>
      <span aria-hidden="true" className="studio-grip" />
      <h2 className="min-w-0 flex-1 truncate text-[12px] font-semibold">{title}</h2>
      <button type="button" onClick={onClose} aria-label={`Hide ${title}`} title="Hide this panel: more room for the picture" className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-white/[0.08] hover:text-foreground">
        <X className="hidden h-3.5 w-3.5 lg:block" /><ChevronDown className="h-4 w-4 lg:hidden" />
      </button>
    </header>
  )
}
