import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  Check, ChevronDown, Eraser, ImagePlus, Link, LogOut, Loader2, PaintRoller, Plus, Printer, Redo2, Search, Star, TextBold, TextItalic,
  TextStrike, TextUnderline, Trash2, Undo2, X,
} from '../components/ui/icons'
import SpydaSelect from '../components/ui/SpydaSelect'
import { ColorSwatch } from '../components/ui/ColorPicker'
import { useDownload } from '../components/DownloadProvider'
import { AppMark, Dialog, PopMenu, SaveState, buttonClass, type MenuEntry } from '../components/drive/DriveUI'
import { getItem, markOpened, readDocHtml, textPreview, updateItem, writeDocHtml, type DriveItem } from '../lib/drive/store'
import { sanitizeHtml, htmlToMarkdown } from '../lib/drive/sanitize'
import { htmlToDocx } from '../lib/drive/office'
import { loadFontPreviews, previewFamily } from '../lib/fonts'
import { ToolAssistButton, ToolAssistPanel, skippedNote, useToolAssist } from '../components/assist/ToolAssist'
import type { AssistCopy } from '../components/editor/AssistPanel'
import { readDocEdits, restorePictures, placeReferencePictures, tokenizePictures } from '../lib/drive/doc-assist'
import { requestToolAssist } from '../lib/chat'
import { spydaRequestHeaders } from '../lib/spyda-api'
import { pickedModel } from '../lib/ai-models'

const ASSIST_COPY: AssistCopy = {
  title: 'Write with Spyda AI',
  blankIntro: 'Tell Spyda what you need and it writes the whole document, ready to edit.',
  editIntro: 'Select text to rewrite it, or ask for anything about the document. Undo reverses each change.',
  blankIdeas: [
    'Write a proposal for ',
    'Draft a professional letter to ',
    'Write a one-page business plan for ',
    'Write a report from @',
    'Create a meeting agenda for ',
  ],
  editIdeas: [
    'Improve the writing and fix any mistakes',
    'Make the selected text shorter and clearer',
    'Make it sound more professional',
    'Add a short summary at the top',
    'Turn this into a well-structured document with headings',
  ],
  blankPlaceholder: 'What should Spyda write?',
  editPlaceholder: 'Ask Spyda to write, rewrite or improve…',
  busy: 'Spyda is writing…',
}

/**
 * Spyda Docs: a word processor on a white page. Text styles, fonts, colours,
 * lists, checklists, links, pictures and tables, a document outline, find and
 * replace, and downloads as Word, PDF, web page, Markdown or plain text.
 */

const FONTS = ['Arial', 'Inter', 'Georgia', 'Times New Roman', 'Space Grotesk', 'Montserrat', 'Poppins', 'Playfair Display', 'Courier New']
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72]
const BLOCKS = [
  { value: 'p', label: 'Normal text' },
  { value: 'h1', label: 'Heading 1' },
  { value: 'h2', label: 'Heading 2' },
  { value: 'h3', label: 'Heading 3' },
  { value: 'blockquote', label: 'Quote' },
  { value: 'pre', label: 'Code' },
]

const DOC_CSS = `
.spyda-doc { font-family: Arial, sans-serif; font-size: 11pt; line-height: 1.6; color: #202124; outline: none; word-wrap: break-word; caret-color: #111; }
.spyda-doc > :first-child { margin-top: 0; }
.spyda-doc p { margin: 0 0 8px; }
.spyda-doc h1 { font-size: 22pt; font-weight: 700; line-height: 1.25; margin: 22px 0 10px; }
.spyda-doc h2 { font-size: 16pt; font-weight: 700; line-height: 1.3; margin: 18px 0 8px; }
.spyda-doc h3 { font-size: 13pt; font-weight: 700; line-height: 1.35; margin: 16px 0 6px; color: #3c4043; }
.spyda-doc blockquote { margin: 10px 0; padding: 4px 0 4px 16px; border-left: 3px solid #9dfab0; color: #5f6368; font-style: italic; }
.spyda-doc pre { margin: 10px 0; padding: 12px 14px; border-radius: 8px; background: #f3f4f6; font-family: "Courier New", monospace; font-size: 10pt; white-space: pre-wrap; }
.spyda-doc code { padding: 1px 4px; border-radius: 4px; background: #f1f3f4; font-family: "Courier New", monospace; font-size: .92em; }
.spyda-doc ul, .spyda-doc ol { margin: 0 0 8px; padding-left: 28px; }
.spyda-doc ul { list-style: disc; }
.spyda-doc ul ul { list-style: circle; }
.spyda-doc ul ul ul { list-style: square; }
.spyda-doc ol { list-style: decimal; }
.spyda-doc ol ol { list-style: lower-alpha; }
.spyda-doc ol ol ol { list-style: lower-roman; }
.spyda-doc li { margin: 2px 0; }
.spyda-doc ul.checklist { list-style: none; padding-left: 4px; }
.spyda-doc ul.checklist > li { position: relative; padding-left: 28px; }
.spyda-doc ul.checklist > li::before { content: ''; position: absolute; left: 2px; top: .3em; width: 15px; height: 15px; border: 1.5px solid #80868b; border-radius: 4px; cursor: pointer; background: #fff; }
.spyda-doc ul.checklist > li[data-checked="true"] { color: #80868b; text-decoration: line-through; }
.spyda-doc ul.checklist > li[data-checked="true"]::before { background: #1a73e8 url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3.5 8.5l3 3 6-7' fill='none' stroke='white' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/12px no-repeat; border-color: #1a73e8; }
.spyda-doc a { color: #1a73e8; text-decoration: underline; }
.spyda-doc img { max-width: 100%; height: auto; border-radius: 2px; }
.spyda-doc img.is-picked { outline: 2px solid #1a73e8; outline-offset: 2px; }
.spyda-doc hr { border: none; border-top: 1px solid #dadce0; margin: 16px 0; }
.spyda-doc table { border-collapse: collapse; width: 100%; margin: 10px 0; table-layout: fixed; }
.spyda-doc td, .spyda-doc th { border: 1px solid #c4c7c5; padding: 6px 8px; vertical-align: top; min-width: 40px; }
.spyda-doc th { background: #f1f3f4; font-weight: 700; }
.spyda-doc mark.find-hit { background: #fde68a; color: inherit; }
.spyda-doc mark.find-hit.is-current { background: #f59e0b; }
.spyda-doc:empty::before, .spyda-doc.is-blank::before { content: attr(data-placeholder); color: #9aa0a6; pointer-events: none; position: absolute; }
@media print { body * { visibility: hidden; } }
`

const exec = (command: string, value?: string) => document.execCommand(command, false, value)
/** The node a range starts in, to check it is still inside the editor. */
const range0 = (range: Range) => range.startContainer

function withCss<T>(fn: () => T) {
  exec('styleWithCSS', 'true')
  const result = fn()
  exec('styleWithCSS', 'false')
  return result
}

