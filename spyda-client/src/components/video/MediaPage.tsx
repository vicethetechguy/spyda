import { SecureImage, SecureVideo, type SecureVideoHandle } from '../secure/SecureMedia'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { spydaConfirm } from '../SpydaDialog'
import SpydaSelect from '../ui/SpydaSelect'
import { formatTime, type MediaItem } from '../../lib/video/timeline'
import type { SavedVideoProject } from '../../lib/video/video-projects'
import DeleteMediaButton from './DeleteMediaButton'
import {
  Check, Clapperboard, Folder, FolderPlus, Image as ImageIcon, Library, Loader2, MusicNote, Pause, Play, Plus, Search, Star, Trash2, Upload, X, Zap,
} from '../ui/icons'
import { NOTHING, keepShown, pick, pickAll, type Picked } from '../../lib/video/media-selection'

/**
 * The Media page: every file in the project, organised. Bins on the left
 * (smart filters, your folders, your projects), the files in the middle, and
 * a large preview with the file's details and actions on the right.
 */

type Bin = 'all' | 'video' | 'image' | 'audio' | 'sfx' | 'favourites' | 'unused' | `folder:${string}`
type Sort = 'newest' | 'name' | 'length'

export type MediaPageProps = {
  media: MediaItem[]
  /** A file to show and select (Spyda AI found it); `at` changes each time. */
  focus?: { id: string; at: number } | null
  usage: Map<string, number>
  folders: string[]
  onFoldersChange: (folders: string[]) => void
  importing: boolean
  onImport: () => void
  onAdd: (item: MediaItem) => void
  onLocate: (item: MediaItem) => void
  onRemove: (item: MediaItem) => void
  /** Several at once: added one after another, or deleted in one go. */
  onAddMany: (items: MediaItem[]) => void
  onRemoveMany: (items: MediaItem[]) => void
  onUpdate: (id: string, patch: Partial<MediaItem>) => void
  projects: SavedVideoProject[]
  projectId: string
  onOpenProject: (id: string) => void
  onNewProject: () => void
  onDeleteProject: (id: string) => void
}

const KIND_LABEL: Record<MediaItem['kind'], string> = { video: 'Video', image: 'Picture', audio: 'Music' }

