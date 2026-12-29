import SyncStatus from '../components/SyncStatus'
import { SecureImage, SecureVideo } from '../components/secure/SecureMedia'
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft, Check, ChevronRight, Clock, Copy, Download, FileUp, Folder, FolderMove, FolderOpen, FolderPlus, Grid2X2, HardDrive, Info, Loader2,
  MoreHorizontal, Pen, Plus, RotateCcw, Search, SortVertical, Star, Trash2, Upload, X, ExternalLink,
} from '../components/ui/icons'
import SpydaSelect from '../components/ui/SpydaSelect'
import { useDownload } from '../components/DownloadProvider'
import { AppMark, Dialog, ItemIcon, ItemThumb, NameDialog, PopMenu, buttonClass, fileFamily, relativeTime, useFileUrl, type MenuEntry } from '../components/drive/DriveUI'
import {
  DRIVE_UPDATED_EVENT, TRASH_DAYS, addStudioItem, copyItem, createDoc, createFolder, createSheet, deleteForever, editorPath, formatSize, kindLabel,
  markOpened, moveItems, pathTo, purgeOldTrash, readDrive, readFileBlob, restoreItems, syncStudio, trashItems, updateItem, descendants,
  type DriveItem,
} from '../lib/drive/store'
import { downloadPlan, gridPreview, importFiles } from '../lib/drive/actions'
import { makeWorkbook, parseCSV, sheetFromRows } from '../lib/drive/sheet-engine'
import { markdownToHtml, textToHtml } from '../lib/drive/sanitize'
import { makeDoc, saveDoc as saveStudioDoc, SIZES, studioReady } from '../lib/studio/model'
import { STUDIO_CSS } from '../lib/studio/style'

/**
 * Spyda Drive: every Doc, Sheet, Slides deck, ebook and uploaded file in one
 * place, in folders. Word, Excel and PowerPoint files dropped in here open for
 * editing in Spyda Docs, Sheets and Slides.
 */

type Section = 'home' | 'drive' | 'recent' | 'starred' | 'trash'
type SortKey = 'modified' | 'name' | 'size' | 'opened'
type TypeFilter = 'all' | 'doc' | 'sheet' | 'slides' | 'folder' | 'pdf' | 'image' | 'video'

const SECTIONS: Array<{ id: Section; label: string; icon: ReactNode }> = [
  { id: 'home', label: 'Home', icon: <HardDrive className="h-[18px] w-[18px]" /> },
  { id: 'drive', label: 'My Drive', icon: <Folder className="h-[18px] w-[18px]" /> },
  { id: 'recent', label: 'Recent', icon: <Clock className="h-[18px] w-[18px]" /> },
  { id: 'starred', label: 'Starred', icon: <Star className="h-[18px] w-[18px]" /> },
  { id: 'trash', label: 'Trash', icon: <Trash2 className="h-[18px] w-[18px]" /> },
]

const TYPE_FILTERS: Array<{ id: TypeFilter; label: string }> = [
  { id: 'all', label: 'All types' },
  { id: 'doc', label: 'Docs' },
  { id: 'sheet', label: 'Sheets' },
  { id: 'slides', label: 'Slides' },
  { id: 'folder', label: 'Folders' },
  { id: 'pdf', label: 'PDFs' },
  { id: 'image', label: 'Images' },
  { id: 'video', label: 'Videos' },
]

const DRAG_TYPE = 'application/x-spyda-drive'
const VIEW_KEY = 'spyda.drive.view'

const matchesType = (item: DriveItem, filter: TypeFilter) => {
  if (filter === 'all') return true
  const family = fileFamily(item)
  if (filter === 'slides') return family === 'slides' || family === 'ebook'
  return family === filter
}

function useDriveItems() {
  const [items, setItems] = useState<DriveItem[]>(() => { syncStudio(); return readDrive() })
  useEffect(() => {
    const refresh = () => setItems(readDrive())
    // Ebooks and slides load a moment after the list; then names, dates and thumbnails catch up.
    void studioReady().then(() => { syncStudio(); refresh(); return purgeOldTrash() })
    window.addEventListener(DRIVE_UPDATED_EVENT, refresh)
    window.addEventListener('storage', refresh)
    return () => { window.removeEventListener(DRIVE_UPDATED_EVENT, refresh); window.removeEventListener('storage', refresh) }
  }, [])
  return items
}

/** How much of this browser's storage Drive (and the rest of Spyda) is using. */
function useStorage(items: DriveItem[]) {
  const [estimate, setEstimate] = useState<{ usage: number; quota: number } | null>(null)
  useEffect(() => {
    let active = true
    void navigator.storage?.estimate?.().then(result => { if (active && result.quota) setEstimate({ usage: result.usage ?? 0, quota: result.quota }) }).catch(() => undefined)
    return () => { active = false }
  }, [items])
  return estimate
}

