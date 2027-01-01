import { memo, useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { preloadFonts } from '../../lib/fonts'
import { drawTitle } from '../../lib/video/draw-title'
import { previewScenes } from '../../lib/video/preview-scenes'
import { NEUTRAL_GRADE, VideoRenderer, type ClipLayer, type EffectId, type TransitionId } from '../../lib/video/renderer'
import { TITLE_DEFAULTS, type Title } from '../../lib/video/timeline'
import { TITLE_LOOKS } from '../../lib/video/title-looks'

/**
 * Tiles that play what they do: a transition between two scenes, an effect on
 * the user's own clip, a text style writing itself.
 *
 * All tiles share one small WebGL canvas, drawn in turn and copied to each
 * tile, because a browser only allows a page a handful of WebGL contexts. Tiles
 * on screen never stop; while the project itself plays they only draw less often.
 */

export type PreviewOf =
  | { kind: 'transition'; id: TransitionId }
  | { kind: 'effect'; id: EffectId; thumbnail?: string | null }
  | { kind: 'title'; patch: Partial<Title>; thumbnail?: string | null }

const WIDTH = 256, HEIGHT = 144
/** Time between frames, and how much of one the tiles may use; the rest wait for the next one. */
const FULL = { every: 1000 / 24, budget: 9 }
const LIGHT = { every: 1000 / 15, budget: 5 }
/** Effects start their clock again after this long: shaders lose precision at large times. */
const EFFECT_LOOP = 60

type Tile = { canvas: HTMLCanvasElement; of: PreviewOf; offset: number; visible: boolean; drawn: boolean }

const tiles = new Set<Tile>()
const pictures = new Map<string, HTMLImageElement>()
let engine: { canvas: HTMLCanvasElement; renderer: VideoRenderer | null } | null = null
let frame = 0
let last = 0
let turn = 0
let pace = FULL
let closing: ReturnType<typeof setTimeout> | undefined

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

function open() {
  if (engine) return engine
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH; canvas.height = HEIGHT
  let renderer: VideoRenderer | null = null
  // Without WebGL the tiles show the plain scenes.
  try { renderer = new VideoRenderer(canvas) } catch { renderer = null }
  engine = { canvas, renderer }
  canvas.addEventListener('webglcontextlost', () => { if (engine?.canvas === canvas) engine = null }, { once: true })
  return engine
}

function pictureOf(url: string | null | undefined) {
  if (!url) return null
  let picture = pictures.get(url)
  if (!picture) {
    picture = new Image()
    if (!/^(blob|data):/.test(url)) picture.crossOrigin = 'anonymous'
    picture.src = url
    if (pictures.size > 40) pictures.delete(pictures.keys().next().value!)
    pictures.set(url, picture)
  }
  return picture.complete && picture.naturalWidth > 0 ? picture : null
}

const layer = (source: HTMLCanvasElement | HTMLImageElement, effect: EffectId, time: number, drift: number): ClipLayer => ({
  source,
  width: source instanceof HTMLImageElement ? source.naturalWidth : source.width,
  height: source instanceof HTMLImageElement ? source.naturalHeight : source.height,
  fit: 'cover', grade: NEUTRAL_GRADE, effect, amount: 0.8, time,
  // A slow push-in, so a still picture looks like footage.
  transform: { scale: 1.1 + 0.06 * Math.sin(drift * 1.1), x: 0.025 * Math.sin(drift * 0.8), y: 0, rotate: 0, flipX: false, flipY: false },
})

/** Large enough to read in a tile (`big`: on a small card), small enough for its longest line to fit. */
function tileTitle(patch: Partial<Title>, big = false): Title {
  const text = patch.text ?? 'Title'
  const longest = Math.max(...text.split('\n').map(line => line.length))
  const size = Math.min(big ? 0.4 : (patch.size ?? 0.1) * 2, ((big ? 0.94 : 0.82) * WIDTH) / (longest * 0.64 * (1 + (patch.letterSpacing ?? 0)) * HEIGHT))
  return { ...TITLE_DEFAULTS, ...patch, id: 'preview', text, size, x: 0.5, y: 0.5, start: 0, duration: 2.6, maxWidth: 0.96 }
}

/** Draws one tile at `t` seconds. False: something it needs is still loading. */
function paint(tile: Tile, t: number): boolean {
  const context = tile.canvas.getContext('2d')
  if (!context) return true
  const { of } = tile
  const [warm, cool] = previewScenes()
  if (of.kind === 'title') {
    const backdrop = context.createLinearGradient(0, 0, WIDTH, HEIGHT)
    backdrop.addColorStop(0, '#2b2352'); backdrop.addColorStop(1, '#10283c')
    context.fillStyle = backdrop
    context.fillRect(0, 0, WIDTH, HEIGHT)
    const behind = pictureOf(of.thumbnail)
    if (behind) {
      const fill = Math.max(WIDTH / behind.naturalWidth, HEIGHT / behind.naturalHeight), w = behind.naturalWidth * fill, h = behind.naturalHeight * fill
      context.drawImage(behind, (WIDTH - w) / 2, (HEIGHT - h) / 2, w, h)
      // Darker, so the words stand out at this size.
      context.fillStyle = 'rgba(0,0,0,0.42)'
      context.fillRect(0, 0, WIDTH, HEIGHT)
    }
    // The whole tile breathes, so the plainer styles keep moving after they arrive.
    const scale = 1 + 0.045 * Math.sin(t * 2.4)
    context.save()
    context.translate(WIDTH / 2, HEIGHT / 2 + 2.5 * Math.sin(t * 1.7)); context.scale(scale, scale); context.translate(-WIDTH / 2, -HEIGHT / 2)
    drawTitle(context, tileTitle(of.patch, of.thumbnail !== undefined), t % 2.6, WIDTH, HEIGHT)
    context.restore()
    return !of.thumbnail || Boolean(behind)
  }
  const { canvas, renderer } = open()
  if (!renderer) { context.drawImage(warm, 0, 0, WIDTH, HEIGHT); return true }
  let ready = true
  if (of.kind === 'effect') {
    if (!renderer.ready('fx', of.id)) { renderer.build('fx', of.id); ready = false }
    const picture = pictureOf(of.thumbnail)
    if (of.thumbnail && !picture) ready = false
    const draw = (source: HTMLCanvasElement | HTMLImageElement) => renderer.draw(layer(source, ready ? of.id : 'none', t % EFFECT_LOOP, t))
    try { draw(picture ?? warm) } catch { draw(warm) }
  } else {
    if (!renderer.ready('mix', of.id)) { renderer.build('mix', of.id); ready = false }
    // Over and back again without a rest, so the loop neither jumps nor stops.
    const length = 1.9, round = Math.floor(t / length), at = t - round * length
    const [from, to] = round % 2 ? [cool, warm] : [warm, cool]
    const progress = of.id === 'cut' ? (at < length / 2 ? 0 : 1) : Math.min(1, at / 1.75)
    renderer.draw(layer(from, 'none', at, t), layer(to, 'none', at, t), of.id, ready ? progress : 0)
  }
  context.drawImage(canvas, 0, 0, WIDTH, HEIGHT)
  return ready
}

function loop(now: number) {
  frame = 0
  const list = [...tiles].filter(tile => tile.visible)
  const calm = still()
  if (now - last >= pace.every - 2) {
    last = now
    const began = performance.now()
    for (let i = 0; i < list.length && performance.now() - began < pace.budget; i++) {
      turn = (turn + 1) % list.length
      const tile = list[turn]
      if (calm && tile.drawn) continue
      // At rest, a tile shows the moment that says the most.
      const t = calm ? (tile.of.kind === 'transition' ? 0.9 : 1.6) : now / 1000 + tile.offset
      // One tile that fails must not stop the others.
      try { tile.drawn = paint(tile, t) } catch (error) { if (!tile.drawn) console.warn('A preview could not be drawn.', error); tile.drawn = true }
    }
  }
  if (list.some(tile => !calm || !tile.drawn)) wake()
}
const wake = () => { if (!frame && tiles.size) frame = requestAnimationFrame(loop) }

/** Draws the tiles less often while the project plays or exports, to leave it the room. */
export function easePreviews(value: boolean) { pace = value ? LIGHT : FULL; wake() }

export function MotionPreview({ of, index }: { of: PreviewOf; index: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { kind } = of
  const id = of.kind === 'title' ? JSON.stringify(of.patch) : of.id
  const thumbnail = of.kind === 'transition' ? undefined : of.thumbnail

  useEffect(() => {
    const canvas = ref.current!
    const what = (kind === 'title' ? { kind, patch: JSON.parse(id), thumbnail } : { kind, id, thumbnail }) as PreviewOf
    const entry: Tile = { canvas, of: what, offset: index * 0.17, visible: false, drawn: false }
    tiles.add(entry)
    clearTimeout(closing)
    const observer = new IntersectionObserver(seen => { entry.visible = seen[seen.length - 1].isIntersecting; wake() }, { rootMargin: '40px' })
    observer.observe(canvas)
    return () => {
      observer.disconnect()
      tiles.delete(entry)
      // Give the GPU back once every panel of tiles has closed.
      if (!tiles.size) closing = setTimeout(() => { if (!tiles.size) { engine?.renderer?.dispose(); engine = null } }, 4000)
    }
  }, [kind, id, thumbnail, index])

  return <canvas ref={ref} width={WIDTH} height={HEIGHT} aria-hidden="true" className="block aspect-video w-full rounded-[7px] bg-white/[0.05]" />
}

export type PreviewItem = { key: string; name: string; of: PreviewOf }
export type PreviewGroups = ReadonlyArray<{ title?: string; items: ReadonlyArray<PreviewItem> }>

/** A tile on its way somewhere: `move` as it travels, then `drop`, or `cancel`. */
export type TileDrag = (phase: 'move' | 'drop' | 'cancel', key: string, x: number, y: number) => void

/**
 * Picks a tile up: at once with a mouse, after a short hold with a finger (so a
 * swipe still scrolls the panel). A copy of the tile follows the pointer.
 */
function useTileDrag(onDrag?: TileDrag) {
  const root = useRef<HTMLDivElement>(null)
  const carrying = useRef(false)
  /** The click that ends a drag is not a tap on the tile. */
  const dragged = useRef(false)
  const cleanup = useRef<(() => void) | null>(null)

  useEffect(() => {
    const node = root.current
    // Once a finger carries a tile, the panel must not scroll with it.
    const hold = (event: TouchEvent) => { if (carrying.current && event.cancelable) event.preventDefault() }
    node?.addEventListener('touchmove', hold, { passive: false })
    return () => { node?.removeEventListener('touchmove', hold); cleanup.current?.() }
  }, [])

  const start = (event: ReactPointerEvent<HTMLButtonElement>, key: string) => {
    dragged.current = false
    if (!onDrag || event.button !== 0 || event.currentTarget.disabled) return
    cleanup.current?.()
    const button = event.currentTarget
    const touch = event.pointerType !== 'mouse'
    const pointer = event.pointerId
    const x0 = event.clientX, y0 = event.clientY
    const picture = button.querySelector('canvas')
    const panel = button.closest('aside')
    let ghost: HTMLCanvasElement | null = null
    const lift = (x: number, y: number) => {
      carrying.current = true
      dragged.current = true
      ghost = document.createElement('canvas')
      ghost.width = WIDTH; ghost.height = HEIGHT
      ghost.style.cssText = 'position:fixed;left:0;top:0;z-index:9999;width:112px;border-radius:9px;pointer-events:none;box-shadow:0 14px 34px rgba(0,0,0,.55);opacity:.95'
      document.body.append(ghost)
      if (touch) {
        navigator.vibrate?.(12)
        // On a phone the panel lies over the timeline: it steps aside.
        if (panel && window.matchMedia('(max-width: 1023px)').matches) { panel.style.transition = 'transform 180ms ease-out'; panel.style.transform = 'translateY(110%)' }
      }
      carry(x, y)
    }
    const carry = (x: number, y: number) => {
      if (!ghost) return
      if (picture) ghost.getContext('2d')?.drawImage(picture, 0, 0)
      ghost.style.transform = `translate(${x - 56}px, ${y - (touch ? 92 : 74)}px)`
      onDrag('move', key, x, y)
    }
    const timer = touch ? window.setTimeout(() => lift(x0, y0), 260) : 0
    const move = (next: PointerEvent) => {
      if (next.pointerId !== pointer) return
      if (ghost) { carry(next.clientX, next.clientY); return }
      const far = Math.hypot(next.clientX - x0, next.clientY - y0)
      if (touch ? far > 10 : false) end()
      else if (!touch && far > 5) lift(next.clientX, next.clientY)
    }
    const end = () => {
      window.clearTimeout(timer)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('keydown', escape, true)
      ghost?.remove(); ghost = null
      carrying.current = false
      cleanup.current = null
      if (panel && touch) { panel.style.transform = ''; window.setTimeout(() => { panel.style.transition = '' }, 200) }
    }
    const up = (next: PointerEvent) => {
      if (next.pointerId !== pointer) return
      const held = Boolean(ghost)
      end()
      if (held) onDrag('drop', key, next.clientX, next.clientY)
    }
    const stop = () => { const held = Boolean(ghost); end(); if (held) onDrag('cancel', key, 0, 0) }
    const escape = (next: KeyboardEvent) => { if (next.key === 'Escape' && ghost) { next.preventDefault(); next.stopPropagation(); stop() } }
    cleanup.current = stop
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('keydown', escape, true)
  }
  return { root, start, dragged }
}

/**
 * The tiles of a panel. Memoised, because the editor renders on every frame it
 * plays: keep `groups`, `onPick` and `onDrag` the same object between renders.
 */
export const PreviewPanel = memo(function PreviewPanel({ groups, active, thumbnail, disabled = false, onPick, onDrag }: {
  groups: PreviewGroups
  /** The key in use now, if the panel shows one. */
  active?: string
  /** Effects play on this picture instead of the sample. */
  thumbnail?: string | null
  disabled?: boolean
  onPick: (key: string) => void
  /** Tiles can be dragged out, onto the timeline or the picture. */
  onDrag?: TileDrag
}) {
  const { root, start, dragged } = useTileDrag(onDrag)
  return (
    <div ref={root} className="space-y-4">
      {groups.map((group, at) => (
        <section key={at}>
          {group.title ? <h3 className="mb-1.5 text-[11px] font-semibold text-foreground/90">{group.title}</h3> : null}
          <div className="grid grid-cols-2 gap-1.5">
            {group.items.map(({ key, name, of }, index) => (
              <button key={key} type="button" disabled={disabled} aria-pressed={active === undefined ? undefined : active === key} onPointerDown={event => start(event, key)} onClick={() => { if (dragged.current) { dragged.current = false; return } onPick(key) }}
                onContextMenu={onDrag ? event => event.preventDefault() : undefined}
                className={`min-w-0 select-none [-webkit-touch-callout:none] ${onDrag && !disabled ? 'cursor-grab' : ''} rounded-[10px] p-1 text-left transition-[background-color,transform] duration-150 active:scale-[0.97] disabled:opacity-45 ${active === key ? 'bg-primary text-primary-foreground' : 'bg-white/[0.04] enabled:hover:bg-white/[0.09]'}`}>
                <MotionPreview of={of.kind === 'effect' ? { ...of, thumbnail } : of} index={index} />
                <span className="block truncate px-1 pb-0.5 pt-1 text-[10.5px] font-medium">{name}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
})

/** The fonts the text styles are drawn in; tiles pick them up as they arrive. */
export function loadTitleFonts(presets: ReadonlyArray<{ patch: Partial<Title> }>) {
  const wanted = [...presets, ...TITLE_LOOKS].map(({ patch }) => ({ family: patch.font ?? TITLE_DEFAULTS.font, weight: String(patch.weight ?? TITLE_DEFAULTS.weight) }))
  void preloadFonts(wanted).then(() => { for (const tile of tiles) if (tile.of.kind === 'title') tile.drawn = false; wake() }).catch(() => undefined)
}
