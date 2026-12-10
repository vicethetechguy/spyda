import { useEffect, useRef, useState } from 'react'
import { resolveAssetRef } from '../../lib/asset-store'
import { Eraser, RotateCcw, Scissors, Undo2 } from '../ui/icons'
import EditorDialog, { ui } from './EditorDialog'

type Point = { x: number; y: number }
type Stroke = { mode: 'erase' | 'restore'; size: number; points: Point[] }

function paint(ctx: CanvasRenderingContext2D, stroke: Stroke, source: HTMLImageElement, inverse = false) {
  const { width: w, height: h } = ctx.canvas
  const path = new Path2D()
  const r = stroke.size * Math.min(w, h) / 2
  const first = stroke.points[0]
  path.moveTo(first.x * w, first.y * h)
  for (const p of stroke.points.slice(1)) path.lineTo(p.x * w, p.y * h)
  const restore = (stroke.mode === 'restore') !== inverse
  ctx.save()
  ctx.globalCompositeOperation = restore ? 'source-over' : 'destination-out'
  if (restore) {
    const pattern = ctx.createPattern(source, 'no-repeat')!
    pattern.setTransform(new DOMMatrix().scale(w / source.naturalWidth, h / source.naturalHeight))
    ctx.strokeStyle = ctx.fillStyle = pattern
  } else ctx.strokeStyle = ctx.fillStyle = '#000'
  ctx.lineWidth = 2 * r
  ctx.lineCap = ctx.lineJoin = 'round'
  if (stroke.points.length === 1) {
    ctx.beginPath(); ctx.arc(first.x * w, first.y * h, r, 0, Math.PI * 2); ctx.fill()
  } else ctx.stroke(path)
  ctx.restore()
}