export default function Drive() {
  const navigate = useNavigate()
  const download = useDownload()
  const { folderId } = useParams<{ folderId: string }>()
  const [params, setParams] = useSearchParams()
  const items = useDriveItems()
  const storage = useStorage(items)
  const section: Section = folderId ? 'drive' : ((params.get('view') as Section) || 'home')
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  const [sort, setSort] = useState<SortKey>('modified')
  const [view, setView] = useState<'grid' | 'list'>(() => (window.localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'))
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; entries: MenuEntry[] } | null>(null)
  const [dialog, setDialog] = useState<ReactNode>(null)
  const [preview, setPreview] = useState<DriveItem | null>(null)
  const [toast, setToast] = useState<{ text: string; busy?: boolean; action?: { label: string; run: () => void } } | null>(null)
  const [dropping, setDropping] = useState(false)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement | null>(null)
  const folderInput = useRef<HTMLInputElement | null>(null)
  const searchInput = useRef<HTMLInputElement | null>(null)
  const lastClicked = useRef<string | null>(null)
  const toastTimer = useRef(0)
  const coarse = useMemo(() => window.matchMedia?.('(pointer: coarse)').matches ?? false, [])

  useEffect(() => { window.localStorage.setItem(VIEW_KEY, view) }, [view])
  useEffect(() => { setSelected(new Set()) }, [section, folderId, query])

  const say = useCallback((text: string, options: { busy?: boolean; action?: { label: string; run: () => void }; stay?: boolean } = {}) => {
    window.clearTimeout(toastTimer.current)
    setToast({ text, busy: options.busy, action: options.action })
    if (!options.busy && !options.stay) toastTimer.current = window.setTimeout(() => setToast(null), 5000)
  }, [])

  const folder = folderId ? items.find(item => item.id === folderId && item.kind === 'folder') ?? null : null
  useEffect(() => { if (folderId && !folder) navigate('/drive?view=drive', { replace: true }) }, [folder, folderId, navigate])
  const currentParent = section === 'drive' ? folder?.id ?? null : null
  const breadcrumbs = useMemo(() => pathTo(items, folder?.id ?? null), [items, folder])

  const live = useMemo(() => items.filter(item => !item.trashedAt), [items])

  const sorter = useCallback((a: DriveItem, b: DriveItem) => {
    if (sort !== 'opened' && (a.kind === 'folder') !== (b.kind === 'folder')) return a.kind === 'folder' ? -1 : 1
    if (sort === 'name') return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    if (sort === 'size') return (b.size ?? 0) - (a.size ?? 0)
    if (sort === 'opened') return (b.openedAt ?? b.updatedAt).localeCompare(a.openedAt ?? a.updatedAt)
    return b.updatedAt.localeCompare(a.updatedAt)
  }, [sort])

  const visible = useMemo(() => {
    let list: DriveItem[]
    const q = query.trim().toLowerCase()
    if (q) list = live.filter(item => item.name.toLowerCase().includes(q) || item.preview?.toLowerCase().includes(q))
    else if (section === 'drive') list = live.filter(item => item.parentId === currentParent)
    else if (section === 'recent') list = live.filter(item => item.kind !== 'folder').sort((a, b) => (b.openedAt ?? b.updatedAt).localeCompare(a.openedAt ?? a.updatedAt))
    else if (section === 'starred') list = live.filter(item => item.starred)
    else if (section === 'trash') {
      // Show what was trashed, not everything inside a trashed folder.
      const trashed = items.filter(item => item.trashedAt)
      const trashedIds = new Set(trashed.map(item => item.id))
      list = trashed.filter(item => !item.parentId || !trashedIds.has(item.parentId)).sort((a, b) => (b.trashedAt ?? '').localeCompare(a.trashedAt ?? ''))
    } else list = live.filter(item => item.kind !== 'folder').sort((a, b) => (b.openedAt ?? b.updatedAt).localeCompare(a.openedAt ?? a.updatedAt)).slice(0, 12)
    list = list.filter(item => matchesType(item, typeFilter))
    if (section !== 'recent' && section !== 'home' && section !== 'trash') list = [...list].sort(sorter)
    return list
  }, [currentParent, items, live, query, section, sorter, typeFilter])

  const folders = visible.filter(item => item.kind === 'folder')
  const files = visible.filter(item => item.kind !== 'folder')
  const homeFolders = useMemo(() => live.filter(item => item.kind === 'folder' && item.parentId === null).sort(sorter).slice(0, 8), [live, sorter])

  const goSection = (id: Section) => { setQuery(''); navigate(id === 'home' ? '/drive' : `/drive?view=${id}`) }
  const openFolder = (id: string) => { setQuery(''); navigate(`/drive/folder/${id}`) }

  /* ── opening and creating ────────────────────────────────────────── */

  const open = useCallback((item: DriveItem) => {
    if (item.trashedAt) { say('Restore this file from the trash to open it.'); return }
    if (item.kind === 'folder') { openFolder(item.id); return }
    markOpened(item.id)
    const path = editorPath(item)
    if (path) navigate(path)
    else setPreview(item)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate, say])

  const createNew = useCallback(async (kind: 'doc' | 'sheet' | 'slides' | 'folder', parentId = currentParent) => {
    if (kind === 'folder') {
      setDialog(<NameDialog title="New folder" initial="Untitled folder" action="Create" onClose={() => setDialog(null)} onSubmit={name => { createFolder(name, parentId); say(`Folder “${name}” created`) }} />)
      return
    }
    if (kind === 'doc') { const item = await createDoc('Untitled document', parentId); markOpened(item.id); navigate(`/docs/${item.id}`); return }
    if (kind === 'sheet') { const workbook = makeWorkbook(); const item = await createSheet('Untitled spreadsheet', parentId, workbook, gridPreview(workbook)); markOpened(item.id); navigate(`/sheets/${item.id}`); return }
    const doc = saveStudioDoc({ ...makeDoc('presentation', SIZES.presentation[0]), title: 'Untitled presentation' })
    const item = addStudioItem(doc.id, parentId)
    if (item) markOpened(item.id)
    navigate(`/studio/${doc.id}?from=drive`)
  }, [currentParent, navigate, say])

  // ?new=doc|sheet|slides from the workspace or the editors.
  useEffect(() => {
    const kind = params.get('new')
    if (kind === 'doc' || kind === 'sheet' || kind === 'slides') { setParams({}, { replace: true }); void createNew(kind, null) }
  }, [createNew, params, setParams])

  const upload = useCallback(async (list: File[], parentId = currentParent) => {
    if (!list.length) return
    say(`Uploading ${list.length} file${list.length === 1 ? '' : 's'}…`, { busy: true })
    try {
      const results = await importFiles(list, parentId, (done, total) => say(`Uploading ${done} of ${total}…`, { busy: true }))
      const notes = results.map(result => result.note).filter(Boolean)
      const converted = results.filter(result => result.converted).length
      if (results.length === 1 && !notes.length) {
        const only = results[0].item
        say(converted ? `${only.name} is ready to edit in ${kindLabel(only)}` : `${only.name} uploaded`, { action: { label: 'Open', run: () => open(only) } })
      } else say(notes.length ? notes.join(' ') : `${results.length} files uploaded${converted ? `, ${converted} ready to edit` : ''}`, { stay: notes.length > 0 })
    } catch (error) {
      say(error instanceof Error ? error.message : 'The upload did not finish.')
    }
  }, [currentParent, open, say])

  /* ── actions ─────────────────────────────────────────────────────── */

  const doDownload = useCallback((item: DriveItem) => {
    const plan = downloadPlan(item)
    if (!plan) return
    void download({ name: plan.name, kind: 'file', project: `drive:${item.id}`, compressible: false, title: `Download ${item.name}`, produce: async report => { report(0.2, 'Getting your file ready…'); const blob = await plan.produce(); report(1); return blob } })
  }, [download])

  const rename = useCallback((item: DriveItem) => {
    setDialog(<NameDialog title="Rename" initial={item.name} action="Rename" onClose={() => setDialog(null)} onSubmit={name => updateItem(item.id, { name })} />)
  }, [])

  const toTrash = useCallback((ids: string[]) => {
    if (!ids.length) return
    trashItems(ids)
    setSelected(new Set())
    say(ids.length === 1 ? 'Moved to trash' : `${ids.length} items moved to trash`, { action: { label: 'Undo', run: () => { restoreItems(ids); say('Restored') } } })
  }, [say])

  const restore = useCallback((ids: string[]) => {
    restoreItems(ids)
    setSelected(new Set())
    say(ids.length === 1 ? 'Restored' : `${ids.length} items restored`)
  }, [say])

  const removeForever = useCallback((ids: string[]) => {
    if (!ids.length) return
    const names = ids.length === 1 ? `“${items.find(item => item.id === ids[0])?.name ?? 'this item'}”` : `${ids.length} items`
    setDialog(
      <Dialog title="Delete forever?" onClose={() => setDialog(null)} footer={<><button type="button" className={buttonClass.ghost} onClick={() => setDialog(null)}>Cancel</button><button type="button" className={buttonClass.danger} onClick={() => { setDialog(null); void deleteForever(ids).then(() => { setSelected(new Set()); say('Deleted forever') }) }}>Delete forever</button></>}>
        <p className="text-[13px] leading-6 text-muted-foreground">{names} will be deleted for good, on every device you use, with everything inside. This cannot be undone.</p>
      </Dialog>,
    )
  }, [items, say])

  const emptyTrash = useCallback(() => removeForever(items.filter(item => item.trashedAt).map(item => item.id)), [items, removeForever])

  const toggleStar = useCallback((ids: string[]) => {
    const targets = items.filter(item => ids.includes(item.id))
    const star = targets.some(item => !item.starred)
    for (const item of targets) updateItem(item.id, { starred: star }, false)
    say(star ? 'Added to Starred' : 'Removed from Starred')
  }, [items, say])

  const duplicate = useCallback(async (item: DriveItem) => {
    const copy = await copyItem(item.id)
    if (copy) say(`Made “${copy.name}”`)
  }, [say])

  const moveDialog = useCallback((ids: string[]) => {
    setDialog(<MoveDialog items={items} ids={ids} onClose={() => setDialog(null)} onMove={target => { const moved = moveItems(ids, target); setSelected(new Set()); say(moved ? `Moved to ${target ? items.find(item => item.id === target)?.name : 'My Drive'}` : 'A folder cannot go inside itself.') }} />)
  }, [items, say])

  const details = useCallback((item: DriveItem) => {
    setDialog(<DetailsDialog item={item} items={items} onClose={() => setDialog(null)} />)
  }, [items])

  const entriesFor = useCallback((item: DriveItem): MenuEntry[] => {
    if (item.trashedAt) {
      return [
        { label: 'Restore', icon: <RotateCcw />, onClick: () => restore([item.id]) },
        { label: 'Delete forever', icon: <Trash2 />, danger: true, onClick: () => removeForever([item.id]) },
      ]
    }
    const path = editorPath(item)
    return [
      { label: item.kind === 'folder' ? 'Open' : path ? `Open in ${kindLabel(item)}` : 'Preview', icon: <FolderOpen />, onClick: () => open(item) },
      ...(path ? [{ label: 'Open in new tab', icon: <ExternalLink />, onClick: () => { markOpened(item.id); window.open(path, '_blank', 'noopener') } }] : []),
      'divider',
      { label: 'Download', icon: <Download />, onClick: () => doDownload(item) },
      { label: 'Rename', icon: <Pen />, onClick: () => rename(item), hint: 'F2' },
      ...(item.kind !== 'folder' ? [{ label: 'Make a copy', icon: <Copy />, onClick: () => void duplicate(item) }] : []),
      'divider',
      { label: 'Move to', icon: <FolderMove />, onClick: () => moveDialog([item.id]) },
      { label: item.starred ? 'Remove from Starred' : 'Add to Starred', icon: <Star />, onClick: () => toggleStar([item.id]) },
      { label: 'Details', icon: <Info />, onClick: () => details(item) },
      'divider',
      { label: 'Move to trash', icon: <Trash2 />, danger: true, onClick: () => toTrash([item.id]), hint: 'Del' },
    ]
  }, [details, doDownload, duplicate, moveDialog, open, removeForever, rename, restore, toTrash, toggleStar])

  const showMenu = (event: ReactMouseEvent, item: DriveItem) => {
    event.preventDefault()
    event.stopPropagation()
    if (!selected.has(item.id)) setSelected(new Set([item.id]))
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
    const at = event.type === 'contextmenu' ? { x: event.clientX, y: event.clientY } : { x: box.right - 230, y: box.bottom + 4 }
    setMenu({ at, entries: entriesFor(item) })
  }

  const newMenu = (event: ReactMouseEvent) => {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
    const below = box.bottom + 280 < window.innerHeight
    setMenu({
      at: { x: box.left, y: below ? box.bottom + 6 : box.top - 6 },
      entries: [
        { label: 'New folder', icon: <FolderPlus />, onClick: () => void createNew('folder') },
        'divider',
        { label: 'File upload', icon: <FileUp />, onClick: () => fileInput.current?.click() },
        { label: 'Folder upload', icon: <Upload />, onClick: () => folderInput.current?.click() },
        'divider',
        { label: 'Spyda Docs', icon: <AppMark kind="doc" size={16} />, onClick: () => void createNew('doc') },
        { label: 'Spyda Sheets', icon: <AppMark kind="sheet" size={16} />, onClick: () => void createNew('sheet') },
        { label: 'Spyda Slides', icon: <AppMark kind="slides" size={16} />, onClick: () => void createNew('slides') },
      ],
    })
  }

  /* ── selection ───────────────────────────────────────────────────── */

  const onItemClick = (event: ReactMouseEvent, item: DriveItem) => {
    if (coarse && !event.ctrlKey && !event.metaKey && !event.shiftKey && !selected.size) { open(item); return }
    const next = new Set(event.ctrlKey || event.metaKey || (coarse && selected.size) ? selected : [])
    if (event.shiftKey && lastClicked.current) {
      const order = visible.map(entry => entry.id)
      const a = order.indexOf(lastClicked.current), b = order.indexOf(item.id)
      if (a !== -1 && b !== -1) for (const id of order.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(id)
    } else if (next.has(item.id) && (event.ctrlKey || event.metaKey || coarse)) next.delete(item.id)
    else next.add(item.id)
    lastClicked.current = item.id
    setSelected(next)
  }

  const selectedItems = visible.filter(item => selected.has(item.id))

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (target.closest('input, textarea, [contenteditable="true"]') || dialog || preview) return
      if (event.key === '/' ) { event.preventDefault(); searchInput.current?.focus(); return }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') { event.preventDefault(); setSelected(new Set(visible.map(item => item.id))); return }
      if (event.key === 'Escape') setSelected(new Set())
      if (!selectedItems.length) return
      if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); if (section === 'trash') removeForever(selectedItems.map(item => item.id)); else toTrash(selectedItems.map(item => item.id)) }
      if (event.key === 'Enter' && selectedItems.length === 1) open(selectedItems[0])
      if (event.key === 'F2' && selectedItems.length === 1) { event.preventDefault(); rename(selectedItems[0]) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dialog, open, preview, removeForever, rename, section, selectedItems, toTrash, visible])

  /* ── dragging ────────────────────────────────────────────────────── */

  const onDragStart = (event: ReactDragEvent, item: DriveItem) => {
    const ids = selected.has(item.id) ? [...selected] : [item.id]
    if (!selected.has(item.id)) setSelected(new Set([item.id]))
    event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(ids))
    event.dataTransfer.effectAllowed = 'move'
  }

  const dropProps = (target: string | null) => ({
    onDragOver: (event: ReactDragEvent) => {
      if (!event.dataTransfer.types.includes(DRAG_TYPE) && !event.dataTransfer.types.includes('Files')) return
      event.preventDefault(); event.stopPropagation()
      setDropTarget(target ?? 'root')
    },
    onDragLeave: () => setDropTarget(current => (current === (target ?? 'root') ? null : current)),
    onDrop: (event: ReactDragEvent) => {
      event.preventDefault(); event.stopPropagation()
      setDropTarget(null); setDropping(false)
      const raw = event.dataTransfer.getData(DRAG_TYPE)
      if (raw) {
        const ids = (JSON.parse(raw) as string[]).filter(id => id !== target)
        const moved = moveItems(ids, target)
        if (moved) say(`Moved to ${target ? items.find(item => item.id === target)?.name : 'My Drive'}`)
        return
      }
      if (event.dataTransfer.files.length) void upload([...event.dataTransfer.files], target)
    },
  })

  const onPageDrop = (event: ReactDragEvent) => {
    event.preventDefault()
    setDropping(false)
    if (event.dataTransfer.files.length) void upload([...event.dataTransfer.files], section === 'drive' ? currentParent : null)
  }

  /* ── render ──────────────────────────────────────────────────────── */

  const title = query ? `Results for “${query}”` : section === 'drive' ? (folder?.name ?? 'My Drive') : SECTIONS.find(item => item.id === section)?.label ?? 'Drive'
  const emptyCopy: Record<Section, { title: string; body: string }> = {
    home: { title: 'Welcome to Spyda Drive', body: 'Make a Doc, Sheet or Slides deck, or drop in Word, Excel, PowerPoint, PDF and media files.' },
    drive: { title: folder ? 'This folder is empty' : 'Your Drive is empty', body: 'Drop files here, or use New to make a Doc, Sheet, Slides deck or folder.' },
    recent: { title: 'Nothing opened yet', body: 'Files you open or change show up here.' },
    starred: { title: 'No starred files', body: 'Star the files and folders you come back to, to find them here.' },
    trash: { title: 'Trash is empty', body: `Items you delete stay here for ${TRASH_DAYS} days before they are removed for good.` },
  }

  const card = (item: DriveItem) => (
    <div
      key={item.id}
      role="button"
      tabIndex={0}
      draggable={!item.trashedAt && !coarse}
      onDragStart={event => onDragStart(event, item)}
      onClick={event => onItemClick(event, item)}
      onDoubleClick={() => open(item)}
      onContextMenu={event => showMenu(event, item)}
      onKeyDown={event => { if (event.key === 'Enter') open(item) }}
      {...(item.kind === 'folder' && !item.trashedAt ? dropProps(item.id) : {})}
      className={`group relative flex cursor-default select-none flex-col overflow-hidden rounded-xl border text-left outline-none transition-[border-color,background-color,box-shadow] focus-visible:ring-2 focus-visible:ring-primary/60 ${selected.has(item.id) ? 'border-primary/60 bg-primary/[0.08]' : dropTarget === item.id ? 'border-primary bg-primary/[0.12]' : 'border-white/[0.08] bg-white/[0.03] hover:border-white/[0.16] hover:bg-white/[0.05]'}`}
    >
      {item.kind === 'folder' ? (
        <div className="flex items-center gap-3 px-3.5 py-3">
          <ItemIcon item={item} size={22} />
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{item.name}</span>
          {item.starred ? <Star className="h-3.5 w-3.5 shrink-0 text-primary" /> : null}
          <button type="button" aria-label={`More actions for ${item.name}`} onClick={event => showMenu(event, item)} onDoubleClick={event => event.stopPropagation()} className="-mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.1] hover:text-foreground"><MoreHorizontal className="h-4 w-4" /></button>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2.5 px-3 py-2.5">
            <ItemIcon item={item} size={18} />
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{item.name}</span>
            <button type="button" aria-label={`More actions for ${item.name}`} onClick={event => showMenu(event, item)} onDoubleClick={event => event.stopPropagation()} className="-mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.1] hover:text-foreground"><MoreHorizontal className="h-4 w-4" /></button>
          </div>
          <div className="pointer-events-none mx-2 aspect-[4/3] overflow-hidden rounded-lg">
            <ItemThumb item={item} />
          </div>
          <div className="flex items-center gap-1.5 px-3 py-2.5 text-[11px] text-muted-foreground">
            {item.starred ? <Star className="h-3 w-3 text-primary" /> : null}
            <span className="truncate">{item.trashedAt ? `Trashed ${relativeTime(item.trashedAt)}` : `${section === 'recent' || section === 'home' ? 'Opened' : 'Edited'} ${relativeTime(section === 'recent' || section === 'home' ? item.openedAt ?? item.updatedAt : item.updatedAt)}`}</span>
          </div>
        </>
      )}
      {selected.has(item.id) ? <span className="pointer-events-none absolute left-2 top-2 hidden h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground [.coarse_&]:flex"><Check className="h-3 w-3" /></span> : null}
    </div>
  )

  const row = (item: DriveItem) => {
    const location = item.parentId ? items.find(other => other.id === item.parentId)?.name ?? 'My Drive' : 'My Drive'
    return (
      <div
        key={item.id}
        role="row"
        tabIndex={0}
        draggable={!item.trashedAt && !coarse}
        onDragStart={event => onDragStart(event, item)}
        onClick={event => onItemClick(event, item)}
        onDoubleClick={() => open(item)}
        onContextMenu={event => showMenu(event, item)}
        onKeyDown={event => { if (event.key === 'Enter') open(item) }}
        {...(item.kind === 'folder' && !item.trashedAt ? dropProps(item.id) : {})}
        className={`grid cursor-default select-none grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-white/[0.05] px-3 py-2 text-[13px] outline-none transition-colors focus-visible:bg-white/[0.05] md:grid-cols-[minmax(0,1fr)_150px_120px_90px_40px] ${selected.has(item.id) ? 'bg-primary/[0.1]' : dropTarget === item.id ? 'bg-primary/[0.14]' : 'hover:bg-white/[0.04]'}`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <ItemIcon item={item} size={20} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5"><span className="truncate font-medium">{item.name}</span>{item.starred ? <Star className="h-3 w-3 shrink-0 text-primary" /> : null}</div>
            <div className="truncate text-[11px] text-muted-foreground md:hidden">{item.trashedAt ? `Trashed ${relativeTime(item.trashedAt)}` : `${relativeTime(item.updatedAt)} · ${item.kind === 'folder' ? 'Folder' : formatSize(item.size)}`}</div>
          </div>
        </div>
        <span className="hidden truncate text-muted-foreground md:block">{query || section !== 'drive' ? location : kindLabel(item)}</span>
        <span className="hidden text-muted-foreground md:block">{relativeTime(item.trashedAt ?? (section === 'recent' ? item.openedAt ?? item.updatedAt : item.updatedAt))}</span>
        <span className="hidden text-muted-foreground md:block">{item.kind === 'folder' ? `${descendants(live, item.id).length} items` : formatSize(item.size)}</span>
        <button type="button" aria-label={`More actions for ${item.name}`} onClick={event => showMenu(event, item)} onDoubleClick={event => event.stopPropagation()} className="flex h-8 w-8 items-center justify-center justify-self-end rounded-md text-muted-foreground hover:bg-white/[0.1] hover:text-foreground"><MoreHorizontal className="h-4 w-4" /></button>
      </div>
    )
  }

  const listHeader = (
    <div className="hidden grid-cols-[minmax(0,1fr)_150px_120px_90px_40px] gap-3 border-b border-white/[0.07] px-3 pb-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground md:grid">
      <span>Name</span><span>{query || section !== 'drive' ? 'Location' : 'Type'}</span><span>{section === 'trash' ? 'Trashed' : section === 'recent' ? 'Opened' : 'Modified'}</span><span>Size</span><span />
    </div>
  )

  const content = (list: DriveItem[], heading?: string) => list.length ? (
    <section className="mb-7">
      {heading ? <h3 className="mb-3 text-[12px] font-semibold text-muted-foreground">{heading}</h3> : null}
      {view === 'grid' ? (
        <div className={`grid gap-3 ${list[0].kind === 'folder' ? 'grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4' : 'grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5'}`}>{list.map(card)}</div>
      ) : <div role="table">{listHeader}{list.map(row)}</div>}
    </section>
  ) : null

  const navButton = (item: (typeof SECTIONS)[number], compact = false) => {
    const active = !query && section === item.id && (item.id !== 'drive' || true)
    const trashCount = item.id === 'trash' ? items.filter(entry => entry.trashedAt).length : 0
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => goSection(item.id)}
        {...(item.id === 'drive' ? dropProps(null) : {})}
        className={compact
          ? `inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-[12px] font-semibold transition-colors ${active ? 'bg-primary text-primary-foreground' : 'bg-white/[0.05] text-muted-foreground hover:text-foreground'}`
          : `flex h-10 w-full items-center gap-3 rounded-full px-4 text-[13px] font-medium transition-colors ${active ? 'bg-primary/[0.14] text-primary' : dropTarget === 'root' && item.id === 'drive' ? 'bg-primary/[0.14]' : 'text-foreground/80 hover:bg-white/[0.05] hover:text-foreground'}`}
      >
        {compact ? null : item.icon}
        <span className="flex-1 text-left">{item.label}</span>
        {!compact && trashCount ? <span className="text-[11px] text-muted-foreground">{trashCount}</span> : null}
      </button>
    )
  }

  const used = storage ? Math.min(1, storage.usage / storage.quota) : 0

  return (
    <main
      className={`mac-ui flex min-h-[100dvh] flex-col text-foreground lg:h-[100dvh] lg:overflow-hidden ${coarse ? 'coarse' : ''}`}
      onDragEnter={event => { if (event.dataTransfer.types.includes('Files')) setDropping(true) }}
      onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault() }}
      onDrop={onPageDrop}
    >
      <style>{STUDIO_CSS}</style>
      <input ref={fileInput} type="file" multiple className="hidden" onChange={event => { void upload([...(event.target.files ?? [])]); event.target.value = '' }} />
      <input ref={folderInput} type="file" multiple className="hidden" {...{ webkitdirectory: '', directory: '' }} onChange={event => { void upload([...(event.target.files ?? [])]); event.target.value = '' }} />

      {/* Top bar */}
      <header className="mac-menubar sticky top-0 z-40 flex h-14 shrink-0 items-center gap-2 border-b border-white/[0.06] px-2 sm:gap-3 sm:px-4">
        <button type="button" onClick={() => navigate('/workspace')} aria-label="Back to Spyda" title="Back to Spyda" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-white/[0.08]"><ArrowLeft className="h-4 w-4" /></button>
        <button type="button" onClick={() => goSection('home')} className="flex shrink-0 items-center gap-2 rounded-lg pr-1">
          <img src="/assets/spyda-logo.png" alt="" className="h-7 w-7 object-contain" />
          <span className="hidden font-heading text-[16px] font-semibold sm:inline">Spyda <span className="text-primary">Drive</span></span>
        </button>
        <label className="mx-auto flex h-10 min-w-0 max-w-[720px] flex-1 items-center gap-2.5 rounded-full border border-white/[0.08] bg-white/[0.05] px-4 transition-colors focus-within:border-primary/50 focus-within:bg-white/[0.07]">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input ref={searchInput} value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') { setQuery(''); event.currentTarget.blur() } }} placeholder="Search in Drive" aria-label="Search in Drive" className="h-full min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted-foreground" />
          {query ? <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground hover:bg-white/[0.1]"><X className="h-3.5 w-3.5" /></button> : null}
        </label>
        <SyncStatus />
        <div className="flex shrink-0 items-center rounded-full border border-white/[0.08] bg-white/[0.04] p-0.5" role="tablist" aria-label="Layout">
          <button type="button" role="tab" aria-selected={view === 'list'} onClick={() => setView('list')} aria-label="List layout" title="List layout" className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${view === 'list' ? 'bg-white/[0.14] text-foreground' : 'text-muted-foreground hover:text-foreground'}`}><SortVertical className="h-4 w-4 rotate-90" /></button>
          <button type="button" role="tab" aria-selected={view === 'grid'} onClick={() => setView('grid')} aria-label="Grid layout" title="Grid layout" className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${view === 'grid' ? 'bg-white/[0.14] text-foreground' : 'text-muted-foreground hover:text-foreground'}`}><Grid2X2 className="h-4 w-4" /></button>
        </div>
      </header>

      <div className="mac-workspace flex min-h-0 flex-1 lg:pt-[10px]">
        {/* Sidebar (desktop) */}
        <aside className="mac-sidebar hidden w-[244px] shrink-0 flex-col p-3 lg:flex">
          <button type="button" onClick={newMenu} className="mb-4 inline-flex h-12 w-fit items-center gap-2.5 rounded-2xl bg-primary px-5 text-[14px] font-semibold text-primary-foreground shadow-[0_8px_24px_-8px_rgba(157,250,176,0.55)] transition-transform hover:-translate-y-px active:translate-y-0"><Plus className="h-5 w-5" strokeWidth={2.4} /> New</button>
          <nav className="flex flex-col gap-0.5">{SECTIONS.map(item => navButton(item))}</nav>
          <div className="mt-6 px-4 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/70">Create</div>
          <div className="mt-2 flex flex-col gap-0.5">
            {([['doc', 'Spyda Docs'], ['sheet', 'Spyda Sheets'], ['slides', 'Spyda Slides']] as const).map(([kind, label]) => (
              <button key={kind} type="button" onClick={() => void createNew(kind)} className="flex h-10 items-center gap-3 rounded-full px-4 text-[13px] text-foreground/80 transition-colors hover:bg-white/[0.05] hover:text-foreground"><AppMark kind={kind} size={18} /> {label}</button>
            ))}
          </div>
          <div className="mt-auto px-4 pb-2 pt-4">
            <div className="flex items-center gap-2 text-[12px] text-muted-foreground"><HardDrive className="h-4 w-4" /> Storage on this device</div>
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/[0.08]"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(2, used * 100)}%` }} /></div>
            <p className="mt-2 text-[11px] text-muted-foreground">{storage ? `${formatSize(storage.usage)} of ${formatSize(storage.quota)} used` : 'Files are kept in this browser.'}</p>
          </div>
        </aside>

        {/* Main window */}
        <section className="mac-window relative flex min-h-0 min-w-0 flex-1 flex-col" {...(section === 'drive' ? dropProps(currentParent) : {})}>
          {/* Phone section chips */}
          <nav className="flex gap-2 overflow-x-auto px-3 pb-1 pt-3 [scrollbar-width:none] lg:hidden" aria-label="Drive sections">{SECTIONS.map(item => navButton(item, true))}</nav>

          {/* Title row, or the bar for the selection */}
          <div className="flex min-h-[60px] flex-wrap items-center gap-2 px-4 py-3 sm:px-6">
            {selectedItems.length ? (
              <div className="flex w-full items-center gap-1 rounded-full bg-white/[0.06] py-1 pl-1 pr-2">
                <button type="button" onClick={() => setSelected(new Set())} aria-label="Clear selection" className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/[0.1]"><X className="h-4 w-4" /></button>
                <span className="mr-auto text-[13px] font-semibold">{selectedItems.length} selected</span>
                {section === 'trash' ? (
                  <>
                    <IconAction label="Restore" onClick={() => restore(selectedItems.map(item => item.id))}><RotateCcw className="h-4 w-4" /></IconAction>
                    <IconAction label="Delete forever" onClick={() => removeForever(selectedItems.map(item => item.id))}><Trash2 className="h-4 w-4 text-red-300" /></IconAction>
                  </>
                ) : (
                  <>
                    {selectedItems.length === 1 ? <IconAction label="Download" onClick={() => doDownload(selectedItems[0])}><Download className="h-4 w-4" /></IconAction> : null}
                    <IconAction label="Move to" onClick={() => moveDialog(selectedItems.map(item => item.id))}><FolderMove className="h-4 w-4" /></IconAction>
                    <IconAction label="Star" onClick={() => toggleStar(selectedItems.map(item => item.id))}><Star className="h-4 w-4" /></IconAction>
                    {selectedItems.length === 1 ? <IconAction label="Rename" onClick={() => rename(selectedItems[0])}><Pen className="h-4 w-4" /></IconAction> : null}
                    <IconAction label="Move to trash" onClick={() => toTrash(selectedItems.map(item => item.id))}><Trash2 className="h-4 w-4" /></IconAction>
                  </>
                )}
              </div>
            ) : (
              <>
                <div className="mr-auto flex min-w-0 items-center gap-1 font-heading text-[18px] font-semibold sm:text-[22px]">
                  {section === 'drive' && !query && breadcrumbs.length ? (
                    <>
                      <button type="button" onClick={() => goSection('drive')} {...dropProps(null)} className={`shrink-0 rounded-lg px-1.5 text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground ${dropTarget === 'root' ? 'bg-primary/[0.14]' : ''}`}>My Drive</button>
                      {breadcrumbs.map((crumb, index) => (
                        <span key={crumb.id} className="flex min-w-0 items-center gap-1">
                          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                          {index === breadcrumbs.length - 1
                            ? <button type="button" onClick={event => showMenu(event, crumb)} className="min-w-0 truncate rounded-lg px-1.5 hover:bg-white/[0.06]">{crumb.name}</button>
                            : <button type="button" onClick={() => openFolder(crumb.id)} {...dropProps(crumb.id)} className={`min-w-0 truncate rounded-lg px-1.5 text-muted-foreground hover:bg-white/[0.06] hover:text-foreground ${dropTarget === crumb.id ? 'bg-primary/[0.14]' : ''}`}>{crumb.name}</button>}
                        </span>
                      ))}
                    </>
                  ) : <h1 className="truncate px-1.5">{title}</h1>}
                </div>
                {section === 'trash' && !query && visible.length ? <button type="button" onClick={emptyTrash} className={`${buttonClass.ghost} h-8 text-[12px]`}>Empty trash</button> : null}
                {section !== 'home' && section !== 'trash' && section !== 'recent' ? (
                  <SpydaSelect ariaLabel="Sort by" value={sort} onChange={setSort} options={[{ value: 'modified', label: 'Last modified' }, { value: 'name', label: 'Name' }, { value: 'size', label: 'Size' }, { value: 'opened', label: 'Last opened' }]} className="h-8 rounded-full bg-white/[0.05] px-3 text-[12px] hover:bg-white/[0.09]" menuWidth={170} />
                ) : null}
              </>
            )}
          </div>

          {/* Type chips */}
          {section !== 'home' || query ? (
            <div className="flex gap-2 overflow-x-auto px-4 pb-3 [scrollbar-width:none] sm:px-6">
              {TYPE_FILTERS.map(filter => (
                <button key={filter.id} type="button" onClick={() => setTypeFilter(filter.id)} className={`spyda-glass inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium transition-colors ${typeFilter === filter.id ?'bg-primary/[0.12] text-primary':'text-muted-foreground hover:bg-white/[0.05] hover:text-foreground'}`}>{typeFilter === filter.id && filter.id !== 'all' ? <Check className="h-3 w-3" /> : null}{filter.label}</button>
              ))}
            </div>
          ) : null}

          {section === 'trash' && !query ? <p className="mx-4 mb-4 rounded-xl bg-white/[0.04] px-4 py-3 text-[12px] text-muted-foreground sm:mx-6">Items in the trash are deleted forever after {TRASH_DAYS} days.</p> : null}

          <div className="min-h-0 flex-1 overflow-y-auto slim-scroll px-4 pb-28 sm:px-6 lg:pb-8" onClick={event => { if (event.target === event.currentTarget) setSelected(new Set()) }}>
            {section === 'home' && !query ? (
              <>
                <section className="mb-8">
                  <h3 className="mb-3 text-[12px] font-semibold text-muted-foreground">Start something new</h3>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    {([
                      ['doc', 'Blank document', 'Spyda Docs', 'from-primary/25'],
                      ['sheet', 'Blank spreadsheet', 'Spyda Sheets', 'from-[#34d399]/25'],
                      ['slides', 'Blank presentation', 'Spyda Slides', 'from-[#fbbf24]/25'],
                    ] as const).map(([kind, label, app, tint]) => (
                      <button key={kind} type="button" onClick={() => void createNew(kind, null)} className={`spyda-glass group flex flex-col items-start gap-6 rounded-2xl bg-gradient-to-br ${tint} to-transparent p-4 text-left transition-[border-color,transform] hover:-translate-y-0.5`}>
                        <AppMark kind={kind} size={34} />
                        <span><span className="block text-[14px] font-semibold">{label}</span><span className="text-[12px] text-muted-foreground">{app}</span></span>
                      </button>
                    ))}
                    <button type="button" onClick={() => fileInput.current?.click()} className="group flex flex-col items-start gap-6 rounded-2xl border border-dashed border-white/[0.16] p-4 text-left transition-[border-color,transform] hover:-translate-y-0.5 hover:border-primary/60">
                      <span className="flex h-[34px] w-[34px] items-center justify-center rounded-lg bg-white/[0.07]"><FileUp className="h-5 w-5 text-primary" /></span>
                      <span><span className="block text-[14px] font-semibold">Upload files</span><span className="text-[12px] text-muted-foreground">Word, Excel, PowerPoint, PDF</span></span>
                    </button>
                  </div>
                </section>
                {content(homeFolders, 'Folders')}
                {visible.length ? content(visible, 'Suggested') : !homeFolders.length ? <Empty {...emptyCopy.home} onUpload={() => fileInput.current?.click()} /> : null}
              </>
            ) : visible.length ? (
              view === 'grid' ? <>{content(folders, section === 'drive' || query ? 'Folders' : undefined)}{content(files, folders.length ? 'Files' : undefined)}</> : content(visible)
            ) : <Empty {...(query ? { title: 'No results', body: 'Try another name, or clear the type filter.' } : typeFilter !== 'all' ? { title: 'Nothing of this type here', body: 'Pick another type, or All types.' } : emptyCopy[section])} onUpload={section === 'drive' ? () => fileInput.current?.click() : undefined} />}
          </div>

          {/* Dropping files from the computer */}
          {dropping ? (
            <div className="pointer-events-none absolute inset-2 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-primary/[0.08] backdrop-blur-[2px]" onDragLeave={() => setDropping(false)}>
              <div className="rounded-2xl bg-[#15161a] px-6 py-4 text-center shadow-2xl"><Upload className="mx-auto h-7 w-7 text-primary" /><p className="mt-2 text-[14px] font-semibold">Drop to upload to {section === 'drive' ? folder?.name ?? 'My Drive' : 'My Drive'}</p></div>
            </div>
          ) : null}
        </section>
      </div>

      {/* Phone New button */}
      <button type="button" onClick={newMenu} aria-label="New" className="fixed bottom-5 right-5 z-40 inline-flex h-14 items-center gap-2 rounded-2xl bg-primary px-5 text-[14px] font-semibold text-primary-foreground shadow-[0_12px_32px_-8px_rgba(157,250,176,0.6)] lg:hidden" style={{ marginBottom: 'env(safe-area-inset-bottom)' }}><Plus className="h-5 w-5" strokeWidth={2.4} /> New</button>

      {menu ? <PopMenu at={menu.at} entries={menu.entries} onClose={() => setMenu(null)} /> : null}
      {dialog}
      {preview ? <FilePreview item={preview} onClose={() => setPreview(null)} onDownload={() => doDownload(preview)} onOpenAs={async kind => { const made = await openFileAs(preview, kind); setPreview(null); if (made) open(made) }} /> : null}

      {toast ? (
        <div role="status" className="fixed bottom-24 left-1/2 z-[260] flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-3 rounded-xl border border-white/[0.1] bg-[#1d1e23] px-4 py-3 text-[13px] shadow-[0_20px_50px_-12px_rgba(0,0,0,0.8)] lg:bottom-6">
          {toast.busy ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" /> : null}
          <span className="min-w-0">{toast.text}</span>
          {toast.action ? <button type="button" onClick={() => { toast.action!.run(); setToast(null) }} className="shrink-0 font-semibold text-primary hover:underline">{toast.action.label}</button> : null}
          {!toast.busy ? <button type="button" onClick={() => setToast(null)} aria-label="Dismiss" className="-mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.1]"><X className="h-3.5 w-3.5" /></button> : null}
        </div>
      ) : null}
    </main>
  )
}

