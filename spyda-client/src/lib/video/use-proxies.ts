import { useEffect, useRef, useState } from 'react'
import type { MediaItem, VideoProject } from './timeline'
import { previewSize, type ProxyMessage } from './preview'

// Proxies live only for this session. Media records always refer to originals.
export function useProxies(media: MediaItem[], project: VideoProject, enabled: boolean, exporting: boolean) {
  const cache = useRef(new Map<string, { url: string; bytes: number }>())
  const failed = useRef(new Set<string>())
  const [urls, setUrls] = useState(new Map<string, string>())
  const [progress, setProgress] = useState(0)
  const used = new Set([...project.clips, ...(project.overlays ?? [])].map(clip => clip.mediaId))
  const candidates = enabled ? media.filter(item => item.kind === 'video' && used.has(item.id) && Math.max(item.width, item.height) > 960) : []
  const next = candidates.find(item => !urls.has(item.url) && !failed.current.has(item.url))
  const ready = candidates.filter(item => urls.has(item.url)).length
  const skipped = candidates.filter(item => failed.current.has(item.url)).length

  useEffect(() => {
    const entries = cache.current
    return () => { for (const entry of entries.values()) URL.revokeObjectURL(entry.url); entries.clear() }
  }, [])

  useEffect(() => {
    const keep = new Set(enabled ? media.map(item => item.url) : [])
    for (const [key, entry] of cache.current) if (!keep.has(key)) {
      URL.revokeObjectURL(entry.url)
      cache.current.delete(key)
    }
    for (const key of failed.current) if (!keep.has(key)) failed.current.delete(key)
    setUrls(current => [...current.keys()].some(key => !keep.has(key))
      ? new Map([...current].filter(([key]) => keep.has(key))) : current)
  }, [enabled, media])

  useEffect(() => {
    if (!next || exporting) return
    setProgress(0)
    const key = next.url
    function finish(blob?: Blob) {
      if (blob) cache.current.set(key, { url: URL.createObjectURL(blob), bytes: blob.size })
      else failed.current.add(key)
      setUrls(new Map([...cache.current].map(([original, proxy]) => [original, proxy.url])))
    }
    // Keep one transcode in flight and limit memory for long projects.
    const remaining = 256 * 1024 ** 2 - [...cache.current.values()].reduce((n, entry) => n + entry.bytes, 0)
    if (next.duration * 250_000 > remaining || typeof Worker === 'undefined') { finish(); return }
    let worker: Worker
    try { worker = new Worker(new URL('./proxy.worker.ts', import.meta.url), { type: 'module' }) }
    catch { finish(); return }
    worker.onmessage = ({ data }: MessageEvent<ProxyMessage>) => {
      if ('progress' in data) { setProgress(data.progress); return }
      worker.terminate()
      finish('blob' in data && data.blob.size <= remaining ? data.blob : undefined)
    }
    worker.onerror = () => { worker.terminate(); finish() }
    worker.postMessage({ url: key, ...previewSize(next.width, next.height, 'proxy') })
    return () => worker.terminate()
  }, [next, exporting])

  const status = next ? `Building proxy ${ready + skipped + 1}/${candidates.length} · ${progress}%`
    : skipped ? `${ready} ready · ${skipped} using original`
    : ready ? `${ready} ${ready === 1 ? 'proxy' : 'proxies'} ready` : 'No large clips'
  return { urls, status }
}
