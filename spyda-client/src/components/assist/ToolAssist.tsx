import { useCallback, useRef, useState } from 'react'
import AssistPanel, { sentAttachments, type AssistCopy, type AssistEntry } from '../editor/AssistPanel'
import { Loader2, Sparkles, X } from '../ui/icons'
import type { Reference } from '../../lib/references'

/**
 * Spyda AI for any creation tool: the conversation state, and a panel that
 * sits beside the work on wide screens and rises as a sheet on phones.
 */

const entry = (role: AssistEntry['role'], text: string, error = false): AssistEntry => ({ id: `${Date.now()}-${Math.random()}`, role, text, error })

/** Runs `work` for each request; it returns Spyda's reply as it should be shown, and who answered. */
export function useToolAssist(work: (instruction: string, attached: Reference[]) => Promise<string | { text: string; by?: string }>, fallbackError = 'Spyda AI could not do that. Try again.') {
  const [entries, setEntries] = useState<AssistEntry[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const workRef = useRef(work)
  workRef.current = work

  const send = useCallback(async (instruction: string, attached: Reference[] = []) => {
    if (busyRef.current) return
    busyRef.current = true
    setEntries(current => [...current, { ...entry('user', instruction), attachments: sentAttachments(attached) }])
    setDraft('')
    setBusy(true)
    try {
      const reply = await workRef.current(instruction, attached)
      const { text, by } = typeof reply === 'string' ? { text: reply, by: undefined } : reply
      setEntries(current => [...current, { ...entry('assistant', text), by }])
    } catch (error) {
      setEntries(current => [...current, entry('assistant', error instanceof Error ? error.message : fallbackError, true)])
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [fallbackError])

  return { entries, draft, setDraft, busy, send }
}

/** The note added to a reply when some or all of Spyda's changes could not be used. */
export function skippedNote(applied: number, skipped: number, hadOperations: boolean) {
  if (!hadOperations) return ''
  if (!applied) return ' No changes could be applied.'
  return skipped ? ` (${skipped} change${skipped > 1 ? 's' : ''} skipped.)` : ''
}

/** The top-bar button that opens and closes the panel. */
export function ToolAssistButton({ open, busy, onClick }: { open: boolean; busy?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={open}
      aria-label="Spyda AI"
      title="Work with Spyda AI"
      className={`spyda-glass inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-semibold transition-colors sm:px-3 ${open ?'bg-primary/15 text-primary':'hover:bg-white/[0.08]'}`}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
      <span className="hidden sm:inline">Spyda AI</span>
    </button>
  )
}

type ToolAssistPanelProps = {
  open: boolean
  onClose: () => void
  assist: ReturnType<typeof useToolAssist>
  copy: AssistCopy
  blank: boolean
  /** A line under the title, e.g. what Spyda will work on. */
  context?: string
}

/** Beside the work on wide screens; a sheet over the bottom of the screen on phones. */
export function ToolAssistPanel({ open, onClose, assist, copy, blank, context }: ToolAssistPanelProps) {
  if (!open) return null
  return (
    <aside
      aria-label="Spyda AI"
      className="fixed inset-x-0 bottom-0 z-40 flex h-[72dvh] flex-col rounded-t-[22px] border-t border-white/[0.08] bg-[#111214] shadow-[0_-20px_60px_rgba(0,0,0,0.55)] md:static md:z-auto md:h-auto md:w-[330px] md:shrink-0 md:rounded-none md:border-l md:border-t-0 md:shadow-none"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-white/[0.06] px-3 py-2.5">
        <Sparkles className="h-4 w-4 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold">Spyda AI</p>
          {context ? <p className="truncate text-[11px] text-muted-foreground">{context}</p> : null}
        </div>
        <button type="button" onClick={onClose} aria-label="Close Spyda AI" className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"><X className="h-4 w-4" /></button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col p-3">
        <AssistPanel entries={assist.entries} draft={assist.draft} setDraft={assist.setDraft} onSend={assist.send} busy={assist.busy} blank={blank} copy={copy} />
      </div>
    </aside>
  )
}
