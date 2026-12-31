import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { itemAt, hits, snapBox, snapTurn, type Guide, type StageItem, type StageMove } from '../../lib/video/stage'
import { Copy, Pen, RefreshCw, RotateCcw, Trash2 } from '../ui/icons'

/**
 * Hands on the picture: tap a thing to select it, drag it to move it, pull a
 * corner to resize it, turn it with the round knob, or do both with two
 * fingers. It lies over the picture and never draws into the video.
 */

/** Room around the picture for handles that sit on its edge. */
const PAD = 8
const COARSE = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
const STILL: StageMove = { dx: 0, dy: 0, scale: 1, turn: 0, stretch: 1 }
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const turnBy = (x: number, y: number, degrees: number) => {
  const a = (degrees * Math.PI) / 180
  return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) }
}

type Part = 'move' | 'size' | 'turn' | 'stretch' | 'pinch' | 'pan' | 'tap'
type Gesture = {
  part: Part
  item: StageItem | null
  /** The topmost thing under the finger, for a tap that never became a drag. */
  under: StageItem | null
  apply: ((move: StageMove) => StageItem) | null
  x: number; y: number
  moved: boolean
  /** Distance and angle from the middle (or between two fingers) when it began. */
  reach: number; angle: number
  side: number
  scroller: HTMLElement | null; left: number; top: number
}

