import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'

const numberIn = (text: string) => {
  const match = text.replace(',', '.').match(/-?\d*\.?\d+/)
  return match ? Number(match[0]) : NaN
}

/**
 * The number beside a slider, which you can also type into. It shows the value
 * the way the slider labels it (102%, 0.5s, 90°) and reads what you type in the
 * same units: type 150 in a percent field and you get 150%. Enter or leaving
 * the field applies it, Esc puts it back, and the arrow keys nudge it (Shift for
 * ten steps). Typed values stay inside the slider's range.
 */
export default function SliderValue({ value, min, max, step, onChange, format, label, className = '' }: {
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
  format?: (value: number) => string
  label: string
  className?: string
}) {
  const show = format ?? ((v: number) => `${Math.round(v * 100) / 100}`)
  // The labels are a simple scale of the value (×100 for percent, ×1 for seconds…), worked out from the label itself.
  const zero = numberIn(show(0))
  const scale = (numberIn(show(1)) - zero) || 1
  const [draft, setDraft] = useState<string | null>(null)
  const input = useRef<HTMLInputElement | null>(null)
  // Focusing the field selects the whole number, so typing replaces it. Done after the field shows the bare number (100% → 100), which would otherwise drop the selection; a click's mouse-up would too.
  const editing = draft != null
  const justFocused = useRef(false)
  const cancelled = useRef(false)
  useLayoutEffect(() => { if (editing && document.activeElement === input.current) input.current?.select() }, [editing])

  const apply = (next: number) => {
    if (!Number.isFinite(next)) return
    const snapped = step > 0 ? Math.round((next - min) / step) * step + min : next
    const clamped = Math.min(max, Math.max(min, Number(snapped.toFixed(6))))
    if (clamped !== value) onChange(clamped)
  }
  const commit = () => {
    if (draft != null && !cancelled.current) apply((numberIn(draft) - zero) / scale)
    cancelled.current = false
    setDraft(null)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') { event.preventDefault(); commit(); event.currentTarget.blur() }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelled.current = true; setDraft(null); event.currentTarget.blur() }
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const next = value + (event.key === 'ArrowUp' ? 1 : -1) * step * (event.shiftKey ? 10 : 1)
      apply(next)
      setDraft(String(numberIn(show(Math.min(max, Math.max(min, next))))))
    }
    event.stopPropagation()
  }

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={`${label} value`}
      title="Type a value"
      value={draft ?? show(value)}
      ref={input}
      onFocus={() => { setDraft(String(numberIn(show(value)))); justFocused.current = true }}
      onMouseUp={event => { if (justFocused.current) { event.preventDefault(); event.currentTarget.select() } justFocused.current = false }}
      onChange={event => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
      onClick={event => event.stopPropagation()}
      className={`h-6 shrink-0 rounded-md border border-transparent bg-transparent px-1 text-right font-mono text-[10px] text-foreground/80 outline-none transition-colors hover:border-white/[0.1] hover:bg-white/[0.04] focus:border-primary/60 focus:bg-black/30 focus:text-foreground ${className}`}
    />
  )
}
