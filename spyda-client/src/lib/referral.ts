import { supabase } from './supabase'

/**
 * Refer a friend. An invite link ends in `?ref=CODE`; the code is kept on the
 * friend's device until they create an account, then sent with the sign-up.
 * The database pays the rewards (`20270101000000_referrals.sql`).
 */
export type Referral = { code: string; joined: number; waiting: number; earned: number; reward: number }

/** What a friend starts with: the same gift every new account gets. */
export const SIGN_UP_CREDITS = 1000

const KEY = 'spyda.referral'
const KEEP_MS = 30 * 24 * 60 * 60 * 1000

export function readCode(value: unknown): string | null {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : ''
  return /^[A-Z0-9]{8}$/.test(code) ? code : null
}

/** Remembers the code from an invite link. The newest link wins. */
export function captureReferral(search = window.location.search, now = Date.now()) {
  const code = readCode(new URLSearchParams(search).get('ref'))
  if (!code) return
  try { localStorage.setItem(KEY, JSON.stringify({ code, at: now })) } catch { /* storage off: no referral */ }
}

export function pendingReferral(now = Date.now()): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { code?: unknown; at?: unknown } | null
    return saved && now - Number(saved.at) < KEEP_MS ? readCode(saved.code) : null
  } catch { return null }
}

export function clearReferral() {
  try { localStorage.removeItem(KEY) } catch { /* nothing kept */ }
}

export const inviteLink = (code: string, origin = window.location.origin) => `${origin}/auth?ref=${code}`

/** The signed-in person's code and results; null until the database has them. */
export async function fetchMyReferral(): Promise<Referral | null> {
  const { data, error } = await supabase.rpc('my_referral')
  const row = (Array.isArray(data) ? data[0] : data) as Partial<Referral> | null
  const code = error ? null : readCode(row?.code)
  if (!code || !row) return null
  return { code, joined: Number(row.joined ?? 0), waiting: Number(row.waiting ?? 0), earned: Number(row.earned ?? 0), reward: Number(row.reward ?? 0) }
}
