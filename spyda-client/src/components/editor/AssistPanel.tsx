import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowUp, AtSign, Loader2, Mic, Paperclip, Sparkles, Square } from '../ui/icons'
import CopyMessage from '../ui/CopyMessage'
import { useSpeechInput } from '../chat/useSpeechInput'
import BrandMentionMenu from '../brand/BrandMentionMenu'
import ReferenceMentionMenu from '../assist/ReferenceMentionMenu'
import { AttachedDocumentChips, useAttachedDocuments } from '../assist/AttachedDocuments'
import { DOCUMENT_ACCEPT, type Reference, type ReferenceKind } from '../../lib/references'
import ModelPicker from '../assist/ModelPicker'
import { ReferenceKindMark } from '../assist/ReferenceMentionMenu'

/**
 * Spyda AI beside the canvas: ask in words, and the design changes as layers
 * you can keep editing, each request one undo step.
 */

/** `attachments`: what the person sent with the message, shown inside it. `by`: the model that answered. */
export type AssistEntry = { id: string; role: 'user' | 'assistant'; text: string; error?: boolean; attachments?: SentAttachment[]; actions?: AssistAction[]; by?: string }
/** A choice offered under a reply; the first is the recommended one. */
export type AssistAction = { id: string; label: string }
export type SentAttachment = { name: string; kind: string; image?: string }

/** The files sent with a message, as the message shows them. */
export const sentAttachments = (attached: Reference[]): SentAttachment[] | undefined =>
  attached.length ? attached.map(item => ({ name: item.name, kind: item.kind, ...(item.image ? { image: item.image } : {}) })) : undefined

type AssistPanelProps = {
  entries: AssistEntry[]
  draft: string
  setDraft: (value: string) => void
  /** `attached`: documents from the device, kept for follow-ups until removed. */
  onSend: (instruction: string, attached: Reference[]) => void
  busy: boolean
  /** The person picked one of the choices offered under a reply. */
  onAction?: (entryId: string, actionId: string) => void
  /** A canvas with nothing but its background gets layout ideas instead of edits. */
  blank: boolean
  /** Words and ideas for a tool other than the design canvas. */
  copy?: AssistCopy
  /** A card shown after the messages (Studio's build setup and progress); it shows its own progress. */
  extra?: ReactNode
}

export type AssistCopy = {
  title: string
  blankIntro: string
  editIntro: string
  blankIdeas: string[]
  editIdeas: string[]
  blankPlaceholder: string
  editPlaceholder: string
  busy: string
}

const CANVAS_COPY: AssistCopy = {
  title: 'Design with Spyda AI',
  blankIntro: 'Describe the flyer you want and Spyda lays it out as layers you can move and edit.',
  editIntro: 'Ask for a change and Spyda edits the layers. Every request is one step you can undo.',
  blankIdeas: [
    'Lay out a flyer for my business: ',
    'Design a sale announcement with a big discount and a call to action',
    'Make an event poster with the date, venue and a ticket button',
  ],
  editIdeas: [
    'Make the headline stand out more',
    'Give it a bold, modern colour palette',
    'Add a call-to-action button at the bottom',
    'Tidy up the alignment and spacing',
  ],
  blankPlaceholder: 'Describe the design you want…',
  editPlaceholder: 'Ask for a change…',
  busy: 'Spyda is designing…',
}

