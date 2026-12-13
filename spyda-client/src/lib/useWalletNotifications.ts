import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import {
  listWalletNotifications,
  markWalletNotificationsRead,
  parseWalletTransaction,
  type WalletTransaction,
} from './wallet'

/**
 * The signed-in user's wallet activity feed, kept live: polled, refreshed on
 * focus, and pushed by Supabase realtime. `onArrive` hears each new entry.
 */
export function useWalletNotifications(userId: string | undefined, limit = 25, onArrive?: (item: WalletTransaction) => void) {
  const [notifications, setNotifications] = useState<WalletTransaction[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!userId) {
      setNotifications([])
      setLoading(false)
      return
    }
    try {
      setNotifications(await listWalletNotifications(userId, limit))
      setError('')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Notifications are unavailable.')
    } finally {
      setLoading(false)
    }
  }, [limit, userId])

  useEffect(() => {
    void load()
    if (!userId) return
    const timer = window.setInterval(() => void load(), 20_000)
    const onFocus = () => void load()
    const channel = supabase
      .channel(`user-wallet-notifications-${userId}-${limit}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'credit_transactions', filter: `user_id=eq.${userId}` },
        payload => {
          const transaction = parseWalletTransaction(payload.new)
          setNotifications(current => [transaction, ...current.filter(item => item.id !== transaction.id)].slice(0, limit))
          onArrive?.(transaction)
        },
      )
      .subscribe()
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      void supabase.removeChannel(channel)
    }
    // onArrive is read fresh from the closure each render on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, userId, limit])

  const markRead = useCallback(async (ids?: string[]) => {
    const readAt = new Date().toISOString()
    setNotifications(current => current.map(item => (!ids || ids.includes(item.id)) ? { ...item, read_at: item.read_at || readAt } : item))
    try {
      await markWalletNotificationsRead(ids)
      setError('')
    } catch (markError) {
      setError(markError instanceof Error ? markError.message : 'Notifications could not be updated.')
      void load()
    }
  }, [load])

  return { notifications, loading, error, reload: load, markRead }
}