export default function StageHandles({ items: still, selected, width, aspect, playing, onPause, onHold, onSelect, onGrab, onRelease, onCancel, onEdit, onDuplicate, onDelete, onReset }: {
  /** What is on screen now, from top to bottom. */
  items: StageItem[]
  selected: string | null
  /** The picture's width in pixels. */
  width: number
  aspect: number
  playing: boolean
  onPause: () => void
  /** A finger came down on the picture, or the last one left it. */
  onHold: (holding: boolean) => void
  onSelect: (item: StageItem | null) => void
  /** Takes hold of an item; the function it returns moves it, always counted from here, and says where it is now. */
  onGrab: (item: StageItem) => (move: StageMove) => StageItem
  onRelease: () => void
  /** The gesture was called off (Escape): put it back. */
  onCancel: () => void
  onEdit: (item: StageItem) => void
  onDuplicate: () => void
  onDelete: () => void
  onReset?: () => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<Gesture | null>(null)
  const frame = useRef(0)
  const caught = useRef('')
  const lastTap = useRef({ x: 0, y: 0, at: 0, item: null as StageItem | null })
  const [busy, setBusy] = useState<Part | null>(null)
  const [guides, setGuides] = useState<Guide[]>([])
  const [readout, setReadout] = useState('')
  const [over, setOver] = useState<string | null>(null)
  /** What is held, where it is right now: the editor itself only hears about it when it is let go. */
  const [held, setHeld] = useState<StageItem | null>(null)
  const items = held ? still.map(item => (item.id === held.id ? held : item)) : still
  const height = width / aspect
  const latest = useRef({ items, width, height, onRelease, onCancel, onHold })
  latest.current = { items, width, height, onRelease, onCancel, onHold }

  const chosen = items.find(item => item.id === selected) ?? null
  const hovered = !busy && !playing && over !== selected ? items.find(item => item.id === over) ?? null : null

  const point = (event: { clientX: number; clientY: number }) => {
    const box = root.current!.getBoundingClientRect()
    return { x: event.clientX - box.left - PAD, y: event.clientY - box.top - PAD }
  }
  const reachOf = (event: { pointerType: string }) => (event.pointerType === 'mouse' ? 8 : 22) / height
  const find = (x: number, y: number, slop: number) => itemAt(items, x / width, y / height, aspect, slop)

  const finish = (cancelled = false) => {
    cancelAnimationFrame(frame.current); frame.current = 0
    const was = gesture.current
    gesture.current = null
    caught.current = ''
    setHeld(null); setBusy(null); setGuides([]); setReadout('')
    if (!was?.apply) return
    if (cancelled && was.moved) latest.current.onCancel()
    latest.current.onRelease()
  }

  /** The gesture as far as the fingers have gone. */
  const follow = () => {
    frame.current = 0
    const now = gesture.current
    const at = [...fingers.current.values()]
    if (!now || !at.length) return
    const { width: w, height: h } = latest.current
    if (now.part === 'pan') {
      now.scroller?.scrollTo(now.left - (at[0].x - now.x), now.top - (at[0].y - now.y))
      return
    }
    if (!now.apply || !now.item) return
    const { item } = now
    const px = item.x * w, py = item.y * h
    const move = { ...STILL }
    let lines: Guide[] = [], text = ''
    if (now.part === 'move' || now.part === 'pinch') {
      const x = at[1] ? (at[0].x + at[1].x) / 2 : at[0].x, y = at[1] ? (at[0].y + at[1].y) / 2 : at[0].y
      move.dx = (x - now.x) / w; move.dy = (y - now.y) / h
    }
    if (now.part === 'pinch' && at[1]) {
      const across = at[1].x - at[0].x, down = at[1].y - at[0].y
      move.scale = Math.hypot(across, down) / now.reach
      move.turn = snapTurn(item.rotate + (Math.atan2(down, across) * 180) / Math.PI - now.angle, 5) - item.rotate
      text = `${Math.round(move.scale * 100)}% · ${Math.round(item.rotate + move.turn)}°`
    }
    if (now.part === 'size') {
      move.scale = clamp(Math.hypot(at[0].x - px, at[0].y - py) / now.reach, 0.02, 50)
      text = `${Math.round(move.scale * 100)}%`
    }
    if (now.part === 'stretch') {
      const along = turnBy(at[0].x - px, at[0].y - py, -item.rotate).x * now.side
      move.stretch = clamp(along / now.reach, 0.05, 20)
    }
    if (now.part === 'turn') {
      const angle = (Math.atan2(at[0].y - py, at[0].x - px) * 180) / Math.PI
      move.turn = snapTurn(item.rotate + angle - now.angle) - item.rotate
      text = `${Math.round(item.rotate + move.turn)}°`
    }
    if (now.part === 'move') {
      const others = latest.current.items.filter(other => other.id !== item.id && !other.main && !(item.caption && other.caption))
      const held = snapBox({ ...item, x: item.x + move.dx, y: item.y + move.dy }, others, { x: 6 / w, y: 6 / h })
      move.dx = held.x - item.x; move.dy = held.y - item.y
      lines = held.guides
    }
    // A small tick in the hand when it catches on something.
    const straight = (now.part === 'turn' || now.part === 'pinch') && (item.rotate + move.turn) % 45 === 0
    const key = lines.map(line => line.axis + line.at.toFixed(3)).join() + (straight ? 'straight' : '')
    if (key && key !== caught.current) navigator.vibrate?.(8)
    caught.current = key
    setGuides(lines); setReadout(text)
    setHeld(now.apply(move))
  }
  const followSoon = () => { if (!frame.current) frame.current = requestAnimationFrame(follow) }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !gesture.current) return
      event.preventDefault(); event.stopImmediatePropagation()
      fingers.current.clear(); latest.current.onHold(false); finish(true)
    }
    window.addEventListener('keydown', onKey, true)
    return () => { window.removeEventListener('keydown', onKey, true); cancelAnimationFrame(frame.current)
      // Taken away mid-touch (another page): let go of everything.
      if (fingers.current.size) { latest.current.onHold(false); latest.current.onRelease() }
    }
    // Everything it uses is read from refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || fingers.current.size > 1) return
    event.preventDefault()
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    root.current!.setPointerCapture(event.pointerId)
    const at = point(event)
    if (playing) onPause()
    fingers.current.set(event.pointerId, at)

    if (fingers.current.size === 2) {
      // The second finger: size and turn what is held, or what lies between the fingers.
      const [a, b] = [...fingers.current.values()]
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      const was = gesture.current
      if (was?.moved) followNow()
      if (was?.apply) { onRelease(); setHeld(null) }
      const now = chosen ?? find(mid.x, mid.y, 0.1)
      if (!now) { gesture.current = null; return }
      onSelect(now)
      gesture.current = { part: 'pinch', item: now, under: null, apply: onGrab(now), ...mid, moved: true, reach: Math.max(20, Math.hypot(b.x - a.x, b.y - a.y)), angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI, side: 1, scroller: null, left: 0, top: 0 }
      setBusy('pinch')
      return
    }

    onHold(true)
    // Twice on the same words opens them, even if the picture shifted a little in between.
    const tapped = lastTap.current
    if (tapped.item?.kind === 'title' && event.timeStamp - tapped.at < 400 && Math.hypot(event.clientX - tapped.x, event.clientY - tapped.y) < 24) {
      lastTap.current = { x: 0, y: 0, at: 0, item: null }
      onEdit(tapped.item)
      return
    }

    const handle = (event.target as HTMLElement).closest<HTMLElement>('[data-part]')
    const under = find(at.x, at.y, reachOf(event))
    const base = { under, ...at, moved: false, reach: 1, angle: 0, side: 1, scroller: null, left: 0, top: 0 }
    if (handle && chosen) {
      const part = handle.dataset.part as Part
      const x = at.x - chosen.x * width, y = at.y - chosen.y * height
      const side = Number(handle.dataset.side ?? 1)
      gesture.current = {
        ...base, part, item: chosen, side, apply: null,
        reach: Math.max(6, part === 'stretch' ? turnBy(x, y, -chosen.rotate).x * side : Math.hypot(x, y)),
        angle: (Math.atan2(y, x) * 180) / Math.PI,
      }
      return
    }
    // What is already selected keeps hold of a drag, even with something else on top of it.
    const held = chosen && hits(chosen, at.x / width, at.y / height, aspect, (COARSE ? 28 : 22) / height) && (!chosen.main || !under || under.main) ? chosen : under
    if (held && (!held.main || held.id === selected)) {
      if (held.id !== selected) onSelect(held)
      gesture.current = { ...base, part: 'move', item: held, apply: null }
      return
    }
    // The background only moves the view, once it is zoomed in.
    const scroller = root.current!.closest<HTMLElement>('.overflow-auto')
    gesture.current = { ...base, part: 'pan', item: null, apply: null, scroller, left: scroller?.scrollLeft ?? 0, top: scroller?.scrollTop ?? 0 }
  }
  const followNow = () => { cancelAnimationFrame(frame.current); follow() }

  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const at = point(event)
    if (!fingers.current.has(event.pointerId)) {
      if (event.pointerType === 'mouse' && !playing) setOver(find(at.x, at.y, reachOf(event))?.id ?? null)
      return
    }
    fingers.current.set(event.pointerId, at)
    const now = gesture.current
    if (!now) return
    if (!now.moved) {
      if (Math.hypot(at.x - now.x, at.y - now.y) < (event.pointerType === 'mouse' ? 3 : 6)) return
      now.moved = true
      if (now.item) { now.apply = onGrab(now.item); setBusy(now.part) }
    }
    followSoon()
  }

  const up = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!fingers.current.has(event.pointerId)) return
    const now = gesture.current
    if (now?.moved && event.type === 'pointerup') followNow()
    fingers.current.delete(event.pointerId)
    if (now?.part === 'pinch') { fingers.current.clear(); onHold(false); finish(); return }
    if (!fingers.current.size) onHold(false)
    if (now && !now.moved && event.type === 'pointerup') lastTap.current = { x: event.clientX, y: event.clientY, at: event.timeStamp, item: now.under }
    // A tap picks the topmost thing there; a tap on nothing lets go.
    if (now && !now.moved && event.type === 'pointerup' && (now.part === 'move' || now.part === 'pan')) {
      if (now.under?.id !== selected) onSelect(now.under)
      // The picture behind everything lets go on a second tap: there may be no empty spot to tap.
      else if (now.under?.main) onSelect(null)
    }
    finish()
  }

  const place = (x: number, y: number) => ({ left: clamp(x, 0, width) + PAD, top: clamp(y, 0, height) + PAD })
  const box = chosen && !playing ? (() => {
    // Small things get a roomier frame, so their handles never crowd each other.
    const least = COARSE ? 56 : 44
    const w = Math.max(least, chosen.width * width), h = Math.max(least, chosen.height * height)
    const cx = chosen.x * width, cy = chosen.y * height
    const at = (u: number, v: number) => { const p = turnBy(u * w / 2, v * h / 2, chosen.rotate); return { x: cx + p.x, y: cy + p.y } }
    const corners = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)]
    // The knob hangs under the box, or stands above it when there is no room.
    const arm = 26
    const below = turnBy(0, h / 2 + arm, chosen.rotate), above = turnBy(0, -h / 2 - arm, chosen.rotate)
    const fits = (p: { x: number; y: number }) => cx + p.x > 6 && cx + p.x < width - 6 && cy + p.y > 6 && cy + p.y < height - 6
    const inside = turnBy(0, h / 2 - arm, chosen.rotate)
    const knob = fits(below) ? below : fits(above) ? above : inside
    const top = Math.min(...corners.map(p => p.y)), bottom = Math.max(...corners.map(p => p.y))
    const lift = COARSE ? 58 : 46
    const bar = top > lift + 2 ? top - lift : height - bottom > (fits(below) ? 84 : 46) ? bottom + (fits(below) ? 44 : 8) : 8
    return { w, h, cx, cy, corners, sides: [at(-1, 0), at(1, 0)], knob: { x: cx + knob.x, y: cy + knob.y }, bar: clamp(bar, 4, Math.max(4, height - 38)) }
  })() : null
  const cornerTurn = (index: number) => (((chosen?.rotate ?? 0) + (index % 2 ? 90 : 0)) % 180 + 180) % 180
  const resizeCursor = (index: number) => { const a = (cornerTurn(index) + 45) % 180; return a < 22.5 || a >= 157.5 ? 'ew-resize' : a < 67.5 ? 'nwse-resize' : a < 112.5 ? 'ns-resize' : 'nesw-resize' }

  return (
    <div
      ref={root}
      data-stage
      className="stage-hands absolute touch-none select-none overflow-hidden"
      style={{ inset: -PAD, cursor: busy === 'move' ? 'grabbing' : over ? (over === selected ? 'move' : 'pointer') : 'default' }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onPointerLeave={() => setOver(null)}
      onContextMenu={event => event.preventDefault()}
    >
      <svg aria-hidden="true" className="pointer-events-none absolute overflow-visible" style={{ left: PAD, top: PAD, width, height }}>
        {guides.map(guide => guide.axis === 'x'
          ? <line key={'x' + guide.at} x1={guide.at * width} x2={guide.at * width} y1={0} y2={height} className="stage-guide" />
          : <line key={'y' + guide.at} y1={guide.at * height} y2={guide.at * height} x1={0} x2={width} className="stage-guide" />)}
        {hovered ? <rect x={-hovered.width * width / 2} y={-hovered.height * height / 2} width={hovered.width * width} height={hovered.height * height} rx={4} transform={`translate(${hovered.x * width} ${hovered.y * height}) rotate(${hovered.rotate})`} className="stage-hover" /> : null}
        {box ? <rect x={-box.w / 2} y={-box.h / 2} width={box.w} height={box.h} rx={3} transform={`translate(${box.cx} ${box.cy}) rotate(${chosen!.rotate})`} className="stage-frame" /> : null}
      </svg>

      {box && chosen && busy !== 'move' && busy !== 'pinch' ? (
        <>
          {box.corners.map((corner, index) => (
            <span key={index} data-part="size" className="stage-grab" style={{ ...place(corner.x, corner.y), cursor: resizeCursor(index) }}><i /></span>
          ))}
          {chosen.kind === 'title' ? box.sides.map((side, index) => (
            <span key={index} data-part="stretch" data-side={index ? 1 : -1} title="Drag to change where the lines break" className="stage-grab stage-grab--side" style={{ ...place(side.x, side.y), cursor: 'ew-resize' }}><i style={{ transform: `rotate(${chosen.rotate}deg)` }} /></span>
          )) : null}
          <span data-part="turn" title="Drag to turn" className="stage-grab stage-grab--turn" style={place(box.knob.x, box.knob.y)}><i><RefreshCw className="h-3 w-3" /></i></span>
        </>
      ) : null}

      {box && chosen && !busy ? (
        <div role="toolbar" aria-label={chosen.name} className="stage-bar" style={{ left: clamp(box.cx, 84, Math.max(84, width - 84)) + PAD, top: box.bar + PAD }} onPointerDown={event => event.stopPropagation()}>
          {chosen.kind === 'title' ? <button type="button" onClick={() => onEdit(chosen)} aria-label="Edit the words" title="Edit the words (double-click)"><Pen className="h-4 w-4" /></button> : null}
          {onReset ? <button type="button" onClick={onReset} aria-label="Put it back to the middle, at its own size" title="Put it back to the middle, at its own size"><RotateCcw className="h-4 w-4" /></button> : null}
          <button type="button" onClick={onDuplicate} aria-label="Duplicate" title="Duplicate (Ctrl+D)"><Copy className="h-4 w-4" /></button>
          <button type="button" onClick={onDelete} aria-label="Delete" title="Delete (Del)"><Trash2 className="h-4 w-4" /></button>
        </div>
      ) : null}
      {readout && box ? <span className="stage-readout" style={{ left: clamp(box.cx, 40, Math.max(40, width - 40)) + PAD, top: clamp(box.cy, 14, height - 14) + PAD }}>{readout}</span> : null}
    </div>
  )
}