export default function AssistPanel({ entries, draft, setDraft, onSend, onAction, busy, blank, copy = CANVAS_COPY, extra }: AssistPanelProps) {
  const listRef = useRef<HTMLDivElement | null>(null)
  const extraRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const spokenBase = useRef('')
  const fileRef = useRef<HTMLInputElement | null>(null)
  const files = useAttachedDocuments()
  const [fileNotice, setFileNotice] = useState<string | null>(null)
  const attach = (picked: File[]) => {
    if (!picked.length) return
    const left = files.add(picked)
    setFileNotice(left ? `Attach up to 5 files.` : null)
    inputRef.current?.focus()
  }
  const speech = useSpeechInput(text => setDraft(`${spokenBase.current}${spokenBase.current && text ? ' ' : ''}${text}`))

  useEffect(() => {
    const list = listRef.current
    if (!list) return
    // A card is read from its top: it can be taller than the panel.
    const card = extraRef.current
    const top = card ? Math.min(list.scrollHeight, list.scrollTop + card.getBoundingClientRect().top - list.getBoundingClientRect().top - 8) : list.scrollHeight
    list.scrollTo({ top, behavior: 'smooth' })
  }, [entries.length, busy, Boolean(extra)])

  const submit = () => {
    const text = draft.trim()
    if (!text || busy || files.reading) return
    if (speech.listening) speech.stop()
    // The files go with this message and leave the composer; the message shows them.
    onSend(text, files.ready)
    files.clear()
    setFileNotice(null)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      submit()
    }
  }

  const ideas = blank ? copy.blankIdeas : copy.editIdeas

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
        {entries.length === 0 ? (
          <div className="rounded-2xl bg-white/[0.04] p-3.5">
            <p className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="h-4 w-4 text-primary" /> {copy.title}</p>
            <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
              {blank ? copy.blankIntro : copy.editIntro}
            </p>
          </div>
        ) : null}
        {entries.map(entry => (
          <div key={entry.id} className={entry.role === 'user' ? 'flex flex-col items-end gap-1.5' : 'flex flex-col gap-2'}>
            {entry.attachments?.length ? (
              <div className="flex max-w-[90%] flex-wrap justify-end gap-1.5" aria-label="Sent with this message">
                {entry.attachments.map((item, index) => item.image ? (
                  <img key={index} src={item.image} alt={item.name} title={item.name} className="max-h-32 max-w-[200px] rounded-2xl object-cover shadow-[0_6px_20px_-8px_rgba(0,0,0,0.7)]" />
                ) : (
                  <span key={index} title={item.name} className="flex max-w-[200px] items-center gap-1.5 text-[11px] text-muted-foreground">
                    <ReferenceKindMark kind={(item.kind || 'text') as ReferenceKind} size={16} /><span className="truncate">{item.name}</span>
                  </span>
                ))}
              </div>
            ) : null}
            <div className={`group/message flex max-w-full items-end gap-0.5 ${entry.role === 'user' ? 'flex-row-reverse' : ''}`}>
            <p className={`min-w-0 max-w-[90%] whitespace-pre-wrap [overflow-wrap:anywhere] rounded-2xl px-3 py-2 text-[13px] leading-5 ${
              entry.role === 'user'
                ? 'rounded-br-md bg-primary/15 text-foreground'
                : entry.error
                  ? 'rounded-bl-md border border-destructive/30 bg-destructive/10 text-red-200'
                  : 'rounded-bl-md bg-white/[0.05] text-foreground/90'
            }`}>
              {entry.text}
            </p>
            {entry.text ? <CopyMessage text={entry.text} /> : null}
            </div>
            {entry.by && !entry.error ? <p className="-mt-1 px-1 text-[10.5px] text-muted-foreground/80">{entry.by}</p> : null}
            {entry.actions?.length ? (
              <div className="flex flex-wrap gap-1.5">
                {entry.actions.map((action, index) => (
                  <button key={action.id} type="button" disabled={busy} onClick={() => onAction?.(entry.id, action.id)}
                    className={`rounded-full px-3.5 py-2 text-xs font-semibold transition-transform active:scale-[0.97] disabled:opacity-50 ${index === 0 ? 'bg-primary text-primary-foreground' : 'spyda-glass text-foreground'}`}>
                    {action.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ))}
        {extra ? <div ref={extraRef}>{extra}</div> : null}
        {busy && !extra ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" /> {copy.busy}
          </p>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {/* A card being answered needs the room more than new ideas do. */}
        {(extra ? [] : ideas).map(idea => (
          <button
            key={idea}
            type="button"
            onClick={() => {
              // Ideas that end in a space or "@" are openers to finish in your own words.
              if (idea.endsWith(' ') || idea.endsWith('@')) {
                setDraft(idea)
                inputRef.current?.focus()
              } else { onSend(idea, files.ready); files.clear() }
            }}
            disabled={busy || files.reading}
            className="rounded-full bg-white/[0.05] px-3 py-1.5 text-left text-[11px] text-muted-foreground transition-colors hover:bg-white/[0.09] hover:text-foreground disabled:opacity-50"
          >
            {idea.endsWith(' ') ? `${idea.trimEnd().replace(/:$/, '')}…` : idea.endsWith('@') ? `${idea}…` : idea}
          </button>
        ))}
      </div>

      <div className="mt-3 rounded-[20px] border border-white/[0.08] bg-[#08090a] p-2">
        <label htmlFor="spyda-assist-input" className="sr-only">Ask Spyda AI</label>
        <textarea
          id="spyda-assist-input"
          ref={inputRef}
          value={draft}
          onChange={event => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
          rows={2}
          placeholder={speech.listening ? 'Listening…' : blank ? copy.blankPlaceholder : copy.editPlaceholder}
          className="block w-full resize-none bg-transparent px-2 py-1.5 text-[13px] leading-5 outline-none placeholder:text-muted-foreground/60"
        />
        <AttachedDocumentChips documents={files.documents} onRemove={files.remove} compact className="px-1 pb-2 pt-1.5" />
        {fileNotice ? <p className="px-2 pb-1 text-[11px] text-amber-200">{fileNotice}</p> : null}
        <ReferenceMentionMenu draft={draft} setDraft={setDraft} onPicked={() => inputRef.current?.focus()} />
        <BrandMentionMenu draft={draft} setDraft={setDraft} onPicked={() => inputRef.current?.focus()} />
        <div className="flex items-center justify-end gap-1.5">
          <span className="mr-auto min-w-0"><ModelPicker scope="tools" compact disabled={busy} /></span>
          <button
            type="button"
            onClick={() => { setDraft(`${draft}${draft && !/\s$/.test(draft) ? ' ' : ''}@`); inputRef.current?.focus() }}
            aria-label="Mention a project from Spyda Drive"
            title="Use a Doc, Sheet, ebook, slides or Drive file (@)"
            className="spyda-glass flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground"
          >
            <AtSign className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            aria-label="Upload a picture or file from your device"
            title="Upload a picture, or a PDF, Word, PowerPoint, Excel or text file"
            className="spyda-glass flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground"
          >
            <Paperclip className="h-3.5 w-3.5" />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept={DOCUMENT_ACCEPT}
            multiple
            className="hidden"
            onChange={event => { attach([...(event.target.files || [])]); event.target.value = '' }}
          />
          {speech.supported ? (
            <button
              type="button"
              onClick={() => {
                if (speech.listening) speech.stop()
                else { spokenBase.current = draft.trim(); speech.start() }
              }}
              aria-pressed={speech.listening}
              aria-label={speech.listening ? 'Stop voice input' : 'Talk instead of typing'}
              className={`spyda-glass flex h-8 w-8 items-center justify-center rounded-full transition-colors ${speech.listening ?'bg-primary/15 text-primary':'text-muted-foreground hover:text-foreground'}`}
            >
              {speech.listening ? <Square className="h-3 w-3 fill-current" /> : <Mic className="h-3.5 w-3.5" />}
            </button>
          ) : null}
          <button
            type="button"
            onClick={submit}
            disabled={busy || files.reading || !draft.trim()}
            aria-label="Send to Spyda AI"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform active:scale-95 disabled:bg-white/10 disabled:text-muted-foreground"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUp className="h-3.5 w-3.5" strokeWidth={2.4} />}
          </button>
        </div>
        {speech.error ? <p className="px-2 pt-1 text-[11px] text-amber-200">{speech.error}</p> : null}
      </div>
    </div>
  )
}
