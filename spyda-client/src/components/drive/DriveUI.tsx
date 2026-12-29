import { SecureImage } from '../secure/SecureMedia'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { File, Folder, Image, Clapperboard, MusicNote, BookOpen, X } from '../ui/icons'
import { readFileBlob, type DriveItem } from '../../lib/drive/store'
import { readDoc as readStudioDoc } from '../../lib/studio/model'
import { elementBoxStyle, elementContentStyle, pageBackgroundStyle } from '../../lib/studio/style'

/**
 * Pieces shared by Spyda Drive, Docs and Sheets: the app marks, file icons,
 * card previews, the pop-up menu and the dialog shell.
 */

export const APP_COLORS = { doc: '#5B9BFF', sheet: '#34D399', slides: '#FBBF24', ebook: '#F472B6' } as const

/** The Spyda Docs, Sheets and Slides marks: a page with a folded corner. */
export function AppMark({ kind, size = 24, className = '' }: { kind: 'doc' | 'sheet' | 'slides' | 'ebook'; size?: number; className?: string }) {
  const color = APP_COLORS[kind]
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M6 2.5h8.2L19.5 7.8V20a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20V4A1.5 1.5 0 0 1 6 2.5Z" fill={color} />
      <path d="M14.2 2.5V6.3a1.5 1.5 0 0 0 1.5 1.5h3.8Z" fill="#fff" opacity=".45" />
      {kind === 'doc' && <g stroke="#fff" strokeWidth="1.4" strokeLinecap="round"><path d="M8 11.5h8" /><path d="M8 14.5h8" /><path d="M8 17.5h5" /></g>}
      {kind === 'sheet' && <g fill="none" stroke="#fff" strokeWidth="1.3"><rect x="7.5" y="10.5" width="9" height="7.5" rx=".6" /><path d="M7.5 14.2h9M11.2 10.5v7.5" /></g>}
      {kind === 'slides' && <rect x="7.5" y="11" width="9" height="6.5" rx="1" fill="none" stroke="#fff" strokeWidth="1.4" />}
      {kind === 'ebook' && <path d="M8 10.5c1.6 0 2.9.4 4 1.2 1.1-.8 2.4-1.2 4-1.2v7c-1.6 0-2.9.4-4 1.2-1.1-.8-2.4-1.2-4-1.2Z" fill="none" stroke="#fff" strokeWidth="1.3" strokeLinejoin="round" />}
    </svg>
  )
}

export function fileFamily(item: Pick<DriveItem, 'kind' | 'mime' | 'name'>) {
  if (item.kind !== 'file') return item.kind
  const mime = item.mime ?? ''
  if (mime === 'application/pdf') return 'pdf'
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  if (mime.startsWith('text/') || /json|xml/.test(mime)) return 'text'
  return 'other'
}

/** A small icon for any Drive item. */
export function ItemIcon({ item, size = 20 }: { item: Pick<DriveItem, 'kind' | 'mime' | 'name'>; size?: number }) {
  const family = fileFamily(item)
  if (family === 'doc' || family === 'sheet' || family === 'slides' || family === 'ebook') return <AppMark kind={family} size={size} />
  const style: CSSProperties = { width: size, height: size }
  if (family === 'folder') return <Folder style={{ ...style, color: '#9DFAB0' }} />
  if (family === 'pdf') return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2.5h8.2L19.5 7.8V20a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20V4A1.5 1.5 0 0 1 6 2.5Z" fill="#F87171" /><text x="12" y="17.2" textAnchor="middle" fontSize="5.4" fontWeight="700" fill="#fff" fontFamily="Space Grotesk, sans-serif">PDF</text></svg>
  )
  if (family === 'image') return <Image style={{ ...style, color: '#F87171' }} />
  if (family === 'video') return <Clapperboard style={{ ...style, color: '#C084FC' }} />
  if (family === 'audio') return <MusicNote style={{ ...style, color: '#38BDF8' }} />
  return <File style={{ ...style, color: '#A1A1AA' }} />
}

/** An object URL for an uploaded file, freed when the card goes away. */
export function useFileUrl(item: DriveItem | null, enabled = true) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!item || item.kind !== 'file' || !enabled) return
    let active = true
    let made: string | null = null
    void readFileBlob(item.id).then(blob => {
      if (!active || !blob) return
      made = URL.createObjectURL(blob)
      setUrl(made)
    })
    return () => { active = false; if (made) URL.revokeObjectURL(made); setUrl(null) }
  }, [item, enabled])
  return url
}

