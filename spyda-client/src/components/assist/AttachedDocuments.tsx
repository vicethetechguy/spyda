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

/**
 * Attached files in the composer, shown as they are with no box around them:
 * a picture as its thumbnail, a document as its mark and name; each can be removed.
 */
export function AttachedDocumentChips({ documents, onRemove, compact = false, className = '' }: {
  documents: AttachedDocument[]
  onRemove: (id: string) => void
  compact?: boolean
  className?: string
}) {
  if (!documents.length) return null
  return (
    <div className={`flex flex-wrap items-end gap-2.5 ${className}`} aria-label="Attached documents">
      {documents.map(document => {
        const problem = document.reference?.error
        const size = document.reference?.text.length || 0
        const status = document.reading ? 'Reading…' : problem || (document.reference?.image ? 'Picture' : document.reference?.truncated ? 'Too long: the first part will be used' : size < 1000 ? 'Ready' : `${Math.round(size / 1000)}k characters`)
        const remove = (
          <button type="button" onClick={() => onRemove(document.id)} aria-label={`Remove ${document.name}`}
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-black/70 text-white/80 backdrop-blur transition-colors hover:bg-black hover:text-white">
            <X className="h-2.5 w-2.5" />
          </button>
        )
        // A picture is shown as itself.
        if (document.reference?.image) {
          return (
            <div key={document.id} title={`${document.name}: ${status}`} className="relative shrink-0">
              <img src={document.reference.image} alt={document.name} className="h-14 max-w-[120px] rounded-xl object-cover shadow-[0_6px_18px_-8px_rgba(0,0,0,0.8)]" />
              <span className="absolute -right-1.5 -top-1.5">{remove}</span>
            </div>
          )
        }
        return (
          <div key={document.id} title={`${document.name}: ${status}`} className={`flex min-w-0 items-center gap-1.5 ${compact ? 'max-w-full' : 'max-w-[260px]'}`}>
            {document.reading ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" /> : <ReferenceKindMark kind={document.reference?.kind || 'text'} size={18} />}
            <span className="min-w-0 truncate text-[12px] font-medium text-foreground">{document.name}</span>
            {document.reading || problem ? <span className={`shrink-0 text-[10.5px] ${problem ? 'text-red-300' : 'text-muted-foreground'}`}>{status}</span> : null}
            {remove}
          </div>
        )
      })}
    </div>
  )
}
