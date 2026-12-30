import { memo, useEffect, useRef } from 'react'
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
 * tile, because a browser only allows a page a handful of WebGL contexts. Only
 * tiles on screen are drawn, and none while the project itself plays.
 */

export type PreviewOf =
  | { kind: 'transition'; id: TransitionId }
  | { kind: 'effect'; id: EffectId; thumbnail?: string | null }
  | { kind: 'title'; patch: Partial<Title> }

const WIDTH = 256, HEIGHT = 144
const FRAME_MS = 1000 / 24
/** How much of one frame the tiles may use; the rest wait for the next one. */
const BUDGET_MS = 9

type Tile = { canvas: HTMLCanvasElement; of: PreviewOf; offset: number; visible: boolean; drawn: boolean }

const tiles = new Set<Tile>()
const pictures = new Map<string, HTMLImageElement>()
let engine: { canvas: HTMLCanvasElement; renderer: VideoRenderer | null } | null = null
let frame = 0
let last = 0
let turn = 0
let paused = false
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
  transform: { scale: 1.06 + 0.04 * Math.sin(drift * 0.7), x: 0.012 * Math.sin(drift * 0.5), y: 0, rotate: 0, flipX: false, flipY: false },
})

/** Large enough to read in a tile, small enough for its longest line to fit. */
function tileTitle(patch: Partial<Title>): Title {
  const text = patch.text ?? 'Title'
  const longest = Math.max(...text.split('\n').map(line => line.length))
  const size = Math.min((patch.size ?? 0.1) * 2, (0.82 * WIDTH) / (longest * 0.64 * (1 + (patch.letterSpacing ?? 0)) * HEIGHT))
  return { ...TITLE_DEFAULTS, ...patch, id: 'preview', text, size, x: 0.5, y: 0.5, start: 0, duration: 3.4, maxWidth: 0.96 }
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
    drawTitle(context, tileTitle(of.patch), t % 3.6, WIDTH, HEIGHT)
    return true
  }
  const { canvas, renderer } = open()
  if (!renderer) { context.drawImage(warm, 0, 0, WIDTH, HEIGHT); return true }
  let ready = true
  if (of.kind === 'effect') {
    if (!renderer.ready('fx', of.id)) { renderer.build('fx', of.id); ready = false }
    const picture = pictureOf(of.thumbnail)
    if (of.thumbnail && !picture) ready = false
    const draw = (source: HTMLCanvasElement | HTMLImageElement) => renderer.draw(layer(source, ready ? of.id : 'none', t, t))
    try { draw(picture ?? warm) } catch { draw(warm) }
  } else {
    if (!renderer.ready('mix', of.id)) { renderer.build('mix', of.id); ready = false }
    // Hold, change over, hold; then back again, so the loop never jumps.
    const length = 2.5, round = Math.floor(t / length), at = t - round * length
    const [from, to] = round % 2 ? [cool, warm] : [warm, cool]
    const progress = of.id === 'cut' ? (at < 1.1 ? 0 : 1) : Math.min(1, Math.max(0, (at - 0.4) / 1.5))
    renderer.draw(layer(from, 'none', at, t), layer(to, 'none', at, t), of.id, ready ? progress : 0)
  }
  context.drawImage(canvas, 0, 0, WIDTH, HEIGHT)
  return ready
}

function loop(now: number) {
  frame = 0
  const list = [...tiles].filter(tile => tile.visible)
  const calm = still()
  if (now - last >= FRAME_MS - 2) {
    last = now
    const began = performance.now()
    for (let i = 0; i < list.length && performance.now() - began < BUDGET_MS; i++) {
      turn = (turn + 1) % list.length
      const tile = list[turn]
      if ((paused || calm) && tile.drawn) continue
      // At rest, a tile shows the moment that says the most.
      const t = calm ? (tile.of.kind === 'transition' ? 1.1 : 1.6) : now / 1000 + tile.offset
      tile.drawn = paint(tile, t)
    }
  }
  if (list.some(tile => !(paused || calm) || !tile.drawn)) wake()
}
const wake = () => { if (!frame && tiles.size) frame = requestAnimationFrame(loop) }

/** Stops the tiles while the project plays or exports, so they never cost it a frame. */
export function pausePreviews(value: boolean) { paused = value; wake() }

function MotionPreview({ of, index }: { of: PreviewOf; index: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { kind } = of
  const id = of.kind === 'title' ? JSON.stringify(of.patch) : of.id
  const thumbnail = of.kind === 'effect' ? of.thumbnail : undefined

  useEffect(() => {
    const canvas = ref.current!
    const what = (kind === 'title' ? { kind, patch: JSON.parse(id) } : { kind, id, thumbnail }) as PreviewOf
    const entry: Tile = { canvas, of: what, offset: index * 0.17, visible: false, drawn: false }
    tiles.add(entry)
    clearTimeout(closing)
    const observer = new IntersectionObserver(([seen]) => { entry.visible = seen.isIntersecting; wake() }, { rootMargin: '40px' })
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

/**
 * The tiles of a panel. Memoised, because the editor renders on every frame it
 * plays: keep `groups` and `onPick` the same object between renders.
 */
export const PreviewPanel = memo(function PreviewPanel({ groups, active, thumbnail, disabled = false, onPick }: {
  groups: PreviewGroups
  /** The key in use now, if the panel shows one. */
  active?: string
  /** Effects play on this picture instead of the sample. */
  thumbnail?: string | null
  disabled?: boolean
  onPick: (key: string) => void
}) {
  return (
    <div className="space-y-4">
      {groups.map((group, at) => (
        <section key={at}>
          {group.title ? <h3 className="mb-1.5 text-[11px] font-semibold text-foreground/90">{group.title}</h3> : null}
          <div className="grid grid-cols-2 gap-1.5">
            {group.items.map(({ key, name, of }, index) => (
              <button key={key} type="button" disabled={disabled} aria-pressed={active === undefined ? undefined : active === key} onClick={() => onPick(key)}
                className={`min-w-0 rounded-[10px] p-1 text-left transition-[background-color,transform] duration-150 active:scale-[0.97] disabled:opacity-45 ${active === key ? 'bg-primary text-primary-foreground' : 'bg-white/[0.04] enabled:hover:bg-white/[0.09]'}`}>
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
