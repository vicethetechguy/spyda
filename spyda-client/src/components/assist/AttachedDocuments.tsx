import { useCallback, useRef, useState } from 'react'
import { Loader2, X } from '../ui/icons'
import { ReferenceKindMark } from './ReferenceMentionMenu'
import { readDeviceFile, type Reference } from '../../lib/references'

export const MAX_DEVICE_DOCUMENTS = 5

/** A document from the device: being read, or read (with its text or why it could not be). */
export type AttachedDocument = { id: string; name: string; reading: boolean; reference?: Reference }

const newId = () => `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/** Documents picked from the device, read in the browser into text Spyda AI can use. */
export function useAttachedDocuments(limit = MAX_DEVICE_DOCUMENTS) {
  const [documents, setDocuments] = useState<AttachedDocument[]>([])

  const countRef = useRef(0)
  countRef.current = documents.length

  /** Starts reading the files; returns how many did not fit. */
  const add = useCallback((files: File[]) => {
    const room = Math.max(0, limit - countRef.current)
    const added = files.slice(0, room).map(file => ({ file, document: { id: newId(), name: file.name, reading: true } as AttachedDocument }))
    countRef.current += added.length
    setDocuments(previous => [...previous, ...added.map(item => item.document)])
    for (const { file, document } of added) {
      readDeviceFile(file).then(reference => {
        setDocuments(current => current.map(item => (item.id === document.id ? { ...item, reading: false, reference } : item)))
      })
    }
    return files.length - added.length
  }, [limit])

  const remove = useCallback((id: string) => setDocuments(previous => previous.filter(item => item.id !== id)), [])
  const clear = useCallback(() => setDocuments([]), [])
  const reading = documents.some(item => item.reading)
  const ready = documents.flatMap(item => (item.reference?.text || item.reference?.image ? [item.reference] : []))

  return { documents, add, remove, clear, reading, ready }
}

/** Chips for attached documents, each with its state and a remove button. */
export function AttachedDocumentChips({ documents, onRemove, compact = false, className = '' }: {
  documents: AttachedDocument[]
  onRemove: (id: string) => void
  compact?: boolean
  className?: string
}) {
  if (!documents.length) return null
  return (
    <div className={`flex flex-wrap gap-1.5 ${className}`} aria-label="Attached documents">
      {documents.map(document => {
        const problem = document.reference?.error
        const size = document.reference?.text.length || 0
        const status = document.reading ? 'Reading…' : problem || (document.reference?.image ? 'Picture' : document.reference?.truncated ? 'Too long: the first part will be used' : size < 1000 ? 'Ready' : `${Math.round(size / 1000)}k characters`)
        return (
          <div key={document.id} title={`${document.name}: ${status}`}
            className={`flex min-w-0 items-center gap-2 rounded-2xl border py-1 pl-1.5 pr-1 ${compact ? 'max-w-full' : 'max-w-[260px]'} ${problem ? 'border-red-400/30 bg-red-500/[0.06]' : 'border-white/10 bg-white/[0.04]'}`}>
            {document.reading ? <Loader2 className="h-5 w-5 shrink-0 animate-spin text-muted-foreground" />
              : document.reference?.image ? <img src={document.reference.image} alt="" className="h-7 w-7 shrink-0 rounded-md object-cover" />
              : <ReferenceKindMark kind={document.reference?.kind || 'text'} size={20} />}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-medium text-foreground">{document.name}</span>
              <span className={`block truncate text-[10.5px] ${problem ? 'text-red-300' : 'text-muted-foreground'}`}>{status}</span>
            </span>
            <button type="button" onClick={() => onRemove(document.id)} aria-label={`Remove ${document.name}`}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-white/10 hover:text-foreground">
              <X className="h-3 w-3" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