function fileSize(bytes?: number) {
  if (!bytes) return '—'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`
}

export default function MediaPage(props: MediaPageProps) {
  const { media, usage, folders, onFoldersChange, importing, onImport, onAdd, onLocate, onRemove, onAddMany, onRemoveMany, onUpdate, projects, projectId, onOpenProject, onNewProject, onDeleteProject } = props
  const [bin, setBin] = useState<Bin>('all')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('newest')
  const [picked, setPicked] = useState<Picked>(NOTHING)
  useEffect(() => {
    if (!props.focus) return
    setBin('all'); setQuery('')
    setPicked({ ids: [props.focus.id], anchor: props.focus.id })
  }, [props.focus?.at]) // eslint-disable-line react-hooks/exhaustive-deps
  /** Touch screens have no Ctrl or Shift: in Select mode a tap adds or removes a file. */
  const [selectMode, setSelectMode] = useState(false)
  const [deleteArmed, setDeleteArmed] = useState(false)
  const [newFolder, setNewFolder] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState<string | null>(null)
  /** The files being moved with the folder picker (phones can't drag onto a folder). */
  const [moving, setMoving] = useState<MediaItem[] | null>(null)

  const imported = media.filter(item => !item.sfx)
  const effects = media.filter(item => item.sfx)
  const inBin = (item: MediaItem, which: Bin) => {
    if (which === 'sfx') return Boolean(item.sfx)
    if (item.sfx) return false
    if (which === 'all') return true
    if (which === 'favourites') return Boolean(item.favourite)
    if (which === 'unused') return !usage.get(item.id)
    if (which.startsWith('folder:')) return item.folder === which.slice(7)
    return item.kind === which
  }
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const list = media.filter(item => inBin(item, bin) && (!needle || item.name.toLowerCase().includes(needle)))
    return [...list].sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : sort === 'length' ? b.duration - a.duration : Date.parse(b.addedAt ?? '0') - Date.parse(a.addedAt ?? '0')))
    // inBin reads usage and the item fields only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media, bin, query, sort, usage])
  const order = useMemo(() => shown.map(item => item.id), [shown])
  // Files that leave the list (deleted, other bin, filtered out) leave the selection too.
  const current = keepShown(picked, order)
  const chosen = current.ids.map(id => media.find(item => item.id === id)).filter((item): item is MediaItem => Boolean(item))
  const selected = chosen.length === 1 ? chosen[0] : null
  const many = chosen.length > 1
  useEffect(() => { setDeleteArmed(false) }, [picked])

  const click = (event: React.MouseEvent, item: MediaItem) => {
    const toggle = event.ctrlKey || event.metaKey || event.altKey || selectMode
    if (event.shiftKey) window.getSelection()?.removeAllRanges()
    setPicked(pick(current, order, item.id, { shift: event.shiftKey, toggle }))
  }
  const deletable = chosen.filter(item => !item.sfx)
  const removeChosen = () => {
    if (!deletable.length) return
    onRemoveMany(deletable)
    setPicked(NOTHING)
    setDeleteArmed(false)
  }

  // Ctrl/Cmd+A selects every file in the open section, Escape clears, Delete twice deletes.
  const keys = useRef({ order, current, deletable, deleteArmed, removeChosen })
  keys.current = { order, current, deletable, deleteArmed, removeChosen }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable || target.closest('[role=dialog],[role=listbox]:not([aria-multiselectable=true])'))) return
      const state = keys.current
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
        event.preventDefault()
        setPicked(pickAll(state.order))
      } else if (event.key === 'Escape' && state.current.ids.length) {
        setPicked(NOTHING)
        setSelectMode(false)
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && state.deletable.length) {
        event.preventDefault()
        if (state.deleteArmed) state.removeChosen()
        else setDeleteArmed(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const bins: Array<{ id: Bin; label: string; icon: typeof Library; count: number }> = [
    { id: 'all', label: 'All media', icon: Library, count: imported.length },
    { id: 'video', label: 'Videos', icon: Clapperboard, count: imported.filter(item => item.kind === 'video').length },
    { id: 'image', label: 'Pictures', icon: ImageIcon, count: imported.filter(item => item.kind === 'image').length },
    { id: 'audio', label: 'Music', icon: MusicNote, count: imported.filter(item => item.kind === 'audio').length },
    { id: 'sfx', label: 'Sound effects', icon: Zap, count: effects.length },
    { id: 'favourites', label: 'Favourites', icon: Star, count: imported.filter(item => item.favourite).length },
    { id: 'unused', label: 'Not used yet', icon: Folder, count: imported.filter(item => !usage.get(item.id)).length },
  ]

  const addFolder = (name: string) => {
    const clean = name.trim().slice(0, 40)
    setNewFolder(null)
    if (!clean || folders.includes(clean)) return
    onFoldersChange([...folders, clean])
    setBin(`folder:${clean}`)
  }
  const moveTo = (items: MediaItem[], folder: string | null) => {
    for (const item of items) if (!item.sfx) onUpdate(item.id, { folder })
    setMoving(null)
  }
  const removeFolder = (name: string) => {
    onFoldersChange(folders.filter(item => item !== name))
    for (const item of media) if (item.folder === name) onUpdate(item.id, { folder: null })
    if (bin === `folder:${name}`) setBin('all')
  }

  const binButton = (id: Bin, label: string, Icon: typeof Library, count: number, extra?: React.ReactNode) => (
    <div key={id} className="group relative">
      <button
        type="button"
        onClick={() => setBin(id)}
        onDragOver={id.startsWith('folder:') ? event => { if (event.dataTransfer.types.includes('application/x-spyda-media')) { event.preventDefault(); setDragOver(id) } } : undefined}
        onDragLeave={() => setDragOver(current => (current === id ? null : current))}
        onDrop={id.startsWith('folder:') ? event => { event.preventDefault(); setDragOver(null); for (const mediaId of event.dataTransfer.getData('application/x-spyda-media').split('\n').filter(Boolean)) onUpdate(mediaId, { folder: id.slice(7) }) } : undefined}
        className={`flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[12px] transition-colors ${bin === id ? 'bg-primary/12 font-semibold text-foreground ring-1 ring-inset ring-primary/30' : dragOver === id ? 'bg-primary/20 text-foreground' : 'text-muted-foreground hover:bg-white/[0.05] hover:text-foreground'}`}
      >
        <Icon className={`h-4 w-4 shrink-0 ${bin === id ? 'text-primary' : ''}`} />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span className="font-mono text-[10px] opacity-60">{count}</span>
      </button>
      {extra}
    </div>
  )

  return (
    <div className="mac-workspace flex min-h-0 flex-1">
      {moving ? (
        <MoveToFolder
          items={moving}
          folders={folders}
          onMove={folder => moveTo(moving, folder)}
          onCreate={name => {
            const clean = name.trim().slice(0, 40)
            if (!clean) return
            if (!folders.includes(clean)) onFoldersChange([...folders, clean])
            moveTo(moving, clean)
          }}
          onClose={() => setMoving(null)}
        />
      ) : null}
      {/* Bins */}
      <aside className="mac-sidebar flex w-[240px] shrink-0 flex-col overflow-y-auto border-r border-white/[0.06] bg-[#111214] p-3">
        <button type="button" onClick={onImport} className="mb-3 inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-primary text-[12px] font-semibold text-primary-foreground">
          {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} Import media
        </button>
        <p className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Library</p>
        <div className="space-y-0.5">{bins.map(item => binButton(item.id, item.label, item.icon, item.count))}</div>

        <div className="mb-1 mt-4 flex items-center justify-between px-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Folders</p>
          <button type="button" onClick={() => setNewFolder('')} title="New folder" aria-label="New folder" className="rounded p-1 text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"><FolderPlus className="h-3.5 w-3.5" /></button>
        </div>
        <div className="space-y-0.5">
          {folders.map(name => binButton(`folder:${name}`, name, Folder, imported.filter(item => item.folder === name).length, (
            <button type="button" onClick={() => removeFolder(name)} title="Delete folder (the files stay in All media)" aria-label={`Delete folder ${name}`} className="absolute right-8 top-1.5 hidden rounded p-0.5 text-muted-foreground hover:text-red-300 group-hover:block [@media(hover:none)]:block"><Trash2 className="h-3 w-3" /></button>
          )))}
          {newFolder != null ? (
            <input autoFocus value={newFolder} onChange={event => setNewFolder(event.target.value)} onBlur={() => addFolder(newFolder)} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') addFolder(newFolder); if (event.key === 'Escape') setNewFolder(null) }} placeholder="Folder name" className="h-8 w-full rounded-lg bg-white/[0.06] px-2.5 text-[12px] outline-none ring-1 ring-primary/50" />
          ) : null}
          {!folders.length && newFolder == null ? <p className="px-1 text-[10px] leading-4 text-muted-foreground">Make folders like “B-roll” or “Voice-overs”, then drag files onto them, or tap a file’s folder button.</p> : null}
        </div>

        <div className="mb-1 mt-4 flex items-center justify-between px-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Projects</p>
          <button type="button" onClick={onNewProject} title="New video project" aria-label="New video project" className="rounded p-1 text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"><Plus className="h-3.5 w-3.5" /></button>
        </div>
        <div className="space-y-1">
          {projects.map(item => (
            <div key={item.id} className={`group flex items-center gap-2 rounded-lg border px-2 py-1.5 ${item.id === projectId ? 'border-primary/40 bg-primary/10' : 'border-transparent hover:bg-white/[0.04]'}`}>
              <button type="button" onClick={() => item.id !== projectId && onOpenProject(item.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left" title={item.id === projectId ? 'Open now' : `Open ${item.name}`}>
                {item.cover ? <img src={item.cover} alt="" className="h-7 w-10 shrink-0 rounded bg-black object-cover" /> : <span className="flex h-7 w-10 shrink-0 items-center justify-center rounded bg-white/[0.05]"><Clapperboard className="h-3.5 w-3.5 text-muted-foreground" /></span>}
                <span className="min-w-0">
                  <span className="block truncate text-[11px] font-medium">{item.name}</span>
                  <span className="block text-[9px] text-muted-foreground">{item.project.clips.length} clips · {new Date(item.updatedAt).toLocaleDateString()}</span>
                </span>
              </button>
              {item.id !== projectId ? <button type="button" onClick={() => { void spydaConfirm({ title: `Delete “${item.name}”?`, message: 'Its edit and the files only it uses are removed from this device.', danger: true }).then(ok => { if (ok) onDeleteProject(item.id) }) }} title="Delete project" aria-label={`Delete ${item.name}`} className="hidden rounded p-1 text-muted-foreground hover:text-red-300 group-hover:block [@media(hover:none)]:block"><Trash2 className="h-3 w-3" /></button> : null}
            </div>
          ))}
        </div>
      </aside>

      {/* Files */}
      <section className="mac-window flex min-w-0 flex-1 flex-col">
        <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-white/[0.06] px-3 py-2">
          <label className="flex h-8 min-w-0 flex-1 basis-full items-center gap-2 sm:basis-auto rounded-lg bg-white/[0.05] px-2.5 focus-within:ring-1 focus-within:ring-primary/60">
            <Search className="h-3.5 w-3.5 text-muted-foreground" />
            <input type="search" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => event.stopPropagation()} placeholder="Search files" aria-label="Search files" className="min-w-0 flex-1 bg-transparent text-[12px] outline-none placeholder:text-muted-foreground" />
          </label>
          <div role="radiogroup" aria-label="Sort" className="flex flex-1 items-center gap-0.5 sm:flex-none sm:shrink-0 rounded-lg bg-white/[0.04] p-0.5">
            {([['newest', 'Newest'], ['name', 'Name'], ['length', 'Length']] as const).map(([id, label]) => (
              <button key={id} type="button" role="radio" aria-checked={sort === id} onClick={() => setSort(id)} className={`h-7 rounded-md px-2.5 text-[11px] ${sort === id ? 'bg-white/[0.12] font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>{label}</button>
            ))}
          </div>
          <button type="button" aria-pressed={selectMode} onClick={() => setSelectMode(on => !on)} title="Select several files: each tap adds or removes one. With a keyboard: Ctrl+A, Shift-click, Ctrl- or Alt-click" className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold ${selectMode ? 'bg-primary/[0.15] text-primary ring-1 ring-inset ring-primary/40' : 'bg-white/[0.04] text-muted-foreground hover:text-foreground'}`}>
            <Check className="h-3.5 w-3.5" /><span>Select</span>
          </button>
        </div>
        {many || selectMode ? (
          <div className="flex shrink-0 items-center gap-2 border-b border-white/[0.06] bg-primary/[0.06] px-3 py-1.5 text-[11px]">
            <span className="font-semibold text-primary">{chosen.length} selected</span>
            <button type="button" onClick={() => setPicked(pickAll(order))} className="rounded-md px-1.5 py-0.5 text-muted-foreground hover:bg-white/[0.06] hover:text-foreground">Select all {order.length}</button>
            {chosen.some(item => !item.sfx) ? (
              <button type="button" onClick={() => setMoving(chosen.filter(item => !item.sfx))} className="inline-flex items-center gap-1 rounded-md bg-white/[0.06] px-2 py-0.5 font-semibold text-foreground hover:bg-white/[0.12]"><Folder className="h-3.5 w-3.5" /> Move</button>
            ) : null}
            <span className="ml-auto hidden text-[10px] text-muted-foreground lg:inline">Ctrl+A all · Shift-click a range · Ctrl/Alt-click one · Esc clears</span>
            <button type="button" onClick={() => { setPicked(NOTHING); setSelectMode(false) }} aria-label="Clear selection" className="rounded-md p-1 text-muted-foreground hover:bg-white/[0.06] hover:text-foreground ml-auto lg:ml-0"><X className="h-3.5 w-3.5" /></button>
          </div>
        ) : null}
        <div className="min-h-0 flex-1 overflow-y-auto p-3" onClick={event => { if (event.target === event.currentTarget && !selectMode) setPicked(NOTHING) }}>
          {shown.length ? (
            <div role="listbox" aria-multiselectable="true" aria-label="Files" className="grid select-none grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3">
              {shown.map(item => {
                const used = usage.get(item.id) ?? 0
                const active = current.ids.includes(item.id)
                return (
                  <div key={item.id} className="group relative" role="option" aria-selected={active}>
                  <button
                    type="button"
                    draggable={!item.sfx}
                    onDragStart={event => {
                      // Dragging one of the selected files carries all of them.
                      const ids = active ? chosen.filter(entry => !entry.sfx).map(entry => entry.id) : [item.id]
                      event.dataTransfer.setData('application/x-spyda-media', ids.join('\n'))
                      event.dataTransfer.effectAllowed = 'move'
                    }}
                    onClick={event => click(event, item)}
                    onDoubleClick={event => { if (!event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && !selectMode) onAdd(item) }}
                    title="Click to preview, double-click to add to the edit. Shift-click, Ctrl- or Alt-click to select several"
                    className={`block w-full overflow-hidden rounded-xl border bg-black/30 text-left transition-colors ${active ? 'border-primary ring-1 ring-primary/50' : 'border-white/[0.08] hover:border-white/25'}`}
                  >
                    <span className="relative block aspect-video bg-[#16171a]">
                      {item.thumbnail ? <img src={item.thumbnail} alt="" draggable={false} className="h-full w-full object-contain" /> : <span className="flex h-full items-center justify-center text-muted-foreground">{item.sfx ? <Zap className="h-6 w-6 text-[#7cc7ff]" /> : <MusicNote className="h-6 w-6 text-[#ffb36b]" />}</span>}
                      <span className="absolute bottom-1.5 right-1.5 rounded bg-black/70 px-1.5 font-mono text-[9px]">{item.kind === 'image' ? 'Picture' : formatTime(item.duration)}</span>
                      {used ? <span className="absolute left-1.5 top-1.5 rounded bg-primary px-1.5 text-[9px] font-semibold text-primary-foreground">In use · {used}</span> : null}
                      {item.favourite ? <Star className="absolute right-1.5 top-1.5 h-3.5 w-3.5 text-amber-300" /> : null}
                      {many || selectMode ? (
                        <span aria-hidden className={`absolute bottom-1.5 left-1.5 flex h-5 w-5 items-center justify-center rounded-full ring-1 ${active ? 'bg-primary text-primary-foreground ring-primary' : 'bg-black/60 ring-white/40'}`}>{active ? <Check className="h-3 w-3" /> : null}</span>
                      ) : null}
                    </span>
                    <span className="block truncate px-2 pt-1.5 text-[11px] font-medium">{item.name}</span>
                    <span className="block truncate px-2 pb-1.5 text-[10px] text-muted-foreground">{item.sfx ? (item.sfxCategory ?? 'Sound effect') : KIND_LABEL[item.kind]}{item.width ? ` · ${item.width}×${item.height}` : ''}{item.folder ? ` · ${item.folder}` : ''}</span>
                  </button>
                  {!item.sfx ? (
                    <span className={`absolute right-1.5 z-10 flex items-center gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100 ${item.favourite ? 'top-7' : 'top-1.5'}`}>
                      <button type="button" onClick={() => setMoving(active && chosen.length > 1 ? chosen.filter(entry => !entry.sfx) : [item])} title={item.folder ? `In ${item.folder}: move to another folder` : 'Move to a folder'} aria-label={`Move ${item.name} to a folder`}
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white/85 ring-1 ring-white/15 backdrop-blur hover:text-primary">
                        <Folder className="h-3.5 w-3.5" />
                      </button>
                      <DeleteMediaButton name={item.name} used={used} onDelete={() => onRemove(item)} />
                    </span>
                  ) : null}
                  </div>
                )
              })}
            </div>
          ) : (
            <button type="button" onClick={onImport} className="mx-auto mt-16 flex max-w-sm flex-col items-center gap-2 rounded-2xl border border-dashed border-white/[0.14] px-8 py-10 text-center hover:border-primary/50">
              <Upload className="h-6 w-6 text-primary" />
              <span className="text-[13px] font-semibold">{media.length ? 'Nothing in this bin yet' : 'Import your first files'}</span>
              <span className="text-[11px] leading-5 text-muted-foreground">Videos, pictures and music. Drop them anywhere on this page. They stay on this device and are saved with the project.</span>
            </button>
          )}
        </div>
      </section>

      {/* Preview and details */}
      <aside className="mac-sidebar flex w-[340px] shrink-0 flex-col overflow-y-auto border-l border-white/[0.06] bg-[#111214]">
        {many ? (
          <SelectionPanel items={chosen} usage={usage} folders={folders} deleteArmed={deleteArmed} onAddMany={onAddMany} onDelete={removeChosen} onUpdate={onUpdate} onClear={() => { setPicked(NOTHING); setSelectMode(false) }} />
        ) : selected ? <Inspector key={selected.id} item={selected} used={usage.get(selected.id) ?? 0} folders={folders} onAdd={onAdd} onLocate={onLocate} onRemove={onRemove} onUpdate={onUpdate} /> : (
          <div className="space-y-3 p-5 text-[12px] leading-5 text-muted-foreground">
            <p>Select a file to preview it and see its details.</p>
            <ul className="space-y-1 text-[11px]">
              <li><b className="text-foreground">Ctrl+A</b> selects everything in this section</li>
              <li><b className="text-foreground">Shift</b>-click selects a range</li>
              <li><b className="text-foreground">Ctrl</b>- or <b className="text-foreground">Alt</b>-click adds or removes one</li>
              <li><b className="text-foreground">Delete</b> twice deletes the selection · <b className="text-foreground">Esc</b> clears it</li>
            </ul>
          </div>
        )}
      </aside>
    </div>
  )
}

function SelectionPanel({ items, usage, folders, deleteArmed, onAddMany, onDelete, onUpdate, onClear }: {
  items: MediaItem[]; usage: Map<string, number>; folders: string[]; deleteArmed: boolean
  onAddMany: (items: MediaItem[]) => void; onDelete: () => void; onUpdate: (id: string, patch: Partial<MediaItem>) => void; onClear: () => void
}) {
  const files = items.filter(item => !item.sfx)
  const used = files.reduce((sum, item) => sum + (usage.get(item.id) ?? 0), 0)
  const length = items.reduce((sum, item) => sum + (item.kind === 'image' ? 0 : item.duration), 0)
  const size = files.reduce((sum, item) => sum + (item.size ?? 0), 0)
  const allFavourite = files.length > 0 && files.every(item => item.favourite)
  const folderOf = new Set(files.map(item => item.folder ?? ''))
  const count = (kind: MediaItem['kind']) => items.filter(item => item.kind === kind && !item.sfx).length
  const parts: Array<[number, string]> = [[count('video'), 'video'], [count('image'), 'picture'], [count('audio'), 'song'], [items.filter(item => item.sfx).length, 'sound effect']]
  return (
    <div className="flex flex-col">
      <div className="relative flex aspect-video items-center justify-center overflow-hidden bg-black">
        {items.slice(0, 4).map((item, index) => (
          <span key={item.id} className="absolute h-[62%] w-[62%] overflow-hidden rounded-lg bg-[#16171a] shadow-[0_8px_24px_rgba(0,0,0,0.5)] ring-1 ring-white/15" style={{ transform: `translate(${(index - 1.5) * 14}px, ${(index - 1.5) * 8}px) rotate(${(index - 1.5) * 4}deg)` }}>
            {item.thumbnail ? <img src={item.thumbnail} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center">{item.sfx ? <Zap className="h-8 w-8 text-[#7cc7ff]" /> : <MusicNote className="h-8 w-8 text-[#ffb36b]" />}</span>}
          </span>
        ))}
      </div>
      <div className="space-y-4 p-4">
        <div>
          <p className="text-[14px] font-semibold">{items.length} files selected</p>
          <p className="text-[11px] text-muted-foreground">{parts.filter(([n]) => n).map(([n, word]) => `${n} ${word}${n === 1 ? '' : 's'}`).join(' · ')}</p>
        </div>
        <dl className="grid grid-cols-[92px_1fr] gap-y-1.5 text-[11px]">
          <dt className="text-muted-foreground">Total length</dt><dd>{length ? formatTime(length) : 'Stills only'}</dd>
          <dt className="text-muted-foreground">Total size</dt><dd>{fileSize(size)}</dd>
          <dt className="text-muted-foreground">In the edit</dt><dd>{used ? `${used} ${used === 1 ? 'time' : 'times'}` : 'None of them yet'}</dd>
        </dl>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => onAddMany(items)} className="col-span-2 inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-primary text-[12px] font-semibold text-primary-foreground"><Plus className="h-4 w-4" /> Add all {items.length} to the edit</button>
          {files.length ? (
            <button type="button" onClick={() => { for (const item of files) onUpdate(item.id, { favourite: !allFavourite }) }} aria-pressed={allFavourite} className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border text-[11px] font-semibold ${allFavourite ? 'border-amber-300/40 bg-amber-300/10 text-amber-200' : 'border-white/[0.1] hover:bg-white/[0.06]'}`}><Star className="h-3.5 w-3.5" /> {allFavourite ? 'Unfavourite' : 'Favourite all'}</button>
          ) : null}
          <button type="button" onClick={onClear} className={`h-8 rounded-lg border border-white/[0.1] text-[11px] font-semibold hover:bg-white/[0.06] ${files.length ? '' : 'col-span-2'}`}>Clear selection</button>
          {files.length ? (
            deleteArmed ? (
              <button type="button" onClick={onDelete} className="col-span-2 inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-red-400/50 bg-red-500/15 text-[11px] font-semibold text-red-200"><Trash2 className="h-3.5 w-3.5" /> Press Delete again, or tap here</button>
            ) : (
              <DeleteMediaButton variant="wide" name={`${files.length} files`} used={used} onDelete={onDelete} className="col-span-2" />
            )
          ) : null}
        </div>
        {files.length < items.length && files.length ? <p className="text-[10px] text-muted-foreground">Built-in sound effects can be added, but not deleted or moved to folders.</p> : null}
        {files.length ? (
          <div>
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Move to folder</span>
            <SpydaSelect
              ariaLabel="Move to folder"
              value={folderOf.size === 1 ? [...folderOf][0] : '__mixed'}
              onChange={folder => { if (folder !== '__mixed') for (const item of files) onUpdate(item.id, { folder: folder || null }) }}
              options={[...(folderOf.size > 1 ? [{ value: '__mixed', label: 'Several folders', disabled: true }] : []), { value: '', label: 'No folder' }, ...folders.map(folder => ({ value: folder, label: folder }))]}
              className="mt-1 flex h-8 w-full rounded-lg bg-white/[0.05] px-2.5 text-[12px] hover:bg-white/[0.08]"
            />
          </div>
        ) : null}
      </div>
    </div>
  )
}

