import { getAssetBlob, resolveAssetRef, assetRefToId } from '../asset-store'
import { preloadFonts } from '../fonts'
import type { StudioDoc, StudioElement, StudioPage } from './model'
import { mediaRefs } from './model'

/**
 * Pages drawn onto a canvas, for PDF, PNG, PowerPoint backgrounds and
 * thumbnails. Mirrors the HTML layout: same positions, fonts, wrapping,
 * fills, borders and rotation. Video shows its poster (or first frame),
 * audio a player pill.
 */

export async function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

export async function refToBlob(ref: string | null | undefined) {
  const id = assetRefToId(ref)
  return id ? (await getAssetBlob(id)) ?? null : null
}

/** Object URLs for every media file a document uses. */
export async function resolveDocMedia(doc: StudioDoc) {
  const urls = new Map<string, string>()
  await Promise.all(mediaRefs(doc).map(async ref => {
    const url = await resolveAssetRef(ref)
    if (url) urls.set(ref, url)
  }))
  return urls
}

/** A still of a video at `at` seconds (as a PNG data URL). */
export async function videoStill(url: string, at = 0.5): Promise<string | null> {
  const video = document.createElement('video')
  video.muted = true
  video.preload = 'auto'
  video.crossOrigin = 'anonymous'
  video.src = url
  try {
    await new Promise<void>((resolve, reject) => { video.onloadeddata = () => resolve(); video.onerror = () => reject(new Error('video')); window.setTimeout(resolve, 6000) })
    await new Promise<void>(resolve => { video.onseeked = () => resolve(); video.currentTime = Math.min(at, Math.max(0, (video.duration || 1) / 3)); window.setTimeout(resolve, 3000) })
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth || 1280
    canvas.height = video.videoHeight || 720
    canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.9)
  } catch {
    return null
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>(resolve => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => resolve(null)
    image.src = src
  })
}

function roundedRect(context: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  context.beginPath()
  context.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)))
}

function drawCover(context: CanvasRenderingContext2D, image: CanvasImageSource & { width: number; height: number }, x: number, y: number, w: number, h: number, fit: 'cover' | 'contain') {
  const iw = 'naturalWidth' in image ? (image as HTMLImageElement).naturalWidth : image.width
  const ih = 'naturalHeight' in image ? (image as HTMLImageElement).naturalHeight : image.height
  const scale = fit === 'cover' ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih)
  const dw = iw * scale, dh = ih * scale
  context.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
}

function wrapLines(context: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    const words = paragraph.split(/(\s+)/).filter(Boolean)
    let line = ''
    for (const word of words) {
      const next = line + word
      if (line.trim() && context.measureText(next.trimEnd()).width > width) {
        lines.push(line.trimEnd())
        line = word.trimStart()
      } else line = next
    }
    lines.push(line.trimEnd())
  }
  return lines
}

/** Draws the page background only (colour, gradient, picture and dim). */
async function drawBackground(context: CanvasRenderingContext2D, page: StudioPage, W: number, H: number, urls: Map<string, string>) {
  const b = page.background
  context.fillStyle = b.color
  context.fillRect(0, 0, W, H)
  if (b.gradient) {
    const angle = ((b.gradient.angle - 90) * Math.PI) / 180
    const half = Math.abs(W * Math.cos(angle)) / 2 + Math.abs(H * Math.sin(angle)) / 2
    const cx = W / 2, cy = H / 2
    const gradient = context.createLinearGradient(cx - Math.cos(angle) * half, cy - Math.sin(angle) * half, cx + Math.cos(angle) * half, cy + Math.sin(angle) * half)
    gradient.addColorStop(0, b.gradient.from)
    gradient.addColorStop(1, b.gradient.to)
    context.fillStyle = gradient
    context.fillRect(0, 0, W, H)
  }
  const url = b.image ? urls.get(b.image) : null
  if (url) {
    const image = await loadImage(url)
    if (image) drawCover(context, image, 0, 0, W, H, 'cover')
    if (b.dim > 0) { context.fillStyle = `rgba(0,0,0,${b.dim})`; context.fillRect(0, 0, W, H) }
  }
}