function IconAction({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return <button type="button" onClick={onClick} aria-label={label} title={label} className="flex h-8 w-8 items-center justify-center rounded-full text-foreground/85 hover:bg-white/[0.1]">{children}</button>
}

function Empty({ title, body, onUpload }: { title: string; body: string; onUpload?: () => void }) {
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-white/[0.04]"><HardDrive className="h-9 w-9 text-primary" /></div>
      <h2 className="mt-5 font-heading text-[18px] font-semibold">{title}</h2>
      <p className="mt-1.5 max-w-sm text-[13px] leading-6 text-muted-foreground">{body}</p>
      {onUpload ? <button type="button" onClick={onUpload} className={`${buttonClass.ghost} mt-5`}><FileUp className="h-4 w-4" /> Upload files</button> : null}
    </div>
  )
}

/** "Open with Spyda Docs / Sheets" for text and CSV files kept as files. */
async function openFileAs(item: DriveItem, kind: 'doc' | 'sheet') {
  const blob = await readFileBlob(item.id)
  if (!blob) return null
  const text = await blob.text()
  const name = item.name.replace(/\.[^.]+$/, '')
  if (kind === 'sheet') {
    const workbook = { sheets: [sheetFromRows('Sheet1', parseCSV(text))] }
    return createSheet(name, item.parentId, workbook, gridPreview(workbook))
  }
  return createDoc(name, item.parentId, /\.md$/i.test(item.name) ? markdownToHtml(text) : textToHtml(text))
}

