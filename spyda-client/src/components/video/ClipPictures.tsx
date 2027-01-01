import { Zap } from '../ui/icons'
import { stripParts, useStrip } from '../../lib/video/frames'
import type { MediaItem, Title } from '../../lib/video/timeline'
import type { EffectId } from '../../lib/video/renderer'
import { MotionPreview } from './MotionPreview'
import Waveform from './Waveform'

/** The pictures along a clip on the timeline: what the video shows at each moment. */
export function Filmstrip({ media, from, to, speed, zoom, height, offset = 0 }: {
  media?: MediaItem; from: number; to: number; speed: number; zoom: number; height: number
  /** How far the tile starts after the clip does, in pixels. */
  offset?: number
}) {
  const frames = useStrip(media)
  if (!media || !frames.length) return null
  const tile = media.width && media.height ? Math.max(24, (height * media.width) / media.height) : 100
  let last: string | null = null
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
      {stripParts(frames.length, media.duration, from, to, speed).map(part => {
        last = frames[part.index] ?? last
        return last ? <span key={part.index} className="absolute inset-y-0" style={{ left: part.start * zoom - offset, width: part.length * zoom + 1, backgroundImage: `url(${last})`, backgroundSize: `${tile}px 100%`, backgroundRepeat: 'repeat-x' }} /> : null
      })}
    </span>
  )
}

export type Art =
  | { kind: 'picture'; src: string | null }
  | { kind: 'title'; title: Title; over: string | null }
  | { kind: 'effect'; effect: EffectId; over: string | null }
  | { kind: 'sound'; media?: MediaItem; from: number; to: number; tint: string }

const BOX = 'relative block h-9 w-16 shrink-0 overflow-hidden rounded-[7px] bg-[#16211b]'

/** The small picture on a card of the "In use" list: the clip, the title on its video, the effect at work, the sound's wave. */
export function CardArt({ art, index }: { art: Art; index: number }) {
  if (art.kind === 'sound') {
    return (
      <span className={BOX} style={{ background: `rgba(${art.tint},0.16)` }}>
        {art.media?.sfx ? <Zap className="absolute inset-0 m-auto h-4 w-4" style={{ color: `rgb(${art.tint})` }} /> : <Waveform media={art.media} from={art.from} to={art.to} width={64} height={36} step={4} color={`rgba(${art.tint},0.95)`} />}
      </span>
    )
  }
  if (art.kind === 'effect') return <span className={BOX}><MotionPreview of={{ kind: 'effect', id: art.effect, thumbnail: art.over }} index={index} /></span>
  // Captions come by the hundred: theirs stay still.
  if (art.kind === 'title' && !art.title.caption) return <span className={BOX}><MotionPreview of={{ kind: 'title', patch: art.title, thumbnail: art.over }} index={index} /></span>
  const src = art.kind === 'title' ? art.over : art.src
  return (
    <span className={BOX}>
      {src ? <img src={src} alt="" draggable={false} loading="lazy" className="h-full w-full object-cover" /> : null}
      {art.kind === 'title' ? <span className="absolute inset-x-1 bottom-1 truncate text-center text-[7px] font-bold leading-[9px] text-white [text-shadow:0_0_3px_#000,0_1px_2px_#000]">{art.title.text.split('\n')[0]}</span> : null}
    </span>
  )
}
