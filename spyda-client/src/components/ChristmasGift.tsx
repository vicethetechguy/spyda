import { useState } from 'react'
import { Gift, X } from './ui/icons'
import { isFreePeriod } from '../lib/free-period'

const SEEN = 'spyda.christmas2026.closed'

/** Tells people Spyda is free over Christmas. It goes away by itself when the gift ends. */
export default function ChristmasGift({ onClose, className = 'mx-auto mt-6 max-w-xl' }: { onClose?: () => void; className?: string }) {
  if (!isFreePeriod()) return null
  return (
    <section aria-label="Christmas gift" className={`relative flex items-center gap-3.5 overflow-hidden rounded-2xl bg-[linear-gradient(115deg,rgba(214,58,66,0.34),rgba(214,58,66,0.1)_45%,rgba(74,222,128,0.14))] p-4 text-left ${onClose ? 'pr-11' : ''} ${className}`}>
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#d63a42] text-white"><Gift className="h-5 w-5" aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <p className="font-heading text-[17px] font-semibold leading-snug text-foreground">Merry Christmas. Spyda is free until January 1.</p>
        <p className="mt-1 text-[13px] leading-5 text-foreground/75">Create, animate and download without spending a credit. No watermark on your downloads. Your credits stay in your wallet.</p>
      </div>
      {onClose ? (
        <button type="button" onClick={onClose} aria-label="Close the Christmas message" title="Close" className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full text-foreground/60 transition-colors hover:bg-white/10 hover:text-foreground">
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      ) : null}
    </section>
  )
}

/** Whether to show the message here, remembered on this device once it is closed. */
export function useChristmasGift() {
  const [open, setOpen] = useState(() => {
    try { return isFreePeriod() && !localStorage.getItem(SEEN) } catch { return isFreePeriod() }
  })
  const close = () => {
    try { localStorage.setItem(SEEN, '1') } catch { /* storage off */ }
    setOpen(false)
  }
  return { open, close }
}
