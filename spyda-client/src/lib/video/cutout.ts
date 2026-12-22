import { deflateSync, inflateSync } from 'fflate'
import type { VideoProject } from './timeline'

export type Cutout = { id: string; mode: 'transparent' | 'colour' | 'blur'; colour: string; feather: number; edge: number }
export type CutoutJob = { url: string; from: number; to: number; fps: number; device: 'gpu' | 'cpu' }
export type CutoutMessage = { status: string; progress: number } | { blob: Blob } | { error: string; retryCPU?: boolean }
export const MATTE_TYPE = 'application/vnd.spyda.matte'
export const matteIds = (project: VideoProject) => new Set([...project.clips, ...(project.overlays ?? [])]
  .flatMap(c => c.cutout ? [c.cutout.id] : []))

// Keep each frame compressed separately so scrubbing does not decode the entire clip.
export function packFrame(alpha: Uint8Array, cut: boolean) {
  const data = deflateSync(alpha, { level: 3 })
  const result = new Uint8Array(5 + data.length)
  new DataView(result.buffer).setUint32(0, data.length, true)
  result[4] = Number(cut)
  result.set(data, 5)
  return result
}
export function packMatte(width: number, height: number, from: number, fps: number, frames: Uint8Array<ArrayBuffer>[]) {
  const header = new DataView(new ArrayBuffer(20))
  header.setUint32(0, 0x53504d31)
  header.setUint16(4, width)
  header.setUint16(6, height)
  header.setFloat64(8, from)
  header.setUint32(16, fps)
  return new Blob([header.buffer, ...frames], { type: MATTE_TYPE })
}

export function openMatte(buffer: ArrayBuffer) {
  const view = new DataView(buffer)
  const width = view.getUint16(4), height = view.getUint16(6), from = view.getFloat64(8), fps = view.getUint32(16)
  const invalid = () => new Error('This background mask is damaged. Run background removal again.')
  if (view.getUint32(0) !== 0x53504d31 || !width || !height || width > 768 || height > 768 ||
      !fps || fps > 60 || !Number.isFinite(from) || from < 0) throw invalid()
  const frames: { bytes: Uint8Array; cut: boolean }[] = []
  for (let at = 20; at < buffer.byteLength;) {
    const length = view.getUint32(at, true)
    if (!length || at + 5 + length > buffer.byteLength || frames.length >= 100000) throw invalid()
    frames.push({ bytes: new Uint8Array(buffer, at + 5, length), cut: Boolean(view.getUint8(at + 4)) })
    at += 5 + length
  }
  if (!frames.length) throw invalid()
  const cache = new Map<number, Uint8Array>()
  const decode = (i: number) => {
    let alpha = cache.get(i)
    if (!alpha) {
      alpha = inflateSync(frames[i].bytes, { out: new Uint8Array(width * height) })
      if (alpha.length !== width * height) throw invalid()
      if (cache.size >= 3) cache.delete(cache.keys().next().value!)
      cache.set(i, alpha)
    }
    return alpha
  }
  const sample = (time: number) => {
    const pos = Math.max(0, Math.min(frames.length - 1, (time - from) * fps))
    const i = Math.floor(pos), j = Math.min(i + 1, frames.length - 1)
    return { width, height, a: decode(i), b: decode(j), mix: frames[j].cut ? 0 : pos - i }
  }
  return { sample, from, until: from + frames.length / fps }
}
export type Matte = ReturnType<typeof openMatte>

/** Do not average across a cut. Dampen small fluctuations in stable edges
 * while allowing fast changes (a hand moving through the shot) immediately. */
export function refineMask(rgba: Uint8Array, previous?: Uint8Array) {
  const alpha = new Uint8Array(rgba.length / 4)
  let delta = 0, foreground = 0
  for (let i = 0; i < alpha.length; i++) {
    const value = rgba[4 * i + 3]
    alpha[i] = value < 5 ? 0 : value > 250 ? 255 : value
    if (value > 127) foreground++
    if (previous) delta += Math.abs(alpha[i] - previous[i])
  }
  const cut = delta > alpha.length * 65
  if (previous && !cut) for (let i = 0; i < alpha.length; i++) {
    const diff = previous[i] - alpha[i]
    if (Math.abs(diff) < 45) alpha[i] = Math.round(alpha[i] + diff * 0.32)
  }
  return { alpha, cut, coverage: foreground / alpha.length }
}
