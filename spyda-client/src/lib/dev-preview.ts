/**
 * Local preview without an account, for development only (never in a
 * production build). It is on when VITE_DEV_PREVIEW=true, or when this
 * browser has `spyda.devPreview` = "1" in localStorage. The browser switch
 * exists so testing never has to add or remove an .env file: each change to
 * one restarts Vite and re-bundles every dependency, which stalls the next
 * page for about ten seconds.
 */
export function devPreviewEnabled(): boolean {
  if (!import.meta.env.DEV) return false
  if (import.meta.env.VITE_DEV_PREVIEW === 'true') return true
  try {
    return window.localStorage.getItem('spyda.devPreview') === '1'
  } catch {
    return false
  }
}
