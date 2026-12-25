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
import { EXPLORE } from '../lib/design-formats'
import TemplateTile from '../components/templates/TemplateTile'
import SyncStatus from '../components/SyncStatus'
import { PROJECTS_UPDATED_EVENT, deleteProject, readProjects, saveProject, type StoredProject } from '../lib/project-store'
import { ArrowLeft, BookOpen, FolderOpen, Layers3, LayoutTemplate, MoreHorizontal, Plus, Search, Shapes, Sparkles, Star, Trash2, Type, WandSparkles, X, Clapperboard, ImagePlus } from '../components/ui/icons'

/**
 * Canvas mode's start page: a welcome screen with your recent designs, short
 * essentials to learn the editor, your templates and favourites. The + button
 * opens "Create a design"; a design card opens it in the editor.
 */

type Tab = 'home' | 'recent' | 'learn' | 'templates' | 'favorites'
const TABS: { id: Tab; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'recent', label: 'Recent designs' },
  { id: 'learn', label: 'Learn' },
  { id: 'templates', label: 'My templates' },
  { id: 'favorites', label: 'Favorites' },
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

function canvasSize(project: StoredProject): string | null {
  const breakdown = project.breakdown as { canvas?: { width?: number; height?: number } } | undefined
  const width = breakdown?.canvas?.width, height = breakdown?.canvas?.height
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
      <div className="flex w-full min-w-0 items-start justify-center gap-1 px-1">
        <div className="min-w-0 text-center">
          <p className="truncate text-[12.5px] font-medium text-foreground">{project.name}</p>
          <p className="truncate text-[10.5px] text-muted-foreground">{[size, timeAgo(project.updatedAt || project.createdAt)].filter(Boolean).join(' · ')}</p>
        </div>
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
    <div className="mb-3 flex items-baseline justify-between">
      <h2 className="text-[13.5px] font-semibold text-foreground">{title}</h2>
      {onMore ? <button type="button" onClick={onMore} className="text-[12px] text-muted-foreground transition-colors hover:text-foreground">See more…</button> : null}
    </div>
  )
}

