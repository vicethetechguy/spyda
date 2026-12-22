import { useEffect, useMemo, useState } from 'react'
import { barsBetween, loadPeaks } from '../../lib/video/waveform'

/**
 * A sound drawn as rounded bars, from the sound itself. `from`..`to` is the
 * part in use, so trimming a sound on the timeline trims its picture too.
 */
export default function Waveform({ media, from, to, width, height, color, step = 6 }: {
  media?: { id: string; url: string; duration: number; size?: number }
  from: number
  to: number
  width: number
  height: number
  color: string
  step?: number
}) {
  const [peaks, setPeaks] = useState<Float32Array | null>(null)
  const id = media?.id, url = media?.url
  useEffect(() => {
    if (!media || !url) return
    let live = true
    void loadPeaks(media).then(found => { if (live) setPeaks(found) })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, url])

  const gap = Math.max(step, width / 4000)
  const count = Math.max(1, Math.floor(width / gap))
  const path = useMemo(() => {
    const bars = peaks ? barsBetween(peaks, from, to, count) : null
    const middle = height / 2, reach = middle - 2
    let line = ''
    for (let index = 0; index < count; index++) {
      // Until the sound is read (or when it cannot be) the bars stay flat: never an invented wave.
      const half = Math.max(0.6, (bars?.[index] ?? 0) * reach)
      const x = ((index + 0.5) * gap).toFixed(1)
      line += `M${x} ${(middle - half).toFixed(1)}V${(middle + half).toFixed(1)}`
    }
    return line
  }, [peaks, from, to, count, gap, height])

  return (
    <svg aria-hidden="true" width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="pointer-events-none block">
      <path d={path} stroke={color} strokeWidth={Math.min(4, gap * 0.52)} strokeLinecap="round" fill="none" />
    </svg>
  )
}
