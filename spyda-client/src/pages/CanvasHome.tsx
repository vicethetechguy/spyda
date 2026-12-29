import { SecureImage } from '../components/secure/SecureMedia'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { LEAVE, SlidingPill } from '../components/ui/MotionKit'
import { useEnter } from '../lib/use-enter'
import CreateDesignDialog from '../components/CreateDesignDialog'
import { useAuth } from '../lib/AuthContext'
import { createBlankCanvasProject } from '../lib/canvas-launch'
import { EXPLORE, FORMATS, exploreMatches, type ExploreItem } from '../lib/design-formats'
import TemplateTile from '../components/templates/TemplateTile'
import SyncStatus from '../components/SyncStatus'
import { PROJECTS_UPDATED_EVENT, deleteProject, readProjects, saveProject, type StoredProject } from '../lib/project-store'
import { ArrowLeft, BookOpen, Clapperboard, FileImage, FolderOpen, Image, ImagePlus, Layers3, LayoutTemplate, Maximize2, Monitor, MoreHorizontal, Play, Plus, Search, Shapes, Smartphone, Sparkles, Star, Trash2, Type, WandSparkles, X, Briefcase, GraduationCap } from '../components/ui/icons'

/**
 * Canvas mode's start page: a rail on the left (a bar at the bottom on a
 * phone), a big search, the formats people start from, and recent designs.
 * The + button opens "Create a design"; a design opens in the editor.
 */

type Tab = 'home' | 'recent' | 'learn' | 'templates' | 'favorites'
const TABS: { id: Tab; label: string; short: string; icon: typeof Layers3 }[] = [
  { id: 'home', label: 'Home', short: 'Home', icon: HomeGlyph as unknown as typeof Layers3 },
  { id: 'recent', label: 'Your designs', short: 'Designs', icon: FolderOpen },
  { id: 'templates', label: 'My templates', short: 'My templates', icon: LayoutTemplate },
  { id: 'favorites', label: 'Favorites', short: 'Favorites', icon: Star },
  { id: 'learn', label: 'Learn', short: 'Learn', icon: GraduationCap },
]

/** The formats in the row under the search, each drawn in its own shape. */
const STARTERS: { id: string; name: string; icon: typeof Layers3; look: string; shape: string }[] = [
  { id: 'biz-card', name: 'Business card', icon: Briefcase, look: 'linear-gradient(140deg,#8f5bff,#5b21c9)', shape: 'h-9 w-[58px]' },
  { id: 'logo', name: 'Logo', icon: Shapes, look: 'linear-gradient(150deg,#22d3ee,#4f46e5)', shape: 'h-12 w-12 !rounded-full' },
  { id: 'presentation', name: 'Presentation', icon: Monitor, look: 'linear-gradient(140deg,#ffa24d,#ee5a1c)', shape: 'h-9 w-[60px]' },
  { id: 'ig-post', name: 'Instagram post', icon: Image, look: 'linear-gradient(150deg,#ff5fa2,#f97316)', shape: 'h-[54px] w-11' },
  { id: 'a4', name: 'A4 flyer', icon: FileImage, look: 'linear-gradient(150deg,#38bdf8,#2747d8)', shape: 'h-[54px] w-10' },
  { id: 'story', name: 'Story or reel', icon: Smartphone, look: 'linear-gradient(160deg,#f472d0,#7c3aed)', shape: 'h-[56px] w-8' },
  { id: 'yt-thumb', name: 'YouTube thumbnail', icon: Play, look: 'linear-gradient(140deg,#ff5a5a,#d00f1f)', shape: 'h-9 w-[58px]' },
  { id: 'video', name: 'Mobile video', icon: Clapperboard, look: 'linear-gradient(150deg,#e879f9,#9d1fd0)', shape: 'h-[56px] w-8' },
  { id: 'ebook', name: 'Ebook', icon: BookOpen, look: 'linear-gradient(150deg,#f3cf7a,#b27a1f)', shape: 'h-[54px] w-10' },
  { id: 'motion', name: 'Motion design', icon: Sparkles, look: 'linear-gradient(150deg,#4ade80,#0f8a6a)', shape: 'h-[54px] w-11' },
  { id: 'poster', name: 'Poster', icon: Type, look: 'linear-gradient(150deg,#fb7185,#be123c)', shape: 'h-[54px] w-10' },
]

type Essential = {
  id: string
  title: string
  blurb: string
  icon: typeof Layers3
  art: string
  steps: string[]
}

