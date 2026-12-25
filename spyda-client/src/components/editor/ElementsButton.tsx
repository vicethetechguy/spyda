import { Suspense, lazy, useCallback, useState, type ReactNode } from 'react'

const StudioElements = lazy(() => import('./StudioElements'))

/**
 * Elements and the Browser, for the studios outside the canvas: one button
 * that hands back whatever is picked as a picture.
 */
export default function ElementsButton({ onPicture, className, children, title = 'Elements, and the Browser for design sites', label, disabled, once = false }: {
  onPicture: (file: File) => void | Promise<void>
  className?: string
  children: ReactNode
  title?: string
  label?: string
  disabled?: boolean
  /** Close after the first picture, where only one is used. */
  once?: boolean
}) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return (
    <>
      <button type="button" data-shapes-toggle disabled={disabled} title={title} aria-label={label} aria-expanded={open} onClick={() => setOpen(value => !value)} className={className}>{children}</button>
      {open ? <Suspense fallback={null}><StudioElements onPicture={async file => { await onPicture(file); if (once) close() }} onClose={close} /></Suspense> : null}
    </>
  )
}