export default function RefineCutout({ image, sourceRef, name, onClose, onSave }: {
  image: HTMLImageElement; sourceRef?: string; name: string; onClose: () => void
  onSave: (result: Blob, separated?: Blob) => Promise<void>
}) {
  const preview = useRef<HTMLCanvasElement>(null)
  const draft = useRef<Stroke | null>(null)
  const [source, setSource] = useState<HTMLImageElement | null>(null)
  const [mode, setMode] = useState<Stroke['mode']>('erase')
  const [size, setSize] = useState(8)
  const [light, setLight] = useState(false)
  const [strokes, setStrokes] = useState<Stroke[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const scale = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight))
  useEffect(() => {
    let live = true
    if (sourceRef) void resolveAssetRef(sourceRef).then(async url => {
      if (!url) return
      const im = new Image(); im.src = url; await im.decode()
      if (live) setSource(im)
    }).catch(() => {})
    return () => { live = false }
  }, [sourceRef])
  function draw(canvas: HTMLCanvasElement, moves: Stroke[], separated = false) {
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    if (!separated) ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    for (const move of moves) paint(ctx, move, separated ? image : source || image, separated)
  }
  useEffect(() => { if (preview.current) draw(preview.current, strokes) }, [image, strokes, source])
  function point(event: React.PointerEvent<HTMLCanvasElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    return { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height }
  }
  async function save(split: boolean) {
    setBusy(true); setError('')
    try {
      const output = async (part: boolean) => {
        const c = document.createElement('canvas'); c.width = image.naturalWidth; c.height = image.naturalHeight
        draw(c, strokes, part)
        if (split) {
          const ctx = c.getContext('2d')!
          let visible = false
          for (let y = 0; y < c.height && !visible; y += 32) {
            const pixels = ctx.getImageData(0, y, c.width, Math.min(32, c.height - y)).data
            for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) { visible = true; break }
          }
          if (!visible) throw new Error('Brush over part of the object and leave some of it in place to split it.')
        }
        return new Promise<Blob>((ok, fail) => c.toBlob(b => b ? ok(b) : fail(Error('Could not save the cutout.')), 'image/png'))
      }
      await onSave(await output(false), split ? await output(true) : undefined)
      onClose()
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save changes.'); setBusy(false) }
  }
  const tool = 'inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[11.5px] font-medium text-muted-foreground transition-colors hover:text-foreground aria-pressed:bg-primary/[0.15] aria-pressed:text-primary'
  return (
    <EditorDialog
      icon={Scissors}
      title={`Refine cutout · ${name}`}
      description={<>Brush away what shouldn't be there. {source ? 'Restore brings back the original picture inside this crop.' : 'Restore brings back pixels from the cutout you opened.'} Split moves the brushed-away part to its own layer.</>}
      width={760}
      busy={busy}
      onClose={onClose}
      onKeyDown={e => { if (!busy && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); setStrokes(s => s.slice(0, -1)) } }}
      footer={
        <>
          <button type="button" className={`${ui.secondary} w-full sm:mr-auto sm:w-auto`} disabled={busy || !strokes.length} onClick={() => setStrokes(s => s.slice(0, -1))}><Undo2 className="h-3.5 w-3.5" />Undo stroke</button>
          <button type="button" className={ui.secondary} disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className={ui.secondary} disabled={busy || !strokes.some(s => s.mode === 'erase')} onClick={() => void save(true)}>Split into layers</button>
          <button type="button" className={ui.primary} disabled={busy || !strokes.length} onClick={() => void save(false)}>{busy ? 'Saving…' : 'Apply'}</button>
        </>
      }
    >
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className={ui.segments}>
            {(['erase', 'restore'] as const).map(m => (
              <button key={m} type="button" className={tool} aria-pressed={mode === m} onClick={() => setMode(m)}>
                {m === 'erase' ? <Eraser className="h-3.5 w-3.5" /> : <RotateCcw className="h-3.5 w-3.5" />}{m === 'erase' ? 'Erase' : 'Restore'}
              </button>
            ))}
          </div>
          <label className="flex min-w-[180px] flex-1 items-center gap-2.5 text-[11.5px] text-muted-foreground">
            Brush
            <input aria-label="Brush size" type="range" min="1" max="35" value={size} onChange={e => setSize(+e.target.value)} className="min-w-0 flex-1 accent-[hsl(var(--primary))]" />
            <span className="w-8 text-right font-mono tabular-nums text-foreground">{size}%</span>
          </label>
          <div className={ui.segments} aria-label="Preview background">
            <button type="button" className={tool} aria-pressed={!light} onClick={() => setLight(false)}>Dark</button>
            <button type="button" className={tool} aria-pressed={light} onClick={() => setLight(true)}>Light</button>
          </div>
        </div>
        <div className="grid place-items-center overflow-hidden rounded-2xl p-3 ring-1 ring-white/[0.06]" style={{ background: light ? '#f5f5f5' : '#17191c' }}>
          <canvas ref={preview} aria-label="Cutout brush preview" width={Math.max(1, Math.round(image.naturalWidth * scale))} height={Math.max(1, Math.round(image.naturalHeight * scale))}
            className="block max-h-[52vh] max-w-full touch-none cursor-crosshair" style={{ width: 'auto', height: 'auto' }}
            onPointerDown={e => { if (busy || !e.isPrimary || e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); draft.current = { mode, size: size / 100, points: [point(e)] }; draw(e.currentTarget, [...strokes, draft.current]) }}
            onPointerMove={e => { if (draft.current && e.isPrimary) { draft.current.points.push(point(e)); draw(e.currentTarget, [...strokes, draft.current]) } }}
            onPointerUp={e => { if (!e.isPrimary || !draft.current) return; const move = draft.current; draft.current = null; setStrokes(s => [...s, move]) }}
            onPointerCancel={e => { draft.current = null; draw(e.currentTarget, strokes) }} />
        </div>
        {error ? <p role="alert" className="rounded-xl bg-red-500/10 px-3 py-2 text-[11.5px] text-red-200">{error}</p> : null}
      </fieldset>
    </EditorDialog>
  )
}