const ESSENTIALS: Essential[] = [
  {
    id: 'intro', title: 'Intro to Canvas mode', blurb: 'Start designing, fast.', icon: Layers3,
    art: 'radial-gradient(120% 90% at 20% 10%, #9dfab0 0%, #1f7a55 45%, #0b1a14 100%)',
    steps: ['Press + to pick a size: Instagram post, story, flyer, A4 or your own.', 'Pick a tool on the left rail: text, shapes, lines, the pen or a picture.', 'Click any layer to edit it; its settings appear on the right.', 'Export PNG or JPEG from the top right when you are done.'],
  },
  {
    id: 'magic', title: 'Magic Layers', blurb: 'Turn a flat flyer into layers.', icon: WandSparkles,
    art: 'radial-gradient(110% 90% at 80% 0%, #c084fc 0%, #6d28d9 40%, #120a24 100%)',
    steps: ['Place a picture of a flyer on the canvas.', 'Select it and press Magic layers in its settings.', 'Its words become live text, its subject and logos become layers, and the background is filled in.', 'Undo puts the picture back the way it was.'],
  },
  {
    id: 'text', title: 'Text effects', blurb: 'Curved text, 3D and neon.', icon: Type,
    art: 'linear-gradient(135deg, #ff4d8d 0%, #ff9f1c 55%, #ffd23f 100%)',
    steps: ['Select a text layer.', 'Under Text effects, pick a one-click style such as Neon, Retro 3D or Sticker.', 'Bend the words with Curve, or press Arch, Circle or Dip.', 'Add a long shadow, sticker outline or glow, and tune each one.'],
  },
  {
    id: 'shapes', title: 'Shapes and photo frames', blurb: '85 shapes, 32 frames.', icon: Shapes,
    art: 'radial-gradient(120% 100% at 0% 100%, #38bdf8 0%, #1d4ed8 45%, #0a1024 100%)',
    steps: ['Press S, or the shapes button on the rail.', 'Shapes: insert badges, bursts, arrows, callouts and more.', 'Photo frames: pick a frame, then a photo; it goes in cut to the shape.', 'Any shape: press "Fill this shape with a photo" in its settings.'],
  },
  {
    id: 'video', title: 'Design to video', blurb: 'Move between design and video.', icon: Clapperboard,
    art: 'linear-gradient(160deg, #0ea5e9 0%, #7c3aed 50%, #f43f5e 100%)',
    steps: ['Animate any layer from its Animate settings, then press Play.', 'Use the Design | Video switch at the top to open the video editor.', 'Send to video takes the current design along as a clip.'],
  },
]

function timeAgo(value: string) {
  const diff = Date.now() - Date.parse(value)
  if (!Number.isFinite(diff)) return ''
  const minutes = Math.round(diff / 60000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  return days < 30 ? `${days} d ago` : new Date(value).toLocaleDateString()
}

/** "Instagram post" for a size Spyda knows, otherwise the size itself. */
function formatName(size: string | null) {
  return FORMATS.find(format => `${format.width} × ${format.height}` === size)?.name ?? size
}

function canvasSize(project: StoredProject): string | null {
  type Size = { width?: number; height?: number }
  const breakdown = project.breakdown as { canvas?: Size; design?: { metadata?: Size } } | undefined
  const { width, height } = breakdown?.canvas ?? breakdown?.design?.metadata ?? {}
  return width && height ? `${width} × ${height}` : null
}

function useDesigns() {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const refresh = () => setVersion(value => value + 1)
    window.addEventListener(PROJECTS_UPDATED_EVENT, refresh)
    window.addEventListener('storage', refresh)
    return () => { window.removeEventListener(PROJECTS_UPDATED_EVENT, refresh); window.removeEventListener('storage', refresh) }
  }, [])
  return useMemo(() => {
    void version
    // One card per design: extra pages of a design open from its first page.
    return readProjects()
      .filter(project => Boolean(project.breakdown) && Number(project.pageNumber ?? 1) <= 1)
      .sort((a, b) => Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt))
  }, [version])
}

function HomeGlyph({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1v-8.5Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  )
}

/** Rounded like the artboard, with a dark shadow for the edge. */
const DESIGN_LOOK = 'rounded-xl shadow-[0_2px_6px_rgba(0,0,0,0.4),0_14px_28px_-10px_rgba(0,0,0,0.8)]'
/** Black shadows vanish on this near-black page, so the lift comes from a soft one in the design's own colours. */
const DESIGN_GLOW = 'pointer-events-none absolute left-[7%] top-[12%] -z-10 h-[94%] w-[86%] rounded-xl blur-[18px]'