function FilePreview({ item, onClose, onDownload, onOpenAs }: { item: DriveItem; onClose: () => void; onDownload: () => void; onOpenAs: (kind: 'doc' | 'sheet') => void }) {
  const family = fileFamily(item)
  const url = useFileUrl(item)
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    if (family !== 'text' || (item.size ?? 0) > 2_000_000) return
    let active = true
    void readFileBlob(item.id).then(blob => blob?.text()).then(value => { if (active && value != null) setText(value) })
    return () => { active = false }
  }, [family, item])
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  const csv = /\.(csv|tsv)$/i.test(item.name)
  return (
    <div className="fixed inset-0 z-[240] flex flex-col bg-black/90 backdrop-blur-md">
      <header className="flex h-14 shrink-0 items-center gap-3 px-3 sm:px-5">
        <button type="button" onClick={onClose} aria-label="Close preview" className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-white/[0.1]"><ArrowLeft className="h-4 w-4" /></button>
        <ItemIcon item={item} size={20} />
        <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{item.name}</span>
        {family === 'text' ? <button type="button" onClick={() => onOpenAs(csv ? 'sheet' : 'doc')} className={`${buttonClass.ghost} hidden h-8 text-[12px] sm:inline-flex`}><AppMark kind={csv ? 'sheet' : 'doc'} size={14} /> Open with {csv ? 'Spyda Sheets' : 'Spyda Docs'}</button> : null}
        <button type="button" onClick={onDownload} className={`${buttonClass.primary} h-8 text-[12px]`}><Download className="h-4 w-4" /> <span className="hidden sm:inline">Download</span></button>
      </header>
      <div className="flex min-h-0 flex-1 items-center justify-center p-3 sm:p-8" onClick={event => { if (event.target === event.currentTarget) onClose() }}>
        {!url ? <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          : family === 'image' ? <SecureImage clean src={url} alt={item.name} className="max-h-full max-w-full rounded-xl object-contain shadow-2xl" />
            : family === 'video' ? <SecureVideo src={url} controls autoPlay className="max-h-full w-full max-w-5xl overflow-hidden rounded-xl shadow-2xl" />
              : family === 'audio' ? <div className="w-full max-w-md rounded-2xl bg-[#15161a] p-6 text-center"><ItemIcon item={item} size={48} /><p className="mt-3 truncate text-[14px] font-semibold">{item.name}</p><audio src={url} controls autoPlay className="mt-4 w-full" /></div>
                : family === 'pdf' ? <iframe title={item.name} src={url} className="h-full w-full max-w-5xl rounded-xl bg-white" />
                  : family === 'text' && text != null ? <pre className="h-full w-full max-w-4xl overflow-auto slim-scroll whitespace-pre-wrap rounded-xl bg-[#15161a] p-5 font-mono text-[12px] leading-6 text-foreground/90">{text}</pre>
                    : (
                      <div className="rounded-2xl bg-[#15161a] px-8 py-10 text-center">
                        <ItemIcon item={item} size={56} />
                        <p className="mt-4 text-[15px] font-semibold">No preview for this file</p>
                        <p className="mt-1 text-[13px] text-muted-foreground">{kindLabel(item)} · {formatSize(item.size)}</p>
                        <button type="button" onClick={onDownload} className={`${buttonClass.primary} mt-5`}><Download className="h-4 w-4" /> Download</button>
                      </div>
                    )}
      </div>
    </div>
  )
}

