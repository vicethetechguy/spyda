import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * A zoomable, pannable work area for a fixed-ratio stage (a page, a slide, a
 * video frame). Zoom in to inspect one part up close without making the whole
 * editor bigger:
 * - Ctrl/⌘ + wheel or a trackpad pinch zooms around the pointer;
 * - the wheel scrolls; Space + drag or the middle mouse button pans;
 * - − / % / + / Fit controls in the corner, and Ctrl + = / − / 0.
 * `children(width)` renders the stage at the given pixel width.
 */

const MIN = 0.25
const MAX = 8

export default function ZoomViewport({ aspect, padding = 24, children, overlay, controlsPortal, className = '', spacePan = true }: {
  /** Width / height of the stage. */
  aspect: number
  padding?: number
  children: (stageWidth: number, zoom: number) => ReactNode
  /** Extra layers above the stage, positioned over the visible area (notices, drop zones). */
  overlay?: ReactNode
  /** Put the zoom controls somewhere else (a toolbar) instead of the corner. */
  controlsPortal?: HTMLElement | null
  className?: string
  /** Space + drag pans (off where Space already means something, like play). */
  spacePan?: boolean
}) {
  const viewport = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [zoom, setZoom] = useState(1)
  const [panning, setPanning] = useState(false)
  const pending = useRef<{ left: number; top: number } | null>(null)
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  const space = useRef(false)

  useEffect(() => {
    const node = viewport.current
    if (!node) return
    const observer = new ResizeObserver(() => setSize({ width: node.clientWidth, height: node.clientHeight }))
    observer.observe(node)
    setSize({ width: node.clientWidth, height: node.clientHeight })
    return () => observer.disconnect()
  }, [])

  // The stage width that fits the area at 100%.
  const fitWidth = Math.max(40, Math.min(size.width - padding * 2, (size.height - padding * 2) * aspect))
  const stageWidth = fitWidth * zoom
  const stageHeight = stageWidth / aspect
  const contentWidth = Math.max(size.width, stageWidth + padding * 2)
  const contentHeight = Math.max(size.height, stageHeight + padding * 2)

  /** Zooms to `next`, keeping the point under (x, y) (viewport pixels) where it is. */
  const zoomTo = useCallback((next: number, x?: number, y?: number) => {
    const node = viewport.current
    const value = Math.min(MAX, Math.max(MIN, next))
    if (!node) { setZoom(value); return }
    const px = x ?? node.clientWidth / 2, py = y ?? node.clientHeight / 2
    const previousContentW = Math.max(node.clientWidth, fitWidth * zoomRef.current + padding * 2)
    const previousContentH = Math.max(node.clientHeight, (fitWidth * zoomRef.current) / aspect + padding * 2)
    const fx = (node.scrollLeft + px) / previousContentW, fy = (node.scrollTop + py) / previousContentH
    const nextContentW = Math.max(node.clientWidth, fitWidth * value + padding * 2)
    const nextContentH = Math.max(node.clientHeight, (fitWidth * value) / aspect + padding * 2)
    pending.current = { left: fx * nextContentW - px, top: fy * nextContentH - py }
    setZoom(value)
  }, [aspect, fitWidth, padding])

  useLayoutEffect(() => {
    const node = viewport.current
    if (!node || !pending.current) return
    node.scrollLeft = Math.max(0, pending.current.left)
    node.scrollTop = Math.max(0, pending.current.top)
    pending.current = null
  }, [zoom])

  // Ctrl/⌘ + wheel (and pinch) zooms around the pointer.
  useEffect(() => {
    const node = viewport.current
    if (!node) return
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return
      event.preventDefault()
      const rect = node.getBoundingClientRect()
      zoomTo(zoomRef.current * Math.exp(-event.deltaY * 0.0022), event.clientX - rect.left, event.clientY - rect.top)
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [zoomTo])

  // Keyboard: Ctrl + = / − / 0, and Space held for the hand tool.
  useEffect(() => {
    const typing = (target: EventTarget | null) => {
      const element = target as HTMLElement | null
      return Boolean(element && (/^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName) || element.isContentEditable))
    }
    const down = (event: KeyboardEvent) => {
      if (typing(event.target)) return
      if (event.ctrlKey || event.metaKey) {
        if (event.key === '=' || event.key === '+') { event.preventDefault(); zoomTo(zoomRef.current * 1.25) }
        else if (event.key === '-' || event.key === '_') { event.preventDefault(); zoomTo(zoomRef.current / 1.25) }
        else if (event.key === '0') { event.preventDefault(); zoomTo(1) }
        return
      }
      if (spacePan && event.code === 'Space' && !event.repeat && zoomRef.current > 1.001) { space.current = true; setPanning(true) }
    }
    const up = (event: KeyboardEvent) => { if (event.code === 'Space') { space.current = false; setPanning(false) } }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up) }
  }, [spacePan, zoomTo])

  // Space + drag or middle mouse button: pan.
  const onPointerDownCapture = (event: React.PointerEvent) => {
    if (!(space.current || event.button === 1)) return
    const node = viewport.current
    if (!node) return
    event.preventDefault()
    event.stopPropagation()
    const x0 = event.clientX, y0 = event.clientY, left = node.scrollLeft, top = node.scrollTop
    setPanning(true)
    const move = (moveEvent: PointerEvent) => { node.scrollLeft = left - (moveEvent.clientX - x0); node.scrollTop = top - (moveEvent.clientY - y0) }
    const up = () => { if (!space.current) setPanning(false); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const controls = (
    <div className="flex items-center gap-1 rounded-xl border border-white/[0.1] bg-[#15161a]/90 p-1 shadow-[0_8px_24px_rgba(0,0,0,0.4)] backdrop-blur">
      <button type="button" onClick={() => zoomTo(zoomRef.current / 1.25)} aria-label="Zoom out" title="Zoom out (Ctrl −)" className="flex h-7 w-7 items-center justify-center rounded-lg text-[15px] text-foreground/80 hover:bg-white/[0.1]">−</button>
      <button type="button" onClick={() => zoomTo(1)} aria-label="Reset zoom to fit" title="Fit to the window (Ctrl 0)" className="h-7 min-w-[52px] rounded-lg px-1.5 font-mono text-[11px] text-foreground/90 hover:bg-white/[0.1]">{Math.round(zoom * 100)}%</button>
      <button type="button" onClick={() => zoomTo(zoomRef.current * 1.25)} aria-label="Zoom in" title="Zoom in (Ctrl +) — or Ctrl + scroll over the part you want to see" className="flex h-7 w-7 items-center justify-center rounded-lg text-[15px] text-foreground/80 hover:bg-white/[0.1]">+</button>
      {[2, 4].map(level => <button key={level} type="button" onClick={() => zoomTo(level)} aria-label={`Zoom to ${level * 100}%`} title={`Magnify to ${level * 100}%`} className={`hidden h-7 rounded-lg px-1.5 text-[10px] font-semibold sm:block ${Math.abs(zoom - level) < 0.01 ? 'bg-primary/20 text-primary' : 'text-muted-foreground hover:bg-white/[0.1] hover:text-foreground'}`}>{level}×</button>)}
    </div>
  )

  return (
    <div className={`relative min-h-0 min-w-0 ${className}`}>
      <div
        ref={viewport}
        className={`absolute inset-0 overflow-auto ${panning ? 'cursor-grab active:cursor-grabbing' : ''}`}
        onPointerDownCapture={onPointerDownCapture}
        onAuxClick={event => event.preventDefault()}
      >
        <div className="relative" style={{ width: contentWidth, height: contentHeight }}>
          <div className="absolute" style={{ left: (contentWidth - stageWidth) / 2, top: (contentHeight - stageHeight) / 2, width: stageWidth, height: stageHeight }}>
            {children(stageWidth, zoom)}
          </div>
        </div>
      </div>
      {overlay}
      {controlsPortal ? createPortal(controls, controlsPortal) : <div data-zoomed={zoom !== 1 || undefined} className="zoom-corner absolute bottom-3 right-3 z-20">{controls}</div>}
      {zoom > 1.001 && size.width > 460 ? <p className="pointer-events-none absolute left-3 top-3 z-20 rounded-md bg-black/55 px-2 py-1 text-[10px] text-white/75">{spacePan ? 'Hold Space and drag to move around' : 'Scroll, or drag with the middle mouse button, to move around'}</p> : null}
    </div>
  )
}
