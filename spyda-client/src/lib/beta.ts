import { supabase } from './supabase'
import { readCode } from './referral'

/**
 * The Spyda Beta program: joining, phases, invites, ranks and early features.
 * The database decides and pays everything (`20270104000000_beta_program.sql`,
 * and `20270105000000_beta_post_review.sql` for the post that gets a tester accepted).
 */
export type BetaRank = 'basic' | 'junior' | 'senior'
export type BetaTrack = 'graphics' | 'motion' | 'video'
export type BetaPhase = { phase: number; credits: number | null; open: boolean }
export type BetaProgram = { open: boolean; referral: number; phases: BetaPhase[] }
/** posting: still has to share their post on X. review: sent it, waiting for the admin. */
export type BetaStatus = 'posting' | 'review' | 'accepted' | 'declined'
export type BetaMe = { status: BetaStatus; post_url: string | null; note: string; handle: string; track: BetaTrack; rank: BetaRank | null; removed: boolean; awards: { phase: number; credits: number }[]; invited: number; invite_credits: number }
export type FeatureStage = 'hidden' | 'senior' | 'everyone'
export type EarlyFeature = { key: string; title: string; note: string; path: string; stage: FeatureStage }

export const RANKS: { id: BetaRank; name: string; line: string }[] = [
  { id: 'basic', name: 'Basic Tester', line: 'You have started testing and sent your first useful feedback.' },
  { id: 'junior', name: 'Junior Tester', line: 'You test often, and your reports are clear enough for us to act on.' },
  { id: 'senior', name: 'Senior Tester', line: 'You test in depth and help shape Spyda. You get new features before anyone else.' },
]
export const rankName = (rank: BetaRank | null) => RANKS.find(item => item.id === rank)?.name ?? 'Not ranked yet'

export const GROUPS: Record<BetaTrack, { name: string; url: string }> = {
  graphics: { name: 'Spyda Graphics Designers', url: 'https://chat.whatsapp.com/F3NJn9QsmDl8dkiqx64dH8' },
  motion: { name: 'Spyda Motion Designers', url: 'https://chat.whatsapp.com/KJk733SBg6h2oVu5PLG3SD' },
  video: { name: 'Spyda Video Editors', url: 'https://chat.whatsapp.com/Bkx48fAXXmkEEhqQJbpckY' },
}

/** What the page shows until the database answers. */
export const DEFAULT_PROGRAM: BetaProgram = {
  open: true,
  referral: 500,
  phases: [{ phase: 1, credits: 5000, open: true }, ...[2, 3, 4].map(phase => ({ phase, credits: null, open: false }))],
}

const missing = (message: string) => /could not find the function|does not exist|schema cache/i.test(message)
async function call<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw new Error(missing(error.message) ? 'The beta program is not switched on yet. Try again soon.' : error.message)
  return data as T
}

export const fetchProgram = () => call<BetaProgram>('beta_program')
export const fetchMyBeta = () => call<BetaMe | null>('my_beta')
export const joinBeta = (handle: string, track: BetaTrack, code: string | null) => call<BetaMe>('join_beta', { p_handle: handle, p_track: track, p_code: code })
export const submitBetaPost = (link: string) => call<BetaMe>('submit_beta_post', { p_url: link })
export const fetchFeatures = () => call<EarlyFeature[]>('my_features')

export type BetaTester = { status: BetaStatus; post_url: string | null; posted_at: string | null; user_id: string; email: string; x_handle: string; track: BetaTrack; rank: BetaRank | null; removed: boolean; joined_at: string; phases: number[]; credits: number; invited: number; referred_by: string | null; feedback: number }
export const adminBeta = {
  testers: () => call<BetaTester[]>('admin_list_beta_testers'),
  setRank: (user: string, rank: BetaRank | null) => call<void>('admin_set_beta_rank', { p_user: user, p_rank: rank ?? '' }),
  review: (user: string, accept: boolean, note = '') => call<void>('admin_review_beta', { p_user: user, p_accept: accept, p_note: note }),
  award: (user: string, phase: number) => call<number>('admin_award_beta_phase', { p_user: user, p_phase: phase }),
  setRemoved: (user: string, removed: boolean) => call<void>('admin_set_beta_removed', { p_user: user, p_removed: removed }),
  savePhase: (phase: BetaPhase) => call<void>('admin_save_beta_phase', { p_phase: phase.phase, p_credits: phase.credits, p_open: phase.open }),
  setJoining: (open: boolean) => call<void>('admin_set_beta_joining', { p_open: open }),
  saveFeature: (feature: EarlyFeature) => call<void>('admin_save_feature', { p_key: feature.key, p_title: feature.title, p_note: feature.note, p_path: feature.path, p_stage: feature.stage }),
  deleteFeature: (key: string) => call<void>('admin_delete_feature', { p_key: key }),
}

export const featureKey = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)

/* ── The way through sign-up and back ── */

export const betaInviteLink = (code: string, origin = window.location.origin) => `${origin}/beta?ref=${code}`

/** Where a new account goes after signing up from the beta page. */
export const BETA_JOIN_PATH = '/beta?join=1'
const RETURN_KEY = 'spyda.betaJoin', CODE_KEY = 'spyda.betaCode'
const DAY = 86_400_000

function keep(key: string, value: unknown) { try { localStorage.setItem(key, JSON.stringify({ value, at: Date.now() })) } catch { /* storage off */ } }
function kept(key: string, days: number): unknown {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as { value?: unknown; at?: unknown } | null
    return saved && Date.now() - Number(saved.at) < days * DAY ? saved.value : null
  } catch { return null }
}
function drop(key: string) { try { localStorage.removeItem(key) } catch { /* nothing kept */ } }

/** The person left the beta page to make an account; remembered for a day, since the email may take a while. */
export const startBetaSignUp = () => keep(RETURN_KEY, true)
export const betaJoinPending = () => kept(RETURN_KEY, 1) === true
export const endBetaSignUp = () => drop(RETURN_KEY)

/** The tester who invited this person to the beta. The newest link wins. */
export function captureBetaCode(search: string) {
  const code = readCode(new URLSearchParams(search).get('ref'))
  if (code) keep(CODE_KEY, code)
}
export const pendingBetaCode = () => readCode(kept(CODE_KEY, 30))
export const clearBetaCode = () => drop(CODE_KEY)