function DesignCard({ project, onOpen, onFavorite, onTemplate, onDelete }: {
  project: StoredProject
  onOpen: () => void
  onFavorite: () => void
  onTemplate: () => void
  onDelete: () => void
}) {
  const [menu, setMenu] = useState(false)
  const preview = [project.pagePreview, project.generatedImage, project.referencePreview].find(value => typeof value === 'string' && value) as string | undefined
  const favorite = project.favorite === true
  const size = canvasSize(project)
  const [width, height] = (size ?? '').split(/\D+/).map(Number)
  const ratio = width && height ? width / height : 4 / 5
  return (
    <div className="group relative flex w-full flex-col items-center gap-3.5">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open ${project.name}`}
        className="flex aspect-[4/5] w-full items-end justify-center rounded-xl outline-none [container-type:size] focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:ring-offset-4 focus-visible:ring-offset-[#0b0c0d]"
      >
        {/* The design itself is the card: whole, in its own shape, lifted off the page by its shadow. */}
        <span className="relative isolate block transition-transform duration-200 ease-out group-hover:-translate-y-1 motion-reduce:transform-none">
          <span aria-hidden="true" className={`${DESIGN_GLOW} ${preview ? 'opacity-60 saturate-150' : 'bg-white/20'}`}>
            {preview ? <SecureImage src={preview} unlockKey={`project:${project.id}`} maxEdge={48} className="h-full w-full rounded-xl" /> : null}
          </span>
          {preview
            ? <SecureImage src={preview} unlockKey={`project:${project.id}`} alt="" className={`block max-h-[100cqh] max-w-[100cqw] ${DESIGN_LOOK}`} />
            : <span className={`grid place-items-center bg-white text-[10px] text-black/40 ${DESIGN_LOOK}`} style={{ aspectRatio: ratio, width: `min(100cqw, calc(100cqh * ${ratio}))` }}>Blank</span>}
          {favorite ? <Star className="absolute left-2 top-2 h-3.5 w-3.5 fill-amber-300 text-amber-300 drop-shadow-[0_1px_3px_rgba(0,0,0,0.7)]" /> : null}
        </span>
      </button>
      <div className="w-full min-w-0 px-0.5">
        <p className="truncate text-[13px] font-semibold text-foreground">{project.name}</p>
        <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">{[formatName(size), timeAgo(project.updatedAt || project.createdAt)].filter(Boolean).join(' · ')}</p>
      </div>
      <button
        type="button"
        onClick={() => setMenu(open => !open)}
        aria-label={`More for ${project.name}`}
        aria-expanded={menu}
        className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-black/60 text-white opacity-0 backdrop-blur transition-opacity focus:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100"
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {menu ? (
        <div role="menu" onMouseLeave={() => setMenu(false)} className="absolute right-2 top-10 z-20 w-44 overflow-hidden rounded-lg border border-white/10 bg-[#1b1c1f] py-1 text-[12px] shadow-xl">
          <button role="menuitem" type="button" onClick={() => { setMenu(false); onFavorite() }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-white/[0.06]">
            <Star className="h-3.5 w-3.5" /> {favorite ? 'Remove from favorites' : 'Add to favorites'}
          </button>
          <button role="menuitem" type="button" onClick={() => { setMenu(false); onTemplate() }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-white/[0.06]">
            <LayoutTemplate className="h-3.5 w-3.5" /> {project.template === true ? 'Remove from my templates' : 'Save as my template'}
          </button>
          <button role="menuitem" type="button" onClick={() => { setMenu(false); onDelete() }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-red-300 hover:bg-red-500/10">
            <Trash2 className="h-3.5 w-3.5" /> Delete design
          </button>
        </div>
      ) : null}
    </div>
  )
}

function EssentialCard({ item, onOpen }: { item: Essential; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group relative flex aspect-[1.05] w-full flex-col justify-end overflow-hidden rounded-xl text-left transition-all hover:-translate-y-0.5"
      style={{ background: item.art }}
    >
      <item.icon className="absolute left-1/2 top-[38%] h-14 w-14 -translate-x-1/2 -translate-y-1/2 text-white/85 drop-shadow-[0_6px_20px_rgba(0,0,0,0.35)] transition-transform group-hover:scale-110" strokeWidth={1.4} />
      <span className="relative bg-gradient-to-t from-black/80 via-black/55 to-transparent px-3 pb-2.5 pt-6">
        <span className="block text-[12.5px] font-semibold text-white">{item.title}</span>
        <span className="block text-[11px] leading-4 text-white/65">{item.blurb}</span>
      </span>
    </button>
  )
}

function SectionHeading({ title, onMore }: { title: string; onMore?: () => void }) {
  return (
    <div className="mb-4 flex items-baseline justify-between gap-4">
      <h2 className="font-heading text-[19px] font-semibold tracking-[-0.01em] text-foreground sm:text-[21px]">{title}</h2>
      {onMore ? <button type="button" onClick={onMore} className="shrink-0 py-1 text-[13px] font-medium text-foreground/80 transition-colors hover:text-foreground">See all</button> : null}
    </div>
  )
}

function Starter({ name, onClick, children }: { name: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="group flex w-[88px] shrink-0 select-none flex-col items-center gap-2 text-center outline-none">
      <span className="grid h-[60px] place-items-center transition-transform duration-200 ease-out group-hover:-translate-y-0.5 group-active:scale-95 motion-reduce:transform-none">{children}</span>
      <span className="text-[12px] font-medium leading-4 text-foreground/80 group-hover:text-foreground group-focus-visible:text-primary">{name}</span>
    </button>
  )
}
const SOFT = 'grid h-12 w-12 place-items-center rounded-2xl bg-primary/15 text-primary'

/** One row of formats that scrolls sideways, with an arrow while there is more. */
function StarterRow({ onStart }: { onStart: (item: ExploreItem) => void }) {
  const row = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ start: true, end: true })
  useEffect(() => {
    const node = row.current
    if (!node) return
    const update = () => setEdges({ start: node.scrollLeft < 4, end: node.scrollLeft + node.clientWidth >= node.scrollWidth - 4 })
    update()
    node.addEventListener('scroll', update, { passive: true })
    const watch = new ResizeObserver(update)
    watch.observe(node)
    return () => { node.removeEventListener('scroll', update); watch.disconnect() }
  }, [])
  const page = (way: 1 | -1) => row.current?.scrollBy({ left: way * (row.current.clientWidth - 90), behavior: 'smooth' })
  const arrow = 'absolute top-[14px] hidden h-8 w-8 place-items-center rounded-full bg-[#26272b] text-foreground shadow-[0_6px_18px_rgba(0,0,0,0.45)] transition-transform hover:scale-105 sm:grid'
  const fade = `linear-gradient(to right, ${edges.start ? '#000' : 'transparent'}, #000 56px, #000 calc(100% - 56px), ${edges.end ? '#000' : 'transparent'})`
  return (
    <div className="relative min-w-0 flex-1">
      <div ref={row} className="flex gap-3 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" style={{ maskImage: fade, WebkitMaskImage: fade }}>
        {STARTERS.map(item => (
          <Starter key={item.id} name={item.name} onClick={() => onStart(EXPLORE.find(entry => entry.id === item.id)!)}>
            <span className={`grid place-items-center rounded-[9px] text-white shadow-[0_8px_18px_-6px_rgba(0,0,0,0.6)] ${item.shape}`} style={{ background: item.look }}><item.icon className="h-5 w-5" strokeWidth={1.8} /></span>
          </Starter>
        ))}
      </div>
      {edges.start ? null : <button type="button" onClick={() => page(-1)} aria-label="Earlier formats" className={`${arrow} left-0`}><ArrowLeft className="h-4 w-4" /></button>}
      {edges.end ? null : <button type="button" onClick={() => page(1)} aria-label="More formats" className={`${arrow} right-0`}><ArrowLeft className="h-4 w-4 rotate-180" /></button>}
    </div>
  )
}

function Empty({ icon, title, body, action }: { icon: ReactNode; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl bg-white/[0.03] px-6 py-14 text-center">
      <span className="mb-3 grid h-11 w-11 place-items-center rounded-full bg-white/[0.05] text-muted-foreground">{icon}</span>
      <p className="text-[13px] font-medium text-foreground">{title}</p>
      <p className="mt-1 max-w-sm text-[12px] leading-5 text-muted-foreground">{body}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}

export default function CanvasHome() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const designs = useDesigns()
  const [tab, setTab] = useState<Tab>('home')
  const pageRef = useRef<HTMLDivElement>(null)
  useEnter(pageRef, tab)
  const [creating, setCreating] = useState<false | 'for-you' | 'custom'>(false)
  const [lesson, setLesson] = useState<Essential | null>(null)
  const [query, setQuery] = useState('')
  const [toDelete, setToDelete] = useState<StoredProject | null>(null)

  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>
  const name = String(meta.username || meta.full_name || meta.name || user?.email?.split('@')[0] || 'designer')

  const open = (project: StoredProject) => navigate(`/editor/${encodeURIComponent(project.id)}`)
  const fromTemplate = (project: StoredProject) => {
    // A template opens as a fresh copy, so the template itself stays as it is.
    const id = `spyda-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Date.now().toString(36)}`
    const now = new Date().toISOString()
    const { pageGroup: _group, pageNumber: _page, template: _template, favorite: _favorite, ...rest } = project
    void _group; void _page; void _template; void _favorite
    saveProject({ ...rest, id, name: `${project.name} copy`, createdAt: now, updatedAt: now })
    navigate(`/editor/${encodeURIComponent(id)}`)
  }
  // Marking a design keeps its place in Recent designs.
  const toggle = (project: StoredProject, key: 'favorite' | 'template') => saveProject({ ...project, [key]: project[key] !== true })
  const confirmDelete = () => {
    if (!toDelete) return
    readProjects().filter(project => project.id === toDelete.id || (toDelete.pageGroup && project.pageGroup === toDelete.pageGroup)).forEach(project => deleteProject(project.id))
    setToDelete(null)
  }

  const filtered = useMemo(() => {
    const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
    return words.length ? designs.filter(project => words.every(word => project.name.toLowerCase().includes(word))) : designs
  }, [designs, query])
  const favorites = filtered.filter(project => project.favorite === true)
  const templates = filtered.filter(project => project.template === true)

  const grid = (projects: StoredProject[], onOpen = open) => (
    <div className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 xl:gap-x-6">
      <AnimatePresence mode="popLayout" initial={false}>
      {projects.map(project => (
        <m.div layout="position" exit={{ opacity: 0, scale: 0.94, transition: LEAVE }} key={project.id}>
        <DesignCard
          project={project}
          onOpen={() => onOpen(project)}
          onFavorite={() => toggle(project, 'favorite')}
          onTemplate={() => toggle(project, 'template')}
          onDelete={() => setToDelete(project)}
        />
        </m.div>
      ))}
      </AnimatePresence>
    </div>
  )
  const go = (next: Tab) => { setTab(next); setQuery('') }
  const start = (item: ExploreItem) => navigate('path' in item.open ? item.open.path : `/editor/${encodeURIComponent(createBlankCanvasProject(item.open.canvas))}`)
  // Up one step: from a list to Home, from Home to Spyda AI.
  const backLabel = tab === 'home' ? 'Back to Spyda AI' : 'Back to Home'
  const back = () => { if (tab === 'home') navigate('/workspace'); else go('home') }
  const searching = query.trim().length > 0
  const formats = searching ? exploreMatches(query, null) : []
  const tile = (item: ExploreItem, className = '') => <TemplateTile key={item.id} id={item.id} name={item.name} width={item.width} height={item.height} onClick={() => start(item)} className={className} />
  const newButton = (
    <button type="button" onClick={() => setCreating('for-you')} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-4 text-[12px] font-semibold text-primary-foreground transition-transform hover:-translate-y-0.5">
      <Plus className="h-3.5 w-3.5" /> Create a design
    </button>
  )
  const essentials = (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(145px,1fr))] gap-3.5">
      {ESSENTIALS.map(item => <EssentialCard key={item.id} item={item} onOpen={() => setLesson(item)} />)}
    </div>
  )

  const letter = <span className="grid h-10 w-10 place-items-center rounded-full bg-primary text-[14px] font-bold uppercase text-primary-foreground">{name.slice(0, 1)}</span>
  const searchBox = (big: boolean) => (
    <label className={`flex w-full items-center gap-3 bg-black/30 text-muted-foreground backdrop-blur-md transition-shadow focus-within:shadow-[0_0_0_2px_hsl(var(--primary)/0.7)] ${big ? 'h-[54px] rounded-2xl px-5 sm:h-[62px]' : 'h-11 max-w-sm rounded-full px-4'}`}>
      <Search className={big ? 'h-5 w-5 shrink-0 text-foreground' : 'h-4 w-4 shrink-0'} />
      <input value={query} onChange={event => setQuery(event.target.value)} placeholder={big ? 'Search your designs and formats' : 'Search your designs'} aria-label={big ? 'Search your designs and formats' : 'Search your designs'} enterKeyHint="search" className={`min-w-0 flex-1 bg-transparent text-[16px] text-foreground outline-none placeholder:text-muted-foreground ${big ? '' : 'sm:text-[13px]'}`} />
      {query ? <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="grid h-8 w-8 shrink-0 place-items-center rounded-full hover:bg-white/[0.08] hover:text-foreground"><X className="h-4 w-4" /></button> : null}
    </label>
  )

  return (
    <main className="themed-page flex h-[100dvh] flex-col overflow-hidden bg-[#0b0c0d] text-foreground sm:flex-row">
      {/* Computer: the rail */}
      <nav aria-label="Canvas home" className="hidden w-[84px] shrink-0 flex-col items-center gap-1 overflow-y-auto py-3 [scrollbar-width:none] sm:flex">
        <button type="button" onClick={back} aria-label={backLabel} title={backLabel} className="group flex w-[72px] flex-col items-center gap-1 text-[11px] font-medium text-foreground/80 hover:text-foreground">
          <span className="grid h-10 w-10 place-items-center rounded-xl transition-colors group-hover:bg-white/[0.08]"><ArrowLeft className="h-5 w-5" /></span>Back
        </button>
        <button type="button" onClick={() => setCreating('for-you')} aria-label="Create a design" title="Create a design" className="group mb-2 mt-2 flex w-[72px] flex-col items-center gap-1.5 text-[11px] font-medium text-foreground/80 hover:text-foreground">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-primary text-primary-foreground transition-transform group-hover:scale-105 group-active:scale-95"><Plus className="h-5 w-5" strokeWidth={2} /></span>Create
        </button>
        {TABS.map(item => (
          <button key={item.id} type="button" onClick={() => go(item.id)} aria-current={tab === item.id ? 'page' : undefined} title={item.label} className={`group flex w-[80px] flex-col items-center gap-1 whitespace-nowrap pb-1.5 text-[11px] font-medium transition-colors ${tab === item.id ? 'text-foreground' : 'text-foreground/70 hover:text-foreground'}`}>
            <span className={`relative isolate grid h-9 w-11 place-items-center rounded-xl transition-colors ${tab === item.id ? 'text-primary' : 'group-hover:bg-white/[0.08]'}`}>
              {tab === item.id ? <SlidingPill id="canvas-home-rail" className="rounded-xl bg-primary/20" /> : null}
              <item.icon className="h-5 w-5" />
            </span>{item.short}
          </button>
        ))}
        <button type="button" onClick={() => navigate('/workspace?view=settings')} aria-label={`${name}, settings`} title={name} className="mt-auto shrink-0 pt-3 transition-transform hover:scale-105">{letter}</button>
      </nav>

      <div ref={pageRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto slim-scroll sm:py-2">
        <div className="min-h-full overflow-hidden bg-white/[0.025] pb-8 sm:rounded-[22px]" style={{ backgroundImage: tab === 'home' ? 'radial-gradient(90% 300px at 0% 0%, hsl(var(--primary) / 0.34), transparent), radial-gradient(80% 340px at 100% 0%, hsl(var(--primary) / 0.2), transparent)' : undefined }}>
          {/* Phone: back, sync and account */}
          <div className="flex items-center gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:hidden">
            <button type="button" onClick={back} aria-label={backLabel} className="grid h-11 w-11 place-items-center rounded-full bg-white/[0.08] active:scale-95"><ArrowLeft className="h-5 w-5" /></button>
            <span className="flex-1" />
            <SyncStatus />
            <button type="button" onClick={() => navigate('/workspace?view=settings')} aria-label={`${name}, settings`} className="active:scale-95">{letter}</button>
          </div>
          <div className="mx-auto max-w-[1400px] px-4 sm:px-8">
          <div className="hidden h-10 items-end justify-end sm:flex"><SyncStatus /></div>

          {tab !== 'home' ? <h1 className="mb-5 mt-4 font-heading text-[28px] font-semibold tracking-[-0.02em] sm:mt-0 sm:text-[34px]">{TABS.find(item => item.id === tab)?.label}</h1> : null}
          {tab !== 'home' && tab !== 'learn' ? <div className="mb-7 flex items-center gap-3">{searchBox(false)}<span className="ml-auto hidden sm:block">{newButton}</span></div> : null}
          {tab === 'home' ? (
            <>
              <section className="mx-auto flex max-w-[800px] flex-col items-center pt-6 text-center sm:pt-3">
                <h1 className="font-heading text-[clamp(30px,4.2vw,46px)] font-semibold leading-[1.08] tracking-[-0.03em]">What will you <span className="text-primary">create</span> today?</h1>
                <div className="mb-5 mt-6 flex items-center gap-2 text-[13.5px] font-medium">
                  <button type="button" onClick={() => go('home')} aria-current="page" className="inline-flex h-9 items-center gap-2 rounded-full bg-primary px-4 text-primary-foreground"><HomeGlyph className="h-4 w-4" /> Home</button>
                  <button type="button" onClick={() => navigate('/workspace?view=templates')} className="inline-flex h-9 items-center gap-2 rounded-full bg-white/[0.08] px-4 transition-colors hover:bg-white/[0.14]"><LayoutTemplate className="h-4 w-4" /> Templates</button>
                  <button type="button" onClick={() => setCreating('for-you')} className="inline-flex h-9 items-center gap-2 rounded-full bg-white/[0.08] px-4 transition-colors hover:bg-white/[0.14]"><Plus className="h-4 w-4" /> Create</button>
                </div>
                {searchBox(true)}
              </section>
              {searching ? (
                <div className="mt-10 space-y-10">
                  {filtered.length ? <section><SectionHeading title="Your designs" onMore={filtered.length > 6 ? () => setTab('recent') : undefined} />{grid(filtered.slice(0, 6))}</section> : null}
                  {formats.length ? <section><SectionHeading title="Start a new one" /><div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(168px,1fr))]">{formats.map(item => tile(item))}</div></section> : null}
                  {!filtered.length && !formats.length ? <Empty icon={<Search className="h-5 w-5" />} title={`Nothing matches “${query.trim()}”`} body="Try another word, or describe it to Spyda AI and it makes the design for you." action={<button type="button" onClick={() => navigate('/workspace')} className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-[13px] font-semibold text-primary-foreground"><Sparkles className="h-4 w-4" /> Open Spyda AI</button>} /> : null}
                </div>
              ) : (
                <>
                  <section aria-label="Start something new" className="mt-9 flex gap-3 sm:mt-11">
                    <span className="hidden sm:block"><Starter name="Templates" onClick={() => navigate('/workspace?view=templates')}><span className={SOFT}><LayoutTemplate className="h-5 w-5" /></span></Starter></span>
                    <StarterRow onStart={start} />
                    <span className="hidden sm:block"><Starter name="Custom size" onClick={() => setCreating('custom')}><span className={SOFT}><Maximize2 className="h-5 w-5" /></span></Starter></span>
                    <span className="hidden sm:block"><Starter name="See all" onClick={() => setCreating('for-you')}><span className={SOFT}><MoreHorizontal className="h-5 w-5" /></span></Starter></span>
                  </section>
                  <section className="mt-9">
                    <SectionHeading title="Recently opened" onMore={designs.length > 12 ? () => go('recent') : undefined} />
                    {designs.length
                      ? grid(designs.slice(0, 12))
                      : <Empty icon={<ImagePlus className="h-5 w-5" />} title="No designs yet" body="Make your first design: pick a size and the canvas opens, ready for text, shapes and pictures." action={newButton} />}
                  </section>
                  <section className="mt-12">
                    <SectionHeading title="Spyda essentials" onMore={() => go('learn')} />
                    {essentials}
                  </section>
                </>
              )}
            </>
          ) : tab === 'recent' ? (
            filtered.length ? grid(filtered) : <Empty icon={<FolderOpen className="h-5 w-5" />} title={query ? 'No designs match' : 'No designs yet'} body={query ? 'Try another word from the design name.' : 'Designs you make in Canvas mode show up here.'} action={query ? undefined : newButton} />
          ) : tab === 'learn' ? (
            <>
              {essentials}
              <button type="button" onClick={() => navigate('/workspace')} className="mt-6 inline-flex items-center gap-1.5 text-[12px] text-muted-foreground hover:text-foreground">
                <BookOpen className="h-3.5 w-3.5" /> All guides are in the workspace, under Guides.
              </button>
            </>
          ) : tab === 'templates' ? (
            templates.length ? grid(templates, fromTemplate) : <Empty icon={<LayoutTemplate className="h-5 w-5" />} title="No templates yet" body="On any design, open its … menu and choose Save as my template. Opening a template makes a fresh copy, so the template stays as it is." />
          ) : (
            favorites.length ? grid(favorites) : <Empty icon={<Star className="h-5 w-5" />} title="No favorites yet" body="On any design, open its … menu and choose Add to favorites to keep it here." />
          )}
          </div>
        </div>
      </div>

      {/* Phone: the same places in a bar at the bottom */}
      <nav aria-label="Canvas home" className="flex shrink-0 items-center justify-around bg-[#141517]/95 px-2 pb-[max(0.4rem,env(safe-area-inset-bottom))] pt-1.5 sm:hidden">
        {TABS.slice(0, 4).map((item, index) => (
          <button key={item.id} type="button" onClick={() => go(item.id)} aria-current={tab === item.id ? 'page' : undefined} style={{ order: index < 2 ? index : index + 1 }} className={`flex h-12 w-[72px] select-none whitespace-nowrap flex-col items-center justify-center gap-1 text-[10.5px] font-medium ${tab === item.id ? 'text-primary' : 'text-foreground/70'}`}>
            <item.icon className="h-5 w-5" />{item.short}
          </button>
        ))}
        <button type="button" onClick={() => setCreating('for-you')} aria-label="Create a design" style={{ order: 2 }} className="grid h-12 w-12 place-items-center rounded-full bg-primary text-primary-foreground active:scale-95"><Plus className="h-6 w-6" strokeWidth={2} /></button>
      </nav>

      <CreateDesignDialog open={Boolean(creating)} startAt={creating || undefined} onClose={() => setCreating(false)} onChat={() => navigate('/workspace')} />

      <AnimatePresence>
      {lesson ? (
        <m.div key="lesson" exit={{ opacity: 0 }} transition={LEAVE} role="dialog" aria-modal="true" aria-label={lesson.title} className="sheet-fade fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onClick={() => setLesson(null)}>
          <div className="sheet-in w-full max-w-md overflow-hidden rounded-2xl bg-[#17181b] ring-1 ring-white/10" onClick={event => event.stopPropagation()}>
            <div className="relative grid h-36 place-items-center" style={{ background: lesson.art }}>
              <lesson.icon className="h-14 w-14 text-white/90" strokeWidth={1.4} />
              <button type="button" onClick={() => setLesson(null)} aria-label="Close" className="absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-full bg-black/40 text-white hover:bg-black/60"><X className="h-4 w-4" /></button>
            </div>
            <div className="p-5">
              <h2 className="text-[15px] font-semibold">{lesson.title}</h2>
              <ol className="mt-3 space-y-2">
                {lesson.steps.map((step, index) => (
                  <li key={step} className="flex gap-2.5 text-[12.5px] leading-5 text-foreground/85">
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-primary/15 text-[10.5px] font-semibold text-primary">{index + 1}</span>
                    {step}
                  </li>
                ))}
              </ol>
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" onClick={() => setLesson(null)} className="h-8 rounded-full px-4 text-[12px] text-muted-foreground hover:text-foreground">Close</button>
                <button type="button" onClick={() => { setLesson(null); setCreating('for-you') }} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-4 text-[12px] font-semibold text-primary-foreground">Try it <ArrowLeft className="h-3.5 w-3.5 rotate-180" /></button>
              </div>
            </div>
          </div>
        </m.div>
      ) : null}
      </AnimatePresence>

      <AnimatePresence>
      {toDelete ? (
        <m.div key="delete" exit={{ opacity: 0 }} transition={LEAVE} role="alertdialog" aria-modal="true" aria-label="Delete design" className="sheet-fade fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="sheet-in w-full max-w-sm rounded-2xl bg-[#17181b] p-5 ring-1 ring-white/10">
            <h2 className="text-[15px] font-semibold">Delete “{toDelete.name}”?</h2>
            <p className="mt-1.5 text-[12.5px] leading-5 text-muted-foreground">The design and all its pages are removed, on every device you use. This can't be undone.</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setToDelete(null)} className="h-8 rounded-full px-4 text-[12px] text-muted-foreground hover:text-foreground">Cancel</button>
              <button type="button" onClick={confirmDelete} className="h-8 rounded-full bg-red-500 px-4 text-[12px] font-semibold text-white">Delete</button>
            </div>
          </div>
        </m.div>
      ) : null}
      </AnimatePresence>
    </main>
  )
}
