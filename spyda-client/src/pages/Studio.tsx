import { spydaConfirm } from '../components/SpydaDialog'
import type { Reference } from '../lib/references'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { ColorSourcesProvider, ColorSwatch, usePhotoPalettesFromUrls } from '../components/ui/ColorPicker'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowDown, ArrowLeft, ArrowUp, BookOpen, Clapperboard, Copy, Download, ImagePlus, Loader2, LogOut, Mic, Monitor, Play, Plus, Redo2, Shapes, Sparkles, Trash2, Type, Undo2, Upload, X,
} from '../components/ui/icons'
import SpydaSelect from '../components/ui/SpydaSelect'
import ZoomViewport from '../components/ui/ZoomViewport'
import { useDownload } from '../components/DownloadProvider'
import { putAsset, resolveAssetRef, assetIdToRef } from '../lib/asset-store'
import { loadFontPreviews, previewFamily } from '../lib/fonts'
import {
  EFFECTS, FONTS, SIZES, TRANSITIONS, deleteDoc, makeDoc, makeElement, makePage, newStudioId, readDoc, readDocs, saveDoc,
  type EffectId, type ElementType, type StudioDoc, type StudioElement, type StudioKind, type StudioPage, type TransitionId,
} from '../lib/studio/model'
import { STUDIO_CSS, animationStyle, elementBoxStyle, elementContentStyle, pageBackgroundStyle } from '../lib/studio/style'
import { EXPORT_FORMATS, exportDoc, type ExportFormat } from '../lib/studio/export'
import { videoStill } from '../lib/studio/render'
import { STUDIO_TEMPLATES } from '../lib/studio/templates'
import SliderValue from '../components/ui/SliderValue'
import AssistPanel, { type AssistCopy, type AssistEntry } from '../components/editor/AssistPanel'
import { applyStudioOperations, picturesUsed, describeStudio } from '../lib/studio/assist'
import { asksForWholeDocument, batchSizeFor, buildBatches, buildReferences, requestOutline, requestPages, type BuildLevel } from '../lib/studio/build'
import StudioBuildCard, { type BuildProgress } from '../components/studio/StudioBuildCard'
import { requestToolAssist } from '../lib/chat'
import { TOOLS_MODEL_MODE, spydaRequestHeaders } from '../lib/spyda-api'

