import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { aiModel, modelsFor, useAiModel, type AiModel, type ModelScope } from '../../lib/ai-models'
import { Check, ChevronDown } from '../ui/icons'
import { MakerMark, ModelMarks } from './ModelMark'
import { creditLabel, isFreePeriod } from '../../lib/free-period'

/**
 * The model choice inside a Spyda AI chat: one model, or GPT and Claude
 * working together. Opens above the composer, in a portal so a narrow side
 * panel never clips it.
 */

const WIDTH = 324
const COPY: Record<ModelScope, { together: string; note: string }> = {
  chat: { together: 'GPT drafts the answer, Claude sharpens it', note: isFreePeriod() ? 'Replies and new pictures are free until January 1.' : 'Replies are free. The credits are for each new picture.' },
  tools: { together: 'Claude writes and designs, GPT checks every change', note: 'Edits are free. A whole ebook or deck shows its price before it starts.' },
}

export default function ModelPicker({ scope, compact = false, disabled = false }: { scope: ModelScope; compact?: boolean; disabled?: boolean }) {
  const [id, pick] = useAiModel(scope)
  const [open, setOpen] = useState(false)
  const [place, setPlace] = useState<{ left: number; width: number; top?: number; bottom?: number; maxHeight: number } | null>(null)
  const button = useRef<HTMLButtonElement | null>(null)
  const menu = useRef<HTMLDivElement | null>(null)
  const models = modelsFor(scope)
  const model = aiModel(id)
  const together = models.find(item => item.makers.length > 1)
  const single = models.filter(item => item.makers.length === 1)

  const position = useCallback(() => {
    const rect = button.current?.getBoundingClientRect()
    if (!rect) return
    const width = Math.min(WIDTH, window.innerWidth - 16)
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8)
    const above = rect.top - 16
    const below = window.innerHeight - rect.bottom - 16
    setPlace(above >= below
      ? { left, width, bottom: window.innerHeight - rect.top + 8, maxHeight: above }
      : { left, width, top: rect.bottom + 8, maxHeight: below })
  }, [])

  const close = useCallback((focus = true) => { setOpen(false); if (focus) button.current?.focus() }, [])
  const choose = (item: AiModel) => { pick(item.id); close() }

  useLayoutEffect(() => { if (open) position() }, [open, position])
  useEffect(() => {
    if (!open) return
    menu.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
    const outside = (event: PointerEvent) => {
      const target = event.target as Node
      if (!menu.current?.contains(target) && !button.current?.contains(target)) close(false)
    }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
    }
  }, [close, open, place === null, position])

  const onKeyDown = (event: KeyboardEvent) => {
    event.stopPropagation()
    if (event.key === 'Escape') { event.preventDefault(); close(); return }
    if (event.key === 'Tab') { close(false); return }
    const rows = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])]
    const at = rows.indexOf(document.activeElement as HTMLElement)
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[event.key]
    if (to !== undefined) { event.preventDefault(); rows[(to + rows.length) % rows.length]?.focus() }
  }

  const price = (item: AiModel) => (scope === 'chat' ? <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{creditLabel(item.imageCredits)}</span> : null)

  return (
    <>
      <button
        ref={button}
        type="button"
        disabled={disabled}
        onClick={() => setOpen(value => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`AI model: ${model.label}`}
        title={`AI model: ${model.label}`}
        className={`spyda-glass inline-flex shrink-0 items-center whitespace-nowrap rounded-full text-xs font-medium transition-colors hover:text-foreground disabled:opacity-50 ${open ? 'text-foreground' : 'text-foreground/80'} ${compact ? 'h-8 gap-1.5 pl-1 pr-2 text-[11px]' : 'h-9 gap-2 pl-1.5 pr-2.5'}`}
      >
        <ModelMarks makers={model.makers} size={compact ? 22 : 25} />
        {/* Two marks say it on their own where there is no room for the words. */}
        {compact && model.makers.length > 1 ? null : <span className={compact ? '' : 'hidden sm:inline'}>{model.short}</span>}
        <ChevronDown className={`h-3 w-3 text-muted-foreground transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && place ? createPortal(
        <div
          ref={menu}
          role="menu"
          aria-label="AI model"
          onKeyDown={onKeyDown}
          className="spyda-model-menu fixed z-[1000] overflow-y-auto rounded-[22px] bg-[#101413]/95 p-2 text-foreground shadow-[0_30px_80px_-12px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.09)] backdrop-blur-2xl [scrollbar-width:none]"
          style={{ ...place, transformOrigin: place.bottom !== undefined ? 'left bottom' : 'left top' }}
        >
          {together ? (
            <button
              type="button"
              role="menuitemradio"
              aria-checked={id === together.id}
              onClick={() => choose(together)}
              className={`relative block w-full overflow-hidden rounded-2xl p-3.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/70 ${id === together.id ? 'bg-[linear-gradient(120deg,rgba(157,250,176,0.2),rgba(224,133,97,0.16))]' : 'bg-[linear-gradient(120deg,rgba(157,250,176,0.1),rgba(224,133,97,0.09))] hover:bg-[linear-gradient(120deg,rgba(157,250,176,0.16),rgba(224,133,97,0.13))]'}`}
            >
              <span className="flex items-center gap-3">
                <span className="flex items-center" aria-hidden="true">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-[#1b2220] shadow-[0_6px_18px_rgba(0,0,0,0.45)]"><MakerMark maker="openai" size={21} /></span>
                  <span className="h-px w-3 bg-gradient-to-r from-primary to-[#E08561]" />
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-[#1b2220] shadow-[0_6px_18px_rgba(0,0,0,0.45)]"><MakerMark maker="claude" size={21} /></span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-heading text-[14px] font-semibold">{together.label}</span>
                  <span className="block text-[11px] text-muted-foreground">Working together</span>
                </span>
                {id === together.id ? <Check className="h-4 w-4 shrink-0 text-primary" /> : price(together)}
              </span>
              <span className="mt-2.5 block text-[12px] leading-[17px] text-foreground/75">{COPY[scope].together}.</span>
            </button>
          ) : null}
          <p className="px-3 pb-1 pt-3 text-[11px] font-medium text-muted-foreground">Or one on its own</p>
          {single.map(item => (
            <button
              key={item.id}
              type="button"
              role="menuitemradio"
              aria-checked={id === item.id}
              onClick={() => choose(item)}
              className={`flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/70 ${id === item.id ? 'bg-white/[0.08]' : 'hover:bg-white/[0.05]'}`}
            >
              <ModelMarks makers={item.makers} size={32} />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold">{item.label}</span>
                <span className="block text-[11px] leading-[15px] text-muted-foreground">{item.description}</span>
              </span>
              {id === item.id ? <Check className="h-4 w-4 shrink-0 text-primary" /> : price(item)}
            </button>
          ))}
          <p className="px-3 pb-1.5 pt-2.5 text-[11px] leading-4 text-muted-foreground">{COPY[scope].note}</p>
        </div>,
        document.body,
      ) : null}
    </>
  )
}
