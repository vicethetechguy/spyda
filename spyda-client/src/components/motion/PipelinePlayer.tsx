import { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Play, RefreshCw } from '../ui/icons'
import { useUnlocked, useWatermarkLogoUrl } from '../../lib/watermark'
import { motionDocument, playerConfig, type MotionPlayerConfig, type MotionPlayerMessage } from '../../lib/motion-harness'

/**
 * The pipeline's preview: the sandboxed player plus scene chips. Picking a
 * scene loops just that scene, so it can be inspected on its own.
 */

type Scene = { title: string; start: number; end: number }

export default function PipelinePlayer({ config, scenes, onError, className = '', markKey }: {
  config: MotionPlayerConfig
  /** Marks the live preview with the Spyda watermark until this key is unlocked by a paid download. */
  markKey?: string
  scenes: Scene[]
  onError?: (message: string) => void
  className?: string
}) {
  const frameRef = useRef<HTMLIFrameElement | null>(null)
  const [state, setState] = useState<'loading' | 'playing' | 'error'>('loading')
  const [error, setError] = useState('')
  const [time, setTime] = useState(0)
  const [focus, setFocus] = useState<number | null>(null)
  const srcDoc = useMemo(() => motionDocument(config), [config])
  const size = playerConfig(config)
  const unlocked = useUnlocked(markKey ?? null)
  const marked = Boolean(markKey) && !unlocked
  const mark = useWatermarkLogoUrl(marked)
  const sizeRef = useRef(size)
  sizeRef.current = { ...size, watermark: marked ? mark : null }
  useEffect(() => { if (!marked) frameRef.current?.contentWindow?.postMessage({ type: 'unmark' }, '*') }, [marked])
  const errorRef = useRef(onError)
  errorRef.current = onError

  useEffect(() => {
    setState('loading'); setError(''); setFocus(null)
    const onMessage = (event: MessageEvent<MotionPlayerMessage>) => {
      if (event.source !== frameRef.current?.contentWindow || event.data?.source !== 'spyda-motion') return
      const message = event.data
      if (message.type === 'loaded') frameRef.current?.contentWindow?.postMessage({ type: 'init', config: sizeRef.current }, '*')
      if (message.type === 'ready') setState('playing')
      if (message.type === 'tick') setTime(message.t)
      if (message.type === 'error') { setState('error'); setError(message.message); errorRef.current?.(message.message) }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srcDoc])

  const send = (message: Record<string, unknown>) => frameRef.current?.contentWindow?.postMessage(message, '*')
  const inspect = (index: number | null) => {
    setFocus(index)
    if (index == null) send({ type: 'play' })
    else send({ type: 'play', from: scenes[index].start, to: scenes[index].end })
  }
  const current = scenes.findIndex(scene => time >= scene.start && time < scene.end)

  return (
    <div className={className}>
      <div className="relative mx-auto overflow-hidden rounded-[22px] border border-white/10 bg-[#050606] shadow-[0_30px_80px_rgba(0,0,0,0.5)]" style={{ aspectRatio: `${size.width} / ${size.height}`, maxHeight: '62vh' }}>
        <iframe ref={frameRef} title="Motion preview" sandbox="allow-scripts" srcDoc={srcDoc} className="absolute inset-0 h-full w-full border-0" />
        {state === 'loading' ? <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/40"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div> : null}
        {state === 'playing' ? (
          <span className="pointer-events-none absolute bottom-2.5 left-2.5 rounded-full bg-black/70 px-2 py-0.5 font-mono text-[10.5px] tabular-nums text-white/85">
            {time.toFixed(1)} / {config.duration}s{focus != null ? ` · ${scenes[focus]?.title}` : ''}
          </span>
        ) : null}
        {state === 'error' ? (
          <div className="absolute inset-x-3 bottom-3 rounded-xl bg-black/80 p-3 text-[11px] text-amber-200">
            <p className="font-semibold">The animation hit an error</p>
            <p className="mt-1 line-clamp-3 font-mono text-[10px] opacity-80">{error}</p>
          </div>
        ) : null}
      </div>
      {scenes.length ? (
        <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Inspect a scene">
          <button type="button" onClick={() => inspect(null)} className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-[11.5px] font-semibold transition-colors ${focus == null ? 'bg-primary text-primary-foreground' : 'bg-white/[0.06] text-muted-foreground hover:text-foreground'}`}>
            <Play className="h-3 w-3" /> Whole video
          </button>
          {scenes.map((scene, index) => (
            <button key={`${scene.title}-${index}`} type="button" onClick={() => inspect(index)} title={`${scene.start.toFixed(1)}–${scene.end.toFixed(1)} s`}
              className={`shrink-0 rounded-full px-3 py-1.5 text-[11.5px] font-semibold transition-colors ${focus === index ? 'bg-primary text-primary-foreground' : current === index ? 'bg-primary/15 text-primary ring-1 ring-primary/30' : 'bg-white/[0.06] text-muted-foreground hover:text-foreground'}`}>
              {index + 1}. {scene.title}
            </button>
          ))}
          <button type="button" onClick={() => inspect(focus)} aria-label="Replay" className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/[0.06] text-muted-foreground hover:text-foreground"><RefreshCw className="h-3.5 w-3.5" /></button>
        </div>
      ) : null}
    </div>
  )
}
