import { SecureImage } from '../secure/SecureMedia'
import { useEffect, useState } from 'react'
import type { DesignDocument } from '../../core/design-document'
import { TEMPLATE_LIBRARY } from '../../lib/flyer-templates'
import { listLayouts, removeLayout, writeLayout, weeklyFlyer, pictureTemplate, type Layout } from '../../lib/my-layouts'
import { putAsset } from '../../lib/asset-store'
import { Check, LayoutTemplate, Lock, Search, Trash2 } from '../ui/icons'
import { TemplateStack, toneFor } from '../templates/TemplateTile'
import EditorDialog, { ui } from './EditorDialog'

type Tab = 'browse' | 'mine' | 'save'
const TABS: [Tab, string][] = [['browse', 'Templates'], ['mine', 'My layouts'], ['save', 'Save current']]

/** A template or layout tile: picture on top, name and detail below. */
function Tile({ preview, name, detail, onClick, children }: { preview: React.ReactNode; name: string; detail: string; onClick?: () => void; children?: React.ReactNode }) {
  const body = (
    <>
      <TemplateStack tone={toneFor(name)} className="aspect-square group-focus-visible:ring-2 group-focus-visible:ring-primary">{preview}</TemplateStack>
      <span className="mt-2.5 block truncate text-center text-[12.5px] font-medium text-foreground">{name}</span>
      <span className="block truncate text-center text-[10.5px] text-muted-foreground">{detail}</span>
    </>
  )
  return onClick
    ? <button type="button" onClick={onClick} className="group min-w-0 text-left outline-none">{body}</button>
    : <article className="group min-w-0">{body}{children}</article>
}