/** Shrinks a picked picture so documents stay light. */
async function pictureDataUrl(file: File) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const png = file.type === 'image/png' || file.type === 'image/gif'
  return { src: canvas.toDataURL(png ? 'image/png' : 'image/jpeg', 0.88), width: canvas.width }
}

type Heading = { level: number; text: string; index: number }

function ToolButton({ label, onClick, active, children, disabled }: { label: string; onClick: (event: ReactMouseEvent<HTMLButtonElement>) => void; active?: boolean; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onMouseDown={event => event.preventDefault()}
      onClick={onClick}
      className={`flex h-8 min-w-8 shrink-0 items-center justify-center rounded-md px-1.5 transition-colors disabled:opacity-30 ${active ? 'bg-primary/[0.18] text-primary' : 'text-foreground/85 hover:bg-white/[0.08]'}`}
    >{children}</button>
  )
}

const Divider = () => <span className="mx-1 h-5 w-px shrink-0 bg-white/[0.1]" />

/** Small line glyphs for text alignment and lists, drawn to match the icon set. */
function Glyph({ kind }: { kind: 'left' | 'center' | 'right' | 'justify' | 'bullets' | 'numbers' | 'checklist' | 'indent' | 'outdent' | 'table' | 'rule' }) {
  const lines: Record<string, ReactNode> = {
    left: <><path d="M4 6h16" /><path d="M4 10h10" opacity=".6" /><path d="M4 14h16" /><path d="M4 18h10" opacity=".6" /></>,
    center: <><path d="M4 6h16" /><path d="M7 10h10" opacity=".6" /><path d="M4 14h16" /><path d="M7 18h10" opacity=".6" /></>,
    right: <><path d="M4 6h16" /><path d="M10 10h10" opacity=".6" /><path d="M4 14h16" /><path d="M10 18h10" opacity=".6" /></>,
    justify: <><path d="M4 6h16" /><path d="M4 10h16" opacity=".6" /><path d="M4 14h16" /><path d="M4 18h16" opacity=".6" /></>,
    bullets: <><circle cx="5" cy="7" r="1.2" fill="currentColor" stroke="none" /><circle cx="5" cy="12" r="1.2" fill="currentColor" stroke="none" /><circle cx="5" cy="17" r="1.2" fill="currentColor" stroke="none" /><path d="M9 7h11M9 12h11M9 17h11" opacity=".7" /></>,
    numbers: <><path d="M4.5 5.5h1v4" strokeWidth="1.3" /><path d="M4 14.5c.4-.6 1.8-.8 2 .1.2.8-2 1.8-2 2.9h2.1" strokeWidth="1.3" /><path d="M9 7h11M9 12h11M9 17h11" opacity=".7" /></>,
    checklist: <><rect x="3.5" y="4.5" width="5" height="5" rx="1.2" /><path d="M4.8 15.2l1.2 1.2 2.4-2.6" /><path d="M11 7h9M11 15h9" opacity=".7" /></>,
    indent: <><path d="M4 6h16M10 10h10M10 14h10M4 18h16" opacity=".7" /><path d="M4 9.5l3 2.5-3 2.5" /></>,
    outdent: <><path d="M4 6h16M10 10h10M10 14h10M4 18h16" opacity=".7" /><path d="M7 9.5l-3 2.5 3 2.5" /></>,
    table: <><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M4 10h16M4 14.5h16M10 5v14" opacity=".7" /></>,
    rule: <><path d="M4 12h16" /><path d="M4 7h16M4 17h16" opacity=".35" /></>,
  }
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">{lines[kind]}</svg>
}

function TablePicker({ onPick }: { onPick: (rows: number, cols: number) => void }) {
  const [hover, setHover] = useState({ r: 2, c: 2 })
  return (
    <div className="p-3">
      <div className="grid grid-cols-8 gap-1" onMouseLeave={() => setHover({ r: 2, c: 2 })}>
        {Array.from({ length: 64 }, (_, i) => {
          const r = Math.floor(i / 8), c = i % 8
          const on = r <= hover.r && c <= hover.c
          return <button key={i} type="button" aria-label={`${r + 1} by ${c + 1} table`} onMouseEnter={() => setHover({ r, c })} onClick={() => onPick(r + 1, c + 1)} className={`h-5 w-5 rounded-[3px] border ${on ? 'border-primary bg-primary/30' : 'border-white/[0.15] bg-white/[0.03]'}`} />
        })}
      </div>
      <p className="mt-2 text-center text-[12px] text-muted-foreground">{hover.r + 1} × {hover.c + 1}</p>
    </div>
  )
}

type FormatState = { block: string; font: string; size: number; bold: boolean; italic: boolean; underline: boolean; strike: boolean; align: string; ul: boolean; ol: boolean; check: boolean }

const EMPTY_FORMAT: FormatState = { block: 'p', font: 'Arial', size: 11, bold: false, italic: false, underline: false, strike: false, align: 'left', ul: false, ol: false, check: false }

export default function DocsEditor() {
  const { docId } = useParams<{ docId: string }>()
  const item = useMemo(() => (docId ? getItem(docId) : null), [docId])
  const navigate = useNavigate()
  useEffect(() => { if (!item || item.kind !== 'doc') navigate('/drive', { replace: true }) }, [item, navigate])
  if (!item || item.kind !== 'doc') return null
  return <DocsWorkspace key={item.id} item={item} />
}

