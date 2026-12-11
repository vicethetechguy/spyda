import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Info, Trash2 } from './ui/icons'

/**
 * Spyda's own confirm and alert cards, used instead of the browser's
 * window.confirm / window.alert boxes (which look like the phone's system UI).
 *
 *   if (await spydaConfirm({ title: 'Delete “Intro”?', danger: true })) remove()
 *   await spydaAlert({ title: 'Upload failed', message: '…' })
 *
 * <SpydaDialogHost /> is mounted once at the top of the app.
 */
export type SpydaDialogOptions = {
  title: string
  message?: string
  /** Red confirm button and a bin icon: for deleting things. */
  danger?: boolean
  confirmLabel?: string
  cancelLabel?: string
}

type Request = SpydaDialogOptions & { id: number; kind: 'confirm' | 'alert'; resolve: (ok: boolean) => void }

let queue: Request[] = []
let nextId = 1
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(listener => listener())
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const snapshot = () => queue

function open(kind: Request['kind'], options: SpydaDialogOptions) {
  return new Promise<boolean>(resolve => {
    queue = [...queue, { ...options, kind, id: nextId++, resolve }]
    emit()
  })
}

/** Asks a yes/no question in a Spyda card. Resolves true on confirm. */
export function spydaConfirm(options: SpydaDialogOptions): Promise<boolean> {
  return open('confirm', options)
}

/** Tells the user something in a Spyda card. Resolves when they close it. */
export async function spydaAlert(options: SpydaDialogOptions): Promise<void> {
  await open('alert', options)
}

function settle(id: number, ok: boolean) {
  const request = queue.find(entry => entry.id === id)
  queue = queue.filter(entry => entry.id !== id)
  emit()
  request?.resolve(ok)
}

export function SpydaDialogHost() {
  const requests = useSyncExternalStore(subscribe, snapshot, snapshot)
  const current = requests[0]
  if (!current) return null
  return createPortal(<DialogCard key={current.id} request={current} />, document.body)
}

const EXIT_MS = 180

function DialogCard({ request }: { request: Request }) {
  const [closing, setClosing] = useState(false)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const done = useRef(false)

  const close = (ok: boolean) => {
    if (done.current) return
    done.current = true
    setClosing(true)
    window.setTimeout(() => settle(request.id, ok), EXIT_MS)
  }

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    confirmRef.current?.focus({ preventScroll: true })
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(false) }
      if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); close(true) }
    }
    window.addEventListener('keydown', onKey, true)
    return () => { window.removeEventListener('keydown', onKey, true); previous?.focus?.({ preventScroll: true }) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const isAlert = request.kind === 'alert'
  const Icon = request.danger ? Trash2 : isAlert ? Info : AlertTriangle
  const tone = request.danger ? 'danger' : 'brand'

  return (
    <div
      className="spyda-dialog fixed inset-0 z-[200] flex items-end justify-center p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:items-center sm:p-6"
      data-closing={closing || undefined}
      onPointerDown={event => { if (event.target === event.currentTarget) close(false) }}
    >
      <div aria-hidden="true" className="spyda-dialog__backdrop pointer-events-none absolute inset-0 bg-black/65 backdrop-blur-[6px]" />
      <div
        role={isAlert ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby={`spyda-dialog-${request.id}-title`}
        aria-describedby={request.message ? `spyda-dialog-${request.id}-message` : undefined}
        data-tone={tone}
        className="spyda-dialog__card relative w-full max-w-[400px] overflow-hidden rounded-[26px] border border-white/[0.1] bg-[linear-gradient(180deg,#14201b_0%,#0d1210_55%,#0a0c0b_100%)] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_30px_80px_rgba(0,0,0,0.6)]"
      >
        {/* A soft light that sweeps across the card as it lands. */}
        <span aria-hidden="true" className="spyda-dialog__sheen pointer-events-none absolute inset-0" />
        <span aria-hidden="true" className={`pointer-events-none absolute -top-16 left-1/2 h-32 w-56 -translate-x-1/2 rounded-full blur-3xl ${tone === 'danger' ? 'bg-red-500/20' : 'bg-primary/20'}`} />
        <div className="relative flex items-start gap-3.5">
          <span className={`spyda-dialog__icon relative grid h-11 w-11 shrink-0 place-items-center rounded-2xl ring-1 ${tone === 'danger' ? 'bg-red-500/15 text-red-300 ring-red-400/25' : 'bg-primary/15 text-primary ring-primary/25'}`}>
            <span aria-hidden="true" className={`spyda-dialog__ring absolute inset-0 rounded-2xl ${tone === 'danger' ? 'ring-red-400/40' : 'ring-primary/40'} ring-2`} />
            <Icon className="h-5 w-5" strokeWidth={1.9} />
          </span>
          <div className="min-w-0 flex-1 pt-0.5">
            <h2 id={`spyda-dialog-${request.id}-title`} className="spyda-dialog__line text-[16px] font-semibold leading-snug text-foreground" style={{ ['--d' as string]: '60ms' }}>
              {request.title}
            </h2>
            {request.message ? (
              <p id={`spyda-dialog-${request.id}-message`} className="spyda-dialog__line mt-1.5 text-[13px] leading-relaxed text-muted-foreground" style={{ ['--d' as string]: '110ms' }}>
                {request.message}
              </p>
            ) : null}
          </div>
        </div>
        <div className="spyda-dialog__line relative mt-5 flex gap-2.5" style={{ ['--d' as string]: '160ms' }}>
          {isAlert ? null : (
            <button type="button" onClick={() => close(false)}
              className="h-11 flex-1 rounded-full border border-white/[0.1] bg-white/[0.04] text-[13px] font-semibold text-foreground/85 transition-[background-color,transform] duration-150 hover:bg-white/[0.09] active:scale-[0.97]">
              {request.cancelLabel ?? 'Cancel'}
            </button>
          )}
          <button ref={confirmRef} type="button" onClick={() => close(true)}
            className={`h-11 flex-1 rounded-full text-[13px] font-semibold outline-none transition-[filter,transform,box-shadow] duration-150 hover:brightness-110 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-white/70 ${
              tone === 'danger'
                ? 'bg-[linear-gradient(180deg,#f87171,#dc2626)] text-white shadow-[0_8px_24px_rgba(220,38,38,0.35)]'
                : 'bg-primary text-primary-foreground shadow-[0_8px_24px_rgba(157,250,176,0.25)]'
            }`}>
            {request.confirmLabel ?? (isAlert ? 'OK' : request.danger ? 'Delete' : 'Confirm')}
          </button>
        </div>
      </div>
    </div>
  )
}
