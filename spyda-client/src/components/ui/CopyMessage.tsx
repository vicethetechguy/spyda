import { useEffect, useState } from 'react'
import { Check, Copy } from './icons'

/** For browsers that refuse the clipboard API: select the text off screen and copy it. */
function copyBySelection(text: string) {
  const focused = document.activeElement as HTMLElement | null
  const field = document.createElement('textarea')
  field.value = text
  field.readOnly = true
  field.style.cssText = 'position:fixed;top:0;left:-9999px'
  document.body.append(field)
  field.select()
  let copied = false
  try { copied = document.execCommand('copy') } catch { /* reported as failed */ }
  field.remove()
  focused?.focus({ preventScroll: true })
  return copied
}

/**
 * Copies one chat message. Sits inside a `group/message` row: hidden until the
 * row is hovered or the button is focused, always there on touch screens.
 */
export default function CopyMessage({ text, className = '' }: { text: string; className?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  useEffect(() => {
    if (state === 'idle') return
    const timer = window.setTimeout(() => setState('idle'), 1600)
    return () => window.clearTimeout(timer)
  }, [state])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch {
      setState(copyBySelection(text) ? 'copied' : 'failed')
    }
  }
  const label = state === 'copied' ? 'Copied' : state === 'failed' ? 'Could not copy' : 'Copy message'
  return (
    <button
      type="button"
      onClick={() => void copy()}
      title={label}
      aria-label={label}
      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-[opacity,color,background-color] duration-150 hover:bg-white/[0.08] hover:text-foreground focus-visible:opacity-100 group-hover/message:opacity-100 [@media(hover:none)]:opacity-70 ${state === 'idle' ? 'opacity-0' : 'opacity-100'} ${className}`}
    >
      {state === 'copied' ? <Check className="h-3.5 w-3.5 text-primary" /> : <Copy className={`h-3.5 w-3.5 ${state === 'failed' ? 'text-amber-200' : ''}`} />}
    </button>
  )
}