function MoveDialog({ items, ids, onMove, onClose }: { items: DriveItem[]; ids: string[]; onMove: (target: string | null) => void; onClose: () => void }) {
  const moving = new Set(ids)
  const blocked = new Set<string>(ids)
  for (const id of ids) for (const child of descendants(items, id)) blocked.add(child.id)
  const [at, setAt] = useState<string | null>(() => items.find(item => item.id === ids[0])?.parentId ?? null)
  const [chosen, setChosen] = useState<string | null>(at)
  const children = items.filter(item => item.kind === 'folder' && !item.trashedAt && item.parentId === at).sort((a, b) => a.name.localeCompare(b.name))
  const here = at ? items.find(item => item.id === at) : null
  const name = ids.length === 1 ? `“${items.find(item => item.id === ids[0])?.name}”` : `${ids.length} items`
  return (
    <Dialog title={`Move ${name}`} onClose={onClose} footer={<><button type="button" className={buttonClass.ghost} onClick={() => { const made = createFolder('New folder', at); setChosen(made.id) }}><FolderPlus className="h-4 w-4" /> New folder</button><button type="button" className={buttonClass.primary} onClick={() => { onMove(chosen); onClose() }}>Move here</button></>}>
      <div className="mb-3 flex items-center gap-1 text-[13px]">
        {at ? <button type="button" onClick={() => { setAt(here?.parentId ?? null); setChosen(here?.parentId ?? null) }} aria-label="Up one folder" className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-white/[0.08]"><ArrowLeft className="h-4 w-4" /></button> : null}
        <span className="font-semibold">{here?.name ?? 'My Drive'}</span>
      </div>
      <div className="min-h-[180px] space-y-1">
        {children.length ? children.map(folder => (
          <div key={folder.id} className={`flex items-center rounded-lg ${chosen === folder.id ? 'bg-primary/[0.14]' : 'hover:bg-white/[0.05]'} ${blocked.has(folder.id) ? 'opacity-40' : ''}`}>
            <button type="button" disabled={blocked.has(folder.id)} onClick={() => setChosen(folder.id)} onDoubleClick={() => { if (!moving.has(folder.id)) { setAt(folder.id); setChosen(folder.id) } }} className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left text-[13px]"><Folder className="h-4 w-4 shrink-0 text-primary" /><span className="truncate">{folder.name}</span></button>
            {!blocked.has(folder.id) ? <button type="button" onClick={() => { setAt(folder.id); setChosen(folder.id) }} aria-label={`Open ${folder.name}`} className="mr-1 flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.08]"><ChevronRight className="h-4 w-4" /></button> : null}
          </div>
        )) : <p className="py-10 text-center text-[13px] text-muted-foreground">No folders here. Move to {here?.name ?? 'My Drive'}, or make a new folder.</p>}
      </div>
    </Dialog>
  )
}

function DetailsDialog({ item, items, onClose }: { item: DriveItem; items: DriveItem[]; onClose: () => void }) {
  const location = pathTo(items, item.parentId).map(folder => folder.name)
  const rows: Array<[string, string]> = [
    ['Type', kindLabel(item)],
    ['Size', item.kind === 'folder' ? `${descendants(items, item.id).filter(child => !child.trashedAt).length} items` : formatSize(item.size)],
    ['Location', ['My Drive', ...location].join(' / ')],
    ['Modified', new Date(item.updatedAt).toLocaleString()],
    ['Opened', item.openedAt ? new Date(item.openedAt).toLocaleString() : 'Not yet'],
    ['Created', new Date(item.createdAt).toLocaleString()],
    ['Kept', 'On this device, and in your account while signed in'],
  ]
  return (
    <Dialog title={item.name} onClose={onClose}>
      <div className="mb-4 flex items-center gap-3"><ItemIcon item={item} size={28} /><span className="text-[13px] text-muted-foreground">{kindLabel(item)}</span></div>
      <dl className="divide-y divide-white/[0.06]">
        {rows.map(([label, value]) => <div key={label} className="flex justify-between gap-4 py-2.5 text-[13px]"><dt className="text-muted-foreground">{label}</dt><dd className="min-w-0 text-right">{value}</dd></div>)}
      </dl>
    </Dialog>
  )
}