async function drawElement(context: CanvasRenderingContext2D, element: StudioElement, doc: StudioDoc, W: number, H: number, urls: Map<string, string>, posters: Map<string, string>) {
  const k = W / doc.size.width
  const x = (element.x / 100) * W, y = (element.y / 100) * H, w = (element.w / 100) * W, h = (element.h / 100) * H
  const s = element.style
  context.save()
  context.globalAlpha = element.opacity
  context.translate(x + w / 2, y + h / 2)
  context.rotate((element.rotation * Math.PI) / 180)
  context.translate(-w / 2, -h / 2)
  if (s.shadow) { context.shadowColor = 'rgba(0,0,0,0.28)'; context.shadowBlur = 40 * k; context.shadowOffsetY = 14 * k }
  const radius = s.radius * k

  const border = () => {
    if (!s.borderWidth) return
    context.shadowColor = 'transparent'
    context.lineWidth = s.borderWidth * k
    context.strokeStyle = s.borderColor
    if (element.type === 'shape' && element.shape === 'ellipse') { context.beginPath(); context.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2) } else roundedRect(context, 0, 0, w, h, radius)
    context.stroke()
  }

  if (element.type === 'shape') {
    context.fillStyle = s.fill || 'transparent'
    if (element.shape === 'line') {
      context.fillRect(0, h / 2 - Math.max(2, s.borderWidth || 6) * k / 2, w, Math.max(2, s.borderWidth || 6) * k)
    } else {
      if (element.shape === 'ellipse') { context.beginPath(); context.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2) } else roundedRect(context, 0, 0, w, h, radius)
      if (s.fill) context.fill()
      border()
    }
  } else if (element.type === 'image' || element.type === 'video') {
    const src = element.type === 'video' ? (element.poster ? urls.get(element.poster) : posters.get(element.id)) : element.src ? urls.get(element.src) : null
    roundedRect(context, 0, 0, w, h, radius)
    context.fillStyle = element.type === 'video' ? '#000' : '#E8E8E8'
    context.fill()
    context.shadowColor = 'transparent'
    if (src) {
      const image = await loadImage(src)
      if (image) {
        context.save()
        roundedRect(context, 0, 0, w, h, radius)
        context.clip()
        drawCover(context, image, 0, 0, w, h, s.fit)
        context.restore()
      }
    }
    if (element.type === 'video') {
      // A play badge, so a still reads as a video.
      const r = Math.min(w, h) * 0.12
      context.fillStyle = 'rgba(0,0,0,0.55)'
      context.beginPath(); context.arc(w / 2, h / 2, r, 0, Math.PI * 2); context.fill()
      context.fillStyle = '#fff'
      context.beginPath(); context.moveTo(w / 2 - r * 0.35, h / 2 - r * 0.5); context.lineTo(w / 2 + r * 0.55, h / 2); context.lineTo(w / 2 - r * 0.35, h / 2 + r * 0.5); context.closePath(); context.fill()
    }
    border()
  } else if (element.type === 'audio') {
    roundedRect(context, 0, 0, w, h, Math.max(radius, h / 2))
    context.fillStyle = s.fill || 'rgba(15,21,19,0.92)'
    context.fill()
    context.shadowColor = 'transparent'
    context.fillStyle = '#9DFAB0'
    context.beginPath(); context.arc(h / 2, h / 2, h * 0.32, 0, Math.PI * 2); context.fill()
    context.fillStyle = '#0B1210'
    context.font = `700 ${h * 0.34}px "${s.font}", sans-serif`
    context.textAlign = 'center'; context.textBaseline = 'middle'
    context.fillText('♪', h / 2, h / 2 + h * 0.02)
    context.fillStyle = '#fff'
    context.textAlign = 'left'
    context.font = `500 ${Math.min(30 * k, h * 0.36)}px "${s.font}", sans-serif`
    context.fillText(element.name || 'Audio', h * 0.95, h / 2, w - h * 1.2)
  } else if (element.type === 'text') {
    if (s.fill) { roundedRect(context, 0, 0, w, h, radius); context.fillStyle = s.fill; context.fill() }
    border()
    context.shadowColor = 'transparent'
    const size = s.size * k
    const pad = s.padding * k
    context.font = `${s.italic ? 'italic ' : ''}${s.weight} ${size}px "${s.font}", sans-serif`
    ;(context as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${s.letterSpacing * k}px`
    context.fillStyle = s.color
    context.textBaseline = 'middle'
    const lines = wrapLines(context, element.text, Math.max(size, w - pad * 2))
    const lineHeight = size * s.lineHeight
    const total = lines.length * lineHeight
    let top = s.valign === 'top' ? pad : s.valign === 'bottom' ? h - pad - total : (h - total) / 2
    for (const line of lines) {
      const width = context.measureText(line).width
      const left = s.align === 'center' ? (w - width) / 2 : s.align === 'right' ? w - pad - width : pad
      context.textAlign = 'left'
      context.fillText(line, left, top + lineHeight / 2)
      if (s.underline && line) context.fillRect(left, top + lineHeight / 2 + size * 0.42, width, Math.max(1, size * 0.06))
      top += lineHeight
    }
  }
  context.restore()
}

/** Stills for every video element without a poster. */
export async function videoPosters(doc: StudioDoc, urls: Map<string, string>) {
  const posters = new Map<string, string>()
  for (const page of doc.pages) for (const element of page.elements) {
    if (element.type !== 'video' || element.poster || !element.src) continue
    const url = urls.get(element.src)
    const still = url ? await videoStill(url) : null
    if (still) posters.set(element.id, still)
  }
  return posters
}

export async function loadDocFonts(doc: StudioDoc) {
  const requests = new Map<string, { family: string; weight: string }>()
  for (const page of doc.pages) for (const element of page.elements) requests.set(`${element.style.font}|${element.style.weight}`, { family: element.style.font, weight: String(element.style.weight) })
  await preloadFonts([...requests.values()]).catch(() => undefined)
}

/** One page as a canvas, `scale` times the document's pixel size. */
export async function renderPage(doc: StudioDoc, page: StudioPage, scale: number, urls: Map<string, string>, posters = new Map<string, string>(), backgroundOnly = false) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(doc.size.width * scale)
  canvas.height = Math.round(doc.size.height * scale)
  const context = canvas.getContext('2d')!
  await drawBackground(context, page, canvas.width, canvas.height, urls)
  if (!backgroundOnly) for (const element of page.elements) await drawElement(context, element, doc, canvas.width, canvas.height, urls, posters)
  return canvas
}
