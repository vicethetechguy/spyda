import { useEffect, useRef, useState } from 'react'
import type { Clip } from '../../lib/video/timeline'
import type { MotionMessage, Point, Sample, Stabilisation } from '../../lib/video/motion'

export default function MotionTools({ clip, url, stop, onSteady, onTrack }: {
  clip: Clip
  url: string
  stop: () => void
  onSteady: (data?: Stabilisation) => void
  onTrack: (path: Sample[], label: string, lost: boolean) => void
}) {
  const [tracking, setTracking] = useState(false)
  const [target, setTarget] = useState<Point>({ x: 0.5, y: 0.5 })
  const [label, setLabel] = useState('Your label')
  const [progress, setProgress] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const job = useRef<Worker | null>(null)
  const data = clip.stabilisation
  const cancel = () => { job.current?.terminate(); job.current = null; setProgress(null) }
  useEffect(() => () => job.current?.terminate(), [])
  const run = () => {
    stop()
    setMessage('')
    setProgress(0)
    try {
      const worker = new Worker(new URL('../../lib/video/motion.worker.ts', import.meta.url), { type: 'module' })
      job.current = worker
      worker.onmessage = ({ data }: MessageEvent<MotionMessage>) => {
        if (job.current !== worker) return
        if ('progress' in data) { setProgress(data.progress); return }
        cancel()
        if ('error' in data) { setMessage(data.error); return }
        if (tracking) onTrack(data.path, label.trim(), data.lost)
        else {
          const margin = data.path.reduce((max, p) => Math.max(max, Math.abs(p.x), Math.abs(p.y)), 0)
          if (!margin) setMessage('No camera shake detected in this shot.')
          else onSteady({ path: data.path, margin, strength: 0.8 })
        }
      }
      worker.onerror = () => { cancel(); setMessage('Motion analysis failed. Try a shorter shot.') }
      worker.postMessage({ url, from: clip.in, to: clip.out, target: tracking ? target : undefined })
    } catch { cancel(); setMessage('This browser cannot start motion analysis.') }
  }
  const button = 'h-8 w-full rounded-lg text-[11px] font-semibold'
  return <div className="space-y-2 text-[11px]">
    <div className="flex gap-1 rounded-lg bg-black/20 p-1">
      {['Stabilise', 'Track label'].map((name, i) =>
        <button key={name} type="button" disabled={progress !== null} aria-pressed={tracking === !!i} onClick={() => { setTracking(!!i); setMessage('') }}
          className="flex-1 rounded-md py-1.5 aria-pressed:bg-white/10 aria-pressed:text-primary">{name}</button>)}
    </div>
    {tracking ? <>
      <p className="text-muted-foreground">Pick a distinct detail in the first frame. Drag the label in the main preview to adjust its offset.</p>
      <button type="button" aria-label="Pick a tracking point" disabled={progress !== null} className="relative mx-auto block cursor-crosshair overflow-hidden rounded-lg"
        onClick={event => {
          const rect = event.currentTarget.getBoundingClientRect()
          if (event.detail) setTarget({ x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height })
        }}
        onKeyDown={event => {
          if (!event.key.startsWith('Arrow')) return
          event.stopPropagation(); event.preventDefault()
          setTarget(p => ({ x: Math.max(0, Math.min(1, p.x + (event.key === 'ArrowRight' ? 0.01 : event.key === 'ArrowLeft' ? -0.01 : 0))),
            y: Math.max(0, Math.min(1, p.y + (event.key === 'ArrowDown' ? 0.01 : event.key === 'ArrowUp' ? -0.01 : 0))) }))
        }}>
        <video className="pointer-events-none block max-h-52 max-w-full" muted playsInline preload="auto" src={url} onLoadedMetadata={e => { e.currentTarget.currentTime = clip.in }} />
        <span className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary ring-1 ring-black" style={{ left: target.x * 100 + '%', top: target.y * 100 + '%' }} />
      </button>
      <input aria-label="Tracked label" value={label} disabled={progress !== null} onChange={e => setLabel(e.target.value)} className="w-full rounded-lg bg-white/5 px-2 py-2" />
    </> : data ? <>
      <label className="flex justify-between">Strength · {Math.round(data.strength * 100)}%
        <input className="w-28 accent-primary" type="range" min={0} max={100} value={Math.round(data.strength * 100)}
          onChange={e => onSteady({ ...data, strength: Number(e.target.value) / 100 })} />
      </label>
      <p className="text-muted-foreground">Edge crop {(100 * data.margin * data.strength).toFixed(1)}% per side to hide movement.</p>
    </> : <p className="text-muted-foreground">Reduce sideways and vertical shake. Spyda crops the edges slightly and keeps your keyframes.</p>}
    {progress !== null ? <>
      <progress className="w-full accent-primary" value={progress} max={100} aria-label="Motion analysis" />
      <button className={button + ' bg-white/10'} onClick={cancel} type="button">Cancel analysis · {progress}%</button>
    </> : !tracking && data ?
      <button className={button + ' bg-white/10'} type="button" onClick={() => onSteady()}>Remove stabilisation</button> :
      <button className={button + ' bg-primary text-primary-foreground disabled:opacity-40'} type="button" disabled={tracking && !label.trim()} onClick={run}>{tracking ? 'Track and add label' : 'Stabilise clip'}</button>}
    {message && <p role="status" className="text-amber-300">{message}</p>}
  </div>
}
