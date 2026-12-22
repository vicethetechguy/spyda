export type PreviewMode = 'auto' | 'full' | 'proxy'

export function previewSize(width: number, height: number, mode: PreviewMode, exporting = false) {
  if (exporting || mode === 'full') return { width, height }
  const factor = Math.min(1, (mode === 'proxy' ? 960 : 1280) / Math.max(width, height))
  const even = (n: number) => Math.max(2, Math.round(n * factor / 2) * 2)
  return { width: even(width), height: even(height) }
}

export function playbackUrl(original: string, proxies: ReadonlyMap<string, string>, exporting: boolean) {
  return exporting ? original : proxies.get(original) ?? original
}

export type ProxyJob = { url: string; width: number; height: number }
export type ProxyMessage = { progress: number } | { blob: Blob } | { failed: true }