/**
 * Spyda Studio: an ebook maker and a presentation maker in one. Pages hold
 * text, pictures, video, audio and shapes; every element can make an entrance
 * and every page arrives with a transition. Present mode plays it all, and
 * exports cover interactive HTML, EPUB 3, PDF, PowerPoint and PNG.
 */

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const FONT_OPTIONS = FONTS.map(font => ({ value: font, label: font, style: { fontFamily: previewFamily(font) } }))
const WEIGHTS = [300, 400, 500, 600, 700, 800].map(weight => ({ value: weight, label: ({ 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold' } as Record<number, string>)[weight] }))

/** Media references resolved to object URLs, loaded as they appear. */
function useMediaUrls(doc: StudioDoc | null) {
  const [urls, setUrls] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    if (!doc) return
    const refs = new Set<string>()
    for (const page of doc.pages) {
      if (page.background.image) refs.add(page.background.image)
      for (const element of page.elements) { if (element.src) refs.add(element.src); if (element.poster) refs.add(element.poster) }
    }
    const missing = [...refs].filter(ref => !urls.has(ref))
    if (!missing.length) return
    let active = true
    void Promise.all(missing.map(async ref => [ref, await resolveAssetRef(ref)] as const)).then(entries => {
      if (!active) return
      setUrls(current => { const next = new Map(current); for (const [ref, url] of entries) if (url) next.set(ref, url); return next })
    })
    return () => { active = false }
  }, [doc, urls])
  return urls
}

/* ── one page (editor, thumbnail and present mode) ─────────────────── */

type PageViewProps = {
  doc: StudioDoc
  page: StudioPage
  urls: Map<string, string>
  mode: 'edit' | 'thumb' | 'present'
  play?: boolean
  playKey?: number
  selectedId?: string | null
  editingId?: string | null
  // How the text box opens: 'all' selects the text (double-click); 'end' puts
  // the caret after it, adding the character typed to open it, if any.
  editStart?: { caret: 'all' | 'end'; seed?: string }
  onElementPointerDown?: (event: ReactPointerEvent, element: StudioElement) => void
  onElementDoubleClick?: (element: StudioElement) => void
  onTextCommit?: (element: StudioElement, text: string) => void
  children?: ReactNode
}

function PageView({ doc, page, urls, mode, play, playKey, selectedId, editingId, editStart, onElementPointerDown, onElementDoubleClick, onTextCommit, children }: PageViewProps) {
  return (
    <div className={`sp-page ${play ? 'sp-play' : ''}`} style={pageBackgroundStyle(page, page.background.image ? urls.get(page.background.image) : null)}>
      {page.elements.map(element => {
        const content = elementContentStyle(element, doc)
        const src = element.src ? urls.get(element.src) : undefined
        const poster = element.poster ? urls.get(element.poster) : undefined
        const editing = editingId === element.id
        let body: ReactNode = null
        if (element.type === 'text') {
          body = editing ? (
            <div
              contentEditable
              suppressContentEditableWarning
              autoFocus
              ref={node => {
                if (!node || document.activeElement === node) return
                node.focus()
                if (editStart?.seed) node.append(editStart.seed)
                const range = document.createRange()
                range.selectNodeContents(node)
                if (editStart?.caret === 'end') range.collapse(false)
                const selection = window.getSelection()
                selection?.removeAllRanges()
                selection?.addRange(range)
              }}
              onBlur={event => onTextCommit?.(element, event.currentTarget.innerText.replace(/\n$/, ''))}
              onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') (event.currentTarget as HTMLDivElement).blur() }}
              style={{ ...content, outline: 'none', cursor: 'text' }}
            >{element.text}</div>
          ) : <div style={content}>{element.text || (mode === 'edit' ? ' ' : '')}</div>
        } else if (element.type === 'shape') body = <div style={content} />
        else if (element.type === 'image') body = src ? <img src={src} alt={element.name} draggable={false} style={content} /> : <div style={{ ...content, background: '#e9e9e9', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#888', fontSize: '2cqw' }}>Picture</div>
        else if (element.type === 'video') {
          body = src ? (
            <video src={src} poster={poster} style={content} playsInline muted={mode !== 'present' || element.media.muted} loop={element.media.loop} controls={mode === 'present' && element.media.controls} data-autoplay={element.media.autoplay ? 1 : 0} preload="metadata" />
          ) : <div style={{ ...content, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#aaa', fontSize: '2cqw' }}>Video</div>
        } else if (element.type === 'audio') {
          body = (
            <div style={content}>
              <span style={{ flex: 'none', color: '#9DFAB0' }}>♪</span>
              <span style={{ flex: 'none', maxWidth: '35%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{element.name}</span>
              {src ? <audio src={src} controls={mode === 'present' ? element.media.controls : true} loop={element.media.loop} data-autoplay={element.media.autoplay ? 1 : 0} style={{ flex: 1, minWidth: 0, height: '70%', pointerEvents: mode === 'edit' ? 'none' : undefined }} preload="metadata" /> : null}
            </div>
          )
        }
        const anim = element.animation.type !== 'none' ? `sp-fx-${element.animation.type}` : ''
        return (
          <div
            key={`${element.id}-${playKey ?? 0}`}
            className="sp-el"
            data-element={element.id}
            style={{ ...elementBoxStyle(element), cursor: mode === 'edit' && !editing ? 'move' : undefined, pointerEvents: mode === 'thumb' ? 'none' : undefined } as CSSProperties}
            onPointerDown={mode === 'edit' && !editing ? event => onElementPointerDown?.(event, element) : undefined}
            onDoubleClick={mode === 'edit' ? () => onElementDoubleClick?.(element) : undefined}
          >
            <div className={`sp-anim ${anim}`} style={{ ...animationStyle(element), pointerEvents: mode === 'edit' && element.type !== 'text' ? 'none' : undefined }}>{body}</div>
            {mode === 'edit' && selectedId === element.id ? <div className="pointer-events-none absolute -inset-px rounded-[2px] ring-2 ring-[#9dfab0]" /> : null}
          </div>
        )
      })}
      {children}
    </div>
  )
}

/* ── small controls ─────────────────────────────────────────────────── */

function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="border-b border-white/[0.06] px-3 py-3">
      <div className="mb-2 flex items-center justify-between"><h3 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{title}</h3>{action}</div>
      <div className="space-y-2">{children}</div>
    </section>
  )
}

function Slider({ label, value, min, max, step, onChange, format, reset }: { label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void; format?: (value: number) => string; reset?: number }) {
  return (
    <label className="flex items-center gap-2 text-[10px] text-muted-foreground">
      <span className="w-[70px] shrink-0">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={event => onChange(Number(event.target.value))} onDoubleClick={() => reset != null && onChange(reset)} aria-label={label} className="min-w-0 flex-1 accent-[#9dfab0]" />
      <SliderValue value={value} min={min} max={max} step={step} onChange={onChange} format={format} label={label} className="w-12" />
    </label>
  )
}

function ColorField({ label, value, onChange, allowNone }: { label: string; value: string; onChange: (value: string) => void; allowNone?: boolean }) {
  return (
    <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
      <span className="w-[70px] shrink-0">{label}</span>
      <ColorSwatch label={label} value={value || null} allowNone={allowNone} size={28} className="!w-9" onChange={hex => onChange(hex ?? '')} />
      <span className="font-mono text-foreground/80">{value || 'None'}</span>
      {allowNone && value ? <button type="button" onClick={() => onChange('')} className="ml-auto text-[10px] text-muted-foreground hover:text-foreground">Clear</button> : null}
    </div>
  )
}

function Toggle({ label, active, onClick, children }: { label: string; active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={active} onClick={onClick} className={`flex h-8 min-w-0 flex-1 items-center justify-center rounded-md border text-[11px] transition-colors ${active ? 'border-primary/50 bg-primary/15 text-primary' : 'border-white/[0.08] bg-white/[0.04] text-muted-foreground hover:border-white/20 hover:text-foreground'}`}>
      {children}
    </button>
  )
}

/* ── present mode ──────────────────────────────────────────────────── */

function Presenter({ doc, urls, start, onClose }: { doc: StudioDoc; urls: Map<string, string>; start: number; onClose: () => void }) {
  const [index, setIndex] = useState(start)
  const [previous, setPrevious] = useState<number | null>(null)
  const [playKey, setPlayKey] = useState(0)
  const busy = useRef(false)
  const root = useRef<HTMLDivElement | null>(null)

  const go = useCallback((next: number) => {
    if (busy.current || next < 0 || next >= doc.pages.length || next === index) return
    const transition = doc.pages[next].transition
    if (transition.type !== 'none') {
      busy.current = true
      setPrevious(index)
      window.setTimeout(() => { setPrevious(null); busy.current = false }, transition.duration * 1000 + 60)
    }
    setIndex(next)
    setPlayKey(key => key + 1)
  }, [doc.pages, index])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (['ArrowRight', 'PageDown', ' '].includes(event.key)) { event.preventDefault(); go(index + 1) }
      if (['ArrowLeft', 'PageUp'].includes(event.key)) { event.preventDefault(); go(index - 1) }
      if (event.key === 'Home') go(0)
      if (event.key === 'End') go(doc.pages.length - 1)
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [doc.pages.length, go, index, onClose])

  // Media: the arriving page plays what is set to autoplay; everything else pauses.
  useEffect(() => {
    const node = root.current
    if (!node) return
    const timer = window.setTimeout(() => {
      node.querySelectorAll<HTMLMediaElement>('[data-layer="current"] video, [data-layer="current"] audio').forEach(media => {
        if (media.dataset.autoplay === '1') { media.currentTime = 0; void media.play().catch(() => undefined) }
      })
      node.querySelectorAll<HTMLMediaElement>('[data-layer="previous"] video, [data-layer="previous"] audio').forEach(media => media.pause())
    }, 50)
    return () => window.clearTimeout(timer)
  }, [index])

  useEffect(() => { void root.current?.requestFullscreen?.().catch(() => undefined); return () => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined) } }, [])

  const transition = doc.pages[index].transition
  const layerStyle = { ['--td' as string]: `${transition.duration}s` } as CSSProperties
  return (
    <div ref={root} className="fixed inset-0 z-[950] flex flex-col bg-black text-white">
      <div className="flex min-h-0 flex-1 items-center justify-center p-4" onClick={() => go(index + 1)}>
        <div className="sp-stage w-full" style={{ maxWidth: `calc((100vh - 96px) * ${doc.size.width} / ${doc.size.height})`, aspectRatio: `${doc.size.width} / ${doc.size.height}` }}>
          {previous != null ? (
            <div data-layer="previous" className={`sp-layer sp-tr-${transition.type}-out`} style={layerStyle}><PageView doc={doc} page={doc.pages[previous]} urls={urls} mode="present" /></div>
          ) : null}
          <div key={index} data-layer="current" className={`sp-layer ${previous != null ? `sp-tr-${transition.type}-in` : ''}`} style={layerStyle} onClick={event => { if ((event.target as HTMLElement).closest('video,audio')) event.stopPropagation() }}>
            <PageView doc={doc} page={doc.pages[index]} urls={urls} mode="present" play playKey={playKey} />
          </div>
        </div>
      </div>
      <div className="flex h-16 shrink-0 items-center justify-center gap-3">
        <button type="button" onClick={() => go(index - 1)} disabled={index === 0} aria-label="Previous page" className="h-11 w-11 rounded-full border border-white/20 bg-white/[0.08] text-lg hover:bg-primary/20 disabled:opacity-30">‹</button>
        <span className="min-w-[70px] text-center text-[13px] font-semibold text-white/80">{index + 1} / {doc.pages.length}</span>
        <button type="button" onClick={() => go(index + 1)} disabled={index === doc.pages.length - 1} aria-label="Next page" className="h-11 w-11 rounded-full border border-white/20 bg-white/[0.08] text-lg hover:bg-primary/20 disabled:opacity-30">›</button>
        <button type="button" onClick={onClose} className="ml-4 inline-flex h-11 items-center gap-1.5 rounded-full border border-white/20 bg-white/[0.08] px-4 text-[12px] font-semibold hover:bg-white/[0.15]"><X className="h-4 w-4" /> Exit</button>
      </div>
      {doc.pages[index].notes ? <p className="pointer-events-none absolute bottom-20 left-1/2 max-w-2xl -translate-x-1/2 rounded-lg bg-black/70 px-4 py-2 text-center text-[12px] text-white/70">{doc.pages[index].notes}</p> : null}
      <div className="absolute bottom-0 left-0 h-[3px] bg-primary transition-[width] duration-500" style={{ width: `${((index + 1) / doc.pages.length) * 100}%` }} />
    </div>
  )
}

/* ── home: your ebooks and presentations ───────────────────────────── */

function TemplateGallery({ onUse }: { onUse: (id: string) => void }) {
  const [filter, setFilter] = useState<'all' | StudioKind>('all')
  // Built once for the previews; using a template builds a fresh copy.
  const previews = useMemo(() => STUDIO_TEMPLATES.map(template => ({ template, doc: template.build() })), [])
  const empty = useMemo(() => new Map<string, string>(), [])
  return (
    <section className="mt-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg font-semibold">Start from a template</h2>
          <p className="text-[12px] text-muted-foreground">Every page is ready: swap in your words, pictures and video.</p>
        </div>
        <div className="flex gap-1.5">
          {(['all', 'ebook', 'presentation'] as const).map(value => (
            <button key={value} type="button" onClick={() => setFilter(value)} aria-pressed={filter === value} className={`h-8 rounded-lg border px-3 text-[12px] font-semibold transition-colors ${filter === value ? 'border-primary/50 bg-primary/15 text-primary' : 'border-white/[0.08] bg-white/[0.04] text-muted-foreground hover:text-foreground'}`}>{value === 'all' ? 'All' : value === 'ebook' ? 'Ebooks' : 'Presentations'}</button>
          ))}
        </div>
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {previews.filter(({ template }) => filter === 'all' || template.kind === filter).map(({ template, doc }) => (
          <button key={template.id} type="button" onClick={() => onUse(template.id)} className="group overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111214] text-left transition-all hover:-translate-y-0.5 hover:border-primary/40">
            <span className="flex h-44 items-center justify-center gap-2 overflow-hidden bg-[#0c0d0f] p-3">
              {doc.pages.slice(0, doc.size.width / doc.size.height < 0.8 ? 3 : 2).map((pageItem, index) => {
                const ratio = doc.size.width / doc.size.height
                // Every preview keeps its true shape: tall pages by height, square and wide ones by width.
                const style = ratio < 0.8 ? { height: '100%' } : ratio <= 1.1 ? { height: '62%' } : { width: '46%' }
                return (
                <span key={pageItem.id} className={`block flex-none overflow-hidden rounded-md shadow-[0_8px_24px_rgba(0,0,0,0.45)] ring-1 ring-white/10 ${index ? 'hidden sm:block' : ''}`} style={{ aspectRatio: `${doc.size.width} / ${doc.size.height}`, ...style }}>
                  <PageView doc={doc} page={pageItem} urls={empty} mode="thumb" />
                </span>
                )
              })}
            </span>
            <span className="block p-3.5">
              <span className="flex items-center gap-2">
                <span className="text-[13px] font-semibold">{template.name}</span>
                <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[9px] font-semibold uppercase text-muted-foreground">{template.kind === 'ebook' ? 'Ebook' : 'Slides'} · {doc.pages.length}</span>
              </span>
              <span className="mt-1 block text-[11px] leading-4 text-muted-foreground">{template.description}</span>
              <span className="mt-2.5 inline-flex h-7 items-center rounded-md bg-primary/15 px-2.5 text-[11px] font-semibold text-primary opacity-0 transition-opacity group-hover:opacity-100">Use this template</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}

function StudioHome() {
  const navigate = useNavigate()
  const [docs, setDocs] = useState(readDocs)
  const applyTemplate = (id: string) => {
    const template = STUDIO_TEMPLATES.find(item => item.id === id)
    if (!template) return
    const doc = template.build()
    saveDoc(doc)
    navigate(`/studio/${doc.id}`)
  }
  const create = (kind: StudioKind, sizeId?: string) => {
    const doc = makeDoc(kind, SIZES[kind].find(size => size.id === sizeId) ?? SIZES[kind][0])
    saveDoc(doc)
    navigate(`/studio/${doc.id}`)
  }
  return (
    <main className="min-h-[100dvh] bg-[#0b0c0e] text-foreground">
      <header className="flex h-14 items-center gap-3 border-b border-white/[0.06] px-4">
        <button type="button" onClick={() => navigate('/workspace')} aria-label="Back to Spyda" className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-white/[0.08]"><ArrowLeft className="h-4 w-4" /></button>
        <h1 className="font-heading text-[15px] font-semibold">Ebooks &amp; presentations</h1>
      </header>
      <div className="mx-auto max-w-6xl px-5 py-8">
        <div className="grid gap-4 md:grid-cols-2">
          {([['ebook', BookOpen, 'Make an ebook', 'Pages with text, pictures, video and audio. Export as EPUB 3, an interactive web book, PDF or images.', 'from-[#f7f3ea] to-[#e8dcc4]', '#1b1b1b'], ['presentation', Monitor, 'Make a presentation', 'Slides with entrance effects and transitions, video and sound. Present here, or export to PowerPoint, PDF or HTML.', 'from-[#0b1210] to-[#173a2c]', '#ffffff']] as const).map(([kind, Icon, title, copy, gradient, ink]) => (
            <div key={kind} className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111214]">
              <div className={`flex h-36 items-center justify-center bg-gradient-to-br ${gradient}`}><Icon className="h-12 w-12" style={{ color: ink }} /></div>
              <div className="p-5">
                <h2 className="font-heading text-lg font-semibold">{title}</h2>
                <p className="mt-1 text-[13px] leading-6 text-muted-foreground">{copy}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {SIZES[kind].map((size, index) => (
                    <button key={size.id} type="button" onClick={() => create(kind, size.id)} className={`h-9 rounded-lg px-3 text-[12px] font-semibold transition-colors ${index === 0 ? 'bg-primary text-primary-foreground' : 'border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08]'}`}>{size.name}</button>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
        <TemplateGallery onUse={applyTemplate} />
        <h2 className="mt-10 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Your work</h2>
        {docs.length ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {docs.map(doc => (
              <div key={doc.id} className="group rounded-xl border border-white/[0.08] bg-[#111214] p-3 transition-colors hover:border-primary/40">
                <button type="button" onClick={() => navigate(`/studio/${doc.id}`)} className="block w-full text-left">
                  <span className="flex aspect-video items-center justify-center rounded-lg bg-white/[0.04]">{doc.kind === 'ebook' ? <BookOpen className="h-7 w-7 text-primary" /> : <Monitor className="h-7 w-7 text-primary" />}</span>
                  <span className="mt-2 block truncate text-[13px] font-semibold">{doc.title}</span>
                  <span className="text-[11px] text-muted-foreground">{doc.kind === 'ebook' ? 'Ebook' : 'Presentation'} · {doc.pages.length} page{doc.pages.length === 1 ? '' : 's'} · {new Date(doc.updatedAt).toLocaleDateString()}</span>
                </button>
                <button type="button" onClick={() => { void spydaConfirm({ title: `Delete “${doc.title}”?`, message: 'This can’t be undone.', danger: true }).then(ok => { if (ok) { deleteDoc(doc.id); setDocs(readDocs()) } }) }} className="mt-2 inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-red-300"><Trash2 className="h-3 w-3" /> Delete</button>
              </div>
            ))}
          </div>
        ) : <p className="mt-3 text-[13px] text-muted-foreground">Nothing yet. Pick an ebook or presentation size above to start.</p>}
      </div>
    </main>
  )
}

/* ── the editor ────────────────────────────────────────────────────── */

type Selection = { page: number; element: string | null }

const ASSIST_COPY: Record<StudioKind, AssistCopy> = {
  presentation: {
    title: 'Build slides with Spyda AI',
    blankIntro: 'Tell Spyda what the deck is about and it writes and designs every slide, ready to edit.',
    editIntro: 'Ask for new slides, better wording or a fresh look. Every request is one step you can undo.',
    blankIdeas: [
      'Make a 10-slide pitch deck for my business: ',
      'Build a training presentation about ',
      'Build slides from @',
      'Turn these notes into slides: ',
    ],
    editIdeas: [
      'Make this slide look more premium',
      'Rewrite this slide so it is sharper and shorter',
      'Add a slide after this one that explains the next step',
      'Give the whole deck one consistent, modern style',
      'Write speaker notes for every slide',
    ],
    blankPlaceholder: 'What is your presentation about?',
    editPlaceholder: 'Ask Spyda to write, add or restyle slides…',
    busy: 'Spyda is building your slides…',
  },
  ebook: {
    title: 'Write with Spyda AI',
    blankIntro: 'Tell Spyda what the book is about and it writes and lays out the pages, ready to edit.',
    editIntro: 'Ask for a new chapter, better writing or a fresh look. Every request is one step you can undo.',
    blankIdeas: [
      'Write a short ebook about ',
      'Plan the chapters for a book on ',
      'Build an ebook from @',
      'Turn this text into ebook pages: ',
    ],
    editIdeas: [
      'Make this page look more premium',
      'Improve the writing on this page',
      'Write the next chapter',
      'Design a striking cover page',
      'Give the whole book one consistent style',
    ],
    blankPlaceholder: 'What is your ebook about?',
    editPlaceholder: 'Ask Spyda to write, add or restyle pages…',
    busy: 'Spyda is writing…',
  },
}

/** A document still as it came from makeDoc: Spyda should plan the whole thing rather than edit. */
function isStarterDoc(doc: StudioDoc) {
  const starter = new Set(['Your book title', 'Your presentation', 'by Your Name', 'A short line about what is inside', 'Chapter 1', 'Your first point', 'Click to write'])
  const texts = doc.pages.flatMap(page => page.elements.filter(element => element.type === 'text').map(element => element.text.trim()))
  const media = doc.pages.some(page => page.elements.some(element => element.type !== 'text' && element.type !== 'shape'))
  return !media && doc.pages.length <= 2 && texts.every(text => !text || starter.has(text) || text.startsWith('Start writing your story') || text.startsWith('Add text, pictures'))
}

function StudioEditor({ initial }: { initial: StudioDoc }) {
  const navigate = useNavigate()
  // Slides opened from Spyda Drive go back there.
  const fromDrive = useSearchParams()[0].get('from') === 'drive'
  const download = useDownload()
  const [doc, setDoc] = useState(initial)
  const [selection, setSelection] = useState<Selection>({ page: 0, element: null })
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editStart, setEditStart] = useState<{ caret: 'all' | 'end'; seed?: string }>({ caret: 'all' })
  const beginEditing = (id: string, caret: 'all' | 'end', seed?: string) => { setEditStart({ caret, seed }); setEditingId(id) }
  const [presenting, setPresenting] = useState<number | null>(null)
  const [playKey, setPlayKey] = useState(0)
  const [importing, setImporting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [guides, setGuides] = useState<{ v: boolean; h: boolean }>({ v: false, h: false })
  const [inspectorTab, setInspectorTab] = useState<'design' | 'ai'>(() => (isStarterDoc(initial) ? 'ai' : 'design'))
  const [assistEntries, setAssistEntries] = useState<AssistEntry[]>([])
  const [assistDraft, setAssistDraft] = useState('')
  const [assistBusy, setAssistBusy] = useState(false)
  // A whole ebook or deck: Spyda asks how many pages and how smart before it builds.
  const [build, setBuild] = useState<{ topic: string; attached: Reference[]; progress: BuildProgress } | null>(null)
  const stopBuild = useRef(false)
  const assistPanelRef = useRef<HTMLDivElement | null>(null)
  const [revealAssist, setRevealAssist] = useState(0)
  // On phones the inspector sits under the page: bring Spyda AI into view when it is opened.
  useEffect(() => {
    if (revealAssist) assistPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [revealAssist])
  const [, setTick] = useState(0)
  const docRef = useRef(doc)
  docRef.current = doc
  const history = useRef({ past: [] as StudioDoc[], future: [] as StudioDoc[], key: '', at: 0 })
  const stageRef = useRef<HTMLDivElement | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const pendingInsert = useRef<{ type: ElementType | 'background'; replace?: string } | null>(null)
  const urls = useMediaUrls(doc)

  useEffect(() => { loadFontPreviews() }, [])

  // Autosave.
  useEffect(() => {
    const timer = window.setTimeout(() => saveDoc(doc), 500)
    return () => window.clearTimeout(timer)
  }, [doc])

  const change = useCallback((update: (current: StudioDoc) => StudioDoc, key = '') => {
    const current = docRef.current
    const next = update(current)
    if (next === current) return
    const memory = history.current
    const now = performance.now()
    if (!(key && key === memory.key && now - memory.at < 900)) {
      memory.past.push(current)
      if (memory.past.length > 150) memory.past.shift()
    }
    memory.key = key
    memory.at = now
    memory.future = []
    docRef.current = next
    setDoc(next)
    setTick(n => n + 1)
  }, [])

  const undo = useCallback(() => {
    const previous = history.current.past.pop()
    if (!previous) return
    history.current.future.push(docRef.current)
    history.current.key = ''
    docRef.current = previous
    setDoc(previous)
    setSelection(current => ({ page: Math.min(current.page, previous.pages.length - 1), element: null }))
  }, [])
  const redo = useCallback(() => {
    const following = history.current.future.pop()
    if (!following) return
    history.current.past.push(docRef.current)
    history.current.key = ''
    docRef.current = following
    setDoc(following)
  }, [])

  /** The person's pictures that Spyda placed are stored like any upload. */
  const storePictures = async (operations: unknown[], pictures: string[]) => {
    const stored: string[] = []
    for (const number of picturesUsed(operations)) {
      const source = pictures[number - 1]
      if (source) stored[number - 1] = assetIdToRef(await putAsset(await (await fetch(source)).blob()))
    }
    return stored
  }

  /** Spyda AI: the document out as JSON, checked operations back in, one undo step. */
  const runEdit = useCallback(async (instruction: string, attached: Reference[] = [], echo = true) => {
    if (assistBusy) return
    const entry = (role: AssistEntry['role'], text: string, error = false): AssistEntry => ({ id: `${Date.now()}-${Math.random()}`, role, text, error })
    if (echo) setAssistEntries(current => [...current, entry('user', instruction)])
    setAssistDraft('')
    setAssistBusy(true)
    const asked = docRef.current
    const at = Math.min(selection.page, asked.pages.length - 1)
    try {
      const result = await requestToolAssist(
        'studio',
        { instruction, document: describeStudio(asked, at), attached },
        await spydaRequestHeaders({ openai: '', groq: '' }, TOOLS_MODEL_MODE),
      )
      // Apply to the document as it is now: edits made while Spyda worked are kept.
      // The person's pictures that Spyda placed are stored like any upload.
      const applied = applyStudioOperations(docRef.current, result.operations, await storePictures(result.operations, result.pictures))
      if (applied.applied) {
        change(() => applied.doc)
        const firstNew = applied.addedPageIds[0]
        const target = firstNew ? applied.doc.pages.findIndex(item => item.id === firstNew) : -1
        setSelection(current => ({ page: target >= 0 ? target : Math.min(current.page, applied.doc.pages.length - 1), element: null }))
        setPlayKey(key => key + 1)
      }
      const note = !applied.applied
        ? ' No changes could be applied.'
        : applied.skipped ? ` (${applied.skipped} change${applied.skipped > 1 ? 's' : ''} skipped.)` : ''
      setAssistEntries(current => [...current, entry('assistant', `${result.reply}${note}`)])
    } catch (error) {
      setAssistEntries(current => [...current, entry('assistant', error instanceof Error ? error.message : 'Spyda AI could not change the document.', true)])
    } finally {
      setAssistBusy(false)
    }
  }, [assistBusy, change, selection.page])

  /** Plans the outline (free), then writes and charges the pages a few at a time; each batch is one undo step. */
  const runBuild = useCallback(async (pages: number, level: BuildLevel, replace: boolean, answered?: { topic: string; attached: Reference[] }) => {
    if (!build || assistBusy) return
    const { topic, attached } = answered ?? build
    if (answered) setBuild(current => (current ? { ...current, ...answered } : current))
    const say = (text: string, error = false) => setAssistEntries(current => [...current, { id: `${Date.now()}-${Math.random()}`, role: 'assistant', text, error }])
    const progress = (next: BuildProgress) => setBuild(current => (current ? { ...current, progress: next } : current))
    stopBuild.current = false
    setAssistBusy(true)
    progress({ stage: 'outline' })
    let done = 0
    let written = 0
    let spent = 0
    let total = pages
    try {
      const headers = await spydaRequestHeaders({ openai: '', groq: '' }, TOOLS_MODEL_MODE)
      const references = await buildReferences(topic, attached)
      const asked = docRef.current
      const base = { topic, level, kind: asked.kind, pageSize: { width: asked.size.width, height: asked.size.height }, references }
      const { outline, question } = await requestOutline({ ...base, pages }, headers)
      if (!outline) {
        // Nothing to go on (a named project with no details or readable website): ask, charge nothing.
        progress({ stage: 'question', pages, level, replace })
        say(question || 'Tell me more about what this is for, and I will plan it.')
        return
      }
      total = outline.pages.length
      // A blank starter, or the template being replaced, gives way to the new pages once the first batch lands.
      const starter = isStarterDoc(asked) || replace ? new Set(asked.pages.map(item => item.id)) : null
      // The template's design guides the first pages only when no reference picture sets the look.
      const styleSample = replace && !isStarterDoc(asked) && !references.some(item => item.image) ? describeStudio(asked, 0).pages.slice(0, 2) : []
      for (const [from, to] of buildBatches(total, batchSizeFor(level))) {
        if (stopBuild.current) break
        progress({ stage: 'writing', done, to, total, spent })
        const recent = describeStudio(docRef.current, 0).pages.filter(item => !starter?.has(item.id)).slice(-2)
        const result = await requestPages({ ...base, outline, from, to, recent, styleSample: written ? [] : styleSample }, headers)
        spent += result.billing?.creditsCharged ?? 0
        const applied = applyStudioOperations(docRef.current, result.operations, await storePictures(result.operations, result.pictures))
        if (applied.applied) {
          const kept = starter ? applied.doc.pages.filter(item => !starter.has(item.id)) : applied.doc.pages
          const next = kept.length ? { ...applied.doc, pages: kept } : applied.doc
          change(() => next)
          if (!written) {
            const first = next.pages.findIndex(item => item.id === applied.addedPageIds[0])
            setSelection({ page: Math.max(0, first), element: null })
          }
          written += applied.addedPageIds.length
          setPlayKey(key => key + 1)
        }
        done = to
      }
      const stopped = stopBuild.current && done < total ? 'You stopped the build.' : undefined
      progress({ stage: 'finished', done, total, spent, stopped })
      say(stopped
        ? `Stopped after ${written} ${asked.kind === 'ebook' ? 'pages' : 'slides'} of "${outline.title}". Ask me to continue any time.`
        : `Built "${outline.title}": ${written} ${asked.kind === 'ebook' ? 'pages' : 'slides'}, ${spent.toLocaleString()} credits. Each batch is one step you can undo; ask me to change anything.`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Spyda AI could not build the document.'
      // Nothing written: the message alone says it. Otherwise the card keeps the tally of what was paid.
      if (written) progress({ stage: 'finished', done, total, spent, stopped: message })
      else setBuild(null)
      say(written ? `${message} The ${written} pages already written are kept.` : message, true)
    } finally {
      setAssistBusy(false)
    }
  }, [assistBusy, build, change])

  /** A new request: a whole ebook or deck gets the setup card first; anything else is an edit. */
  const runAssist = useCallback((instruction: string, attached: Reference[] = []) => {
    if (assistBusy) return
    const stage = build?.progress.stage
    if (stage === 'outline' || stage === 'writing') return
    const echo = () => setAssistEntries(current => [...current, { id: `${Date.now()}-${Math.random()}`, role: 'user', text: instruction }])
    // Spyda asked about the subject: this message is the answer, and the build goes on with it.
    if (build && build.progress.stage === 'question') {
      const { pages, level, replace } = build.progress
      echo()
      setAssistDraft('')
      void runBuild(pages, level, replace, { topic: `${build.topic}\n\nMore about it, from the person: ${instruction}`, attached: [...build.attached, ...attached] })
      return
    }
    if (isStarterDoc(docRef.current) || asksForWholeDocument(instruction)) {
      echo()
      setAssistDraft('')
      setBuild({ topic: instruction, attached, progress: { stage: 'setup' } })
      return
    }
    setBuild(null)
    void runEdit(instruction, attached)
  }, [assistBusy, build, runBuild, runEdit])


  const pageIndex = clamp(selection.page, 0, doc.pages.length - 1)
  const page = doc.pages[pageIndex]
  const selected = page.elements.find(element => element.id === selection.element) ?? null

  const updatePage = (patch: Partial<StudioPage> | ((page: StudioPage) => Partial<StudioPage>), key?: string, index = pageIndex) => change(current => ({
    ...current,
    pages: current.pages.map((item, i) => (i === index ? { ...item, ...(typeof patch === 'function' ? patch(item) : patch) } : item)),
  }), key ?? `page:${index}:${typeof patch === 'function' ? 'fn' : Object.keys(patch).join(',')}`)

  const updateElement = (id: string, patch: Partial<StudioElement> | ((element: StudioElement) => Partial<StudioElement>), key?: string) => updatePage(current => ({
    elements: current.elements.map(element => (element.id === id ? { ...element, ...(typeof patch === 'function' ? patch(element) : patch) } : element)),
  }), key ?? `el:${id}:${typeof patch === 'function' ? 'fn' : Object.keys(patch).join(',')}`)

  const updateStyle = (id: string, patch: Partial<StudioElement['style']>) => updateElement(id, element => ({ style: { ...element.style, ...patch } }), `style:${id}:${Object.keys(patch).join(',')}`)

  const addElement = (element: StudioElement) => {
    // New items cascade instead of landing exactly on top of one another.
    let placed = element
    for (let step = 0; step < 12 && page.elements.some(other => Math.abs(other.x - placed.x) < 0.6 && Math.abs(other.y - placed.y) < 0.6); step++) {
      placed = { ...placed, x: clamp(placed.x + 3, 0, 100 - Math.min(placed.w, 95)), y: clamp(placed.y + 3, 0, 100 - Math.min(placed.h, 95)) }
    }
    element = placed
    updatePage(current => ({ elements: [...current.elements, element] }), `add:${element.id}`)
    setSelection({ page: pageIndex, element: element.id })
  }

  const removeSelected = () => {
    if (!selected) return
    updatePage(current => ({ elements: current.elements.filter(element => element.id !== selected.id) }))
    setSelection({ page: pageIndex, element: null })
  }

  const duplicateSelected = () => {
    if (!selected) return
    const copy = { ...structuredClone(selected), id: newStudioId('el'), x: clamp(selected.x + 3, 0, 95), y: clamp(selected.y + 3, 0, 95) }
    addElement(copy)
  }

  const reorder = (direction: 1 | -1) => {
    if (!selected) return
    updatePage(current => {
      const list = [...current.elements]
      const from = list.findIndex(element => element.id === selected.id)
      const to = clamp(from + direction, 0, list.length - 1)
      const [moved] = list.splice(from, 1)
      list.splice(to, 0, moved)
      return { elements: list }
    })
  }

  /* pages */
  /** A blank page right after `after` (default: the open page), with its background and transition. */
  const addPage = (after: number = pageIndex) => {
    const source = doc.pages[after] ?? page
    const blank = makePage(doc.kind, { background: { ...source.background }, transition: { ...source.transition } })
    change(current => { const pages = [...current.pages]; pages.splice(after + 1, 0, blank); return { ...current, pages } })
    setSelection({ page: after + 1, element: null })
  }
  const duplicatePage = (index: number) => {
    const copy = structuredClone(doc.pages[index])
    copy.id = newStudioId('page')
    copy.elements = copy.elements.map(element => ({ ...element, id: newStudioId('el') }))
    change(current => { const pages = [...current.pages]; pages.splice(index + 1, 0, copy); return { ...current, pages } })
    setSelection({ page: index + 1, element: null })
  }
  const deletePage = (index: number) => {
    if (doc.pages.length <= 1) return
    change(current => ({ ...current, pages: current.pages.filter((_, i) => i !== index) }))
    setSelection({ page: Math.max(0, index - 1), element: null })
  }
  const movePage = (index: number, direction: 1 | -1) => {
    const to = index + direction
    if (to < 0 || to >= doc.pages.length) return
    change(current => { const pages = [...current.pages]; const [moved] = pages.splice(index, 1); pages.splice(to, 0, moved); return { ...current, pages } })
    setSelection({ page: to, element: null })
  }

  /* media */
  const pickFile = (type: ElementType | 'background', replace?: string) => {
    pendingInsert.current = { type, replace }
    const accept = type === 'video' ? 'video/*' : type === 'audio' ? 'audio/*' : 'image/*'
    if (fileRef.current) { fileRef.current.accept = accept; fileRef.current.click() }
  }

  const onFile = async (file: File) => {
    const target = pendingInsert.current
    pendingInsert.current = null
    if (!target) return
    setImporting(true)
    try {
      const ref = assetIdToRef(await putAsset(file))
      if (target.type === 'background') { updatePage(current => ({ background: { ...current.background, image: ref } })); return }
      const url = URL.createObjectURL(file)
      let aspect = 16 / 9
      let poster: string | null = null
      if (target.type === 'image') {
        aspect = await new Promise<number>(resolve => { const image = new Image(); image.onload = () => resolve(image.naturalWidth / image.naturalHeight); image.onerror = () => resolve(4 / 3); image.src = url })
      } else if (target.type === 'video') {
        const still = await videoStill(url)
        if (still) {
          poster = assetIdToRef(await putAsset(await (await fetch(still)).blob()))
          aspect = await new Promise<number>(resolve => { const image = new Image(); image.onload = () => resolve(image.naturalWidth / image.naturalHeight); image.onerror = () => resolve(16 / 9); image.src = still })
        }
      }
      const name = file.name.replace(/\.[a-z0-9]+$/i, '')
      if (target.replace) {
        updateElement(target.replace, { src: ref, poster: target.type === 'video' ? poster : null, name })
        return
      }
      const pageAspect = doc.size.width / doc.size.height
      const w = target.type === 'audio' ? 56 : 60
      const h = target.type === 'audio' ? clamp((90 / doc.size.height) * 100, 5, 12) : clamp((w / aspect) * pageAspect, 5, 90)
      addElement(makeElement(target.type as ElementType, { src: ref, poster, name, w, h, x: (100 - w) / 2, y: clamp((100 - h) / 2, 0, 100 - h) }))
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'That file could not be added.')
    } finally {
      setImporting(false)
    }
  }

  /* dragging and resizing on the stage */
  const startMove = (event: ReactPointerEvent, element: StudioElement) => {
    event.stopPropagation()
    // A click (no drag) on a text box that is already selected starts typing in it.
    const wasSelected = selection.page === pageIndex && selection.element === element.id
    let moved = false
    setSelection({ page: pageIndex, element: element.id })
    const stage = stageRef.current?.getBoundingClientRect()
    if (!stage) return
    const x0 = event.clientX, y0 = event.clientY, start = { x: element.x, y: element.y }
    history.current.key = ''
    const move = (moveEvent: PointerEvent) => {
      if (!moved && Math.hypot(moveEvent.clientX - x0, moveEvent.clientY - y0) < 3) return
      moved = true
      let x = start.x + ((moveEvent.clientX - x0) / stage.width) * 100
      let y = start.y + ((moveEvent.clientY - y0) / stage.height) * 100
      // Snap the element's centre to the page's centre lines.
      const snapX = Math.abs(x + element.w / 2 - 50) < 1.2, snapY = Math.abs(y + element.h / 2 - 50) < 1.2
      if (snapX) x = 50 - element.w / 2
      if (snapY) y = 50 - element.h / 2
      setGuides({ v: snapX, h: snapY })
      updateElement(element.id, { x: clamp(x, -element.w + 2, 98), y: clamp(y, -element.h + 2, 98) }, `move:${element.id}`)
    }
    const up = (upEvent: PointerEvent) => {
      setGuides({ v: false, h: false }); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); history.current.key = ''
      if (!moved && wasSelected && element.type === 'text' && upEvent.detail < 2) beginEditing(element.id, 'end')
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const startResize = (event: ReactPointerEvent, corner: 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w') => {
    event.stopPropagation()
    event.preventDefault()
    if (!selected) return
    const stage = stageRef.current?.getBoundingClientRect()
    if (!stage) return
    const x0 = event.clientX, y0 = event.clientY
    const start = { x: selected.x, y: selected.y, w: selected.w, h: selected.h }
    const keepRatio = selected.type === 'image' || selected.type === 'video'
    history.current.key = ''
    const move = (moveEvent: PointerEvent) => {
      const dx = ((moveEvent.clientX - x0) / stage.width) * 100, dy = ((moveEvent.clientY - y0) / stage.height) * 100
      let { x, y, w, h } = start
      if (corner.includes('e')) w = start.w + dx
      if (corner.includes('w')) { w = start.w - dx; x = start.x + dx }
      if (corner.includes('s')) h = start.h + dy
      if (corner.includes('n')) { h = start.h - dy; y = start.y + dy }
      if (keepRatio && corner.length === 2) {
        const ratio = start.h / start.w
        h = w * ratio
        if (corner.includes('n')) y = start.y + start.h - h
      }
      updateElement(selected.id, { x, y, w: Math.max(2, w), h: Math.max(2, h) }, `resize:${selected.id}`)
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); history.current.key = '' }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  /* keyboard */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (presenting != null || editingId) return
      const target = event.target as HTMLElement | null
      if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable || target.getAttribute('role') === 'combobox')) return
      const mod = event.metaKey || event.ctrlKey
      if (mod && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return }
      if (mod && event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); return }
      if (mod && event.key.toLowerCase() === 'd') { event.preventDefault(); duplicateSelected(); return }
      if (event.key === 'Delete' || event.key === 'Backspace') { if (selected) { event.preventDefault(); removeSelected() } }
      if (event.key === 'Escape') setSelection(current => ({ ...current, element: null }))
      if (selected && event.key.startsWith('Arrow')) {
        event.preventDefault()
        const step = event.shiftKey ? 2 : 0.25
        const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
        const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
        updateElement(selected.id, { x: selected.x + dx, y: selected.y + dy }, `nudge:${selected.id}`)
      }
      if (event.key === 'F5') { event.preventDefault(); setPresenting(pageIndex) }
      // With a text box selected, typing writes into it straight away (Enter opens it too).
      if (selected?.type === 'text' && !mod && !event.altKey && !event.isComposing && (event.key.length === 1 || event.key === 'Enter')) {
        event.preventDefault()
        beginEditing(selected.id, 'end', event.key.length === 1 ? event.key : undefined)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const exportAs = (format: ExportFormat) => {
    const info = EXPORT_FORMATS.find(item => item.id === format)!
    const slug = doc.title.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'spyda'
    void download({
      name: `${slug}.${info.ext}`,
      kind: 'file',
      compressible: false,
      title: `Download as ${info.name}`,
      produce: report => exportDoc(docRef.current, format, progress => report(progress, 'Building your file…')),
    })
  }

  const insertButtons: Array<{ label: string; icon: typeof Type; onClick: () => void }> = [
    { label: 'Heading', icon: Type, onClick: () => addElement(makeElement('text', { name: 'Heading', text: 'Heading', y: 10, h: 12, style: { ...makeElement('text').style, size: 96, weight: 800, color: page.background.gradient || /^#[0-3]/.test(page.background.color) ? '#FFFFFF' : '#111111' }, animation: { type: 'rise', duration: 0.7, delay: 0 } })) },
    { label: 'Text', icon: Type, onClick: () => addElement(makeElement('text', { name: 'Paragraph', text: 'Write your text here.', y: 30, h: 20, style: { ...makeElement('text').style, size: 44, weight: 400, lineHeight: 1.5, color: page.background.gradient || /^#[0-3]/.test(page.background.color) ? '#E8EFEC' : '#333333' } })) },
    { label: 'Picture', icon: ImagePlus, onClick: () => pickFile('image') },
    { label: 'Video', icon: Clapperboard, onClick: () => pickFile('video') },
    { label: 'Audio', icon: Mic, onClick: () => pickFile('audio') },
    { label: 'Shape', icon: Shapes, onClick: () => addElement(makeElement('shape')) },
  ]

  // Colours for the colour card: every colour in the document, and the palettes of its pictures.
  const docColors = useMemo(() => {
    const found: string[] = []
    for (const page of doc.pages) {
      found.push(page.background.color, page.background.gradient?.from ?? '', page.background.gradient?.to ?? '')
      for (const element of page.elements) found.push(element.style.color, element.style.fill, element.style.borderColor)
    }
    return [...new Set(found.filter(color => /^#[0-9a-f]{6}$/i.test(color)).map(color => color.toUpperCase()))]
  }, [doc.pages])
  const pictureItems = useMemo(() => {
    const items: Array<{ id: string; name: string; url: string | undefined }> = []
    doc.pages.forEach((page, index) => {
      if (page.background.image) items.push({ id: `bg-${page.id}`, name: `Page ${index + 1} background`, url: urls.get(page.background.image) })
      for (const element of page.elements) {
        const ref = element.type === 'image' ? element.src : element.type === 'video' ? element.poster : null
        if (ref) items.push({ id: element.id, name: element.name, url: urls.get(ref) })
      }
    })
    return items
  }, [doc.pages, urls])
  const photoPalettes = usePhotoPalettesFromUrls(pictureItems)
  const colorSources = useMemo(() => ({ design: docColors, photos: photoPalettes }), [docColors, photoPalettes])

  const canUndo = history.current.past.length > 0
  const canRedo = history.current.future.length > 0

  return (
    <ColorSourcesProvider value={colorSources}>
    <main className="spyda-editor flex h-[100dvh] flex-col overflow-hidden bg-[#0b0c0e] text-foreground">
      <input ref={fileRef} type="file" className="hidden" onChange={event => { const file = event.target.files?.[0]; if (file) void onFile(file); event.target.value = '' }} />

      {/* Top bar */}
      <header className="flex h-12 shrink-0 items-center gap-1 border-b border-white/[0.06] bg-[#111214] px-2 sm:gap-2">
        <button type="button" onClick={() => { saveDoc(docRef.current); navigate(fromDrive ? '/drive' : '/studio') }} aria-label={fromDrive ? 'Back to Drive' : 'All ebooks and presentations'} title={fromDrive ? 'Back to Drive' : 'All ebooks and presentations'} className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-white/[0.08]"><img src="/assets/spyda-logo.png" alt="" className="h-5 w-5 object-contain" /></button>
        <span className="hidden h-6 shrink-0 items-center gap-1 rounded-md bg-primary/15 px-2 text-[10px] font-semibold uppercase tracking-wide text-primary sm:inline-flex">{doc.kind === 'ebook' ? <BookOpen className="h-3 w-3" /> : <Monitor className="h-3 w-3" />}{doc.kind === 'ebook' ? 'Ebook' : 'Presentation'}</span>
        <input value={doc.title} onChange={event => change(current => ({ ...current, title: event.target.value }), 'title')} aria-label="Title" className="h-8 min-w-0 flex-1 rounded-md sm:w-56 sm:flex-none bg-transparent px-2 text-[13px] font-semibold outline-none hover:bg-white/[0.05] focus:bg-white/[0.06]" />
        <div className="flex shrink-0 items-center sm:ml-1 sm:gap-0.5">
          <button type="button" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo" className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-white/[0.08] disabled:opacity-30"><Undo2 className="h-4 w-4" /></button>
          <button type="button" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo" className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-white/[0.08] disabled:opacity-30"><Redo2 className="h-4 w-4" /></button>
        </div>
        <SpydaSelect ariaLabel="Page size" value={doc.size.id} onChange={id => { const size = [...SIZES.ebook, ...SIZES.presentation].find(item => item.id === id); if (size) change(current => ({ ...current, size })) }} options={[...SIZES[doc.kind], ...SIZES[doc.kind === 'ebook' ? 'presentation' : 'ebook']].map(size => ({ value: size.id, label: `${size.name} · ${size.width} × ${size.height}` }))} menuWidth={240} className="hidden h-8 rounded-md bg-white/[0.06] px-2.5 text-[11px] hover:bg-white/[0.1] md:inline-flex" />
        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
          <button type="button" onClick={() => {
            const opening = inspectorTab !== 'ai'
            setInspectorTab(opening ? 'ai' : 'design')
            if (opening) setRevealAssist(n => n + 1)
          }} aria-pressed={inspectorTab === 'ai'} aria-label="Spyda AI" title="Write and design with Spyda AI" className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-semibold transition-colors sm:px-3 ${inspectorTab === 'ai' ? 'border-primary/50 bg-primary/15 text-primary' : 'border-white/[0.1] hover:bg-white/[0.08]'}`}><Sparkles className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Spyda AI</span></button>
          <button type="button" onClick={() => setPresenting(pageIndex)} aria-label={doc.kind === 'ebook' ? 'Read' : 'Present'} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/[0.1] px-2.5 sm:px-3 text-[11px] font-semibold hover:bg-white/[0.08]" title="Present from this page (F5)"><Play className="h-3.5 w-3.5" /> <span className="hidden sm:inline">{doc.kind === 'ebook' ? 'Read' : 'Present'}</span></button>
          <SpydaSelect
            ariaLabel="Download format"
            value={'' as string}
            placeholder={<span className="inline-flex items-center gap-1.5"><Download className="h-3.5 w-3.5" /><span className="hidden sm:inline">Download</span></span>}
            onChange={value => exportAs(value as ExportFormat)}
            options={EXPORT_FORMATS.map(format => ({ value: format.id as string, label: format.name, hint: format.ext.toUpperCase() }))}
            menuWidth={290}
            className="h-8 rounded-md bg-primary px-2 text-[11px] font-semibold text-primary-foreground hover:bg-primary/90 sm:px-3 [&_span]:text-primary-foreground"
          />
          <button type="button" onClick={() => { saveDoc(docRef.current); navigate(fromDrive ? '/drive' : '/workspace') }} aria-label="Done" title="Save and go back" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/[0.1] px-2.5 text-[11px] font-semibold hover:bg-white/[0.08] sm:px-3"><LogOut className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Done</span></button>
        </div>
      </header>

      <div className="mac-workspace flex min-h-0 flex-1">
        {/* Pages: a column on desktop, a sideways strip under the page on phones. */}
        <aside className="mac-sidebar flex w-[190px] shrink-0 flex-col border-r border-white/[0.06] bg-[#111214]">
          <div className="flex items-center justify-between px-3 py-2.5"><span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{doc.kind === 'ebook' ? 'Pages' : 'Slides'} · {doc.pages.length}</span><button type="button" onClick={() => addPage()} title="Add a page after this one" aria-label="Add page" className="flex h-7 w-7 items-center justify-center rounded-md bg-primary/15 text-primary hover:bg-primary/25"><Plus className="h-4 w-4" /></button></div>
          <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto px-3 pb-3 pt-1.5 lg:block lg:space-y-3 lg:overflow-y-auto lg:overflow-x-visible">
            {doc.pages.map((item, index) => (
              <div key={item.id} className="group w-36 shrink-0 lg:w-auto">
                <button type="button" onClick={() => setSelection({ page: index, element: null })} className={`relative block w-full overflow-hidden rounded-md ring-2 transition-shadow ${index === pageIndex ? 'ring-primary' : 'ring-white/[0.08] hover:ring-white/25'}`} style={{ aspectRatio: `${doc.size.width} / ${doc.size.height}` }}>
                  <PageView doc={doc} page={item} urls={urls} mode="thumb" />
                  <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1.5 font-mono text-[9px] text-white">{index + 1}</span>
                  {item.transition.type !== 'none' ? <span className="absolute right-1 top-1 rounded bg-black/70 px-1 text-[8px] text-primary">{TRANSITIONS.find(t => t.id === item.transition.type)?.name}</span> : null}
                </button>
                <div className={`mt-1.5 gap-1 ${index === pageIndex ? 'flex' : 'hidden group-hover:flex'}`}>
                  <button type="button" onClick={() => movePage(index, -1)} disabled={index === 0} aria-label="Move page up" className="flex h-6 flex-1 items-center justify-center rounded border border-white/[0.08] bg-white/[0.04] disabled:opacity-30"><ArrowUp className="h-3 w-3" /></button>
                  <button type="button" onClick={() => movePage(index, 1)} disabled={index === doc.pages.length - 1} aria-label="Move page down" className="flex h-6 flex-1 items-center justify-center rounded border border-white/[0.08] bg-white/[0.04] disabled:opacity-30"><ArrowDown className="h-3 w-3" /></button>
                  <button type="button" onClick={() => addPage(index)} aria-label="Add a page after this one" title={`Add a new ${doc.kind === 'ebook' ? 'page' : 'slide'} after this one`} className="flex h-6 flex-1 items-center justify-center rounded border border-primary/40 bg-primary/15 text-primary hover:bg-primary/25"><Plus className="h-3.5 w-3.5" /></button>
                  <button type="button" onClick={() => duplicatePage(index)} aria-label="Duplicate page" className="flex h-6 flex-1 items-center justify-center rounded border border-white/[0.08] bg-white/[0.04]"><Copy className="h-3 w-3" /></button>
                  <button type="button" onClick={() => deletePage(index)} disabled={doc.pages.length <= 1} aria-label="Delete page" className="flex h-6 flex-1 items-center justify-center rounded border border-white/[0.08] bg-white/[0.04] hover:bg-red-500/20 disabled:opacity-30"><Trash2 className="h-3 w-3" /></button>
                </div>
              </div>
            ))}
          </div>
        </aside>

        {/* Stage */}
        <section className="flex min-w-0 flex-1 flex-col stage-fit" style={{ ['--stage-h' as string]: `calc(48px + min(66vh, (100vw - 32px) / ${doc.size.width / doc.size.height} + 96px))` }}>
          <div className="flex h-12 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-white/[0.06] bg-[#0f1012] px-3">
            {insertButtons.map(button => (
              <button key={button.label} type="button" onClick={button.onClick} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.04] px-3 text-[11px] font-semibold hover:border-primary/40 hover:bg-primary/10"><button.icon className="h-3.5 w-3.5 text-primary" /> {button.label}</button>
            ))}
            <span className="mx-1 h-5 w-px shrink-0 bg-white/10" />
            <button type="button" onClick={() => { setPlayKey(key => key + 1) }} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-[11px] font-semibold text-muted-foreground hover:bg-white/[0.06] hover:text-foreground" title="Play this page's effects"><Sparkles className="h-3.5 w-3.5" /> Preview effects</button>
            {importing ? <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Adding…</span> : null}
          </div>
          <div className="relative flex min-h-0 flex-1 flex-col bg-[#16171a]" onPointerDown={() => { setSelection(current => ({ ...current, element: null })); setEditingId(null) }}>
            <ZoomViewport className="flex-1" aspect={doc.size.width / doc.size.height} overlay={<>
            {notice ? <div role="status" className="absolute inset-x-4 top-3 mx-auto flex max-w-lg items-center gap-2 rounded-lg border border-white/[0.1] bg-[#17181b] px-3 py-1.5 text-[11px] text-muted-foreground"><span className="flex-1">{notice}</span><button type="button" onClick={() => setNotice(null)} aria-label="Dismiss"><X className="h-3 w-3" /></button></div> : null}
            </>}>
              {() => (
            <div ref={stageRef} className="relative h-full w-full overflow-hidden rounded-[14px] shadow-[0_0_0_1px_rgba(255,255,255,0.07),0_20px_60px_rgba(0,0,0,0.5)]" onPointerDown={event => event.stopPropagation()}>
              <PageView
                doc={doc}
                page={page}
                urls={urls}
                mode="edit"
                play={playKey > 0}
                playKey={playKey}
                selectedId={selection.element}
                editingId={editingId}
                editStart={editStart}
                onElementPointerDown={startMove}
                onElementDoubleClick={element => { if (element.type === 'text') beginEditing(element.id, 'all') }}
                onTextCommit={(element, text) => { setEditingId(null); if (text !== element.text) updateElement(element.id, { text }) }}
              >
                {guides.v ? <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-[#ff4fd8]" /> : null}
                {guides.h ? <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-[#ff4fd8]" /> : null}
              </PageView>
              {selected && !editingId ? (
                <div className="pointer-events-none absolute" style={{ left: `${selected.x}%`, top: `${selected.y}%`, width: `${selected.w}%`, height: `${selected.h}%`, transform: selected.rotation ? `rotate(${selected.rotation}deg)` : undefined }}>
                  {(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const).map(corner => (
                    <span
                      key={corner}
                      onPointerDown={event => startResize(event, corner)}
                      className="pointer-events-auto absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-[#0b1210] bg-[#9dfab0]"
                      style={{ left: corner.includes('w') ? '0%' : corner.includes('e') ? '100%' : '50%', top: corner.includes('n') ? '0%' : corner.includes('s') ? '100%' : '50%', cursor: `${corner}-resize` }}
                    />
                  ))}
                </div>
              ) : null}
            </div>
              )}
            </ZoomViewport>
          </div>
        </section>

        {/* Inspector */}
        <aside className="mac-sidebar flex w-[300px] shrink-0 flex-col overflow-y-auto border-l border-white/[0.06] bg-[#111214]">
          <div role="tablist" aria-label="Inspector" className="sticky top-0 z-10 flex shrink-0 gap-1 border-b border-white/[0.06] bg-[#111214] p-1.5">
            {([['design', 'Design'], ['ai', 'Spyda AI']] as const).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={inspectorTab === id} onClick={() => setInspectorTab(id)} className={`inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md text-[11px] font-semibold transition-colors ${inspectorTab === id ? 'bg-white/[0.08] text-foreground' : 'text-muted-foreground hover:bg-white/[0.04] hover:text-foreground'}`}>
                {id === 'ai' ? <Sparkles className={`h-3.5 w-3.5 ${inspectorTab === id ? 'text-primary' : ''}`} /> : null}{label}
                {id === 'ai' && assistBusy ? <Loader2 className="h-3 w-3 animate-spin text-primary" /> : null}
              </button>
            ))}
          </div>
          {inspectorTab === 'ai' ? (
            <div ref={assistPanelRef} className="flex min-h-[420px] flex-1 flex-col p-3">
              <AssistPanel entries={assistEntries} draft={assistDraft} setDraft={setAssistDraft} onSend={runAssist} busy={assistBusy} blank={isStarterDoc(doc)} copy={ASSIST_COPY[doc.kind]}
                extra={build ? (
                  <StudioBuildCard topic={build.topic} kind={doc.kind} existing={isStarterDoc(doc) ? 0 : doc.pages.length} progress={build.progress} onStart={runBuild} onStop={() => { stopBuild.current = true }}
                    onCancel={() => { const { topic, attached, progress } = build; setBuild(null); if (progress.stage === 'setup') void runEdit(topic, attached, false) }} />
                ) : null} />
            </div>
          ) : selected ? (
            <>
              <div className="flex items-center gap-2 border-b border-white/[0.06] px-3 py-3">
                <span className="text-[12px] font-semibold capitalize">{selected.type === 'shape' ? 'Shape' : selected.type}</span>
                <input value={selected.name} onChange={event => updateElement(selected.id, { name: event.target.value })} aria-label="Element name" className="h-7 min-w-0 flex-1 rounded-md bg-white/[0.05] px-2 text-[11px] outline-none" />
              </div>

              {selected.type === 'text' ? (
                <Section title="Text">
                  <textarea value={selected.text} onChange={event => updateElement(selected.id, { text: event.target.value })} rows={4} aria-label="Text" className="w-full resize-y rounded-md bg-white/[0.05] px-2 py-1.5 text-[12px] outline-none focus:ring-1 focus:ring-primary/60" />
                  <div className="grid grid-cols-[1fr_104px] gap-1.5">
                    <SpydaSelect ariaLabel="Font" onOpen={loadFontPreviews} value={selected.style.font} onChange={font => updateStyle(selected.id, { font })} options={FONT_OPTIONS} menuWidth={220} className="flex h-8 rounded-md bg-white/[0.05] px-2 text-[11px] hover:bg-white/[0.08]" />
                    <SpydaSelect ariaLabel="Weight" value={selected.style.weight} onChange={weight => updateStyle(selected.id, { weight })} options={WEIGHTS} className="flex h-8 rounded-md bg-white/[0.05] px-2 text-[11px] hover:bg-white/[0.08]" />
                  </div>
                  <Slider label="Size" value={selected.style.size} min={10} max={300} step={1} onChange={size => updateStyle(selected.id, { size })} format={value => `${Math.round(value)}`} />
                  <ColorField label="Colour" value={selected.style.color} onChange={color => updateStyle(selected.id, { color })} />
                  <div className="flex gap-1.5">
                    <Toggle label="Bold" active={selected.style.weight >= 600} onClick={() => updateStyle(selected.id, { weight: selected.style.weight >= 600 ? 400 : 700 })}><b>B</b></Toggle>
                    <Toggle label="Italic" active={selected.style.italic} onClick={() => updateStyle(selected.id, { italic: !selected.style.italic })}><i className="font-serif">I</i></Toggle>
                    <Toggle label="Underline" active={selected.style.underline} onClick={() => updateStyle(selected.id, { underline: !selected.style.underline })}><u>U</u></Toggle>
                  </div>
                  <div className="flex gap-1.5">
                    {(['left', 'center', 'right', 'justify'] as const).map(align => <Toggle key={align} label={`Align ${align}`} active={selected.style.align === align} onClick={() => updateStyle(selected.id, { align })}><span className="capitalize">{align === 'justify' ? 'Just' : align}</span></Toggle>)}
                  </div>
                  <div className="flex gap-1.5">
                    {(['top', 'middle', 'bottom'] as const).map(valign => <Toggle key={valign} label={`Text at ${valign}`} active={selected.style.valign === valign} onClick={() => updateStyle(selected.id, { valign })}><span className="capitalize">{valign}</span></Toggle>)}
                  </div>
                  <Slider label="Line spacing" value={selected.style.lineHeight} min={0.8} max={3} step={0.05} reset={1.3} onChange={lineHeight => updateStyle(selected.id, { lineHeight })} format={value => `${value.toFixed(2)}×`} />
                  <Slider label="Letters" value={selected.style.letterSpacing} min={-5} max={40} step={0.5} reset={0} onChange={letterSpacing => updateStyle(selected.id, { letterSpacing })} />
                  <ColorField label="Box fill" value={selected.style.fill} onChange={fill => updateStyle(selected.id, { fill })} allowNone />
                  <Slider label="Padding" value={selected.style.padding} min={0} max={120} step={1} reset={0} onChange={padding => updateStyle(selected.id, { padding })} />
                </Section>
              ) : null}

              {selected.type === 'image' || selected.type === 'video' || selected.type === 'audio' ? (
                <Section title={selected.type === 'image' ? 'Picture' : selected.type === 'video' ? 'Video' : 'Audio'}>
                  <button type="button" onClick={() => pickFile(selected.type, selected.id)} className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.04] text-[11px] font-semibold hover:bg-white/[0.08]"><Upload className="h-3.5 w-3.5" /> Replace {selected.type === 'image' ? 'picture' : selected.type}</button>
                  {selected.type !== 'audio' ? (
                    <div className="flex gap-1.5">
                      <Toggle label="Fill the box" active={selected.style.fit === 'cover'} onClick={() => updateStyle(selected.id, { fit: 'cover' })}>Fill</Toggle>
                      <Toggle label="Fit inside the box" active={selected.style.fit === 'contain'} onClick={() => updateStyle(selected.id, { fit: 'contain' })}>Fit</Toggle>
                    </div>
                  ) : null}
                  {selected.type !== 'image' ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      <Toggle label="Play automatically when the page opens" active={selected.media.autoplay} onClick={() => updateElement(selected.id, { media: { ...selected.media, autoplay: !selected.media.autoplay } })}>Autoplay</Toggle>
                      <Toggle label="Loop" active={selected.media.loop} onClick={() => updateElement(selected.id, { media: { ...selected.media, loop: !selected.media.loop } })}>Loop</Toggle>
                      {selected.type === 'video' ? <Toggle label="Muted" active={selected.media.muted} onClick={() => updateElement(selected.id, { media: { ...selected.media, muted: !selected.media.muted } })}>Muted</Toggle> : null}
                      <Toggle label="Show player controls" active={selected.media.controls} onClick={() => updateElement(selected.id, { media: { ...selected.media, controls: !selected.media.controls } })}>Controls</Toggle>
                    </div>
                  ) : null}
                  {selected.type === 'audio' ? <ColorField label="Player colour" value={selected.style.fill} onChange={fill => updateStyle(selected.id, { fill })} allowNone /> : null}
                  {selected.type === 'video' && selected.media.autoplay && !selected.media.muted ? <p className="text-[10px] leading-4 text-muted-foreground">Browsers only autoplay sound after a click; in present mode, moving to this page counts.</p> : null}
                </Section>
              ) : null}

              {selected.type === 'shape' ? (
                <Section title="Shape">
                  <div className="flex gap-1.5">
                    {(['rect', 'ellipse', 'line'] as const).map(shape => <Toggle key={shape} label={shape} active={selected.shape === shape} onClick={() => updateElement(selected.id, { shape })}><span className="capitalize">{shape === 'rect' ? 'Box' : shape === 'ellipse' ? 'Circle' : 'Line'}</span></Toggle>)}
                  </div>
                  <ColorField label="Fill" value={selected.style.fill} onChange={fill => updateStyle(selected.id, { fill })} allowNone />
                </Section>
              ) : null}

              <Section title="Look">
                <Slider label="Opacity" value={selected.opacity} min={0} max={1} step={0.01} reset={1} onChange={opacity => updateElement(selected.id, { opacity })} format={value => `${Math.round(value * 100)}%`} />
                <Slider label="Rotate" value={selected.rotation} min={-180} max={180} step={1} reset={0} onChange={rotation => updateElement(selected.id, { rotation })} format={value => `${Math.round(value)}°`} />
                <Slider label="Corners" value={selected.style.radius} min={0} max={200} step={1} reset={0} onChange={radius => updateStyle(selected.id, { radius })} />
                <Slider label="Border" value={selected.style.borderWidth} min={0} max={30} step={1} reset={0} onChange={borderWidth => updateStyle(selected.id, { borderWidth })} />
                {selected.style.borderWidth ? <ColorField label="Border colour" value={selected.style.borderColor} onChange={borderColor => updateStyle(selected.id, { borderColor })} /> : null}
                <div className="flex gap-1.5"><Toggle label="Drop shadow" active={selected.style.shadow} onClick={() => updateStyle(selected.id, { shadow: !selected.style.shadow })}>Shadow</Toggle></div>
              </Section>

              <Section title="Entrance effect" action={<button type="button" onClick={() => setPlayKey(key => key + 1)} className="text-[10px] font-semibold text-primary hover:underline">Preview</button>}>
                <div className="grid grid-cols-3 gap-1.5">
                  {EFFECTS.map(effect => (
                    <button key={effect.id} type="button" onClick={() => { updateElement(selected.id, { animation: { ...selected.animation, type: effect.id as EffectId } }); setPlayKey(key => key + 1) }} className={`h-8 rounded-md border px-1 text-[10px] font-medium transition-colors ${selected.animation.type === effect.id ? 'border-primary/50 bg-primary/15 text-primary' : 'border-white/[0.08] bg-white/[0.04] hover:border-white/20'}`}>{effect.name}</button>
                  ))}
                </div>
                {selected.animation.type !== 'none' ? (
                  <>
                    <Slider label="Duration" value={selected.animation.duration} min={0.2} max={3} step={0.05} reset={0.7} onChange={duration => updateElement(selected.id, { animation: { ...selected.animation, duration } }, `anim:${selected.id}`)} format={value => `${value.toFixed(2)}s`} />
                    <Slider label="Delay" value={selected.animation.delay} min={0} max={5} step={0.05} reset={0} onChange={delay => updateElement(selected.id, { animation: { ...selected.animation, delay } }, `anim:${selected.id}`)} format={value => `${value.toFixed(2)}s`} />
                  </>
                ) : null}
              </Section>

              <Section title="Arrange">
                <div className="grid grid-cols-4 gap-1.5">
                  <button type="button" onClick={() => reorder(1)} title="Bring forward" aria-label="Bring forward" className="flex h-8 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.08]"><ArrowUp className="h-3.5 w-3.5" /></button>
                  <button type="button" onClick={() => reorder(-1)} title="Send backward" aria-label="Send backward" className="flex h-8 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.08]"><ArrowDown className="h-3.5 w-3.5" /></button>
                  <button type="button" onClick={duplicateSelected} title="Duplicate (Ctrl+D)" aria-label="Duplicate" className="flex h-8 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.08]"><Copy className="h-3.5 w-3.5" /></button>
                  <button type="button" onClick={removeSelected} title="Delete (Del)" aria-label="Delete" className="flex h-8 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.04] hover:bg-red-500/20"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </Section>
            </>
          ) : (
            <>
              <div className="border-b border-white/[0.06] px-3 py-3"><p className="text-[12px] font-semibold">{doc.kind === 'ebook' ? 'Page' : 'Slide'} {pageIndex + 1}</p><p className="text-[10px] text-muted-foreground">Select an element to edit it, or set this page&apos;s background and transition.</p></div>
              <Section title="Background">
                <ColorField label="Colour" value={page.background.color} onChange={color => updatePage(current => ({ background: { ...current.background, color } }), 'bg:color')} />
                <div className="flex gap-1.5">
                  <Toggle label="Gradient" active={Boolean(page.background.gradient)} onClick={() => updatePage(current => ({ background: { ...current.background, gradient: current.background.gradient ? null : { from: current.background.color, to: '#9DFAB0', angle: 135 } } }))}>Gradient</Toggle>
                  <Toggle label="Background picture" active={Boolean(page.background.image)} onClick={() => (page.background.image ? updatePage(current => ({ background: { ...current.background, image: null } })) : pickFile('background'))}>{page.background.image ? 'Remove picture' : 'Picture'}</Toggle>
                </div>
                {page.background.gradient ? (
                  <>
                    <ColorField label="From" value={page.background.gradient.from} onChange={from => updatePage(current => ({ background: { ...current.background, gradient: { ...current.background.gradient!, from } } }), 'bg:from')} />
                    <ColorField label="To" value={page.background.gradient.to} onChange={to => updatePage(current => ({ background: { ...current.background, gradient: { ...current.background.gradient!, to } } }), 'bg:to')} />
                    <Slider label="Angle" value={page.background.gradient.angle} min={0} max={360} step={1} onChange={angle => updatePage(current => ({ background: { ...current.background, gradient: { ...current.background.gradient!, angle } } }), 'bg:angle')} format={value => `${value}°`} />
                  </>
                ) : null}
                {page.background.image ? <Slider label="Darken" value={page.background.dim} min={0} max={0.8} step={0.01} reset={0} onChange={dim => updatePage(current => ({ background: { ...current.background, dim } }), 'bg:dim')} format={value => `${Math.round(value * 100)}%`} /> : null}
                <button type="button" onClick={() => change(current => ({ ...current, pages: current.pages.map(item => ({ ...item, background: { ...page.background } })) }))} className="h-8 w-full rounded-md border border-white/[0.08] bg-white/[0.04] text-[11px] font-semibold hover:bg-white/[0.08]">Use this background on every page</button>
              </Section>
              <Section title="Transition" action={<button type="button" onClick={() => setPresenting(Math.max(0, pageIndex - 1))} className="text-[10px] font-semibold text-primary hover:underline" disabled={pageIndex === 0}>Preview</button>}>
                <div className="grid grid-cols-3 gap-1.5">
                  {TRANSITIONS.map(transition => (
                    <button key={transition.id} type="button" onClick={() => updatePage(current => ({ transition: { ...current.transition, type: transition.id as TransitionId } }))} className={`h-8 rounded-md border px-1 text-[10px] font-medium transition-colors ${page.transition.type === transition.id ? 'border-primary/50 bg-primary/15 text-primary' : 'border-white/[0.08] bg-white/[0.04] hover:border-white/20'}`}>{transition.name}</button>
                  ))}
                </div>
                {page.transition.type !== 'none' ? <Slider label="Duration" value={page.transition.duration} min={0.2} max={2.5} step={0.05} reset={0.7} onChange={duration => updatePage(current => ({ transition: { ...current.transition, duration } }), 'transition')} format={value => `${value.toFixed(2)}s`} /> : null}
                <button type="button" onClick={() => change(current => ({ ...current, pages: current.pages.map(item => ({ ...item, transition: { ...page.transition } })) }))} className="h-8 w-full rounded-md border border-white/[0.08] bg-white/[0.04] text-[11px] font-semibold hover:bg-white/[0.08]">Use on every page</button>
                <p className="text-[10px] leading-4 text-muted-foreground">How this page arrives in present mode, the web book and the HTML export.</p>
              </Section>
              <Section title={doc.kind === 'ebook' ? 'Notes' : 'Speaker notes'}>
                <textarea value={page.notes} onChange={event => updatePage({ notes: event.target.value }, 'notes')} rows={4} placeholder={doc.kind === 'ebook' ? 'Private notes for this page' : 'What to say on this slide (shown in present mode and exported to PowerPoint)'} className="w-full resize-y rounded-md bg-white/[0.05] px-2 py-1.5 text-[12px] outline-none focus:ring-1 focus:ring-primary/60" />
              </Section>
              <Section title="Download">
                {EXPORT_FORMATS.map(format => (
                  <button key={format.id} type="button" onClick={() => exportAs(format.id)} className="flex w-full items-start gap-2 rounded-lg border border-white/[0.08] bg-white/[0.03] p-2.5 text-left hover:border-primary/40">
                    <Download className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                    <span><span className="block text-[11px] font-semibold">{format.name}</span><span className="block text-[10px] leading-4 text-muted-foreground">{format.detail}</span></span>
                  </button>
                ))}
              </Section>
            </>
          )}
        </aside>
      </div>
      {presenting != null ? <Presenter doc={doc} urls={urls} start={presenting} onClose={() => setPresenting(null)} /> : null}
    </main>
    </ColorSourcesProvider>
  )
}

export default function Studio() {
  const { docId } = useParams<{ docId: string }>()
  const navigate = useNavigate()
  const doc = useMemo(() => (docId ? readDoc(docId) : null), [docId])
  useEffect(() => { if (docId && !doc) navigate('/studio', { replace: true }) }, [doc, docId, navigate])
  return (
    <>
      <style>{STUDIO_CSS}</style>
      {doc ? <StudioEditor key={doc.id} initial={doc} /> : <StudioHome />}
    </>
  )
}

