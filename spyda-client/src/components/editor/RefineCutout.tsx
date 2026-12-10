import { useEffect, useRef, useState } from 'react'
import { resolveAssetRef } from '../../lib/asset-store'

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
  const dialog = useRef<HTMLDialogElement>(null)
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
  useEffect(() => { const d = dialog.current!; d.showModal(); return () => d.close() }, [])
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
  const button = 'rounded-md border border-white/20 px-3 py-1.5 text-sm disabled:opacity-40 aria-pressed:bg-white/20'
  return <dialog ref={dialog} aria-labelledby="refine-title" onCancel={e => { e.preventDefault(); if (!busy) onClose() }}
    onKeyDown={e => { e.stopPropagation(); if (!busy && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); setStrokes(s => s.slice(0,-1)) } }}
    className="m-auto max-h-[95vh] w-[min(94vw,720px)] overflow-auto rounded-xl bg-[#191a1d] p-5 text-white backdrop:bg-black/70">
    <h2 id="refine-title" className="font-semibold">Refine Cutout · {name}</h2>
    <p className="my-2 text-sm text-white/70">Brush away unwanted pixels. {source ? 'Restore reveals the source picture inside this crop.' : 'Restore brings back pixels from the cutout you opened.'} Split moves the brushed-away pixels to a separate layer.</p>
    <fieldset disabled={busy} className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      {(['erase','restore'] as const).map(m => <button key={m} className={button} aria-pressed={mode === m} onClick={() => setMode(m)}>{m === 'erase' ? 'Erase' : 'Restore'}</button>)}
      <label className="text-sm">Brush {size}% <input aria-label="Brush size" type="range" min="1" max="35" value={size} onChange={e => setSize(+e.target.value)} /></label>
      <button className={button} onClick={() => setLight(!light)}>{light ? 'Dark preview' : 'Light preview'}</button>
    </div>
    <div className="grid place-items-center overflow-hidden rounded-md" style={{ background: light ? '#f5f5f5' : '#292929' }}>
      <canvas ref={preview} aria-label="Cutout brush preview" width={Math.max(1, Math.round(image.naturalWidth * scale))} height={Math.max(1, Math.round(image.naturalHeight * scale))}
        className="block max-h-[52vh] max-w-full touch-none cursor-crosshair" style={{width:'auto', height:'auto'}}
        onPointerDown={e => { if (busy || !e.isPrimary || e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); draft.current = {mode,size:size/100,points:[point(e)]}; draw(e.currentTarget,[...strokes,draft.current]) }}
        onPointerMove={e => { if (draft.current && e.isPrimary) { draft.current.points.push(point(e)); draw(e.currentTarget,[...strokes,draft.current]) } }}
        onPointerUp={e => { if (!e.isPrimary || !draft.current) return; const move = draft.current; draft.current = null; setStrokes(s => [...s,move]) }}
        onPointerCancel={e => { draft.current = null; draw(e.currentTarget,strokes) }} />
    </div>
    {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    <div className="flex flex-wrap justify-end gap-2">
      <button className={button} disabled={!strokes.length} onClick={() => setStrokes(s => s.slice(0,-1))}>Undo stroke</button>
      <button className={button} onClick={onClose}>Cancel</button>
      <button className={button} disabled={!strokes.some(s => s.mode === 'erase')} onClick={() => void save(true)}>Split into layers</button>
      <button className={button} disabled={!strokes.length} onClick={() => void save(false)}>{busy ? 'Saving…' : 'Apply'}</button>
    </div></fieldset>
  </dialog>
}
