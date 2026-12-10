import { useEffect, useState } from 'react'
import { Trash2 } from '../ui/icons'

/**
 * Delete for a file in the media library. The first tap asks, in place
 * ("Delete?", or how many places in the edit it is used); the second tap
 * deletes. It quietly resets after a few seconds or when the pointer leaves.
 */
export default function DeleteMediaButton({ name, used, onDelete, variant = 'icon', className = '' }: {
  name: string
  used: number
  onDelete: () => void
  variant?: 'icon' | 'wide'
  className?: string
}) {
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (!asking) return
    const timer = window.setTimeout(() => setAsking(false), 6000)
    return () => window.clearTimeout(timer)
  }, [asking])
  const question = used ? `Delete? It's used ${used}× in the edit` : 'Delete?'
  const click = (event: React.MouseEvent) => {
    event.stopPropagation()
    if (asking) { setAsking(false); onDelete() } else setAsking(true)
  }
  if (variant === 'wide') {
    return (
      <button type="button" onClick={click} onMouseLeave={() => setAsking(false)} aria-label={asking ? `Confirm deleting ${name}` : `Delete ${name}`}
        className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${asking ? 'border-red-400/50 bg-red-500/15 text-red-200' : 'border-white/[0.1] text-muted-foreground hover:border-red-400/40 hover:text-red-200'} ${className}`}>
        <Trash2 className="h-3.5 w-3.5" /> {asking ? (used ? `Delete, and remove from the edit` : 'Tap again to delete') : 'Delete'}
      </button>
    )
  }
  return (
    <button type="button" onClick={click} onMouseLeave={() => setAsking(false)} title={asking ? (used ? 'Tap again: deletes it and removes it from the edit' : 'Tap again to delete') : 'Delete from your media'} aria-label={asking ? `Confirm deleting ${name}` : `Delete ${name}`}
      className={`flex h-6 items-center gap-1 rounded-full text-[9.5px] font-semibold transition-colors ${asking ? 'bg-red-500 px-2 text-white' : 'w-6 justify-center bg-black/75 text-foreground/80 hover:bg-red-500/80 hover:text-white'} ${className}`}>
      <Trash2 className="h-3 w-3 shrink-0" />{asking ? question : null}
    </button>
  )
}