function DocsWorkspace({ item }: { item: DriveItem }) {
  const navigate = useNavigate()
  const download = useDownload()
  const editor = useRef<HTMLDivElement | null>(null)
  const scroller = useRef<HTMLDivElement | null>(null)
  const pictureInput = useRef<HTMLInputElement | null>(null)
  const savedRange = useRef<Range | null>(null)
  const saveTimer = useRef(0)
  const [loaded, setLoaded] = useState(false)
  const [name, setName] = useState(item.name)
  const [starred, setStarred] = useState(item.starred)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [format, setFormat] = useState<FormatState>(EMPTY_FORMAT)
  const [headings, setHeadings] = useState<Heading[]>([])
  const [words, setWords] = useState(0)
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; entries: MenuEntry[]; width?: number } | null>(null)
  const [tableMenu, setTableMenu] = useState<{ x: number; y: number } | null>(null)
  const [dialog, setDialog] = useState<ReactNode>(null)
  const [picked, setPicked] = useState<HTMLImageElement | null>(null)
  const [pickedBox, setPickedBox] = useState<DOMRect | null>(null)
  const [findOpen, setFindOpen] = useState(false)
  const [blank, setBlank] = useState(false)
  const [assistOpen, setAssistOpen] = useState(false)
  const [hasSelection, setHasSelection] = useState(false)

  useEffect(() => { loadFontPreviews(); markOpened(item.id) }, [item.id])

  // Load the document.
  useEffect(() => {
    let active = true
    void readDocHtml(item.id).then(html => {
      if (!active || !editor.current) return
      exec('defaultParagraphSeparator', 'p')
      editor.current.innerHTML = sanitizeHtml(html) || '<p><br></p>'
      setLoaded(true)
      refreshMeta()
      editor.current.focus()
      const range = document.createRange()
      range.selectNodeContents(editor.current.firstElementChild ?? editor.current)
      range.collapse(true)
      window.getSelection()?.removeAllRanges()
      window.getSelection()?.addRange(range)
    })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id])

  const cleanHtml = () => {
    const root = editor.current
    if (!root) return ''
    const clone = root.cloneNode(true) as HTMLElement
    clone.querySelectorAll('mark.find-hit').forEach(mark => mark.replaceWith(...mark.childNodes))
    clone.querySelectorAll('img.is-picked').forEach(img => img.classList.remove('is-picked'))
    return clone.innerHTML
  }

  const save = useCallback(async () => {
    window.clearTimeout(saveTimer.current)
    const html = cleanHtml()
    await writeDocHtml(item.id, html)
    updateItem(item.id, { size: html.length, preview: textPreview(html) })
    setSaveState('saved')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id])

  const refreshMeta = () => {
    const root = editor.current
    if (!root) return
    const text = root.innerText || ''
    setWords((text.match(/[\p{L}\p{N}]+(['’-][\p{L}\p{N}]+)*/gu) ?? []).length)
    setBlank(!text.trim() && !root.querySelector('img, table, hr'))
    setHeadings([...root.querySelectorAll('h1, h2, h3')].map((el, index) => ({ level: Number(el.tagName[1]), text: (el.textContent ?? '').trim(), index })).filter(heading => heading.text))
  }

  const changed = useCallback(() => {
    setSaveState('saving')
    refreshMeta()
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => void save(), 700)
  }, [save])

  // Save before leaving.
  useEffect(() => {
    const flush = () => { if (saveTimer.current) void save() }
    window.addEventListener('beforeunload', flush)
    return () => { window.removeEventListener('beforeunload', flush); flush() }
  }, [save])

  // The toolbar follows the cursor.
  useEffect(() => {
    const onSelection = () => {
      const root = editor.current
      const selection = window.getSelection()
      if (!root || !selection?.rangeCount) return
      const node = selection.anchorNode
      if (!node || !root.contains(node)) return
      savedRange.current = selection.getRangeAt(0).cloneRange()
      setHasSelection(!savedRange.current.collapsed && Boolean(savedRange.current.toString().trim()))
      const el = (node.nodeType === 1 ? node : node.parentElement) as HTMLElement
      const block = el.closest('h1, h2, h3, blockquote, pre, p, li, td, div')
      const blockTag = block?.closest('h1, h2, h3, blockquote, pre')?.tagName.toLowerCase() ?? 'p'
      const computed = window.getComputedStyle(el)
      const font = computed.fontFamily.split(',')[0].replace(/["']/g, '').trim()
      const size = Math.round(parseFloat(computed.fontSize) * 0.75)
      setFormat({
        block: blockTag,
        font: FONTS.find(item => item.toLowerCase() === font.toLowerCase()) ?? font,
        size,
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        strike: document.queryCommandState('strikeThrough'),
        align: (block ? window.getComputedStyle(block).textAlign : 'left').replace('start', 'left').replace('end', 'right'),
        ul: !!el.closest('ul:not(.checklist)'),
        ol: !!el.closest('ol'),
        check: !!el.closest('ul.checklist'),
      })
    }
    document.addEventListener('selectionchange', onSelection)
    return () => document.removeEventListener('selectionchange', onSelection)
  }, [])

  const restore = () => {
    const root = editor.current
    if (!root) return
    root.focus()
    const range = savedRange.current
    if (range && root.contains(range.startContainer)) { const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range) }
  }

  const run = (fn: () => void) => { restore(); fn(); changed() }

  const setBlock = (tag: string) => run(() => exec('formatBlock', tag === 'p' ? 'P' : tag.toUpperCase()))
  const setFont = (font: string) => run(() => withCss(() => exec('fontName', font)))
  const setSize = (pt: number) => run(() => {
    exec('styleWithCSS', 'false')
    exec('fontSize', '7')
    editor.current?.querySelectorAll('font[size="7"]').forEach(node => {
      const span = document.createElement('span')
      span.style.fontSize = `${pt}pt`
      span.append(...node.childNodes)
      node.replaceWith(span)
    })
  })
  const stepSize = (direction: 1 | -1) => {
    const index = SIZES.findIndex(size => size >= format.size)
    const next = direction > 0 ? SIZES[Math.min(SIZES.length - 1, (index === -1 ? SIZES.length - 1 : SIZES[index] === format.size ? index + 1 : index))] : SIZES[Math.max(0, (index === -1 ? SIZES.length : index) - 1)]
    setSize(next)
  }

  const toggleChecklist = () => run(() => {
    const selection = window.getSelection()
    const el = selection?.anchorNode ? ((selection.anchorNode.nodeType === 1 ? selection.anchorNode : selection.anchorNode.parentElement) as HTMLElement) : null
    const existing = el?.closest('ul.checklist')
    if (existing) { exec('insertUnorderedList'); return }
    if (!el?.closest('ul')) exec('insertUnorderedList')
    const anchor = window.getSelection()?.anchorNode
    const list = (anchor?.nodeType === 1 ? anchor as HTMLElement : anchor?.parentElement)?.closest('ul')
    list?.classList.add('checklist')
  })

  const insertLink = () => {
    const selection = window.getSelection()
    const text = selection?.toString() ?? ''
    const existing = (selection?.anchorNode?.parentElement)?.closest('a')
    setDialog(
      <LinkDialog initialUrl={existing?.getAttribute('href') ?? ''} initialText={existing?.textContent ?? text} onClose={() => setDialog(null)} onSubmit={(url, label) => run(() => {
        const href = /^(https?:|mailto:|tel:)/i.test(url) ? url : `https://${url}`
        if (existing) { existing.setAttribute('href', href); existing.textContent = label || href; return }
        if (text) exec('createLink', href)
        else exec('insertHTML', `<a href="${href.replace(/"/g, '&quot;')}">${(label || href).replace(/</g, '&lt;')}</a>&nbsp;`)
        editor.current?.querySelectorAll('a').forEach(a => { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer') })
      })} onRemove={existing ? () => run(() => existing.replaceWith(...existing.childNodes)) : undefined} />,
    )
  }

  const insertPicture = async (file: File) => {
    try {
      const { src, width } = await pictureDataUrl(file)
      run(() => exec('insertHTML', `<img src="${src}" width="${Math.min(width, 624)}" alt="">`))
    } catch {
      setDialog(<Dialog title="That picture could not be added" onClose={() => setDialog(null)}><p className="text-[13px] text-muted-foreground">Try a PNG, JPEG, GIF or WebP picture.</p></Dialog>)
    }
  }

  const insertTable = (rows: number, cols: number) => run(() => {
    const row = `<tr>${'<td><br></td>'.repeat(cols)}</tr>`
    exec('insertHTML', `<table data-new="1"><tbody>${row.repeat(rows)}</tbody></table><p><br></p>`)
    // Start typing in the first cell.
    const table = editor.current?.querySelector('table[data-new]')
    table?.removeAttribute('data-new')
    const first = table?.querySelector('td')
    if (first) { const range = document.createRange(); range.selectNodeContents(first); range.collapse(true); window.getSelection()?.removeAllRanges(); window.getSelection()?.addRange(range) }
  })

  const tableAction = (action: 'row-above' | 'row-below' | 'col-left' | 'col-right' | 'del-row' | 'del-col' | 'del-table') => {
    const anchor = savedRange.current?.startContainer
    const cell = (anchor?.nodeType === 1 ? anchor as HTMLElement : anchor?.parentElement)?.closest('td, th') as HTMLTableCellElement | null
    const table = cell?.closest('table')
    if (!cell || !table) return
    const tr = cell.parentElement as HTMLTableRowElement
    const index = cell.cellIndex
    const makeCell = () => { const td = document.createElement('td'); td.innerHTML = '<br>'; return td }
    if (action === 'row-above' || action === 'row-below') {
      const next = document.createElement('tr')
      for (let i = 0; i < tr.cells.length; i++) next.append(makeCell())
      if (action === 'row-above') tr.before(next); else tr.after(next)
    }
    if (action === 'col-left' || action === 'col-right') for (const row of [...table.rows]) { const ref = row.cells[Math.min(index, row.cells.length - 1)]; if (ref) { if (action === 'col-left') ref.before(makeCell()); else ref.after(makeCell()) } }
    if (action === 'del-row') { if (table.rows.length > 1) tr.remove(); else table.remove() }
    if (action === 'del-col') { if (tr.cells.length > 1) for (const row of [...table.rows]) row.cells[index]?.remove(); else table.remove() }
    if (action === 'del-table') table.remove()
    changed()
  }

  /* ── pointer and keys on the page ─────────────────────────────────── */

  const onPageClick = (event: ReactMouseEvent) => {
    const target = event.target as HTMLElement
    // Checklist boxes.
    const li = target.closest('ul.checklist > li') as HTMLElement | null
    if (li && event.nativeEvent.offsetX < 24 && event.target === li) {
      li.setAttribute('data-checked', li.getAttribute('data-checked') === 'true' ? 'false' : 'true')
      changed()
      return
    }
    // Pictures.
    editor.current?.querySelectorAll('img.is-picked').forEach(img => img !== target && img.classList.remove('is-picked'))
    if (target.tagName === 'IMG') {
      target.classList.add('is-picked')
      setPicked(target as HTMLImageElement)
      setPickedBox(target.getBoundingClientRect())
    } else { setPicked(null); setPickedBox(null) }
    // Links open with Ctrl/Cmd.
    const link = target.closest('a')
    if (link && (event.ctrlKey || event.metaKey)) window.open(link.href, '_blank', 'noopener')
  }

  const onContextMenu = (event: ReactMouseEvent) => {
    const cell = (event.target as HTMLElement).closest('td, th')
    if (!cell) return
    event.preventDefault()
    const selection = window.getSelection()
    if (selection && !cell.contains(selection.anchorNode)) { const range = document.createRange(); range.selectNodeContents(cell); range.collapse(true); selection.removeAllRanges(); selection.addRange(range) }
    savedRange.current = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null
    setTableMenu({ x: event.clientX, y: event.clientY })
  }

  useEffect(() => {
    const box = () => { if (picked) setPickedBox(picked.isConnected ? picked.getBoundingClientRect() : null) }
    const area = scroller.current
    area?.addEventListener('scroll', box)
    window.addEventListener('resize', box)
    return () => { area?.removeEventListener('scroll', box); window.removeEventListener('resize', box) }
  }, [picked])

  const onKeyDown = (event: ReactKeyboardEvent) => {
    const mod = event.ctrlKey || event.metaKey
    if (mod && event.key.toLowerCase() === 's') { event.preventDefault(); void save(); return }
    if (mod && event.key.toLowerCase() === 'k') { event.preventDefault(); insertLink(); return }
    if (mod && event.key.toLowerCase() === 'f') { event.preventDefault(); setFindOpen(true); return }
    if (mod && event.key.toLowerCase() === 'p') { event.preventDefault(); printDoc(); return }
    if (mod && event.altKey && /^[0-3]$/.test(event.key)) { event.preventDefault(); setBlock(event.key === '0' ? 'p' : `h${event.key}`); return }
    if (mod && event.shiftKey && event.key === '7') { event.preventDefault(); run(() => exec('insertOrderedList')); return }
    if (mod && event.shiftKey && event.key === '8') { event.preventDefault(); run(() => exec('insertUnorderedList')); return }
    if (picked && (event.key === 'Delete' || event.key === 'Backspace')) { event.preventDefault(); picked.remove(); setPicked(null); setPickedBox(null); changed(); return }
    if (event.key === 'Tab') {
      const anchor = window.getSelection()?.anchorNode
      const inList = (anchor?.nodeType === 1 ? anchor as HTMLElement : anchor?.parentElement)?.closest('li')
      const inCell = (anchor?.nodeType === 1 ? anchor as HTMLElement : anchor?.parentElement)?.closest('td, th') as HTMLTableCellElement | null
      event.preventDefault()
      if (inCell && !inList) {
        const cells = [...(inCell.closest('table')?.querySelectorAll('td, th') ?? [])]
        const next = cells[cells.indexOf(inCell) + (event.shiftKey ? -1 : 1)]
        if (next) { const range = document.createRange(); range.selectNodeContents(next); window.getSelection()?.removeAllRanges(); window.getSelection()?.addRange(range) }
        return
      }
      if (inList) exec(event.shiftKey ? 'outdent' : 'indent')
      else exec('insertHTML', '&emsp;')
      changed()
    }
  }

  const onPaste = (event: ReactClipboardEvent) => {
    const html = event.clipboardData.getData('text/html')
    const files = [...event.clipboardData.files].filter(file => file.type.startsWith('image/'))
    if (files.length) { event.preventDefault(); for (const file of files) void insertPicture(file); return }
    if (html) { event.preventDefault(); const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html; exec('insertHTML', sanitizeHtml(body.replace(/<!--[\s\S]*?-->/g, ''))); changed() }
  }

  /* ── exports ─────────────────────────────────────────────────────── */

  const exportHtml = () => {
    const root = document.createElement('div')
    root.innerHTML = cleanHtml()
    root.querySelectorAll('ul.checklist > li').forEach(li => li.prepend(li.getAttribute('data-checked') === 'true' ? '☑ ' : '☐ '))
    return root.innerHTML
  }

  const pageDocument = (body: string) => `<!doctype html><html><head><meta charset="utf-8"><title>${name.replace(/</g, '&lt;')}</title><style>body{margin:0;background:#fff}.page{max-width:816px;margin:0 auto;padding:72px 96px;box-sizing:border-box}${DOC_CSS.replace(/@media print[^}]+}\s*}/, '')}</style></head><body><div class="page spyda-doc">${body}</div></body></html>`

  const printDoc = () => {
    const frame = document.createElement('iframe')
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
    document.body.append(frame)
    const win = frame.contentWindow!
    win.document.open()
    win.document.write(pageDocument(cleanHtml()).replace('</style>', '@page{margin:0.75in}.page{padding:0}</style>'))
    win.document.close()
    const go = () => { win.focus(); win.print(); window.setTimeout(() => frame.remove(), 1000) }
    const images = [...win.document.images]
    if (images.every(img => img.complete)) window.setTimeout(go, 50)
    else Promise.all(images.map(img => new Promise(resolve => { img.onload = img.onerror = resolve }))).then(go)
  }

  /**
   * Letter pages, drawn from the page as pictures. Page breaks fall between
   * paragraphs, tables and pictures, so no line is cut in half.
   */
  const makePdf = async (report: (progress: number, label?: string) => void) => {
    report(0.1, 'Laying out the pages…')
    const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')])
    const WIDTH = 624
    const holder = document.createElement('div')
    holder.style.cssText = `position:fixed;left:-20000px;top:0;width:${WIDTH}px;background:#fff`
    holder.className = 'spyda-doc'
    holder.innerHTML = exportHtml()
    document.body.append(holder)
    try {
      await Promise.all([...holder.querySelectorAll('img')].map(img => (img.complete ? null : new Promise(resolve => { img.onload = img.onerror = resolve }))))
      const scale = 2
      const canvas = await html2canvas(holder, { scale, backgroundColor: '#ffffff', useCORS: true, windowWidth: WIDTH, onclone: (_doc, el) => { el.style.left = '0px' } })
      report(0.6, 'Making the PDF…')
      const pdf = new jsPDF({ unit: 'pt', format: 'letter', compress: true })
      const margin = 54
      const contentW = pdf.internal.pageSize.getWidth() - margin * 2
      const contentH = pdf.internal.pageSize.getHeight() - margin * 2
      const pagePx = (contentH / contentW) * WIDTH
      // Safe places to break: the bottom of every block and of every table row.
      const top = holder.getBoundingClientRect().top
      const breaks = [...holder.querySelectorAll(':scope > *, tr, li')].map(el => el.getBoundingClientRect().bottom - top).sort((a, b) => a - b)
      const total = holder.scrollHeight
      let y = 0
      let first = true
      while (y < total - 1) {
        let end = Math.min(total, y + pagePx)
        if (end < total) { const fit = breaks.filter(b => b > y + pagePx * 0.5 && b <= y + pagePx); if (fit.length) end = fit[fit.length - 1] }
        const slice = document.createElement('canvas')
        slice.width = canvas.width
        slice.height = Math.ceil((end - y) * scale)
        const ctx = slice.getContext('2d')!
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, slice.width, slice.height)
        ctx.drawImage(canvas, 0, Math.floor(y * scale), canvas.width, slice.height, 0, 0, canvas.width, slice.height)
        if (!first) pdf.addPage()
        pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', margin, margin, contentW, ((end - y) / WIDTH) * contentW)
        first = false
        y = end
      }
      report(1)
      return pdf.output('blob')
    } finally { holder.remove() }
  }

  const slug = (name.trim() || 'Untitled document').replace(/[\\/:*?"<>|]+/g, ' ').trim()
  const exportAs = (kind: 'docx' | 'pdf' | 'html' | 'md' | 'txt') => {
    void save()
    const labels = { docx: 'Word (.docx)', pdf: 'PDF', html: 'Web page (.html)', md: 'Markdown (.md)', txt: 'Plain text (.txt)' }
    void download({
      name: `${slug}.${kind}`,
      kind: 'file',
      project: `drive:${item.id}`,
      compressible: false,
      title: `Download as ${labels[kind]}`,
      produce: async report => {
        if (kind === 'docx') { report(0.3, 'Writing the Word file…'); return htmlToDocx(exportHtml(), name) }
        if (kind === 'pdf') return makePdf(report)
        if (kind === 'html') return new Blob([pageDocument(exportHtml())], { type: 'text/html' })
        if (kind === 'md') return new Blob([htmlToMarkdown(exportHtml())], { type: 'text/markdown' })
        return new Blob([editor.current?.innerText ?? ''], { type: 'text/plain' })
      },
    })
  }

  const commitName = () => {
    const next = name.trim() || 'Untitled document'
    setName(next)
    if (next !== item.name) updateItem(item.id, { name: next })
    document.title = `${next} · Spyda Docs`
  }
  useEffect(() => { document.title = `${item.name} · Spyda Docs`; return () => { document.title = 'Spyda' } }, [item.name])

  const done = () => { void save().then(() => navigate(item.parentId ? `/drive/folder/${item.parentId}` : '/drive')) }

  const scrollToHeading = (index: number) => {
    const el = editor.current?.querySelectorAll('h1, h2, h3')[index]
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const pickedWidth = (fraction: number | null) => {
    if (!picked) return
    if (fraction === null) { picked.remove(); setPicked(null); setPickedBox(null) }
    else { picked.setAttribute('width', String(Math.round(624 * fraction))); picked.style.removeProperty('width'); picked.style.removeProperty('height'); window.setTimeout(() => setPickedBox(picked.getBoundingClientRect()), 0) }
    changed()
  }

  /** Spyda AI: the document (and selection) out as HTML, edits back in through the editor so Undo reverses them. */
  const assist = useToolAssist(async (instruction, attached) => {
    const root = editor.current
    if (!root || !loaded) throw new Error('The document is still opening.')
    const pictures: string[] = []
    const range = savedRange.current && root.contains(range0(savedRange.current)) ? savedRange.current : null
    const selected = range && !range.collapsed ? (() => { const holder = document.createElement('div'); holder.append(range.cloneContents()); return holder.innerHTML })() : ''
    const documentHtml = tokenizePictures(cleanHtml(), pictures).html
    const selectionHtml = selected ? tokenizePictures(selected, pictures).html : ''
    const result = await requestToolAssist(
      'doc',
      { instruction, document: { title: name, html: documentHtml, selection: selectionHtml, empty: blank }, attached },
      await spydaRequestHeaders({ openai: '', groq: '' }, pickedModel('tools')),
    )
    const { edits, skipped } = readDocEdits(result.operations, Boolean(selectionHtml))
    let applied = 0
    for (const edit of edits) {
      const html = sanitizeHtml(restorePictures(placeReferencePictures(edit.html, result.pictures, pictures), pictures))
      if (!html) continue
      root.focus()
      const selection = window.getSelection()
      const target = document.createRange()
      if (edit.mode === 'replaceDocument') target.selectNodeContents(root)
      else if (edit.mode === 'append' || !range || !root.contains(range0(range))) { target.selectNodeContents(root); target.collapse(false) }
      else { target.setStart(range.startContainer, range.startOffset); target.setEnd(range.endContainer, range.endOffset); if (edit.mode === 'insert') target.collapse(false) }
      selection?.removeAllRanges()
      selection?.addRange(target)
      exec('insertHTML', html)
      applied++
    }
    if (applied) changed()
    return { text: `${result.reply}${skippedNote(applied, skipped + edits.length - applied, result.operations.length > 0)}`, by: result.by }
  }, 'Spyda AI could not change the document.')

  return (
    <main className="mac-ui flex h-[100dvh] flex-col overflow-hidden text-foreground">
      <style>{DOC_CSS}</style>
      <input ref={pictureInput} type="file" accept="image/*" className="hidden" onChange={event => { const file = event.target.files?.[0]; if (file) void insertPicture(file); event.target.value = '' }} />

      {/* Top bar */}
      <header className="mac-menubar flex h-14 shrink-0 items-center gap-1.5 border-b border-white/[0.06] px-2 sm:gap-2 sm:px-3">
        <button type="button" onClick={done} aria-label="Back to Drive" title="Back to Drive" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-white/[0.08]"><AppMark kind="doc" size={26} /></button>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-w-0 items-center gap-1">
            <input value={name} onChange={event => setName(event.target.value)} onBlur={commitName} onKeyDown={event => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur() }} aria-label="Document name" className="h-7 min-w-0 max-w-[420px] flex-1 truncate rounded-md bg-transparent px-1.5 text-[15px] font-medium outline-none hover:bg-white/[0.05] focus:bg-white/[0.07]" />
            <button type="button" onClick={() => { const next = !starred; setStarred(next); updateItem(item.id, { starred: next }, false) }} aria-label={starred ? 'Remove from Starred' : 'Add to Starred'} title={starred ? 'Remove from Starred' : 'Add to Starred'} className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-white/[0.08] ${starred ? 'text-primary' : 'text-muted-foreground'}`}><Star className="h-4 w-4" /></button>
            <SaveState state={saveState} />
          </div>
          <span className="hidden px-1.5 text-[11px] text-muted-foreground sm:block">Spyda Docs · {words.toLocaleString()} word{words === 1 ? '' : 's'}</span>
        </div>
        <ToolAssistButton open={assistOpen} busy={assist.busy} onClick={() => setAssistOpen(open => !open)} />
        <button type="button" onClick={() => setFindOpen(open => !open)} aria-label="Find and replace" title="Find and replace (Ctrl+F)" className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-white/[0.08] sm:flex"><Search className="h-4 w-4" /></button>
        <SpydaSelect
          ariaLabel="Download"
          value={'' as string}
          placeholder="Download"
          onChange={value => exportAs(value as 'docx')}
          options={[
            { value: 'docx', label: 'Microsoft Word', hint: '.docx' },
            { value: 'pdf', label: 'PDF document', hint: '.pdf' },
            { value: 'html', label: 'Web page', hint: '.html' },
            { value: 'md', label: 'Markdown', hint: '.md' },
            { value: 'txt', label: 'Plain text', hint: '.txt' },
          ]}
          menuWidth={230}
          className="h-9 shrink-0 rounded-lg bg-primary px-3 text-[12px] font-semibold text-primary-foreground hover:bg-primary/90 [&_span]:text-primary-foreground"
        />
        <button type="button" onClick={done} aria-label="Done" title="Save and go back to Drive" className="spyda-glass inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-semibold hover:bg-white/[0.08] sm:px-3"><LogOut className="h-4 w-4" /> <span className="hidden sm:inline">Done</span></button>
      </header>

      {/* Toolbar */}
      <div className="mac-toolbar shrink-0 border-b border-white/[0.06] px-2 py-1.5 lg:px-3">
        <div className="mx-auto flex w-fit max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-white/[0.07] bg-white/[0.04] px-1.5 py-1 [scrollbar-width:none]">
          <ToolButton label="Undo (Ctrl+Z)" onClick={() => run(() => exec('undo'))}><Undo2 className="h-4 w-4" /></ToolButton>
          <ToolButton label="Redo (Ctrl+Y)" onClick={() => run(() => exec('redo'))}><Redo2 className="h-4 w-4" /></ToolButton>
          <ToolButton label="Print (Ctrl+P)" onClick={printDoc}><Printer className="h-4 w-4" /></ToolButton>
          <Divider />
          <SpydaSelect ariaLabel="Text style" value={format.block} onChange={setBlock} options={BLOCKS} menuWidth={180} className="h-8 w-[118px] shrink-0 rounded-md bg-transparent px-2 text-[12px] hover:bg-white/[0.08]" />
          <Divider />
          <SpydaSelect ariaLabel="Font" value={FONTS.includes(format.font) ? format.font : 'Arial'} onChange={setFont} onOpen={loadFontPreviews} options={FONTS.map(font => ({ value: font, label: font, style: { fontFamily: previewFamily(font) } }))} menuWidth={200} className="h-8 w-[112px] shrink-0 rounded-md bg-transparent px-2 text-[12px] hover:bg-white/[0.08]" />
          <Divider />
          <ToolButton label="Smaller text" onClick={() => stepSize(-1)}><span className="text-[16px] leading-none">−</span></ToolButton>
          <SpydaSelect ariaLabel="Font size" value={SIZES.includes(format.size) ? format.size : (SIZES.find(size => size >= format.size) ?? 11)} onChange={setSize} options={SIZES.map(size => ({ value: size, label: String(size) }))} menuWidth={90} className="h-8 w-[52px] shrink-0 justify-center rounded-md border border-white/[0.1] bg-transparent px-1.5 text-[12px] hover:bg-white/[0.08]" />
          <ToolButton label="Bigger text" onClick={() => stepSize(1)}><Plus className="h-3.5 w-3.5" /></ToolButton>
          <Divider />
          <ToolButton label="Bold (Ctrl+B)" active={format.bold} onClick={() => run(() => exec('bold'))}><TextBold className="h-4 w-4" /></ToolButton>
          <ToolButton label="Italic (Ctrl+I)" active={format.italic} onClick={() => run(() => exec('italic'))}><TextItalic className="h-4 w-4" /></ToolButton>
          <ToolButton label="Underline (Ctrl+U)" active={format.underline} onClick={() => run(() => exec('underline'))}><TextUnderline className="h-4 w-4" /></ToolButton>
          <ToolButton label="Strikethrough" active={format.strike} onClick={() => run(() => exec('strikeThrough'))}><TextStrike className="h-4 w-4" /></ToolButton>
          <span className="flex shrink-0 items-center px-1" onMouseDown={() => { const selection = window.getSelection(); if (selection?.rangeCount && editor.current?.contains(selection.anchorNode)) savedRange.current = selection.getRangeAt(0).cloneRange() }}>
            <ColorSwatch value="#202124" label="Text colour" size={22} onChange={hex => run(() => withCss(() => exec('foreColor', hex ?? '#202124')))} />
          </span>
          <span className="flex shrink-0 items-center gap-1 px-1" title="Highlight colour" onMouseDown={() => { const selection = window.getSelection(); if (selection?.rangeCount && editor.current?.contains(selection.anchorNode)) savedRange.current = selection.getRangeAt(0).cloneRange() }}>
            <PaintRoller className="h-3.5 w-3.5 text-muted-foreground" />
            <ColorSwatch value="#FFF59D" label="Highlight colour" allowNone size={22} onChange={hex => run(() => withCss(() => exec('hiliteColor', hex ?? 'transparent')))} />
          </span>
          <Divider />
          <ToolButton label="Insert link (Ctrl+K)" onClick={insertLink}><Link className="h-4 w-4" /></ToolButton>
          <ToolButton label="Insert picture" onClick={() => pictureInput.current?.click()}><ImagePlus className="h-4 w-4" /></ToolButton>
          <ToolButton label="Insert table" onClick={event => {
            const box = event.currentTarget.getBoundingClientRect()
            setMenu({ at: { x: box.left, y: box.bottom + 6 }, entries: [], width: 220 })
          }}><Glyph kind="table" /></ToolButton>
          <ToolButton label="Horizontal line" onClick={() => run(() => exec('insertHorizontalRule'))}><Glyph kind="rule" /></ToolButton>
          <Divider />
          <ToolButton label="Align left" active={format.align === 'left'} onClick={() => run(() => exec('justifyLeft'))}><Glyph kind="left" /></ToolButton>
          <ToolButton label="Align centre" active={format.align === 'center'} onClick={() => run(() => exec('justifyCenter'))}><Glyph kind="center" /></ToolButton>
          <ToolButton label="Align right" active={format.align === 'right'} onClick={() => run(() => exec('justifyRight'))}><Glyph kind="right" /></ToolButton>
          <ToolButton label="Justify" active={format.align === 'justify'} onClick={() => run(() => exec('justifyFull'))}><Glyph kind="justify" /></ToolButton>
          <Divider />
          <ToolButton label="Checklist" active={format.check} onClick={toggleChecklist}><Glyph kind="checklist" /></ToolButton>
          <ToolButton label="Bulleted list (Ctrl+Shift+8)" active={format.ul} onClick={() => run(() => exec('insertUnorderedList'))}><Glyph kind="bullets" /></ToolButton>
          <ToolButton label="Numbered list (Ctrl+Shift+7)" active={format.ol} onClick={() => run(() => exec('insertOrderedList'))}><Glyph kind="numbers" /></ToolButton>
          <ToolButton label="Decrease indent" onClick={() => run(() => exec('outdent'))}><Glyph kind="outdent" /></ToolButton>
          <ToolButton label="Increase indent" onClick={() => run(() => exec('indent'))}><Glyph kind="indent" /></ToolButton>
          <Divider />
          <ToolButton label="Clear formatting" onClick={() => run(() => { exec('removeFormat'); exec('unlink') })}><Eraser className="h-4 w-4" /></ToolButton>
        </div>
      </div>

      <div className="mac-workspace flex min-h-0 flex-1">
        {/* Outline */}
        <aside className="mac-sidebar hidden w-[230px] shrink-0 flex-col overflow-y-auto px-3 py-4 xl:flex">
          <h2 className="px-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Outline</h2>
          {headings.length ? (
            <nav className="mt-3 flex flex-col gap-0.5">
              {headings.map(heading => (
                <button key={heading.index} type="button" onClick={() => scrollToHeading(heading.index)} className="truncate rounded-md px-2 py-1.5 text-left text-[12px] text-foreground/80 hover:bg-white/[0.06] hover:text-foreground" style={{ paddingLeft: 8 + (heading.level - 1) * 12, fontWeight: heading.level === 1 ? 600 : 400 }}>{heading.text}</button>
              ))}
            </nav>
          ) : <p className="mt-3 px-2 text-[12px] leading-5 text-muted-foreground">Headings you add show up here, so you can jump between sections.</p>}
        </aside>

        {/* The page */}
        <section ref={scroller} className="mac-window relative min-h-0 min-w-0 flex-1 overflow-y-auto slim-scroll bg-[#1b1c20]">
          <div className="mx-auto my-3 w-[calc(100%-16px)] max-w-[816px] rounded-[6px] bg-white shadow-[0_10px_40px_-12px_rgba(0,0,0,0.7)] sm:my-6">
            <div className="relative px-5 py-8 sm:px-[72px] sm:py-[72px] md:px-[96px]">
              {!loaded ? <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-[#9aa0a6]" /></div> : null}
              <div
                ref={editor}
                className={`spyda-doc min-h-[60vh] ${blank ? 'is-blank' : ''}`}
                data-placeholder="Start writing…"
                contentEditable={loaded}
                suppressContentEditableWarning
                spellCheck
                role="textbox"
                aria-multiline="true"
                aria-label="Document"
                onInput={changed}
                onKeyDown={onKeyDown}
                onPaste={onPaste}
                onClick={onPageClick}
                onContextMenu={onContextMenu}
                onDrop={event => { const files = [...event.dataTransfer.files].filter(file => file.type.startsWith('image/')); if (files.length) { event.preventDefault(); for (const file of files) void insertPicture(file) } }}
                style={{ position: 'relative' }}
              />
            </div>
          </div>
          <div className="h-16" />
        </section>
        <ToolAssistPanel open={assistOpen} onClose={() => setAssistOpen(false)} assist={assist} copy={ASSIST_COPY} blank={blank} context={hasSelection ? 'Working on your selection' : 'Working on the whole document'} />
      </div>

      {/* Picture size bar */}
      {picked && pickedBox ? (
        <div className="fixed z-50 flex items-center gap-1 rounded-full border border-white/[0.1] bg-[#17181c] p-1 text-[12px] shadow-2xl" style={{ left: Math.max(8, pickedBox.left), top: Math.max(64, pickedBox.top - 44) }}>
          {([['Small', 0.33], ['Medium', 0.6], ['Full width', 1]] as const).map(([label, fraction]) => <button key={label} type="button" onMouseDown={event => event.preventDefault()} onClick={() => pickedWidth(fraction)} className="h-7 rounded-full px-3 hover:bg-white/[0.1]">{label}</button>)}
          <button type="button" onMouseDown={event => event.preventDefault()} onClick={() => pickedWidth(null)} aria-label="Remove picture" className="flex h-7 w-7 items-center justify-center rounded-full text-red-300 hover:bg-white/[0.1]"><Trash2 className="h-3.5 w-3.5" /></button>
        </div>
      ) : null}

      {findOpen ? <FindBar editor={editor} onClose={() => setFindOpen(false)} onChange={changed} /> : null}

      {menu ? (
        menu.entries.length ? <PopMenu at={menu.at} entries={menu.entries} onClose={() => setMenu(null)} /> : <TablePickerMenu at={menu.at} onClose={() => setMenu(null)} onPick={(rows, cols) => { setMenu(null); insertTable(rows, cols) }} />
      ) : null}
      {tableMenu ? (
        <PopMenu at={tableMenu} onClose={() => setTableMenu(null)} entries={[
          { label: 'Insert row above', onClick: () => tableAction('row-above') },
          { label: 'Insert row below', onClick: () => tableAction('row-below') },
          { label: 'Insert column left', onClick: () => tableAction('col-left') },
          { label: 'Insert column right', onClick: () => tableAction('col-right') },
          'divider',
          { label: 'Delete row', onClick: () => tableAction('del-row') },
          { label: 'Delete column', onClick: () => tableAction('del-col') },
          { label: 'Delete table', danger: true, icon: <Trash2 />, onClick: () => tableAction('del-table') },
        ]} />
      ) : null}
      {dialog}
    </main>
  )
}

function TablePickerMenu({ at, onPick, onClose }: { at: { x: number; y: number }; onPick: (rows: number, cols: number) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const down = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) onClose() }
    const timer = window.setTimeout(() => window.addEventListener('pointerdown', down), 0)
    return () => { window.clearTimeout(timer); window.removeEventListener('pointerdown', down) }
  }, [onClose])
  return <div ref={ref} className="fixed z-[300] rounded-xl border border-white/[0.1] bg-[#17181c] shadow-2xl" style={{ left: Math.min(at.x, window.innerWidth - 230), top: at.y }} onMouseDown={event => event.preventDefault()}><TablePicker onPick={onPick} /></div>
}

function LinkDialog({ initialUrl, initialText, onSubmit, onRemove, onClose }: { initialUrl: string; initialText: string; onSubmit: (url: string, text: string) => void; onRemove?: () => void; onClose: () => void }) {
  const [url, setUrl] = useState(initialUrl)
  const [text, setText] = useState(initialText)
  const submit = () => { if (url.trim()) { onSubmit(url.trim(), text.trim()); onClose() } }
  return (
    <Dialog title={initialUrl ? 'Edit link' : 'Insert link'} onClose={onClose} footer={<>{onRemove ? <button type="button" className={`${buttonClass.ghost} mr-auto`} onClick={() => { onRemove(); onClose() }}>Remove link</button> : null}<button type="button" className={buttonClass.ghost} onClick={onClose}>Cancel</button><button type="button" className={buttonClass.primary} disabled={!url.trim()} onClick={submit}>Apply</button></>}>
      <label className="block text-[12px] text-muted-foreground">Text<input value={text} onChange={event => setText(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-[14px] text-foreground outline-none focus:border-primary/60" /></label>
      <label className="mt-3 block text-[12px] text-muted-foreground">Link<input autoFocus value={url} onChange={event => setUrl(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') submit() }} placeholder="https://" className="mt-1.5 h-10 w-full rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-[14px] text-foreground outline-none focus:border-primary/60" /></label>
    </Dialog>
  )
}

/** Find and replace: marks every match in the page and steps through them. */
function FindBar({ editor, onClose, onChange }: { editor: RefObject<HTMLDivElement | null>; onClose: () => void; onChange: () => void }) {
  const [query, setQuery] = useState('')
  const [replacement, setReplacement] = useState('')
  const [current, setCurrent] = useState(0)
  const [count, setCount] = useState(0)
  const [showReplace, setShowReplace] = useState(false)

  const clear = useCallback(() => { editor.current?.querySelectorAll('mark.find-hit').forEach(mark => { const parent = mark.parentNode; mark.replaceWith(...mark.childNodes); parent?.normalize() }) }, [editor])

  const mark = useCallback((text: string) => {
    clear()
    const root = editor.current
    if (!root || !text) { setCount(0); return [] as HTMLElement[] }
    const needle = text.toLowerCase()
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const nodes: Text[] = []
    while (walker.nextNode()) nodes.push(walker.currentNode as Text)
    const hits: HTMLElement[] = []
    for (const node of nodes) {
      let value = node.data.toLowerCase()
      let target: Text = node
      let at = value.indexOf(needle)
      while (at !== -1) {
        const match = target.splitText(at)
        const rest = match.splitText(text.length)
        const wrap = document.createElement('mark')
        wrap.className = 'find-hit'
        match.replaceWith(wrap)
        wrap.append(match)
        hits.push(wrap)
        target = rest
        value = rest.data.toLowerCase()
        at = value.indexOf(needle)
      }
    }
    setCount(hits.length)
    return hits
  }, [clear, editor])

  useEffect(() => {
    const hits = mark(query)
    setCurrent(0)
    hits[0]?.classList.add('is-current')
    hits[0]?.scrollIntoView({ block: 'center' })
  }, [mark, query])

  useEffect(() => clear, [clear])

  const step = (direction: 1 | -1) => {
    const hits = [...(editor.current?.querySelectorAll('mark.find-hit') ?? [])]
    if (!hits.length) return
    hits[current]?.classList.remove('is-current')
    const next = (current + direction + hits.length) % hits.length
    hits[next].classList.add('is-current')
    hits[next].scrollIntoView({ block: 'center', behavior: 'smooth' })
    setCurrent(next)
  }

  const replace = (everywhere: boolean) => {
    const hits = [...(editor.current?.querySelectorAll('mark.find-hit') ?? [])]
    const targets = everywhere ? hits : hits.slice(current, current + 1)
    for (const hit of targets) hit.replaceWith(document.createTextNode(replacement))
    editor.current?.normalize()
    onChange()
    const remaining = mark(query)
    const next = Math.min(current, Math.max(0, remaining.length - 1))
    remaining[next]?.classList.add('is-current')
    setCurrent(next)
  }

  return (
    <div className="fixed right-3 top-[112px] z-50 w-[min(360px,calc(100vw-24px))] rounded-xl border border-white/[0.1] bg-[#17181c] p-3 shadow-2xl">
      <div className="flex items-center gap-2">
        <input autoFocus value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') step(event.shiftKey ? -1 : 1); if (event.key === 'Escape') onClose() }} placeholder="Find in document" aria-label="Find" className="h-9 min-w-0 flex-1 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-[13px] outline-none focus:border-primary/60" />
        <span className="w-12 shrink-0 text-center text-[11px] text-muted-foreground">{count ? `${current + 1} of ${count}` : query ? '0' : ''}</span>
        <button type="button" onClick={() => step(-1)} aria-label="Previous match" className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-white/[0.08]"><ChevronDown className="h-4 w-4 rotate-180" /></button>
        <button type="button" onClick={() => step(1)} aria-label="Next match" className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-white/[0.08]"><ChevronDown className="h-4 w-4" /></button>
        <button type="button" onClick={onClose} aria-label="Close find" className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-white/[0.08]"><X className="h-4 w-4" /></button>
      </div>
      {showReplace ? (
        <div className="mt-2 flex items-center gap-2">
          <input value={replacement} onChange={event => setReplacement(event.target.value)} placeholder="Replace with" aria-label="Replace with" className="h-9 min-w-0 flex-1 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-[13px] outline-none focus:border-primary/60" />
          <button type="button" disabled={!count} onClick={() => replace(false)} className="h-8 rounded-md px-2.5 text-[12px] font-semibold hover:bg-white/[0.08] disabled:opacity-40">Replace</button>
          <button type="button" disabled={!count} onClick={() => replace(true)} className="h-8 rounded-md px-2.5 text-[12px] font-semibold text-primary hover:bg-white/[0.08] disabled:opacity-40">All</button>
        </div>
      ) : <button type="button" onClick={() => setShowReplace(true)} className="mt-2 inline-flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground"><Check className="h-3 w-3 opacity-0" />Replace…</button>}
    </div>
  )
}