export default function LayoutLibrary({ source, title, onSave, onOpen, onClose }: {
  source: DesignDocument
  title: string
  onSave: (locks: Set<string>) => Promise<{ doc: DesignDocument; preview: string }>
  onOpen: (doc: DesignDocument, name: string) => void
  onClose: () => void
}) {
  const [tab, setTab] = useState<Tab>('browse')
  const [name, setName] = useState(title)
  const [query, setQuery] = useState('')
  const [layouts, setLayouts] = useState<Layout[]>([])
  const [locks, setLocks] = useState(new Set<string>())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState('')
  useEffect(() => {
    let alive = true
    listLayouts().then(rows => { if (alive) setLayouts(rows) }).catch(() => { if (alive) setError('Could not read saved layouts in this browser.') })
    return () => { alive = false }
  }, [])
  async function run(task: () => Promise<void>) {
    setBusy(true); setError('')
    try { await task() } catch (e) { setError(e instanceof Error ? e.message : 'Could not complete the request.') } finally { setBusy(false) }
  }
  const matches = (text: string) => text.toLowerCase().includes(query.trim().toLowerCase())
  const templates = TEMPLATE_LIBRARY.filter(([n, c]) => matches(n + ' ' + c))
  const showWeekly = matches('Weekly event Match night')
  const mine = layouts.filter(l => matches(l.name))
  const layers = source.objects.filter(o => !o.status.removed)

  return (
    <EditorDialog
      icon={LayoutTemplate}
      title="Templates and My Layouts"
      description="Start from a template or one of your saved layouts. Using one opens it as a new design."
      width={820}
      busy={busy}
      onClose={onClose}
      footer={tab === 'save' ? (
        <>
          <span className="mr-auto hidden text-[11px] text-muted-foreground sm:inline">{busy ? 'Saving…' : 'My layouts are saved in this browser.'}</span>
          <button type="button" className={ui.secondary} onClick={() => setTab('mine')} disabled={busy}>Cancel</button>
          <button type="submit" form="save-layout" className={ui.primary} disabled={busy || !name.trim()}>Save as my layout</button>
        </>
      ) : undefined}
    >
      <div className="sticky top-0 z-10 -mx-4 flex flex-wrap items-center gap-2 bg-[#0f1012] px-4 pb-4 sm:-mx-5 sm:px-5">
        <div role="tablist" aria-label="Library" className={ui.segments}>
          {TABS.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} aria-pressed={tab === id} className={ui.segment} onClick={() => { setTab(id); setConfirm(''); setQuery('') }}>
              {label}{id === 'mine' && layouts.length ? <span className="ml-1.5 text-[10px] opacity-70">{layouts.length}</span> : null}
            </button>
          ))}
        </div>
        {tab !== 'save' ? (
          <label className="relative ml-auto w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input aria-label="Search templates and layouts" className={`${ui.input} rounded-full pl-8`} placeholder="Search by name" value={query} onChange={e => setQuery(e.target.value)} />
          </label>
        ) : null}
      </div>

      <fieldset disabled={busy} className="min-w-0">
        {tab === 'save' ? (
          <form id="save-layout" className="grid gap-5 md:grid-cols-[1fr_1.2fr]" onSubmit={e => {
            e.preventDefault()
            void run(async () => {
              const data = await onSave(locks)
              const row = { ...data, id: crypto.randomUUID(), name: name.trim() }
              await writeLayout(row)
              setLayouts(prev => [row, ...prev]); setTab('mine'); setQuery('')
            })
          }}>
            <div>
              <label className={ui.label} htmlFor="layout-name">Layout name</label>
              <input id="layout-name" className={ui.input} value={name} maxLength={120} onChange={e => setName(e.target.value)} />
              <p className="mt-3 text-[11.5px] leading-[17px] text-muted-foreground">Lock the layers that should stay the same in every copy, such as the logo and the background. Leave details that change, like dates and prices, unlocked.</p>
            </div>
            <div>
              <span className={ui.label}>Locked layers · {layers.filter(o => o.protection.locked || locks.has(o.id)).length} of {layers.length}</span>
              <ul className={`${ui.card} max-h-64 overflow-y-auto slim-scroll p-1`}>
                {layers.map(o => {
                  const on = o.protection.locked || locks.has(o.id)
                  return (
                    <li key={o.id}>
                      <label className={`flex h-9 cursor-pointer items-center gap-2.5 rounded-xl px-2.5 text-[12px] transition-colors hover:bg-white/[0.04] ${o.protection.locked ? 'cursor-not-allowed opacity-60' : ''}`}>
                        <input type="checkbox" className="peer sr-only" checked={on} disabled={o.protection.locked} onChange={e => { const next = new Set(locks); if (e.target.checked) next.add(o.id); else next.delete(o.id); setLocks(next) }} />
                        <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] ring-1 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-primary ${on ? 'bg-primary text-primary-foreground ring-primary' : 'ring-white/20'}`}>{on ? <Check className="h-3 w-3" /> : null}</span>
                        <span className="min-w-0 flex-1 truncate">{o.name}</span>
                        {on ? <Lock className="h-3 w-3 shrink-0 text-muted-foreground" /> : null}
                      </label>
                    </li>
                  )
                })}
              </ul>
            </div>
          </form>
        ) : tab === 'browse' ? (
          showWeekly || templates.length ? (
            <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-4 md:grid-cols-4">
              {showWeekly ? (
                <Tile
                  name="Weekly event"
                  detail="Editable text layers"
                  onClick={() => void run(async () => onOpen(weeklyFlyer(), 'Weekly event'))}
                  preview={<span className="grid aspect-[4/5] h-[100cqh] place-items-center bg-[#1b1030] text-center font-heading text-[17px] font-black leading-5 tracking-wide text-orange-300"><span>MATCH<br />NIGHT</span></span>}
                />
              ) : null}
              {templates.map(([n, , src]) => (
                <Tile
                  key={src}
                  name={n}
                  detail="Picture · separate with Magic Layers"
                  onClick={() => void run(async () => {
                    const image = new Image(); image.src = src; await image.decode()
                    const res = await fetch(src)
                    if (!res.ok) throw Error('Could not load the template image.')
                    onOpen(pictureTemplate(n, image.naturalWidth, image.naturalHeight, 'asset:' + await putAsset(await res.blob())), n)
                  })}
                  preview={<SecureImage className="block max-h-[100cqh] max-w-[100cqw]" src={src} alt="" />}
                />
              ))}
            </div>
          ) : <Empty text="No templates match that name." />
        ) : mine.length ? (
          <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 md:grid-cols-4">
            {mine.map(l => (
              <Tile
                key={l.id}
                name={l.name}
                detail={`${l.doc.canvas.width} × ${l.doc.canvas.height}`}
                preview={l.preview ? <img src={l.preview} alt="" className="block max-h-[100cqh] max-w-[100cqw] bg-white" /> : <span className="grid aspect-[4/5] h-[100cqh] place-items-center bg-white text-black/40"><LayoutTemplate className="h-6 w-6" /></span>}
              >
                <div className="mt-2 flex items-center gap-1.5">
                  <button type="button" className={`${ui.primary} h-8 flex-1 px-3 text-[11px]`} onClick={() => void run(async () => onOpen(l.doc, l.name))}>Use layout</button>
                  <button
                    type="button"
                    aria-label={confirm === l.id ? `Confirm deleting ${l.name}` : `Delete ${l.name}`}
                    title={confirm === l.id ? 'Click again to delete' : 'Delete'}
                    className={confirm === l.id ? `${ui.danger} bg-red-500/10` : 'flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.05] text-muted-foreground transition-colors hover:bg-red-500/10 hover:text-red-300'}
                    onClick={() => {
                      if (confirm !== l.id) { setConfirm(l.id); return }
                      void run(async () => { await removeLayout(l.id); setLayouts(prev => prev.filter(r => r.id !== l.id)); setConfirm('') })
                    }}
                  >
                    {confirm === l.id ? 'Delete?' : <Trash2 className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </Tile>
            ))}
          </div>
        ) : (
          <Empty text={layouts.length ? 'No layouts match that name.' : 'Nothing saved yet. Save this design as a layout to reuse it here.'} action={layouts.length ? undefined : <button type="button" className={ui.secondary} onClick={() => setTab('save')}>Save current layout</button>} />
        )}
      </fieldset>

      {error ? <p role="alert" className="mt-4 rounded-xl bg-red-500/10 px-3 py-2 text-[11.5px] text-red-200">{error}</p> : null}
      {busy && tab !== 'save' ? <p className="mt-4 text-[11px] text-muted-foreground">Opening…</p> : null}
    </EditorDialog>
  )
}

function Empty({ text, action }: { text: string; action?: React.ReactNode }) {
  return (
    <div className="flex min-h-56 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/[0.1] bg-white/[0.015] p-8 text-center">
      <LayoutTemplate className="h-6 w-6 text-primary" />
      <p className="max-w-xs text-[12px] text-muted-foreground">{text}</p>
      {action}
    </div>
  )
}
