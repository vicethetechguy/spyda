/**
 * What a visitor typed on the landing page, kept through sign-in so it is
 * waiting in the Spyda AI box when they arrive. Forgotten after a day.
 */

const KEY = 'spyda.landingIdea'
const DAY = 24 * 60 * 60 * 1000

export function saveLandingIdea(text: string) {
  const idea = text.trim().slice(0, 600)
  if (!idea) return
  try { localStorage.setItem(KEY, JSON.stringify({ idea, at: Date.now() })) } catch { /* storage off: they type it again */ }
}

export function readLandingIdea(): string {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { idea?: unknown; at?: unknown } | null
    return saved && typeof saved.idea === 'string' && typeof saved.at === 'number' && Date.now() - saved.at < DAY ? saved.idea : ''
  } catch { return '' }
}

export function clearLandingIdea() {
  try { localStorage.removeItem(KEY) } catch { /* nothing kept */ }
}