/** The first page of a Studio document, drawn small (text and shapes; pictures as tiles). */
function StudioThumb({ studioId }: { studioId: string }) {
  const doc = readStudioDoc(studioId)
  if (!doc) return <div className="flex h-full items-center justify-center bg-white/[0.04]"><BookOpen className="h-8 w-8 text-muted-foreground" /></div>
  const page = doc.pages[0]
  return (
    <div className="flex h-full w-full items-center justify-center bg-[#1b1c20] p-2">
      <div className="relative overflow-hidden rounded-[4px] shadow-[0_4px_14px_rgba(0,0,0,0.4)]" style={{ aspectRatio: `${doc.size.width} / ${doc.size.height}`, height: doc.size.height >= doc.size.width ? '100%' : undefined, width: doc.size.height < doc.size.width ? '100%' : undefined, maxHeight: '100%', maxWidth: '100%', containerType: 'inline-size', ...(page ? pageBackgroundStyle(page, null) : { background: '#fff' }) }}>
        {page?.elements.map(element => (
          <div key={element.id} style={elementBoxStyle(element)}>
            {element.type === 'text' ? <div style={elementContentStyle(element, doc)}>{element.text}</div>
              : element.type === 'shape' ? <div style={elementContentStyle(element, doc)} />
                : <div style={{ width: '100%', height: '100%', background: 'rgba(127,127,127,0.25)', borderRadius: 2 }} />}
          </div>
        ))}
      </div>
    </div>
  )
}

