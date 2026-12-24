import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { AnimatorTab } from '../components/motion/StepRail'
import { Clapperboard, Clock, LayoutTemplate, MusicNote, Palette, Shapes, ShieldCheck, Sparkles } from '../components/ui/icons'

/** The Flyer Animator's phone layout: a tool bar under the thumb and a sheet of short sections. */
const narrow = '(max-width: 1023px)'
export function usePhone() {
  const [phone, set] = useState(() => window.matchMedia(narrow).matches)
  useEffect(() => {
    const media = window.matchMedia(narrow)
    const read = () => set(media.matches)
    media.addEventListener('change', read)
    return () => media.removeEventListener('change', read)
  }, [])
  return phone
}

/** Each tool's settings, split so a section fits a phone with little or no scrolling. */
export const parts: Partial<Record<AnimatorTab, readonly string[]>> = {
  Flyers: ['Artwork', 'Templates', 'Projects'],
  Stage: ['Style', 'Camera', 'Light', 'Objects', 'Scenes'],
  Layers: ['Layers', 'Add', 'Edit', 'Motion', 'Move', 'Timing'],
  Looks: ['Colours', 'Effects'],
  Audio: ['Music', 'Sound effects', 'Beats'],
  Export: ['Video', 'GIF and stills', 'Project file'],
}

/** One section. On a computer (`now` is null) every section shows; on a phone, the chosen one. */
export function Part({ name, now, later, children }: { name: string; now: string | null; later?: boolean; children: ReactNode }) {
  return <div className={later ? 'sa-part sa-later' : 'sa-part'} hidden={now !== null && now !== name}>{children}</div>
}

export type DockTab = AnimatorTab | 'Timeline'
const tools = [
  ['Flyers', LayoutTemplate], ['Stage', Clapperboard], ['Layers', Shapes], ['Timeline', Clock],
  ['Looks', Palette], ['Audio', MusicNote], ['Brand', ShieldCheck], ['AI', Sparkles],
] as const
export function AnimatorDock({ active, choose }: { active: DockTab | null; choose: (tab: DockTab) => void }) {
  return <nav className="sa-dock" aria-label="Animator tools">{tools.map(([name, Icon]) =>
    <button key={name} aria-pressed={active === name} onClick={() => choose(name)}><Icon size={19} />{name}</button>)}</nav>
}

export type Sheet = 'closed' | 'half' | 'tall'
const heights: Record<Sheet, number> = { closed: 0, half: 0.46, tall: 0.74 }

/** Drag to resize the sheet; it settles where the throw was heading. A tap switches half and tall. */
export function SheetHandle({ sheet, set, body }: { sheet: Sheet; set: (sheet: Sheet) => void; body: RefObject<HTMLDivElement | null> }) {
  const drag = useRef<{ y: number; at: number; last: number; time: number; speed: number; moved: boolean } | null>(null)
  const settle = (next?: Sheet) => {
    drag.current = null
    body.current?.removeAttribute('data-dragging')
    body.current?.style.removeProperty('--sheet')
    if (next) set(next)
  }
  const nearest = (value: number) => (Object.keys(heights) as Sheet[]).reduce((a, b) => Math.abs(heights[b] - value) < Math.abs(heights[a] - value) ? b : a)
  return <button type="button" className="sa-handle" aria-label={sheet === 'tall' ? 'Make the tools smaller' : 'Make the tools taller'}
    onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); set(sheet === 'tall' ? 'half' : 'tall') } }}
    onPointerDown={event => {
      event.currentTarget.setPointerCapture(event.pointerId)
      drag.current = { y: event.clientY, at: heights[sheet], last: event.clientY, time: event.timeStamp, speed: 0, moved: false }
    }}
    onPointerMove={event => {
      const d = drag.current, el = body.current
      if (!d || !el) return
      if (!d.moved && Math.abs(event.clientY - d.y) < 5) return
      d.moved = true
      const gap = event.timeStamp - d.time
      if (gap > 0) { d.speed = (event.clientY - d.last) / gap; d.last = event.clientY; d.time = event.timeStamp }
      el.setAttribute('data-dragging', '')
      const height = d.at + (d.y - event.clientY) / el.clientHeight
      el.style.setProperty('--sheet', Math.max(0.08, Math.min(0.82, height)) * 100 + '%')
    }}
    onPointerUp={event => {
      const d = drag.current, el = body.current
      if (!d || !el) return
      if (!d.moved) { settle(sheet === 'tall' ? 'half' : 'tall'); return }
      const speed = event.timeStamp - d.time > 80 ? 0 : d.speed
      settle(nearest(d.at + (d.y - event.clientY - speed * 160) / el.clientHeight))
    }}
    onPointerCancel={() => settle()} />
}
