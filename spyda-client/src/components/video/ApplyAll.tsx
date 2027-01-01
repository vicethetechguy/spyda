import { useEffect, useState } from 'react'
import { Check, Copy } from '../ui/icons'

/** One tap gives what is set here to all the others. It shows a tick for a moment, and undo takes it back. */
export function ApplyAll({ label = 'Apply to all', hint, onApply, big = false, fill = false }: { label?: string; hint: string; onApply: () => void; big?: boolean; fill?: boolean }) {
  const [done, setDone] = useState(0)
  useEffect(() => {
    if (!done) return
    const timer = window.setTimeout(() => setDone(0), 1600)
    return () => window.clearTimeout(timer)
  }, [done])
  const Icon = done ? Check : Copy
  return (
    <button type="button" title={hint} aria-label={`${label}: ${hint}`} onClick={() => { onApply(); setDone(value => value + 1) }}
      className={`inline-flex shrink-0 touch-manipulation select-none items-center justify-center gap-1.5 font-semibold transition-[background-color,color,transform] active:scale-[0.97] ${fill ? 'h-8 min-w-0 flex-1 rounded-lg px-1 text-[10px]' : big ? 'h-9 w-full rounded-lg text-[11px]' : 'relative h-6 rounded-full px-2.5 text-[10px] before:absolute before:-inset-x-1 before:-inset-y-2'} ${done ? 'bg-primary text-primary-foreground' : 'bg-primary/[0.13] text-primary hover:bg-primary/25'}`}>
      <Icon className="h-3 w-3" /> {done ? 'Done' : label}
    </button>
  )
}

/** Several parts of one section, each with its own button: "To all: Speed · Sound · Fades". */
export function ApplyAllRow({ title, parts }: { title: string; parts: Array<{ label: string; hint: string; onApply: () => void }> }) {
  return (
    <div className="space-y-1.5 pt-1.5">
      <p className="text-[10px] text-muted-foreground">{title}</p>
      <div className="flex gap-1.5">{parts.map(part => <ApplyAll key={part.label} {...part} fill />)}</div>
    </div>
  )
}