function Inspector({ item, used, folders, onAdd, onLocate, onRemove, onUpdate }: {
  item: MediaItem; used: number; folders: string[]
  onAdd: (item: MediaItem) => void; onLocate: (item: MediaItem) => void; onRemove: (item: MediaItem) => void; onUpdate: (id: string, patch: Partial<MediaItem>) => void
}) {
  const [name, setName] = useState(item.name)
  const [playing, setPlaying] = useState(false)
  const player = useRef<HTMLVideoElement | HTMLAudioElement | null>(null)
  const secure = useRef<SecureVideoHandle>(null)
  useEffect(() => () => { player.current?.pause(); secure.current?.video?.pause() }, [])
  const toggle = () => {
    const element = item.kind === 'video' ? secure.current?.video : player.current
    if (!element) return
    if (element.paused) void element.play().then(() => setPlaying(true)).catch(() => undefined)
    else { element.pause(); setPlaying(false) }
  }
  const rows: Array<[string, string]> = [
    ['Type', item.sfx ? `Sound effect${item.sfxCategory ? ` · ${item.sfxCategory}` : ''}` : KIND_LABEL[item.kind]],
    ['Length', item.kind === 'image' ? 'Still' : formatTime(item.duration)],
    ['Size', item.width ? `${item.width} × ${item.height}` : '—'],
    ['File', item.sfx ? 'Built into Spyda' : fileSize(item.size)],
    ['Added', item.addedAt ? new Date(item.addedAt).toLocaleString() : item.sfx ? '—' : 'Before this update'],
    ['In the edit', used ? `${used} ${used === 1 ? 'time' : 'times'}` : 'Not yet'],
  ]
  return (
    <div className="flex flex-col">
      <div className="relative flex aspect-video items-center justify-center bg-black">
        {item.kind === 'video' ? (
          <SecureVideo ref={secure} src={item.url} className="h-full w-full" onEnded={() => setPlaying(false)} onPause={() => setPlaying(false)} onPlay={() => setPlaying(true)} onClick={toggle} />
        ) : item.kind === 'image' ? (
          <SecureImage clean src={item.url} alt="" className="h-full w-full object-contain" />
        ) : (
          <>
            <audio ref={node => { player.current = node }} src={item.url} onEnded={() => setPlaying(false)} />
            {item.sfx ? <Zap className="h-10 w-10 text-[#7cc7ff]" /> : <MusicNote className="h-10 w-10 text-[#ffb36b]" />}
          </>
        )}
        {item.kind !== 'image' ? (
          <button type="button" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} className="absolute bottom-3 left-3 flex h-10 w-10 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[0_0_14px_rgba(157,250,176,0.35)]">
            {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-[1px]" />}
          </button>
        ) : null}
      </div>
      <div className="space-y-4 p-4">
        {item.sfx ? <p className="text-[14px] font-semibold">{item.name}</p> : (
          <input value={name} onChange={event => setName(event.target.value)} onBlur={() => { const clean = name.trim(); if (clean && clean !== item.name) onUpdate(item.id, { name: clean }); else setName(item.name) }} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') (event.target as HTMLInputElement).blur() }} aria-label="File name" title="Click to rename" className="w-full rounded-md bg-transparent px-1 py-0.5 text-[14px] font-semibold outline-none hover:bg-white/[0.04] focus:bg-white/[0.06] focus:ring-1 focus:ring-primary/50" />
        )}
        <dl className="grid grid-cols-[92px_1fr] gap-y-1.5 text-[11px]">
          {rows.map(([label, value]) => <div key={label} className="contents"><dt className="text-muted-foreground">{label}</dt><dd className="truncate">{value}</dd></div>)}
        </dl>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => onAdd(item)} className="col-span-2 inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-primary text-[12px] font-semibold text-primary-foreground"><Plus className="h-4 w-4" /> Add at the playhead</button>
          {used ? <button type="button" onClick={() => onLocate(item)} className="h-8 rounded-lg border border-white/[0.1] text-[11px] font-semibold hover:bg-white/[0.06]">Show in the edit</button> : null}
          {!item.sfx ? <button type="button" onClick={() => onUpdate(item.id, { favourite: !item.favourite })} aria-pressed={Boolean(item.favourite)} className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border text-[11px] font-semibold ${item.favourite ? 'border-amber-300/40 bg-amber-300/10 text-amber-200' : 'border-white/[0.1] hover:bg-white/[0.06]'}`}><Star className="h-3.5 w-3.5" /> {item.favourite ? 'Favourite' : 'Add to favourites'}</button> : null}
          {!item.sfx ? <DeleteMediaButton variant="wide" name={item.name} used={used} onDelete={() => onRemove(item)} className="col-span-2" /> : null}
        </div>
        {!item.sfx ? (
          <label className="block">
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Folder</span>
            <SpydaSelect
              ariaLabel="Folder"
              value={item.folder ?? ''}
              onChange={folder => onUpdate(item.id, { folder: folder || null })}
              options={[{ value: '', label: 'No folder' }, ...folders.map(folder => ({ value: folder, label: folder }))]}
              className="mt-1 flex h-8 w-full rounded-lg bg-white/[0.05] px-2.5 text-[12px] hover:bg-white/[0.08]"
            />
          </label>
        ) : null}
      </div>
    </div>
  )
}

/** Picks a folder for some files: a bottom sheet on phones, a small dialog on larger screens. */
function MoveToFolder({ items, folders, onMove, onCreate, onClose }: {
  items: MediaItem[]; folders: string[]
  onMove: (folder: string | null) => void
  onCreate: (name: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState<string | null>(null)
  const same = new Set(items.map(item => item.folder ?? ''))
  const current = same.size === 1 ? [...same][0] : null
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  const row = (folder: string | null, label: string) => {
    const here = current === (folder ?? '')
    return (
      <button key={folder ?? ''} type="button" onClick={() => onMove(folder)} aria-current={here ? 'true' : undefined}
        className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[13px] transition-colors ${here ? 'bg-primary/[0.12] font-semibold text-primary' : 'hover:bg-white/[0.06]'}`}>
        {folder ? <Folder className="h-4 w-4 shrink-0" /> : <Library className="h-4 w-4 shrink-0" />}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {here ? <Check className="h-4 w-4 shrink-0" /> : null}
      </button>
    )
  }
  // On top of everything (the page's panels would otherwise clip it).
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 sm:items-center" onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div role="dialog" aria-modal="true" aria-label="Move to folder" className="max-h-[80dvh] w-full overflow-y-auto rounded-t-2xl border border-white/[0.1] bg-[#15161a] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-20px_60px_rgba(0,0,0,0.5)] sm:max-w-[360px] sm:rounded-2xl sm:pb-4">
        <div className="mb-3 flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold">Move to folder</h2>
            <p className="truncate text-[11px] text-muted-foreground">{items.length === 1 ? items[0].name : `${items.length} files`}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-1">
          {row(null, 'No folder')}
          {folders.map(folder => row(folder, folder))}
        </div>
        {name == null ? (
          <button type="button" onClick={() => setName('')} className="mt-2 flex h-11 w-full items-center gap-3 rounded-xl border border-dashed border-white/[0.14] px-3 text-left text-[13px] text-muted-foreground hover:border-primary/50 hover:text-foreground">
            <FolderPlus className="h-4 w-4 shrink-0" /> New folder
          </button>
        ) : (
          <form className="mt-2 flex gap-2" onSubmit={event => { event.preventDefault(); onCreate(name) }}>
            <input autoFocus value={name} onChange={event => setName(event.target.value)} onKeyDown={event => event.stopPropagation()} maxLength={40} placeholder="Folder name, e.g. B-roll" aria-label="New folder name"
              className="h-11 min-w-0 flex-1 rounded-xl border border-white/[0.1] bg-black/30 px-3 text-[16px] outline-none focus:border-primary/60 sm:text-[13px]" />
            <button type="submit" disabled={!name.trim()} className="h-11 shrink-0 rounded-xl bg-primary px-4 text-[13px] font-semibold text-primary-foreground disabled:opacity-40">Move</button>
          </form>
        )}
      </div>
    </div>,
    document.body,
  )
}
