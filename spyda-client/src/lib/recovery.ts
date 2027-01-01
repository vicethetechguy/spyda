/**
 * Coming back from a "choose a new password" email. The link signs the person in
 * through the address bar, and the Supabase client clears that as it starts, so
 * this is read first (lib/supabase.ts imports it before creating the client).
 */

const KEY = 'spyda.recovery'

/** What the address says about an emailed link: a password reset, a dead link, or nothing. */
export function readLink(hash: string): 'recovery' | 'expired' | null {
  const said = new URLSearchParams(hash.replace(/^#/, ''))
  if (said.get('type') === 'recovery' && said.get('access_token')) return 'recovery'
  return said.get('error_code') === 'otp_expired' ? 'expired' : null
}

let done = false
const link = typeof window === 'undefined' ? null : readLink(window.location.hash)

if (link) {
  if (link === 'recovery') try { window.sessionStorage.setItem(KEY, '1') } catch { /* storage off: a refresh just signs them in */ }
  // The link may open on any page; the sign-in page finishes the job.
  window.history.replaceState(window.history.state, '', `/auth${link === 'recovery' ? window.location.hash : ''}`)
}

/** An emailed link that was too old or already used opened this page. */
export const linkExpired = () => link === 'expired'

/** They still have a new password to choose (also after a refresh). */
export function recoveryPending() {
  try { return link === 'recovery' && !done || window.sessionStorage.getItem(KEY) === '1' } catch { return link === 'recovery' && !done }
}

export function finishRecovery() {
  done = true
  try { window.sessionStorage.removeItem(KEY) } catch { /* storage off */ }
}
