import { supabase } from './supabase'
import { isFreePeriod } from './free-period'

/**
 * Paying for a download. Each project is paid for once per account: after
 * that it downloads free on every device
 * (`20270102000000_pay_once_per_project.sql`).
 */
export const DOWNLOAD_PRICE = 100
export const COMPRESS_PRICE = 50

export type DownloadKind = 'image' | 'video' | 'file'

/** The database does not have this version of the function yet. */
const missing = (error: { code?: string } | null) => error?.code === 'PGRST202'

/** A key without a real id would make different projects look like one, so it is not used. */
export const projectKey = (project?: string) => (project && /^[a-z]+:(?!undefined|null|NaN)\S/.test(project) ? project : undefined)

/** True when this account has already paid for the project. Unsure means no: the charge itself decides. */
export async function isProjectPaid(project: string, name: string): Promise<boolean> {
  const key = projectKey(project)
  if (!key) return false
  try {
    const { data, error } = await supabase.rpc('download_is_paid', { p_project: key, p_file_name: name })
    return !error && data === true
  } catch { return false }
}

/** Debits the download on the server, which sets the price: 0 for a project already paid for. */
export async function chargeForDownload(kind: DownloadKind, compressed: boolean, name: string, project?: string): Promise<{ balance: number | null; charged: number }> {
  // The Christmas gift: nothing is taken, and the project is not marked as paid for.
  if (isFreePeriod()) return { balance: null, charged: 0 }
  const price = DOWNLOAD_PRICE + (compressed ? COMPRESS_PRICE : 0)
  const call = { p_kind: kind, p_compressed: compressed, p_file_name: name }
  const key = projectKey(project)
  let { data, error } = await supabase.rpc('charge_download', key ? { ...call, p_project: key } : call)
  if (key && missing(error)) ({ data, error } = await supabase.rpc('charge_download', call))
  if (error) {
    if (/not enough/i.test(error.message)) throw new Error(`You need ${price} Spyda credits for this download. Top up your wallet and try again.`)
    if (/sign in/i.test(error.message)) throw new Error('Sign in to download.')
    throw new Error(error.message || 'The download could not be charged.')
  }
  const row = (Array.isArray(data) ? data[0] : data) as { wallet_balance?: number; credits_charged?: number } | null
  return { balance: row?.wallet_balance ?? null, charged: row?.credits_charged ?? price }
}
