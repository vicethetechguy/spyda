import { useRef, useState } from 'react'

/** The box that replaces a design's name while it is being typed. Enter or clicking away keeps it, Escape doesn't. */
export default function DesignNameField({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const [value, setValue] = useState(name)
  // Enter closes the box, which also blurs it: only the first of the two counts.
  const finished = useRef(false)
  const finish = (next: string | null) => {
    if (finished.current) return
    finished.current = true
    onDone(next)
  }
  return (
    <input
      autoFocus
      value={value}
      maxLength={80}
      aria-label="Design name"
      onFocus={event => event.target.select()}
      onChange={event => setValue(event.target.value)}
      onBlur={() => finish(value)}
      onKeyDown={event => {
        event.stopPropagation()
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter') finish(value)
        if (event.key === 'Escape') finish(null)
      }}
      className="h-5 w-40 min-w-0 rounded bg-black/50 px-1.5 text-[11px] text-foreground outline-none ring-1 ring-inset ring-primary/60 max-sm:text-[16px]"
    />
  )
}
