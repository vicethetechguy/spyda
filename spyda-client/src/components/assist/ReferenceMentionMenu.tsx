import { useEffect, useMemo, useState } from 'react'
import { AppMark } from '../drive/DriveUI'
import { AtSign } from '../ui/icons'
import { studioReady } from '../../lib/studio/store'
import { REFERENCES_EVENT, REFERENCE_KIND_LABEL, completeMention, findMentions, listReferenceItems, matchItems, partialMention, type ReferenceItem, type ReferenceKind } from '../../lib/references'

const FILE_COLORS: Partial<Record<ReferenceKind, string>> = { pdf: '#F87171', word: '#60A5FA', powerpoint: '#FB923C', excel: '#4ADE80', text: '#A1A1AA', image: '#C084FC' }

function KindMark({ kind, size = 28 }: { kind: ReferenceKind; size?: number }) {
  if (kind === 'doc' || kind === 'sheet' || kind === 'slides' || kind === 'ebook') return <AppMark kind={kind} size={size} />
  const label = kind === 'pdf' ? 'PDF' : kind === 'word' ? 'DOC' : kind === 'powerpoint' ? 'PPT' : kind === 'excel' ? 'XLS' : kind === 'image' ? 'IMG' : 'TXT'
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 2.5h8.2L19.5 7.8V20a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20V4A1.5 1.5 0 0 1 6 2.5Z" fill={FILE_COLORS[kind]} />
      <text x="12" y="17.2" textAnchor="middle" fontSize="5.2" fontWeight="700" fill="#fff" fontFamily="Space Grotesk, sans-serif">{label}</text>
    </svg>
  )
}

function useReferenceItems() {
  const [items, setItems] = useState<ReferenceItem[]>(() => listReferenceItems())
  useEffect(() => {
    const refresh = () => setItems(listReferenceItems())
    void studioReady().then(refresh)
    window.addEventListener(REFERENCES_EVENT, refresh)
    window.addEventListener('storage', refresh)
    window.addEventListener('focus', refresh)
    return () => { window.removeEventListener(REFERENCES_EVENT, refresh); window.removeEventListener('storage', refresh); window.removeEventListener('focus', refresh) }
  }, [])
  return items
}

const when = (iso: string) => {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

/**
 * Under a prompt box: while "@…" is being typed, lists the person's Docs,
 * Sheets, slides, ebooks and files to pick from; once something is mentioned,
 * says Spyda AI will read it.
 */
export default function ReferenceMentionMenu({ draft, setDraft, onPicked, className = '' }: {
  draft: string
  setDraft: (text: string) => void
  onPicked?: () => void
  className?: string
}) {
  const items = useReferenceItems()
  const partial = partialMention(draft)
  const used = useMemo(() => (draft.includes('@') ? findMentions(draft, items) : []), [draft, items])
  // A finished mention followed by more typing is not a new one.
  const matches = useMemo(() => {
    if (!partial) return []
    if (used.some(item => partial.query.toLowerCase().startsWith(`${item.name.toLowerCase()} `))) return []
    return matchItems(items, partial.query)
  }, [items, partial, used])

  if (partial && matches.length) {
    return (
      <div role="listbox" aria-label="Your projects and files" className={`mx-1 mb-1 overflow-hidden rounded-2xl border border-white/[0.09] bg-[#111513]/95 p-1 shadow-[0_18px_40px_rgba(0,0,0,0.45)] ${className}`}>
        <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Use a project or file</p>
        {matches.map(item => (
          <button key={item.key} type="button" role="option" aria-selected="false"
            onMouseDown={event => event.preventDefault()}
            onClick={() => { setDraft(completeMention(draft, item.name)); onPicked?.() }}
            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-white/[0.06]">
            <KindMark kind={item.kind} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold">{item.name}</span>
              <span className="block truncate text-[11px] text-muted-foreground">{REFERENCE_KIND_LABEL[item.kind]}{when(item.updatedAt) ? ` · ${when(item.updatedAt)}` : ''}</span>
            </span>
          </button>
        ))}
      </div>
    )
  }
  if (partial && !partial.query && !items.length) {
    return <p className={`mx-1 mb-1 rounded-2xl bg-white/[0.04] px-3 py-2 text-[12px] text-muted-foreground ${className}`}>Make a Doc, Sheet, ebook or slides, or upload a PDF, Word, PowerPoint or Excel file to Spyda Drive, then mention it here with @.</p>
  }

  if (!used.length) return null
  return (
    <div className={`mx-1 mb-1 flex flex-wrap items-center gap-1.5 rounded-2xl bg-white/[0.04] px-2.5 py-1.5 text-[12px] text-muted-foreground ${className}`}>
      <AtSign className="h-3.5 w-3.5 shrink-0 text-primary" />
      <span>Spyda AI will read</span>
      {used.map(item => (
        <span key={item.key} className="inline-flex max-w-full items-center gap-1 rounded-full bg-white/[0.06] py-0.5 pl-1 pr-2 text-foreground">
          <KindMark kind={item.kind} size={16} />
          <span className="truncate">{item.name}</span>
        </span>
      ))}
    </div>
  )
}

export { KindMark as ReferenceKindMark }
