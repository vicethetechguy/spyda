/**
 * Knows when a newer Spyda has been published than the one running here.
 *
 * Every build names its main script after its contents, so the live page naming
 * a different script than this one means there is something new to load.
 */

const ENTRY = /\/assets\/index-[\w-]+\.js/

/** The main script a page of HTML starts, or null when it isn't a Spyda page (offline, an error page). */
export const entryScript = (html: string) => html.match(ENTRY)?.[0] ?? null

const running = () => [...document.scripts].map(script => entryScript(script.src)).find(Boolean) ?? null

/** The newer version's main script, or null when this one is current or the check couldn't be made. */
export async function findUpdate(): Promise<string | null> {
  const current = running()
  if (!current) return null
  try {
    // `no-store` also tells the service worker to stay out of it (public/sw.js).
    const response = await fetch('/', { cache: 'no-store' })
    if (!response.ok) return null
    const latest = entryScript(await response.text())
    return latest && latest !== current ? latest : null
  } catch {
    return null
  }
}
