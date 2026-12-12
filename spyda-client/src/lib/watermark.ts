import { useEffect, useState } from 'react'

/**
 * Spyda's preview watermark: the Spyda logo, tiled across flyers and motion
 * previews and baked into their pixels, so a copy pulled from the screen is
 * marked. It clears for a design once its download has been paid for (the
 * download card calls `unlock` with what it saved); downloads themselves are
 * always clean.
 */

const STORE = 'spyda.unlocked.v1'
export const UNLOCK_EVENT = 'spyda:unlocked'
const LOGO = '/assets/spyda-logo.png'

const keyCache = new Map<string, string>()

/** A short, stable key for a source (data URLs are megabytes long). */
export function markKey(source: string): string {
  const hit = keyCache.get(source)
  if (hit) return hit
  let a = 0x811c9dc5
  let b = 0x01000193
  for (let i = 0; i < source.length; i++) {
    const c = source.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193)
    b = Math.imul(b ^ c, 0x5bd1e995)
  }
  const key = `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}${source.length.toString(36)}`
  if (keyCache.size > 400) keyCache.clear()
  keyCache.set(source, key)
  return key
}

/** The key for a motion design: its code. */
export const motionMarkKey = (code: string) => `motion:${code}`

function unlockedSet(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(STORE) || '[]') as string[]) } catch { return new Set() }
}

export function isUnlocked(source?: string | null) {
  return Boolean(source) && unlockedSet().has(markKey(source!))
}

/** Clears the watermark for these sources (after a paid download). */
export function unlock(sources: Array<string | null | undefined>) {
  const set = unlockedSet()
  for (const source of sources) if (source) set.add(markKey(source))
  try { localStorage.setItem(STORE, JSON.stringify([...set].slice(-2000))) } catch { /* storage full or off */ }
  window.dispatchEvent(new CustomEvent(UNLOCK_EVENT))
}

export function useUnlocked(source?: string | null) {
  const [open, setOpen] = useState(() => isUnlocked(source))
  useEffect(() => {
    setOpen(isUnlocked(source))
    const refresh = () => setOpen(isUnlocked(source))
    window.addEventListener(UNLOCK_EVENT, refresh)
    return () => window.removeEventListener(UNLOCK_EVENT, refresh)
  }, [source])
  return open
}

let logo: Promise<{ bitmap: ImageBitmap; dataUrl: string }> | null = null

/** The Spyda logo, decoded once: a bitmap for the page and a data URL for the motion player. */
export function watermarkLogo() {
  logo ??= (async () => {
    const blob = await (await fetch(LOGO)).blob()
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
    return { bitmap: await createImageBitmap(blob), dataUrl }
  })()
  logo.catch(() => { logo = null })
  return logo
}

export function useWatermarkLogoUrl(enabled: boolean) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!enabled) { setUrl(null); return }
    let active = true
    void watermarkLogo().then(result => { if (active) setUrl(result.dataUrl) }, () => undefined)
    return () => { active = false }
  }, [enabled])
  return url
}

/**
 * Paints the watermark over what is on the canvas: a diagonal grid of small
 * Spyda logos with the wordmark, and one larger logo in the middle.
 * Self-contained on purpose: the motion player runs this same function
 * inside its sandbox (as text), so it may not use anything from outside.
 */
export function paintWatermark(ctx: CanvasRenderingContext2D, width: number, height: number, mark: CanvasImageSource) {
  const markWidth = (mark as { width: number }).width || 1
  const markHeight = (mark as { height: number }).height || 1
  const ratio = markWidth / markHeight
  const unit = Math.max(18, Math.min(width, height) * 0.075)
  const logoW = unit * ratio
  const gapX = unit * 4.6
  const gapY = unit * 2.9
  ctx.save()
  ctx.globalCompositeOperation = 'source-over'
  ctx.shadowColor = 'rgba(0,0,0,0.45)'
  ctx.shadowBlur = unit * 0.12
  ctx.translate(width / 2, height / 2)
  ctx.rotate(-Math.PI / 7.5)
  const reach = Math.hypot(width, height) / 2 + unit * 4
  ctx.font = `700 ${Math.round(unit * 0.5)}px "Space Grotesk", system-ui, sans-serif`
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(255,255,255,0.9)'
  let row = 0
  for (let y = -reach; y <= reach; y += gapY, row++) {
    for (let x = -reach + (row % 2 ? gapX / 2 : 0); x <= reach; x += gapX) {
      ctx.globalAlpha = 0.34
      ctx.drawImage(mark, x, y - unit / 2, logoW, unit)
      ctx.globalAlpha = 0.3
      ctx.fillText('SPYDA', x + logoW + unit * 0.22, y)
    }
  }
  ctx.restore()
  ctx.save()
  const big = Math.min(width, height) * 0.3
  ctx.globalAlpha = 0.5
  ctx.shadowColor = 'rgba(0,0,0,0.5)'
  ctx.shadowBlur = big * 0.06
  ctx.drawImage(mark, (width - big * ratio) / 2, (height - big) / 2, big * ratio, big)
  ctx.globalAlpha = 0.62
  ctx.font = `700 ${Math.round(big * 0.13)}px "Space Grotesk", system-ui, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  ctx.fillStyle = '#ffffff'
  ctx.fillText('PREVIEW · SPYDA', width / 2, (height + big) / 2 + big * 0.06)
  ctx.restore()
}