function Empty({ icon, title, body, action }: { icon: ReactNode; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/10 px-6 py-14 text-center">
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
  const [creating, setCreating] = useState(false)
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
    <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-6 gap-y-8">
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
  const newButton = (
    <button type="button" onClick={() => setCreating(true)} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-4 text-[12px] font-semibold text-primary-foreground transition-transform hover:-translate-y-0.5">
      <Plus className="h-3.5 w-3.5" /> Create a design
    </button>
  )
  const essentials = (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(145px,1fr))] gap-3.5">
      {ESSENTIALS.map(item => <EssentialCard key={item.id} item={item} onOpen={() => setLesson(item)} />)}
    </div>
  )

  return (
    <main className="themed-page flex h-screen flex-col overflow-hidden bg-[#0b0c0d] text-foreground">
      {/* Welcome bar */}
      <header className="flex shrink-0 items-center gap-4 border-b border-white/[0.06] bg-[#1c1d20] px-6 py-4 sm:px-7">
        <button type="button" onClick={() => navigate('/workspace')} aria-label="Back to Spyda AI" title="Back to Spyda AI" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl transition-colors hover:bg-white/[0.06]">
          <img src="/assets/spyda-logo.png" alt="Spyda" className="h-9 w-9 object-contain" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-[17px] font-semibold leading-6">Welcome</p>
          <p className="truncate text-[12px] text-muted-foreground">{name}</p>
        </div>
        <SyncStatus className="max-sm:hidden" />
        <div className="flex items-center gap-2.5">
          <button type="button" onClick={() => setTab('home')} aria-label="Home" title="Home" aria-pressed={tab === 'home'} className="grid h-12 w-12 place-items-center rounded-xl text-foreground/85 transition-colors hover:bg-white/[0.06] aria-pressed:text-foreground">
            <HomeGlyph className="h-7 w-7" />
          </button>
          <button type="button" onClick={() => setTab('recent')} aria-label="Open a design" title="Open a design" className="grid h-12 w-12 place-items-center rounded-xl text-foreground/85 transition-colors hover:bg-white/[0.06]">
            <FolderOpen className="h-7 w-7" strokeWidth={1.5} />
          </button>
          <button type="button" onClick={() => setCreating(true)} aria-label="Create a design" title="Create a design" className="grid h-12 w-12 place-items-center rounded-xl bg-primary text-primary-foreground shadow-[0_8px_24px_rgba(157,250,176,0.25)] transition-transform hover:-translate-y-0.5">
            <Plus className="h-7 w-7" strokeWidth={1.8} />
          </button>
        </div>
      </header>

      {/* Tabs */}
      <nav aria-label="Canvas home" className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-white/[0.06] px-4 py-2">
        {/* mx-auto, not centring: on a phone a centred row hides its first tabs. */}
        <div role="tablist" className="mx-auto flex items-center gap-1">
          {TABS.map(item => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`relative isolate h-8 whitespace-nowrap rounded-lg px-5 text-[12.5px] font-medium transition-colors ${tab === item.id ? 'text-primary-foreground' : 'text-foreground/85 hover:bg-white/[0.06]'}`}
            >
              {tab === item.id ? <SlidingPill id="canvas-home-tab" className="rounded-lg bg-primary" /> : null}
              {item.label}
            </button>
          ))}
        </div>
      </nav>

      <div ref={pageRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7 [scrollbar-width:thin]">
        <div className="mx-auto max-w-[1400px]">
          {tab !== 'home' && tab !== 'learn' ? (
            <div className="mb-5 flex items-center gap-2">
              <label className="flex h-8 w-full max-w-xs items-center gap-2 rounded-lg bg-white/[0.05] px-2.5 text-muted-foreground focus-within:ring-1 focus-within:ring-primary/50">
                <Search className="h-3.5 w-3.5" />
                <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search your designs" className="min-w-0 flex-1 bg-transparent text-[12px] text-foreground outline-none placeholder:text-muted-foreground" />
              </label>
              <span className="ml-auto">{newButton}</span>
            </div>
          ) : null}

          {tab === 'home' ? (
            <>
              <section className="mb-9">
                <SectionHeading title="Recent designs" onMore={designs.length > 6 ? () => setTab('recent') : undefined} />
                {designs.length
                  ? grid(designs.slice(0, 6))
                  : <Empty icon={<ImagePlus className="h-5 w-5" />} title="No designs yet" body="Make your first design: pick a size and the canvas opens, ready for text, shapes and pictures." action={newButton} />}
              </section>
              <section className="mb-9">
                <SectionHeading title="Spyda essentials" onMore={() => setTab('learn')} />
                {essentials}
              </section>
              <section>
                <SectionHeading title="Start something new" onMore={() => setCreating(true)} />
                <div className="-mx-5 flex gap-4 overflow-x-auto px-5 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
                  {EXPLORE.slice(0, 10).map(item => <TemplateTile key={item.id} id={item.id} name={item.name} width={item.width} height={item.height} onClick={() => navigate('path' in item.open ? item.open.path : `/editor/${encodeURIComponent(createBlankCanvasProject(item.open.canvas))}`)} className="w-[150px] shrink-0 sm:w-[168px]" />)}
                </div>
                <button type="button" onClick={() => navigate('/workspace')} className="mt-5 inline-flex h-10 items-center gap-2 rounded-full bg-white/[0.06] px-4 text-[12px] font-medium text-foreground/90 transition-colors hover:bg-white/[0.1]"><Sparkles className="h-3.5 w-3.5 text-primary" /> Make one with Spyda AI</button>
              </section>
            </>
          ) : tab === 'recent' ? (
            filtered.length ? grid(filtered) : <Empty icon={<FolderOpen className="h-5 w-5" />} title={query ? 'No designs match' : 'No designs yet'} body={query ? 'Try another word from the design name.' : 'Designs you make in Canvas mode show up here.'} action={query ? undefined : newButton} />
          ) : tab === 'learn' ? (
            <>
              <SectionHeading title="Spyda essentials" />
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

      <CreateDesignDialog open={creating} onClose={() => setCreating(false)} onChat={() => navigate('/workspace')} />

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
                <button type="button" onClick={() => { setLesson(null); setCreating(true) }} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-4 text-[12px] font-semibold text-primary-foreground">Try it <ArrowLeft className="h-3.5 w-3.5 rotate-180" /></button>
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
