import { useEffect, useRef, type ReactNode } from 'react'
import { X, type LucideIcon } from '../ui/icons'

/**
 * The editor's dialog: a dark glass card over a blurred backdrop, with an
 * icon, title and one-line description on top, a scrolling body and an
 * optional footer for the actions. Templates, Smart Resize and Refine
 * Cutout all use it, so they look and behave the same.
 */
export default function EditorDialog({ icon: Icon, title, description, width = 760, busy, onClose, footer, children, onKeyDown }: {
  icon: LucideIcon
  title: string
  description?: ReactNode
  width?: number
  busy?: boolean
  onClose: () => void
  footer?: ReactNode
  children: ReactNode
  onKeyDown?: (event: React.KeyboardEvent<HTMLDialogElement>) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = `dialog-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-busy={busy || undefined}
      onCancel={event => { event.preventDefault(); if (!busy) onClose() }}
      onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose() }}
      onKeyDown={event => { event.stopPropagation(); onKeyDown?.(event) }}
      style={{ '--dialog-w': `${width}px` } as React.CSSProperties}
      className="editor-dialog mx-auto mb-0 mt-auto max-h-[94dvh] w-full max-w-none flex-col overflow-hidden rounded-t-[22px] sm:m-auto sm:max-h-[90dvh] sm:w-[min(94vw,var(--dialog-w))] sm:rounded-[22px] bg-[#0f1012] p-0 text-foreground shadow-[0_40px_120px_rgba(0,0,0,0.6)] ring-1 ring-white/[0.07] backdrop:bg-black/55 backdrop:backdrop-blur-md open:flex"
    >
      <header className="flex shrink-0 items-start gap-3 px-4 pb-4 pt-5 sm:px-5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/[0.12] text-primary ring-1 ring-primary/20">
          <Icon className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="font-heading text-[16px] font-semibold leading-6">{title}</h2>
          {description ? <p className="mt-0.5 text-[11.5px] leading-[17px] text-muted-foreground">{description}</p> : null}
        </div>
        <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.05] text-muted-foreground transition-colors hover:bg-white/[0.1] hover:text-foreground disabled:opacity-40">
          <X className="h-4 w-4" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto slim-scroll px-4 pb-5 sm:px-5">{children}</div>
      {footer ? <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-white/[0.06] bg-white/[0.015] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">{footer}</footer> : null}
    </dialog>
  )
}

/** Shared control styles, so every editor dialog and dock panel matches. */
export const ui = {
  input: 'h-9 w-full min-w-0 rounded-lg bg-white/[0.04] px-3 text-[12px] outline-none ring-1 ring-white/[0.08] transition-shadow placeholder:text-muted-foreground/70 focus:ring-primary/50 disabled:opacity-50',
  primary: 'inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-primary px-4 text-[12px] font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40',
  secondary: 'inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-white/[0.06] px-4 text-[12px] font-medium text-foreground transition-colors hover:bg-white/[0.1] disabled:opacity-40',
  danger: 'inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3 text-[11px] font-medium text-red-300 transition-colors hover:bg-red-500/10 disabled:opacity-40',
  /** A row of pill tabs; each tab sets aria-pressed. */
  segments: 'inline-flex rounded-full bg-white/[0.04] p-1 ring-1 ring-white/[0.06]',
  segment: 'h-7 rounded-full px-3.5 text-[11.5px] font-medium text-muted-foreground transition-colors hover:text-foreground aria-pressed:bg-primary/[0.15] aria-pressed:text-primary',
  chip: 'h-7 rounded-full px-3 text-[11px] font-medium ring-1 ring-white/[0.08] text-muted-foreground transition-colors hover:text-foreground aria-pressed:bg-primary/[0.15] aria-pressed:text-primary aria-pressed:ring-primary/30',
  label: 'mb-1.5 block text-[10.5px] font-semibold uppercase tracking-[0.06em] text-muted-foreground',
  card: 'rounded-2xl bg-white/[0.025] ring-1 ring-white/[0.06]',
}