/** The big preview at the top of a Drive card. */
export function ItemThumb({ item }: { item: DriveItem }) {
  const family = fileFamily(item)
  const url = useFileUrl(item, family === 'image')
  if (item.kind === 'doc') {
    return (
      <div className="flex h-full justify-center overflow-hidden bg-[#1b1c20] px-5 pt-3">
        <div className="w-full max-w-[150px] rounded-t-[3px] bg-white px-3 pt-3 text-[5.5px] leading-[1.55] text-[#3c4043] shadow-[0_4px_14px_rgba(0,0,0,0.4)]">
          {item.preview ? item.preview.split('\n').slice(0, 14).map((line, index) => <p key={index} className={`mb-[3px] break-words ${index === 0 ? 'text-[7px] font-semibold text-black' : ''}`}>{line}</p>) : <div className="space-y-[5px] pt-1">{[90, 100, 80, 95, 60].map((w, i) => <div key={i} className="h-[3px] rounded bg-[#e8eaed]" style={{ width: `${w}%` }} />)}</div>}
        </div>
      </div>
    )
  }
  if (item.kind === 'sheet') {
    const grid = item.grid?.length ? item.grid : [['', '', ''], ['', '', ''], ['', '', '']]
    const cols = Math.max(4, ...grid.map(row => row.length))
    return (
      <div className="h-full overflow-hidden bg-white">
        <table className="w-full table-fixed border-collapse text-[7px] text-[#202124]">
          <tbody>
            {Array.from({ length: 9 }, (_, r) => (
              <tr key={r}>{Array.from({ length: Math.min(cols, 6) }, (_, c) => <td key={c} className={`h-[15px] truncate border border-[#e2e3e3] px-1 ${r === 0 && grid[0]?.[c] ? 'bg-[#f1f3f4] font-semibold' : ''}`}>{grid[r]?.[c] ?? ''}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }
  if (item.studioId) return <StudioThumb studioId={item.studioId} />
  if (family === 'image' && url) return <SecureImage clean src={url} alt="" className="h-full w-full object-cover" />
  return <div className="flex h-full items-center justify-center bg-white/[0.03]"><ItemIcon item={item} size={44} /></div>
}

/* ── pop-up menu ───────────────────────────────────────────────────── */

export type MenuEntry =
  | { label: string; icon?: ReactNode; onClick: () => void; danger?: boolean; disabled?: boolean; hint?: string }
  | 'divider'

export function PopMenu({ at, entries, onClose, width = 230 }: { at: { x: number; y: number }; entries: MenuEntry[]; onClose: () => void; width?: number }) {
  const ref = useRef<HTMLDivElement | null>(null)
  const [pos, setPos] = useState(at)
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect()
    if (!box) return
    const x = Math.max(8, Math.min(at.x, window.innerWidth - box.width - 8))
    const y = at.y + box.height > window.innerHeight - 8 ? Math.max(8, at.y - box.height) : at.y
    setPos({ x, y })
  }, [at])
  useEffect(() => {
    const down = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) onClose() }
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }
    const timer = window.setTimeout(() => window.addEventListener('pointerdown', down), 0)
    window.addEventListener('keydown', key, true)
    window.addEventListener('resize', onClose)
    return () => { window.clearTimeout(timer); window.removeEventListener('pointerdown', down); window.removeEventListener('keydown', key, true); window.removeEventListener('resize', onClose) }
  }, [onClose])
  return createPortal(
    <div ref={ref} role="menu" className="fixed z-[300] overflow-hidden rounded-xl border border-white/[0.1] bg-[#17181c] py-1.5 text-[13px] shadow-[0_24px_60px_-12px_rgba(0,0,0,0.8)]" style={{ left: pos.x, top: pos.y, width }}>
      {entries.map((entry, index) => entry === 'divider' ? <div key={index} className="my-1.5 h-px bg-white/[0.07]" /> : (
        <button
          key={entry.label}
          type="button"
          role="menuitem"
          disabled={entry.disabled}
          onClick={() => { onClose(); entry.onClick() }}
          className={`flex w-full items-center gap-3 px-3.5 py-2 text-left transition-colors hover:bg-white/[0.06] disabled:pointer-events-none disabled:opacity-35 ${entry.danger ? 'text-red-300' : 'text-foreground'}`}
        >
          <span className="flex h-4 w-4 shrink-0 items-center justify-center text-muted-foreground [&_svg]:h-4 [&_svg]:w-4">{entry.icon}</span>
          <span className="min-w-0 flex-1 truncate">{entry.label}</span>
          {entry.hint ? <span className="text-[11px] text-muted-foreground/70">{entry.hint}</span> : null}
        </button>
      ))}
    </div>,
    document.body,
  )
}

/* ── dialog ────────────────────────────────────────────────────────── */

export function Dialog({ title, onClose, children, footer, width = 420 }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number }) {
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  return createPortal(
    <div className="fixed inset-0 z-[250] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4" onPointerDown={event => { if (event.target === event.currentTarget) onClose() }}>
      <div role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-white/[0.1] bg-[#15161a] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)] sm:rounded-2xl" style={{ maxWidth: width }}>
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3.5">
          <h2 className="truncate font-heading text-[15px] font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"><X className="h-4 w-4" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto slim-scroll px-5 py-4">{children}</div>
        {footer ? <div className="flex justify-end gap-2 border-t border-white/[0.06] px-5 py-3">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  )
}

export const buttonClass = {
  primary: 'inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-[13px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-40',
  ghost: 'inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-white/[0.1] px-4 text-[13px] font-semibold transition-colors hover:bg-white/[0.08] disabled:opacity-40',
  danger: 'inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-red-500/90 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-red-500 disabled:opacity-40',
}

/** A one-field dialog (rename, new folder). */
export function NameDialog({ title, initial, action, onSubmit, onClose }: { title: string; initial: string; action: string; onSubmit: (name: string) => void; onClose: () => void }) {
  const [value, setValue] = useState(initial)
  const input = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    const el = input.current
    if (!el) return
    el.focus()
    const dot = initial.lastIndexOf('.')
    el.setSelectionRange(0, dot > 0 ? dot : initial.length)
  }, [initial])
  const submit = () => { if (value.trim()) { onSubmit(value.trim()); onClose() } }
  return (
    <Dialog title={title} onClose={onClose} footer={<><button type="button" className={buttonClass.ghost} onClick={onClose}>Cancel</button><button type="button" className={buttonClass.primary} disabled={!value.trim()} onClick={submit}>{action}</button></>}>
      <input ref={input} value={value} onChange={event => setValue(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') submit() }} aria-label="Name" className="h-11 w-full rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-[14px] outline-none focus:border-primary/60" />
    </Dialog>
  )
}

/** "Saved", "Saving…" or nothing, for the editor top bars. */
export function SaveState({ state }: { state: 'saved' | 'saving' | 'idle' }) {
  if (state === 'idle') return null
  return <span className="hidden text-[11px] text-muted-foreground md:inline">{state === 'saving' ? 'Saving…' : 'Saved to Drive'}</span>
}

export function relativeTime(iso?: string | null) {
  if (!iso) return '—'
  const date = new Date(iso)
  const diff = Date.now() - date.getTime()
  if (diff < 60_000) return 'Just now'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} min ago`
  const today = new Date()
  if (date.toDateString() === today.toDateString()) return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (date.getFullYear() === today.getFullYear()) return date.toLocaleDateString([], { month: 'short', day: 'numeric' })
  return date.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' })
}
