import { ColorInput } from '../ui/ColorPicker'
import SpydaSelect from '../ui/SpydaSelect'
import { useEffect, useRef, useState } from 'react'
import type { Clip } from '../../lib/video/timeline'
import type { Cutout, CutoutMessage, Matte } from '../../lib/video/cutout'

export default function VideoCutout({ clip, url, overlay, matte, stop, apply, update }: {
  clip: Clip
  url: string
  overlay: boolean
  matte?: Matte
  stop: () => void
  apply: (blob: Blob, active: () => boolean) => Promise<void>
  update: (value?: Cutout) => void
}) {
  const job = useRef<Worker | null>(null)
  const [fps, setFps] = useState(6)
  const [progress, setProgress] = useState<number | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const data = clip.cutout
  const cancel = () => { job.current?.terminate(); job.current = null; setProgress(null) }
  useEffect(() => () => { job.current?.terminate(); job.current = null }, [])

  function run(device: 'cpu' | 'gpu') {
    stop()
    setError('')
    setStatus('Preparing the video and AI model…')
    setProgress(0)
    try {
      const worker = new Worker(new URL('../../lib/video/cutout.worker.ts', import.meta.url), { type: 'module' })
      job.current = worker
      worker.onerror = () => { cancel(); setError('Could not start background removal. Try Chrome or Edge.') }
      worker.onmessage = async ({ data }: MessageEvent<CutoutMessage>) => {
        if (worker !== job.current) return
        if ('status' in data) { setStatus(data.status); setProgress(data.progress); return }
        worker.terminate()
        if ('error' in data) {
          if (data.retryCPU) { run('cpu'); return }
          cancel()
          setError(data.error)
          return
        }
        setStatus('Saving the mask…')
        try { await apply(data.blob, () => job.current === worker) }
        catch { setError('Could not save this mask. Check available browser storage or try a shorter shot.') }
        finally { if (job.current === worker) cancel() }
      }
      worker.postMessage({ url, from: clip.in, to: clip.out, fps, device })
    } catch { cancel(); setError('This browser cannot start the video worker.') }
  }

  const btn = 'w-full rounded-lg py-2 text-[11px] font-semibold'
  const missing = data && !matte
  const extended = matte && (clip.in < matte.from - 0.001 || clip.out > matte.until + 0.001)
  return <div className="space-y-2 text-[11px]">
    {progress !== null ? <>
      <progress className="w-full accent-primary" max={1} value={progress} aria-label="Removing background" />
      <p role="status">{status}</p>
      <button type="button" className={btn + ' bg-white/10'} onClick={cancel}>Cancel</button>
    </> : <>
      {data && matte && <>
        <div className="flex gap-1">
          {(['transparent', 'colour', 'blur'] as const).filter(mode => overlay || mode !== 'transparent').map(mode =>
            <button key={mode} type="button" className="flex-1 rounded-md bg-white/5 px-1 py-2 capitalize aria-pressed:bg-primary/15 aria-pressed:text-primary" aria-pressed={data.mode === mode}
              onClick={() => update({ ...data, mode })}>{mode}</button>)}
        </div>
        {data.mode === 'colour' && <label className="flex items-center justify-between">Background colour
          <ColorInput label="Background colour" value={data.colour} onChange={colour => update({ ...data, colour })} />
        </label>}
        <label className="flex items-center justify-between">Edge softness
          <input type="range" className="w-28 accent-primary" min="0.02" max="0.5" step="0.01" value={data.feather} onChange={e => update({ ...data, feather: Number(e.target.value) })} />
        </label>
        <label className="flex items-center justify-between">Expand edge
          <input type="range" className="w-28 accent-primary" min="-0.3" max="0.3" step="0.01" value={-data.edge} onChange={e => update({ ...data, edge: -Number(e.target.value) })} />
        </label>
      </>}
      {missing && <p className="text-amber-300">Mask unavailable. Rebuild it or restore the original before exporting.</p>}
      {extended && <p className="text-amber-300">This clip extends past the mask. Rebuild to include the extra footage.</p>}
      {data && <button type="button" className={btn + ' bg-white/10'} onClick={() => { setError(''); update() }}>Restore original</button>}
      {(!data || missing || extended) && <>
        <p className="leading-4 text-muted-foreground">Isolate the main subject on this device. The first run downloads an AI model. Try a short shot first.</p>
        <div className="flex items-center justify-between">Mask detail
          <SpydaSelect ariaLabel="Mask detail" value={fps} onChange={setFps} options={[{ value: 6, label: 'Quick · 6 fps' }, { value: 12, label: 'Balanced · 12 fps' }, { value: 24, label: 'Fine · 24 fps' }]} />
        </div>
        <button type="button" className={btn + ' bg-primary text-primary-foreground'} onClick={() => run('gpu' in navigator ? 'gpu' : 'cpu')}>{data ? 'Rebuild mask' : 'Remove background'}</button>
      </>}
      <p className="leading-4 text-muted-foreground">{overlay ? 'Transparent areas show the tracks below this clip.' : 'For a different video behind the subject, put this clip on an overlay track.'}</p>
    </>}
    {error && <p role="alert" className="text-amber-300">{error}</p>}
  </div>
}
