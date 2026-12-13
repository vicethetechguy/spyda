import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell } from '../ui/icons'
import { useWalletNotifications } from '../../lib/useWalletNotifications'
import type { WalletTransaction } from '../../lib/wallet'

type WalletNotificationCenterProps = {
  userId?: string
  onOpenWallet: () => void
}

/**
 * The bell in the workspace header. Notifications live on their own page
 * (/notifications); the bell shows the unread count and a brief live notice.
 */
export function WalletNotificationCenter({ userId, onOpenWallet }: WalletNotificationCenterProps) {
  const navigate = useNavigate()
  const [liveNotice, setLiveNotice] = useState<WalletTransaction | null>(null)
  const noticeTimerRef = useRef<number | null>(null)
  const { notifications, markRead } = useWalletNotifications(userId, 25, transaction => {
    setLiveNotice(transaction)
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = window.setTimeout(() => setLiveNotice(null), 6000)
  })
  useEffect(() => () => { if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current) }, [])

  const unread = notifications.filter(item => !item.read_at).length

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => navigate('/notifications')}
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
        title="Notifications"
        className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/[0.05] hover:text-foreground"
      >
        <Bell className="h-[18px] w-[18px]" strokeWidth={1.5} />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 inline-flex min-h-4 min-w-4 items-center justify-center rounded-full border-2 border-[#060608] bg-primary px-1 text-[8px] font-bold text-primary-foreground">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {liveNotice && (
        <button
          type="button"
          onClick={() => {
            if (!liveNotice.read_at) void markRead([liveNotice.id])
            setLiveNotice(null)
            onOpenWallet()
          }}
          className="fixed right-4 top-[68px] z-[80] w-[min(360px,calc(100vw-2rem))] rounded-xl border border-primary/25 bg-[#0b1510]/95 p-4 text-left shadow-[0_20px_60px_rgba(0,0,0,.55)] backdrop-blur-xl"
        >
          <span className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary/[0.1] text-primary"><Bell className="h-4 w-4" /></span>
            <span className="min-w-0">
              <span className="block text-xs font-semibold">{liveNotice.description}</span>
              <span className="mt-1 block text-[11px] text-primary">{liveNotice.amount > 0 ? '+' : ''}{liveNotice.amount.toLocaleString()} credits · Balance {liveNotice.balance_after.toLocaleString()}</span>
            </span>
          </span>
        </button>
      )}
    </div>
  )
}
