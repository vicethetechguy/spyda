import { layout, type MediaItem, type VideoProject } from './timeline'

// Budget one frame per source first, then distribute spare frames across videos.
export async function directorFrames(items: MediaItem[], source: VideoProject) {
  const frames: { t: number; image: string }[] = []
  const videos = items.filter(m => m.kind === 'video').length
  const count = Math.min(8, 1 + Math.floor((24 - items.length) / Math.max(1, videos)))
  for (const slot of layout(source.clips).placed) {
    const item = items[slot.index]
    const before = frames.length
    if (item.kind === 'video') {
      const video = document.createElement('video')
      video.muted = true
      video.src = item.url
      try {
        const canvas = document.createElement('canvas')
        const scale = 420 / Math.max(item.width, item.height, 1)
        canvas.width = Math.max(1, item.width * scale)
        canvas.height = Math.max(1, item.height * scale)
        const n = Math.min(count, Math.max(1, Math.ceil(slot.length)))
        for (let i = 0; i < n; i++) {
          const time = slot.length * (i + 0.5) / n
          await new Promise<void>((resolve, reject) => {
            const timer = window.setTimeout(reject, 4000)
            video.onseeked = () => { clearTimeout(timer); resolve() }
            video.onerror = () => { clearTimeout(timer); reject() }
            video.currentTime = time
          })
          canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height)
          frames.push({ t: slot.start + time, image: canvas.toDataURL('image/jpeg', 0.65) })
        }
      } catch { /* Fall back to the import thumbnail when seeking fails. */ }
      finally { video.removeAttribute('src'); video.load() }
    }
    if (before === frames.length && item.thumbnail) frames.push({ t: slot.start, image: item.thumbnail })
  }
  return frames
}
