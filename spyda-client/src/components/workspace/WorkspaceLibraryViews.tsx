import { PROJECTS_UPDATED_EVENT, deleteProject, patchProject, readProjects } from '../../lib/project-store'
import { SecureImage } from '../secure/SecureMedia'
import { TEMPLATE_LIBRARY } from '../../lib/flyer-templates'
import { EXPLORE, exploreMatches, type ExploreGroup } from '../../lib/design-formats'
import { createBlankCanvasProject } from '../../lib/canvas-launch'
import TemplateTile, { TemplateStack, toneFor } from '../templates/TemplateTile'
import { profiles, defaultProfile, assetKey, createProfile } from '../../lib/brand-kit'
import { useDownload } from '../DownloadProvider'
import SpydaSelect from '../ui/SpydaSelect'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { LEAVE, SlidingPill } from '../ui/MotionKit'
import {
  AlertTriangle,
  Clapperboard,
  Download,
  Layers,
  Archive,
  ArchiveRestore,
  Clock3,
  Copy,
  FileImage,
  FolderKanban,
  ImagePlus,
  LayoutTemplate,
  Play,
  Loader2,
  Palette,
  Plus,
  Search,
  Sparkles,
  Store,
  Trash2,
  Type,
  Upload,
  X,
  Briefcase,
  Heart,
} from '../ui/icons'
import type { LegacyBreakdown as BreakdownResult } from '../../core/design-document'
import type { AtomBox } from '../../lib/design'
import { useAuth } from '../../lib/AuthContext'
import { decodePackage, stashPackage, unpackFlyer } from '../../lib/design-package'
import { supabase } from '../../lib/supabase'
import {
  TEMPLATE_LISTING_FEE,
  deleteTemplate,
  fetchMarketplaceTemplates,
  fetchMyPurchases,
  fetchTemplateCategories,
  MOTION_FILE_LIMIT,
  listTemplate,
  purchaseTemplate,
  fetchTemplateFlyer,
  fetchDesignPackage,
  uploadTemplateFile,
  uploadTemplateImage,
  type MarketplaceKind,
  type MarketplaceTemplate,
} from '../../lib/marketplace'

export type WorkspaceAtomEdit = {
  mode: 'same' | 'customize' | 'delete'
  value: string
  assetName?: string
  assetDataUrl?: string
  box?: AtomBox
}

export type WorkspaceBrandEdits = {
  headingFont: string
  bodyFont: string
  primaryColor: string
  secondaryColor: string
  accentColor: string
  visualStyle: string
  essentials: string
  outputSize: string
  applyBrandConstants?: boolean
}

export type WorkspaceProject = {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  archived?: boolean
  referencePreview?: string | null
  qaParentPreview?: string | null
  generatedImage?: string | null
  breakdown?: BreakdownResult | null
  atomEdits?: Record<string, WorkspaceAtomEdit>
  brandEdits?: WorkspaceBrandEdits
  qa?: {
    passed?: boolean
    score?: number
  } | null
}

export type BrandAsset = {
  id: string
  kind: 'image' | 'color' | 'font' | 'contact'
  name: string
  value: string
  createdAt: string
}

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback
  try {
    const value = window.localStorage.getItem(key)
    return value ? JSON.parse(value) as T : fallback
  } catch {
    return fallback
  }
}

function formatDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Recently'
  return new Intl.DateTimeFormat(undefined, {
    month: 'short', day: 'numeric', year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
    hour: 'numeric', minute: '2-digit',
  }).format(date)
}

function useSavedProjects() {
  const [projects, setProjects] = useState(() => readProjects() as WorkspaceProject[])
  const refresh = useCallback(() => setProjects(readProjects() as WorkspaceProject[]), [])

  useEffect(() => {
    window.addEventListener(PROJECTS_UPDATED_EVENT, refresh)
    return () => window.removeEventListener(PROJECTS_UPDATED_EVENT, refresh)
  }, [refresh])

  return { projects, refresh }
}

function PageIntro({ eyebrow, title, copy, action }: { eyebrow: string; title: string; copy: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4 border-b border-white/[0.07] pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">{eyebrow}</p>
        <h2 className="font-heading text-2xl font-semibold text-foreground sm:text-3xl">{title}</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">{copy}</p>
      </div>
      {action}
    </div>
  )
}

function EmptyLibrary({ icon: Icon, title, copy, action }: { icon: React.ElementType; title: string; copy: string; action?: React.ReactNode }) {
  return (
    <div className="flex min-h-80 flex-col items-center justify-center border border-dashed border-white/[0.1] bg-white/[0.015] p-8 text-center">
      <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-lg border border-white/[0.08] bg-surface-raised">
        <Icon className="h-5 w-5 text-primary" />
      </div>
      <h3 className="font-heading text-lg font-semibold">{title}</h3>
      <p className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">{copy}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

function ProjectPreview({ project }: { project: WorkspaceProject }) {
  const source = project.generatedImage || project.referencePreview
  return (
    <div className="relative aspect-[4/3] overflow-hidden bg-[#0a0a0c]">
      {source ? <SecureImage src={source} unlockKey={`project:${project.id}`} alt="" className="h-full w-full object-contain" /> : (
        <div className="flex h-full items-center justify-center"><FileImage className="h-7 w-7 text-muted-foreground/30" /></div>
      )}
      <span className={`absolute left-3 top-3 rounded px-2 py-1 text-[9px] font-semibold uppercase ${project.generatedImage ? 'bg-primary text-primary-foreground' : 'bg-black/70 text-white'}`}>
        {project.generatedImage ? 'Generated' : project.breakdown ? 'Analyzed' : 'Uploaded'}
      </span>
    </div>
  )
}

export function HistoryView({ onOpenProject, onNewDesign }: { onOpenProject: (project: WorkspaceProject) => void; onNewDesign: () => void }) {
  const { projects } = useSavedProjects()
  const [pendingDelete, setPendingDelete] = useState<string | 'all' | null>(null)
  const sorted = useMemo(() => [...projects].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)), [projects])

  const remove = (id: string) => {
    deleteProject(id)
    setPendingDelete(null)
  }

  return (
    <div className="mx-auto w-full max-w-6xl p-5 sm:p-8">
      <PageIntro
        eyebrow="Workspace activity"
        title="History"
        copy="Every reference you analyze and every child design you create is kept here until you remove it."
        action={projects.length ? (
          <button type="button" onClick={() => setPendingDelete('all')} className="spyda-glass inline-flex h-10 items-center gap-2 rounded-lg bg-red-500/[0.06] px-4 text-xs font-semibold text-red-300 hover:bg-red-500/[0.1]">
            <Trash2 className="h-4 w-4" /> Clear history
          </button>
        ) : undefined}
      />

      {pendingDelete && (
        <div className="mt-5 flex flex-col gap-3 rounded-lg border border-red-500/20 bg-red-500/[0.06] p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-red-100">{pendingDelete === 'all' ? 'Delete every saved project and preview, on all your devices?' : 'Delete this project and its saved previews?'}</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setPendingDelete(null)} className="spyda-glass h-9 rounded-lg px-4 text-xs font-semibold">Cancel</button>
            <button type="button" onClick={() => pendingDelete === 'all' ? (projects.forEach(project => deleteProject(project.id)), setPendingDelete(null)) : remove(pendingDelete)} className="h-9 rounded-lg bg-red-500 px-4 text-xs font-semibold text-white">Delete</button>
          </div>
        </div>
      )}

      <div className="mt-6">
        {!sorted.length ? (
          <EmptyLibrary icon={Clock3} title="Your history is clear" copy="Upload a reference to start a design. Spyda will keep the working project here." action={<button type="button" onClick={onNewDesign} className="h-10 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground">Start a design</button>} />
        ) : (
          <div className="divide-y divide-white/[0.07] border-y border-white/[0.07]">
            {sorted.map(project => (
              <div key={project.id} className="grid gap-4 py-4 sm:grid-cols-[112px_minmax(0,1fr)_auto] sm:items-center">
                <div className="h-20 overflow-hidden rounded-lg border border-white/[0.08]"><ProjectPreview project={project} /></div>
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold">{project.name}</h3>
                  <p className="mt-1 text-xs text-muted-foreground">Updated {formatDate(project.updatedAt)}</p>
                  <p className="mt-2 text-[11px] text-muted-foreground">{project.breakdown?.design?.editableComponents?.length || 0} design atoms {project.archived ? ' · Archived' : ''}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => onOpenProject(project)} className="h-9 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground">Open</button>
                  {project.breakdown && <Link to={`/editor/${encodeURIComponent(project.id)}`} title="Edit layers" aria-label={`Edit layers of ${project.name}`} className="spyda-glass flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:text-primary"><Layers className="h-4 w-4" /></Link>}
                  <button type="button" onClick={() => setPendingDelete(project.id)} aria-label={`Delete ${project.name}`} title="Delete" className="spyda-glass flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:text-red-300"><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export function ProjectsView({ initialFilter, onOpenProject, onNewDesign }: { initialFilter: 'active' | 'archived'; onOpenProject: (project: WorkspaceProject) => void; onNewDesign: () => void }) {
  const { projects } = useSavedProjects()
  const [filter, setFilter] = useState<'active' | 'archived'>(initialFilter)
  const [search, setSearch] = useState('')
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)

  useEffect(() => setFilter(initialFilter), [initialFilter])

  const visible = useMemo(() => projects
    .filter(project => filter === 'archived' ? project.archived : !project.archived)
    .filter(project => project.name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)), [filter, projects, search])

  const updateProject = (id: string, updates: Partial<WorkspaceProject>) => { patchProject(id, updates) }
  const removeProject = (id: string) => {
    deleteProject(id)
    setPendingDelete(null)
  }

  return (
    <div className="mx-auto w-full max-w-6xl p-5 sm:p-8">
      <PageIntro eyebrow="Organize your work" title="Projects" copy="Resume active designs or move finished work into your archive." action={<button type="button" onClick={onNewDesign} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground"><Plus className="h-4 w-4" /> New project</button>} />
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex w-fit rounded-lg border border-white/[0.08] bg-surface p-1">
          {(['active', 'archived'] as const).map(value => <button key={value} type="button" onClick={() => setFilter(value)} className={`h-8 rounded-md px-4 text-xs font-semibold capitalize ${filter === value ? 'bg-white/[0.1] text-foreground' : 'text-muted-foreground'}`}>{value}</button>)}
        </div>
        <label className="flex h-10 items-center gap-2 rounded-lg border border-white/[0.08] bg-surface px-3 sm:w-72">
          <Search className="h-4 w-4 text-muted-foreground" />
          <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search projects" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/60" />
        </label>
      </div>

      {!visible.length ? (
        <div className="mt-6"><EmptyLibrary icon={FolderKanban} title={search ? 'No matching projects' : `No ${filter} projects`} copy={filter === 'archived' ? 'Archive a finished project to keep your active workspace tidy.' : 'Upload a flyer or begin with a template to create your first project.'} /></div>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map(project => (
            <article key={project.id} className="overflow-hidden rounded-lg border border-white/[0.08] bg-surface">
              <ProjectPreview project={project} />
              <div className="p-4">
                <h3 className="truncate text-sm font-semibold">{project.name}</h3>
                <p className="mt-1 text-xs text-muted-foreground">Updated {formatDate(project.updatedAt)}</p>
                <div className="mt-4 flex items-center gap-2">
                  <button type="button" onClick={() => onOpenProject(project)} className="h-9 flex-1 rounded-lg bg-primary text-xs font-semibold text-primary-foreground">Open</button>
                  {project.breakdown && <Link to={`/editor/${encodeURIComponent(project.id)}`} title="Edit layers" aria-label={`Edit layers of ${project.name}`} className="spyda-glass flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:text-primary"><Layers className="h-4 w-4" /></Link>}
                  <button type="button" onClick={() => updateProject(project.id, { archived: !project.archived })} title={project.archived ? 'Restore project' : 'Archive project'} aria-label={project.archived ? 'Restore project' : 'Archive project'} className="spyda-glass flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground">{project.archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}</button>
                  <button type="button" onClick={() => setPendingDelete(project.id)} title="Delete project" aria-label="Delete project" className="spyda-glass flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:text-red-300"><Trash2 className="h-4 w-4" /></button>
                </div>
                {pendingDelete === project.id && <div className="mt-3 flex items-center justify-between gap-3 border-t border-red-500/20 pt-3"><span className="text-[11px] text-red-200">Delete permanently?</span><div className="flex gap-2"><button type="button" onClick={() => setPendingDelete(null)} className="text-[11px] text-muted-foreground">Cancel</button><button type="button" onClick={() => removeProject(project.id)} className="text-[11px] font-semibold text-red-300">Delete</button></div></div>}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}



function SpydaCreditMark({ className = '' }: { className?: string }) {
  return <img src="/assets/spyda-credit.png" alt="" aria-hidden="true" className={`shrink-0 object-contain ${className}`} />
}

type DisplayTemplate = {
  key: string
  name: string
  category: string
  source: string
  price: number
  kind: 'spyda' | 'community'
  section: MarketplaceKind
  isOwner?: boolean
  owned?: boolean
  template?: MarketplaceTemplate
}

const EXPLORE_PILLS: { id: ExploreGroup; label: string; icon: React.ElementType; tint: string }[] = [
  { id: 'social', label: 'Social media', icon: Heart, tint: '#ff4256' },
  { id: 'video', label: 'Video', icon: Clapperboard, tint: '#c667e8' },
  { id: 'business', label: 'Business', icon: Briefcase, tint: '#0fb5b8' },
  { id: 'print', label: 'Flyers & print', icon: FileImage, tint: '#f08a24' },
]

export function TemplatesView({ onUseTemplate }: { onUseTemplate: (source: string, name: string) => Promise<void> }) {
  const saveFile = useDownload()
  const navigate = useNavigate()
  const { user } = useAuth()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('All')
  const [ownerOnly, setOwnerOnly] = useState(false)
  const [applying, setApplying] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const [showList, setShowList] = useState(false)
  const [section, setSection] = useState<MarketplaceKind>('flyer')
  const [group, setGroup] = useState<ExploreGroup | null>(null)
  const [allTiles, setAllTiles] = useState(false)
  const tiles = useMemo(() => exploreMatches(search, group), [group, search])
  const narrowed = group !== null || search.trim() !== ''

  const [templates, setTemplates] = useState<MarketplaceTemplate[]>([])
  const [dbCategories, setDbCategories] = useState<string[]>([])
  const [purchased, setPurchased] = useState<Set<string>>(new Set())
  const [loadingMarket, setLoadingMarket] = useState(true)
  const [marketError, setMarketError] = useState('')

  const refresh = useCallback(async () => {
    setLoadingMarket(true)
    setMarketError('')
    try {
      const [cats, tpls] = await Promise.all([fetchTemplateCategories(), fetchMarketplaceTemplates()])
      setDbCategories(cats)
      setTemplates(tpls)
      if (user?.id) {
        try { setPurchased(await fetchMyPurchases(user.id)) } catch { /* purchases are best-effort */ }
      }
    } catch (error) {
      const message = String((error as { message?: string })?.message || '')
      setMarketError(/schema cache|could not find the table|404/i.test(message)
        ? 'Template marketplace setup is pending. Apply the latest Spyda Supabase migration, then refresh this page.'
        : 'Community templates could not be loaded right now. Spyda picks are still available below.')
      setTemplates([])
    } finally {
      setLoadingMarket(false)
    }
  }, [user?.id])

  useEffect(() => { void refresh() }, [refresh])

  const builtIns: DisplayTemplate[] = useMemo(
    () => TEMPLATE_LIBRARY.map(([name, type, source]) => ({ key: `spyda:${source}`, name, category: type, source, price: 0, kind: 'spyda' as const, section: 'flyer' as const })),
    [],
  )

  const community: DisplayTemplate[] = useMemo(
    () => templates.map(template => ({
      key: `db:${template.id}`,
      name: template.name,
      category: template.category,
      source: template.image_url,
      price: template.price,
      kind: 'community' as const,
      section: template.kind === 'motion' ? 'motion' as const : 'flyer' as const,
      isOwner: template.owner_id === user?.id,
      owned: template.owner_id === user?.id || template.price <= 0 || purchased.has(template.id),
      template,
    })),
    [templates, purchased, user?.id],
  )

  // Each section shows only the categories it actually has listings in.
  const categories = useMemo(
    () => ['All', ...Array.from(new Set([...community, ...builtIns].filter(item => item.section === section).map(item => item.category)))],
    [builtIns, community, section],
  )

  const visible = useMemo(() => {
    const query = search.toLowerCase().trim()
    return [...community, ...builtIns].filter(item =>
      item.section === section &&
      (!ownerOnly || item.isOwner) &&
      (category === 'All' || item.category === category) &&
      item.name.toLowerCase().includes(query))
  }, [community, builtIns, category, ownerOnly, search, section])

  const handleListed = (template: MarketplaceTemplate) => {
    setTemplates(previous => [template, ...previous.filter(item => item.id !== template.id)])
    setDbCategories(previous => Array.from(new Set([...previous, template.category])).sort((a, b) => a.localeCompare(b)))
    setCategory('All')
    setSearch('')
    setOwnerOnly(true)
    setSection(template.kind === 'motion' ? 'motion' : 'flyer')
    setShowList(false)
  }

  const handleUse = async (item: DisplayTemplate) => {
    setActionError('')
    setApplying(item.key)
    try {
      if (item.kind === 'community' && item.template && !item.owned) {
        await purchaseTemplate(item.template.id)
        setPurchased(prev => new Set(prev).add(item.template!.id))
      }
      if (item.template?.editable) {
        // Editable designs open as the buyer's own copy in the editor.
        const pkg = await fetchDesignPackage(item.template)
        const decoded = await decodePackage(pkg)
        if (decoded.kind === 'flyer') {
          const projectId = await unpackFlyer(decoded, item.name)
          navigate(`/editor/${encodeURIComponent(projectId)}`)
        } else {
          const key = await stashPackage(pkg)
          navigate(`/video?open=${encodeURIComponent(key)}`)
        }
        return
      }
      if (item.section === 'motion' && item.template) {
        // Motion designs are delivered as their file, through the download card.
        const listing = item.template
        const ext = (item.template.file_path?.split('.').pop() || 'mp4').toLowerCase()
        const name = `${item.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'spyda-motion'}.${ext}`
        await saveFile({ name, kind: /^(mp4|webm|mov)$/.test(ext) ? 'video' : 'file', project: `template:${listing.id}`, title: 'Download this motion design', produce: () => fetchDesignPackage(listing) })
        return
      }
      await onUseTemplate(item.template ? await fetchTemplateFlyer(item.template) : item.source, `${item.name}.jpeg`)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'This template could not be used.')
    } finally {
      setApplying(null)
    }
  }

  const handleDelete = async (item: DisplayTemplate) => {
    if (!item.template) return
    setActionError('')
    try {
      await deleteTemplate(item.template)
      await refresh()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'This template could not be removed.')
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl p-5 sm:p-8">
      <header className="relative -mx-5 -mt-5 px-5 pb-1 pt-7 sm:-mx-8 sm:-mt-8 sm:px-8 sm:pt-10">
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-56 bg-[radial-gradient(45%_100%_at_28%_0%,hsl(var(--primary)/0.2),transparent_70%),radial-gradient(45%_100%_at_72%_0%,rgba(150,110,255,0.24),transparent_70%)] [mask-image:linear-gradient(#000,transparent)]" />
        <div className="relative">
          <h2 className="font-heading text-[30px] font-semibold tracking-[-0.02em] sm:text-[38px]">Templates</h2>
          <label className="mt-5 flex h-14 items-center gap-3 rounded-2xl bg-white/[0.07] px-4 shadow-[0_12px_34px_rgba(0,0,0,0.22)] transition-colors focus-within:bg-white/[0.1]">
            <Search className="h-5 w-5 shrink-0 text-muted-foreground" />
            <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search templates" aria-label="Search templates" enterKeyHint="search" className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted-foreground" />
            {search ? <button type="button" onClick={() => setSearch('')} aria-label="Clear search" className="grid h-9 w-9 place-items-center rounded-full text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button> : null}
          </label>
          <div className="-mx-5 mt-4 flex gap-2.5 overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
            {EXPLORE_PILLS.map(({ id, label, icon: Icon, tint }) => (
              <button key={id} type="button" aria-pressed={group === id} onClick={() => setGroup(current => (current === id ? null : id))}
                className={`inline-flex h-11 shrink-0 items-center gap-2.5 rounded-full px-4 text-[14px] font-medium transition-colors ${group === id ? 'bg-primary/20 text-foreground' : 'bg-white/[0.06] text-foreground/90 hover:bg-white/[0.1]'}`}>
                <span className="grid h-6 w-6 place-items-center rounded-md text-white" style={{ background: tint }}><Icon className="h-3.5 w-3.5" /></span>{label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {tiles.length ? (
        <section className="mt-8">
          <div className="flex items-baseline justify-between">
            <h3 className="font-heading text-[18px] font-semibold">Explore templates</h3>
            {narrowed || EXPLORE.length <= 12 ? null : <button type="button" onClick={() => setAllTiles(value => !value)} className="hidden h-9 text-[13px] text-muted-foreground hover:text-foreground sm:block">{allTiles ? 'Show fewer' : `See all ${EXPLORE.length}`}</button>}
          </div>
          {/* Phones: two rows to swipe through. Computers: a grid. */}
          <div className={`-mx-5 mt-4 grid grid-flow-col gap-x-3.5 gap-y-5 overflow-x-auto px-5 [scrollbar-width:none] auto-cols-[min(38vw,168px)] sm:mx-0 sm:grid-flow-row sm:auto-cols-auto sm:grid-cols-4 sm:gap-x-5 sm:gap-y-6 sm:overflow-visible sm:px-0 lg:grid-cols-6 [&::-webkit-scrollbar]:hidden ${tiles.length > 4 ? 'grid-rows-2 sm:grid-rows-none' : ''}`}>
            {tiles.map((item, index) => <TemplateTile key={item.id} id={item.id} name={item.name} width={item.width} height={item.height} onClick={() => navigate('path' in item.open ? item.open.path : `/editor/${encodeURIComponent(createBlankCanvasProject(item.open.canvas))}`)} className={!narrowed && !allTiles && index >= 12 ? 'sm:hidden' : ''} />)}
          </div>
        </section>
      ) : null}

      <div className="mt-10 flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-heading text-[18px] font-semibold">Ready-made designs</h3>
        <button type="button" onClick={() => setShowList(true)} className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground">
          <Plus className="h-4 w-4" /> {section === 'motion' ? 'List a motion design' : 'List a flyer'}
        </button>
      </div>
      <p className="mt-1 max-w-2xl text-[13px] leading-6 text-muted-foreground">From Spyda and the community. Sell your own from the canvas or video editor, and earn credits every time someone gets it.</p>

      <div role="tablist" aria-label="Template type" className="mt-4 inline-flex rounded-xl bg-white/[0.05] p-1">
        {([['flyer', 'Flyers', LayoutTemplate], ['motion', 'Motion designs', Clapperboard]] as const).map(([value, label, Icon]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={section === value}
            onClick={() => { setSection(value); setCategory('All') }}
            className={`relative isolate inline-flex h-9 items-center gap-2 rounded-lg px-4 text-xs font-semibold transition-colors ${section === value ? 'text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
          >
            {section === value ? <SlidingPill id="market-section" className="rounded-lg bg-primary" /> : null}
            <Icon className="h-4 w-4" /> {label}
            <span className={`rounded-full px-1.5 text-[10px] ${section === value ? 'bg-black/15' : 'bg-white/[0.06]'}`}>
              {[...community, ...builtIns].filter(item => item.section === value).length}
            </span>
          </button>
        ))}
      </div>

      <div className="mt-4">
        <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {user && <button type="button" onClick={() => { setOwnerOnly(value => !value); setCategory('All') }} className={`spyda-glass h-9 shrink-0 rounded-lg px-4 text-xs font-semibold ${ownerOnly ?'bg-primary/10 text-primary':'text-muted-foreground'}`}>My listings</button>}
          {categories.map(value => <button key={value} type="button" onClick={() => { setCategory(value); setOwnerOnly(false) }} className={`spyda-glass h-9 shrink-0 rounded-lg px-4 text-xs font-semibold ${!ownerOnly && category === value ?'bg-primary/10 text-primary':'text-muted-foreground'}`}>{value}</button>)}
        </div>
      </div>

      {marketError && <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/[0.06] px-4 py-3 text-xs leading-5 text-amber-200"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{marketError}</div>}
      {actionError && <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-500/20 bg-red-500/[0.06] px-4 py-3 text-xs leading-5 text-red-200"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{actionError}<button type="button" aria-label="Dismiss" onClick={() => setActionError('')} className="ml-auto text-red-200/70 hover:text-red-100"><X className="h-4 w-4" /></button></div>}

      {loadingMarket && !templates.length && (
        <div className="mt-6 flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading community templates…</div>
      )}

      <div className="mt-6 grid grid-cols-2 gap-x-3.5 gap-y-7 sm:gap-x-5 md:grid-cols-3 xl:grid-cols-4">
        <AnimatePresence mode="popLayout" initial={false}>
        {visible.map(item => {
          const isApplying = applying === item.key
          const paid = item.kind === 'community' && item.price > 0 && !item.owned
          return (
            <m.article layout="position" layoutDependency={`${section} ${category} ${ownerOnly}`} exit={{ opacity: 0, scale: 0.97, transition: LEAVE }} key={item.key} className="card-in group flex flex-col">
              <div className="relative">
                <TemplateStack tone={toneFor(item.name)} className="aspect-square">
                <SecureImage missing={<span className="grid aspect-[4/5] h-[100cqh] max-h-full place-content-center justify-items-center gap-2 bg-white text-[11px] text-black/45"><LayoutTemplate className="h-7 w-7" strokeWidth={1.4} />No preview</span>} clean={!!item.template} src={item.source} alt={`${item.name} template`} className="block max-h-[100cqh] max-w-[100cqw]" />
                </TemplateStack>
                {item.template?.editable && (
                  <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded bg-primary/90 px-2 py-1 text-[9px] font-semibold uppercase text-primary-foreground" title={item.section === 'motion' ? 'Opens in the video editor with every clip, title and sound' : 'Opens in the canvas with every layer'}>Editable</span>
                )}
                {item.section === 'motion' && (
                  <span aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/60 text-white ring-1 ring-white/20 backdrop-blur"><Play className="ml-0.5 h-5 w-5" /></span>
                  </span>
                )}
                {item.kind === 'spyda' ? (
                  <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded bg-black/70 px-2 py-1 text-[9px] font-semibold uppercase text-white"><Sparkles className="h-3 w-3 text-primary" /> Spyda pick</span>
                ) : item.isOwner ? (
                  <span className="absolute left-2 top-2 rounded bg-primary px-2 py-1 text-[9px] font-semibold uppercase text-primary-foreground">Your listing</span>
                ) : (
                  <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded bg-black/70 px-2 py-1 text-[9px] font-semibold uppercase text-white"><Store className="h-3 w-3 text-primary" /> Community</span>
                )}
                {item.kind === 'community' && (
                  <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded bg-black/70 px-2 py-1 text-[10px] font-semibold text-white">
                    {item.price > 0 ? <><SpydaCreditMark className="h-3 w-3" /> {item.price.toLocaleString()}</> : 'Free'}
                  </span>
                )}
                {item.isOwner && (
                  <button type="button" onClick={() => handleDelete(item)} aria-label={`Remove ${item.name}`} title="Remove listing" className="absolute bottom-2 right-2 flex h-8 w-8 items-center justify-center rounded-lg bg-black/70 text-white/80 opacity-0 transition-opacity hover:text-red-300 group-hover:opacity-100"><Trash2 className="h-4 w-4" /></button>
                )}
              </div>
              <div className="flex flex-1 flex-col pt-3 text-center">
                <p className="truncate text-sm font-medium">{item.name}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{item.category}</p>
                <button type="button" disabled={applying !== null} onClick={() => handleUse(item)} className="mt-3 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary text-xs font-semibold text-primary-foreground disabled:opacity-50">
                  {isApplying ? <Loader2 className="h-4 w-4 animate-spin" /> : item.section === 'motion' ? <Download className="h-4 w-4" /> : <LayoutTemplate className="h-4 w-4" />}
                  {item.template?.editable
                    ? paid ? <>Get · {item.price.toLocaleString()}<SpydaCreditMark className="h-3.5 w-3.5" /></> : item.section === 'motion' ? 'Open in video editor' : 'Open in canvas'
                    : item.section === 'motion'
                    ? paid ? <>Get · {item.price.toLocaleString()}<SpydaCreditMark className="h-3.5 w-3.5" /></> : 'Download'
                    : paid ? <>Use · {item.price.toLocaleString()}<SpydaCreditMark className="h-3.5 w-3.5" /></> : 'Use template'}
                </button>
              </div>
            </m.article>
          )
        })}
        </AnimatePresence>
      </div>

      {!loadingMarket && !visible.length && (
        <div className="mt-6"><EmptyLibrary icon={section === 'motion' ? Clapperboard : LayoutTemplate} title={section === 'motion' ? 'No motion designs yet' : 'No matching flyers'} copy={section === 'motion' ? 'Be the first: list a motion design you made and set its price in Spyda credits.' : 'Try another category or search term, or list your own flyer for the community.'} /></div>
      )}

      {showList && (
        <ListTemplateDialog
          initialKind={section}
          categories={dbCategories.length ? dbCategories : builtIns.map(item => item.category)}
          userId={user?.id}
          onClose={() => setShowList(false)}
          onListed={handleListed}
        />
      )}
    </div>
  )
}

function ListTemplateDialog({ initialKind, categories, userId, onClose, onListed }: {
  initialKind: MarketplaceKind
  categories: string[]
  userId?: string
  onClose: () => void
  onListed: (template: MarketplaceTemplate) => void
}) {
  const uniqueCategories = useMemo(() => Array.from(new Set(categories)).sort((a, b) => a.localeCompare(b)), [categories])
  const [name, setName] = useState('')
  const [category, setCategory] = useState(uniqueCategories[0] ?? '')
  const [useCustom, setUseCustom] = useState(uniqueCategories.length === 0)
  const [customCategory, setCustomCategory] = useState('')
  const [price, setPrice] = useState('25')
  const [description, setDescription] = useState('')
  const [kind, setKind] = useState<MarketplaceKind>(initialKind)
  const [file, setFile] = useState<File | null>(null)
  const [motionFile, setMotionFile] = useState<File | null>(null)
  const motionRef = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState('')
  const [balance, setBalance] = useState<number | null>(null)
  // A download (or anything else) that spends credits announces the new balance.
  useEffect(() => {
    const onWallet = (event: Event) => { const next = (event as CustomEvent<{ balance?: number }>).detail?.balance; if (typeof next === 'number') setBalance(next) }
    window.addEventListener('spyda:wallet', onWallet)
    return () => window.removeEventListener('spyda:wallet', onWallet)
  }, [])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let active = true
    if (!userId) return
    Promise.resolve(supabase.from('profiles').select('wallet_balance').eq('id', userId).maybeSingle()).then(({ data, error }) => {
      if (error && active) {
        console.error('ListTemplateDialog failed to fetch balance:', error)
        setError('Failed to fetch your wallet balance. Please refresh.')
      }
      if (active && data) {
        setBalance(Number(data.wallet_balance ?? 0))
      } else if (active && !data) {
        // If data is null and no error, maybe row doesn't exist?
        setBalance(0)
      }
    }).catch((err: unknown) => {
      console.error('ListTemplateDialog balance fetch threw:', err)
      if (active) setError('Error fetching balance.')
    })
    return () => { active = false }
  }, [userId])

  const chosenCategory = useCustom ? customCategory.trim() : category
  const priceValue = Math.max(0, Math.floor(Number(price) || 0))
  const lowBalance = balance !== null && balance < TEMPLATE_LISTING_FEE

  const pickImage = (selected?: File) => {
    if (!selected) return
    const isImage = selected.type.startsWith('image/') || /\.(jpe?g|png|webp|gif)$/i.test(selected.name)
    if (!isImage) {
      if (selected.name.toLowerCase().endsWith('.pdf')) {
        setError('Please upload an image file (JPG, PNG) instead of a PDF flyer.')
        return
      }
      setError('Please choose a valid image file.')
      return
    }
    if (selected.size > 8 * 1024 * 1024) {
      setError('Please choose an image smaller than 8 MB.')
      return
    }
    setError('')
    setFile(selected)
    setPreview(URL.createObjectURL(selected))
    if (fileRef.current) fileRef.current.value = '' // Allow re-selecting the same file
  }

  const pickMotion = (selected?: File) => {
    if (!selected) return
    if (!(selected.type.startsWith('video/') || /\.(mp4|webm|mov|html?)$/i.test(selected.name))) {
      setError('Upload the motion design as a video (MP4, WebM, MOV) or the HTML Spyda exports.')
      return
    }
    if (selected.size > MOTION_FILE_LIMIT) {
      setError('Please choose a motion file smaller than 100 MB.')
      return
    }
    setError('')
    setMotionFile(selected)
    if (motionRef.current) motionRef.current.value = ''
  }

  const submit = async () => {
    if (!userId) return setError('Sign in to list a design.')
    if (!name.trim()) return setError('Give your design a name.')
    if (!chosenCategory) return setError('Choose or enter a category.')
    if (!file) return setError(kind === 'motion' ? 'Upload a cover image buyers see before they get it.' : 'Upload a preview image for your flyer.')
    if (kind === 'motion' && !motionFile) return setError('Upload the motion design file.')
    if (lowBalance) return setError(`You need ${TEMPLATE_LISTING_FEE} Spyda credits to list a template.`)
    setSubmitting(true)
    setError('')
    try {
      let uploadResult;
      try {
        uploadResult = await uploadTemplateImage(userId, file)
      } catch (e: any) {
        throw new Error(`Upload failed: ${e.message || 'Network error'}`)
      }
      
      let motionUpload: { path: string; type: string } | undefined
      if (kind === 'motion' && motionFile) {
        try {
          motionUpload = await uploadTemplateFile(userId, motionFile)
        } catch (e: any) {
          throw new Error(`Motion file upload failed: ${e.message || 'Network error'}`)
        }
      }

      try {
        const listedTemplate = await listTemplate({ name: name.trim(), category: chosenCategory, price: priceValue, imageUrl: uploadResult.url, imagePath: uploadResult.path, description: description.trim(), kind, filePath: motionUpload?.path, fileType: motionUpload?.type })
        onListed(listedTemplate)
      } catch (e: any) {
        throw new Error(`Database error: ${e.message || 'Unknown RPC error'}`)
      }
    } catch (caught: any) {
      setError(caught.message || 'Your template could not be listed.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label="List a template">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto slim-scroll rounded-t-2xl border border-white/[0.08] bg-[#0c0d0f] p-5 sm:rounded-2xl sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="mb-1 flex items-center gap-2 text-[10px] font-semibold uppercase text-primary"><Store className="h-3.5 w-3.5" /> Template marketplace</div>
            <h3 className="font-heading text-lg font-semibold">{kind === 'motion' ? 'List your motion design' : 'List your flyer'}</h3>
            <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">Listing costs <span className="inline-flex items-center gap-1 font-semibold text-foreground"><SpydaCreditMark className="h-3 w-3" />{TEMPLATE_LISTING_FEE} credits</span>. You keep every credit buyers pay to use it.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="spyda-glass flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
        </div>

        <div className="mt-5 space-y-4">
          <div role="radiogroup" aria-label="What are you listing?" className="grid grid-cols-2 gap-2">
            {([['flyer', 'Flyer', LayoutTemplate], ['motion', 'Motion design', Clapperboard]] as const).map(([value, label, Icon]) => (
              <button key={value} type="button" role="radio" aria-checked={kind === value} onClick={() => { setKind(value); setError('') }} className={`spyda-glass flex h-11 items-center justify-center gap-2 rounded-lg text-xs font-semibold ${kind === value ?'bg-primary/10 text-primary':'text-muted-foreground hover:text-foreground'}`}>
                <Icon className="h-4 w-4" /> {label}
              </button>
            ))}
          </div>

          {kind === 'motion' && (
            <div>
              <label className="text-xs font-semibold text-muted-foreground">Motion file</label>
              <input ref={motionRef} type="file" accept="video/mp4,video/webm,video/quicktime,.html,text/html" className="hidden" onChange={event => pickMotion(event.target.files?.[0])} />
              <button type="button" onClick={() => motionRef.current?.click()} className="mt-2 flex h-14 w-full items-center gap-3 rounded-lg border border-dashed border-white/[0.14] bg-surface px-4 text-left text-xs text-muted-foreground hover:border-primary/40">
                <Clapperboard className="h-5 w-5 shrink-0 text-primary" />
                {motionFile
                  ? <span className="min-w-0 flex-1 truncate text-foreground">{motionFile.name} <span className="text-muted-foreground">· {(motionFile.size / 1024 / 1024).toFixed(1)} MB</span></span>
                  : <span>Upload the video (MP4, WebM, MOV) or the HTML Spyda exports. It stays private until someone gets it.</span>}
              </button>
            </div>
          )}

          <div>
            <label className="text-xs font-semibold text-muted-foreground">{kind === 'motion' ? 'Cover image' : 'Preview image'}</label>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={event => pickImage(event.target.files?.[0])} />
            <button type="button" onClick={() => fileRef.current?.click()} className="mt-2 flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg border border-dashed border-white/[0.14] bg-surface text-muted-foreground hover:border-primary/40">
              {preview ? <SecureImage src={preview} alt="Template preview" className="h-full w-full object-contain" /> : <span className="flex flex-col items-center gap-2 text-xs"><ImagePlus className="h-6 w-6 text-primary" /> {kind === 'motion' ? 'Upload a cover frame (a GIF works too)' : 'Upload flyer image'}</span>}
            </button>
          </div>

          <div>
            <label className="text-xs font-semibold text-muted-foreground" htmlFor="tpl-name">Name</label>
            <input id="tpl-name" value={name} onChange={event => setName(event.target.value)} placeholder={kind === 'motion' ? 'e.g. Product reveal, 9:16' : 'e.g. Weekend sale flyer'} className="mt-2 h-10 w-full rounded-lg border border-white/[0.08] bg-background px-3 text-sm outline-none focus:border-primary/50" />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-muted-foreground" htmlFor="tpl-category">Category</label>
              <button type="button" onClick={() => { setUseCustom(value => !value); setError('') }} className="text-[11px] font-semibold text-primary">{useCustom ? 'Choose from list' : '+ New category'}</button>
            </div>
            {useCustom ? (
              <input id="tpl-category" value={customCategory} onChange={event => setCustomCategory(event.target.value)} placeholder="Add a new category" className="mt-2 h-10 w-full rounded-lg border border-white/[0.08] bg-background px-3 text-sm outline-none focus:border-primary/50" />
            ) : (
              <SpydaSelect id="tpl-category" ariaLabel="Category" value={category} onChange={setCategory} options={uniqueCategories.map(value => ({ value, label: value }))} className="mt-2 flex h-10 w-full rounded-lg border border-white/[0.08] bg-background px-3 text-sm hover:border-white/20" />
            )}
            {useCustom && <p className="mt-1.5 text-[11px] text-muted-foreground">New categories are added to the shared list automatically.</p>}
          </div>

          <div>
            <label className="text-xs font-semibold text-muted-foreground" htmlFor="tpl-price">Price buyers pay (Spyda credits)</label>
            <div className="mt-2 flex h-10 items-center gap-2 rounded-lg border border-white/[0.08] bg-background px-3">
              <SpydaCreditMark className="h-4 w-4" />
              <input id="tpl-price" type="number" min="0" step="1" value={price} onChange={event => setPrice(event.target.value)} className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
              <span className="text-xs text-muted-foreground">credits</span>
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">Set 0 to share it for free. Buyers pay once, then reuse it anytime.</p>
          </div>

          <div>
            <label className="text-xs font-semibold text-muted-foreground" htmlFor="tpl-desc">Description <span className="font-normal">(optional)</span></label>
            <textarea id="tpl-desc" value={description} onChange={event => setDescription(event.target.value)} rows={2} placeholder="What is this template best for?" className="mt-2 w-full rounded-lg border border-white/[0.08] bg-background px-3 py-2 text-sm outline-none focus:border-primary/50" />
          </div>

          {error && <p className="flex items-start gap-2 text-xs text-red-300"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>}
          {lowBalance && !error && <p className="flex items-start gap-2 text-xs text-amber-300"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />You need {TEMPLATE_LISTING_FEE} Spyda credits to list. Fund your wallet first.</p>}
        </div>

        <div className="mt-6 flex items-center justify-between gap-3 border-t border-white/[0.07] pt-4">
          <p className="flex items-center gap-1 text-xs text-muted-foreground">{balance !== null && <>Balance: <span className="inline-flex items-center gap-1 font-semibold text-foreground"><SpydaCreditMark className="h-3 w-3" />{balance.toLocaleString()}</span></>}</p>
          <button type="button" disabled={submitting || lowBalance} onClick={submit} className="inline-flex h-10 min-w-40 items-center justify-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50">
            {submitting ? <><Loader2 className="h-4 w-4 animate-spin" /> Listing…</> : <>List for {TEMPLATE_LISTING_FEE}<SpydaCreditMark className="h-3.5 w-3.5" /></>}
          </button>
        </div>
      </div>
    </div>
  )
}

async function imageAssetDataUrl(file: File) {
  if (file.size > 8 * 1024 * 1024) throw new Error('Choose an image smaller than 8 MB.')
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const image = new window.Image()
      image.onload = () => {
        const scale = Math.min(1, 1200 / Math.max(image.width, image.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(image.width * scale))
        canvas.height = Math.max(1, Math.round(image.height * scale))
        const context = canvas.getContext('2d')
        if (!context) return reject(new Error('Could not prepare this image.'))
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/webp', 0.86))
      }
      image.onerror = () => reject(new Error('Could not read this image.'))
      image.src = String(reader.result)
    }
    reader.onerror = () => reject(new Error('Could not read this image.'))
    reader.readAsDataURL(file)
  })
}

export function BrandAssetsView({ onUseAsset, scope, hint }: { onUseAsset: (asset: BrandAsset) => void | Promise<void>; scope?: string; hint?: (asset: BrandAsset) => string | undefined }) {
  const selectionKey = 'spyda.selectedKit.' + (scope || 'workspace')
  const [choices,setChoices] = useState(() => profiles(localStorage))
  const [active,setActive] = useState(() => choices.find(k=>k.id===localStorage.getItem(selectionKey))?.id || defaultProfile.id)
  const key = assetKey(active)
  const [assets, setAssets] = useState<BrandAsset[]>(() => readJson(key, []))
  const [newName,setNewName] = useState('')
  const [contact,setContact] = useState('')
  const [contactLabel,setContactLabel] = useState('Phone')
  const [busy,setBusy] = useState(false)
  const [naming,setNaming] = useState(false)
  useEffect(() => {
    const refresh = () => { setAssets(readJson(key, [])); setChoices(profiles(localStorage)) }
    refresh(); window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [key])
  function choose(id:string) {
    localStorage.setItem(selectionKey,id);setActive(id);setAssets(readJson(assetKey(id),[]))
    setError('');setContact('');setColorName('');setColor('#22C55E');setFontName('Space Grotesk')
  }
  const [color, setColor] = useState('#22C55E')
  const [colorName, setColorName] = useState('Primary green')
  const [fontName, setFontName] = useState('Space Grotesk')
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const saveAssets = (next: BrandAsset[]) => {
    window.localStorage.setItem(key, JSON.stringify(next))
    setAssets(next)
  }
  const add = (asset: Omit<BrandAsset, 'id' | 'createdAt'>) => saveAssets([{ ...asset, id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `asset-${Date.now()}`, createdAt: new Date().toISOString() }, ...readJson<BrandAsset[]>(key, [])])
  const addColor = () => {
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) return setError('Enter a six-digit HEX color, such as #22C55E.')
    add({ kind: 'color', name: colorName.trim() || color.toUpperCase(), value: color.toUpperCase() }); setError('')
  }
  const addFont = () => {
    if (!fontName.trim()) return setError('Enter a font name first.')
    add({ kind: 'font', name: fontName.trim(), value: fontName.trim() }); setError('')
  }
  const uploadImage = async (file?: File) => {
    if (!file) return
    setBusy(true)
    try { add({ kind: 'image', name: file.name.replace(/\.[^.]+$/, ''), value: await imageAssetDataUrl(file) }); setError('') } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not save this asset.') } finally {setBusy(false)}
  }

  if (scope) {
    const logos = assets.filter(a => a.kind === 'image'), colors = assets.filter(a => a.kind === 'color')
    const fonts = assets.filter(a => a.kind === 'font'), contacts = assets.filter(a => a.kind === 'contact')
    const remove = (asset: BrandAsset) => saveAssets(readJson<BrandAsset[]>(key, []).filter(item => item.id !== asset.id))
    const use = async (asset: BrandAsset) => { setBusy(true); try { await onUseAsset(asset); setError('') } catch (err) { setError(err instanceof Error ? err.message : String(err)) } finally { setBusy(false) } }
    const del = (asset: BrandAsset) => <button type="button" onClick={() => remove(asset)} aria-label={`Delete ${asset.name}`} title="Delete" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-100 transition-opacity hover:bg-red-500/10 hover:text-red-300 focus-visible:opacity-100 group-hover:opacity-100 lg:opacity-0"><Trash2 className="h-3 w-3" /></button>
    const group = (title: string, count: number, body: React.ReactNode) => (
      <section className="border-b border-white/[0.06] py-3 last:border-0">
        <h3 className="mb-2 flex items-center justify-between text-[10px] font-semibold text-foreground/90">{title}<span className="font-normal text-muted-foreground">{count || ''}</span></h3>
        {body}
      </section>
    )
    const field = 'h-8 w-full min-w-0 rounded-lg bg-white/[0.04] px-2.5 text-[11px] outline-none ring-1 ring-white/[0.07] placeholder:text-muted-foreground/70 focus:ring-primary/50'
    const addBtn = 'h-8 shrink-0 rounded-full bg-white/[0.06] px-3 text-[11px] font-medium transition-colors hover:bg-primary/[0.15] hover:text-primary disabled:opacity-40'
    const colorHint = colors[0] ? hint?.(colors[0]) : undefined
    const fontHint = fonts[0] ? hint?.(fonts[0]) : undefined
    return (
      <div className="px-0.5" onKeyDown={e => { if (/INPUT|SELECT/.test((e.target as HTMLElement).tagName)) e.stopPropagation() }}>
        <div className="flex items-center gap-1.5 pb-3">
          <SpydaSelect ariaLabel="Active brand kit" value={active} disabled={busy} options={choices.map(k => ({ value: k.id, label: k.name }))} onChange={value => choose(value)} className="flex h-8 min-w-0 flex-1 rounded-full bg-white/[0.05] px-3 text-[11.5px] font-medium hover:bg-white/[0.08]" />
          <button type="button" onClick={() => setNaming(open => !open)} aria-expanded={naming} aria-label="New brand kit" title="New brand kit" className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${naming ? 'bg-primary/[0.15] text-primary' : 'bg-white/[0.05] text-muted-foreground hover:text-foreground'}`}><Plus className="h-3.5 w-3.5" /></button>
        </div>
        {naming ? (
          <form className="mb-3 flex gap-1.5" onSubmit={e => { e.preventDefault(); try { const k = createProfile(localStorage, newName); setChoices(profiles(localStorage)); choose(k.id); setNewName(''); setNaming(false) } catch (err) { setError(err instanceof Error ? err.message : 'Could not create kit.') } }}>
            <input autoFocus className={field} aria-label="New kit name" value={newName} onChange={e => setNewName(e.target.value)} placeholder="Business or kit name" />
            <button disabled={busy || !newName.trim()} className={addBtn}>Create</button>
          </form>
        ) : null}
        {error ? <p role="alert" className="mb-2 rounded-lg bg-red-500/10 px-2.5 py-1.5 text-[10.5px] text-red-200">{error}</p> : null}

        {group('Logos', logos.length, (
          <div className="grid grid-cols-3 gap-1.5">
            {logos.map(asset => (
              <div key={asset.id} className="group relative">
                <button type="button" disabled={busy} onClick={() => void use(asset)} title={`Insert ${asset.name}`} className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl bg-[#17191c] ring-1 ring-white/[0.06] transition-shadow hover:ring-primary/40 disabled:opacity-50">
                  <img src={asset.value} alt={asset.name} className="h-full w-full object-contain p-2" />
                </button>
                <span className="absolute right-0.5 top-0.5">{del(asset)}</span>
              </div>
            ))}
            <label className={`flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-white/[0.14] text-[10px] text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary ${busy ? 'pointer-events-none opacity-50' : ''}`}>
              <Upload className="h-3.5 w-3.5" />Upload
              <input type="file" aria-label="Upload logo" accept="image/*" disabled={busy} className="sr-only" onChange={e => { void uploadImage(e.target.files?.[0]); e.target.value = '' }} />
            </label>
          </div>
        ))}

        {group('Colours', colors.length, (
          <>
            {colors.length ? (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {colors.map(asset => (
                  <span key={asset.id} className="group relative">
                    <button type="button" disabled={busy || !!hint?.(asset)} onClick={() => void use(asset)} title={`${asset.name} · ${asset.value}`} aria-label={`Apply ${asset.name}`} className="block h-7 w-7 rounded-full ring-1 ring-white/20 transition-transform hover:scale-110 disabled:cursor-not-allowed disabled:hover:scale-100" style={{ backgroundColor: asset.value }} />
                    <button type="button" onClick={() => remove(asset)} aria-label={`Delete ${asset.name}`} className="absolute -right-1 -top-1 hidden h-3.5 w-3.5 items-center justify-center rounded-full bg-[#2a2d31] text-muted-foreground ring-1 ring-white/10 hover:text-red-300 group-hover:flex"><X className="h-2 w-2" /></button>
                  </span>
                ))}
              </div>
            ) : null}
            {colorHint ? <p className="mb-2 text-[10px] text-muted-foreground">{colorHint} to apply a colour.</p> : null}
            <div className="flex gap-1.5">
              <label className="relative flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg bg-white/[0.04] px-1.5 ring-1 ring-white/[0.07] focus-within:ring-primary/50">
                <span className="relative h-5 w-5 shrink-0 overflow-hidden rounded-full ring-1 ring-white/20" style={{ backgroundColor: color }}><input type="color" aria-label="Pick a colour" value={color} onChange={e => setColor(e.target.value.toUpperCase())} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" /></span>
                <input value={color} onChange={e => setColor(e.target.value.toUpperCase())} aria-label="HEX colour" className="min-w-0 flex-1 bg-transparent font-mono text-[11px] outline-none" />
              </label>
              <button type="button" className={addBtn} onClick={() => { setColorName(''); addColor() }}>Add</button>
            </div>
          </>
        ))}

        {group('Fonts', fonts.length, (
          <>
            {fonts.length ? (
              <ul className="mb-2 space-y-1">
                {fonts.map(asset => (
                  <li key={asset.id} className="group flex h-9 items-center gap-2 rounded-xl bg-white/[0.025] pl-2.5 pr-1 ring-1 ring-white/[0.05]">
                    <span className="w-6 text-[15px] leading-none" style={{ fontFamily: asset.value }}>Aa</span>
                    <span className="min-w-0 flex-1 truncate text-[11px]">{asset.name}</span>
                    {del(asset)}
                    <button type="button" disabled={busy || !!hint?.(asset)} onClick={() => void use(asset)} className="h-6 rounded-full px-2.5 text-[10.5px] font-medium text-primary transition-colors hover:bg-primary/[0.12] disabled:text-muted-foreground disabled:opacity-50">Apply</button>
                  </li>
                ))}
              </ul>
            ) : null}
            {fontHint ? <p className="mb-2 text-[10px] text-muted-foreground">{fontHint} to apply a font.</p> : null}
            <div className="flex gap-1.5">
              <input value={fontName} onChange={e => setFontName(e.target.value)} aria-label="Font name" placeholder="Font name" className={field} />
              <button type="button" className={addBtn} onClick={() => { try { addFont() } catch (e) { setError(String(e)) } }}>Add</button>
            </div>
          </>
        ))}

        {group('Contacts', contacts.length, (
          <>
            {contacts.length ? (
              <ul className="mb-2 space-y-1">
                {contacts.map(asset => (
                  <li key={asset.id} className="group flex min-h-9 items-center gap-2 rounded-xl bg-white/[0.025] py-1 pl-2.5 pr-1 ring-1 ring-white/[0.05]">
                    <span className="min-w-0 flex-1"><span className="block text-[9.5px] uppercase tracking-wide text-muted-foreground">{asset.name}</span><span className="block truncate text-[11px]">{asset.value}</span></span>
                    {del(asset)}
                    <button type="button" disabled={busy} onClick={() => void use(asset)} className="h-6 rounded-full px-2.5 text-[10.5px] font-medium text-primary transition-colors hover:bg-primary/[0.12] disabled:opacity-50">Insert</button>
                  </li>
                ))}
              </ul>
            ) : null}
            <form className="flex gap-1.5" onSubmit={e => { e.preventDefault(); try { add({ kind: 'contact', name: contactLabel, value: contact.trim() }); setContact(''); setError('') } catch (err) { setError(String(err)) } }}>
              <SpydaSelect ariaLabel="Contact type" value={contactLabel} options={['Phone', 'Email', 'Website', 'Address'].map(v => ({ value: v, label: v }))} onChange={setContactLabel} className="flex h-8 w-[84px] shrink-0 rounded-lg bg-white/[0.05] px-2 text-[11px] hover:bg-white/[0.08]" menuWidth={140} />
              <input aria-label="Contact value" placeholder={contactLabel} value={contact} onChange={e => setContact(e.target.value)} className={field} />
              <button disabled={!contact.trim()} className={addBtn}>Save</button>
            </form>
          </>
        ))}
        <p className="pt-1 text-[10px] text-muted-foreground">Kits are saved in this browser.</p>
      </div>
    )
  }

  return (
    <div className={scope ? 'space-y-2 p-1' : 'mx-auto w-full max-w-6xl p-5 sm:p-8'} onKeyDown={e=>{if(/INPUT|SELECT/.test((e.target as HTMLElement).tagName))e.stopPropagation()}}>
      <div className="text-xs font-semibold">Active brand kit<SpydaSelect ariaLabel="Active brand kit" disabled={busy} value={active} onChange={choose} options={choices.map(k=>({value:k.id,label:k.name}))} className="my-1 flex h-10 w-full rounded-lg bg-surface px-3 text-[13px] font-normal hover:bg-white/[0.06]"/></div>
      <form className="mb-3 flex gap-2" onSubmit={e=>{e.preventDefault();try{const k=createProfile(localStorage,newName);setChoices(profiles(localStorage));choose(k.id);setNewName('')}catch(err){setError(err instanceof Error?err.message:'Could not create kit.')}}}>
        <input className="min-w-0 flex-1 rounded bg-surface p-2 text-xs" aria-label="New kit name" value={newName} onChange={e=>setNewName(e.target.value)} placeholder="New business or kit name"/>
        <button disabled={busy||!newName.trim()} className="text-xs text-primary">Create kit</button></form>
      <p className="text-xs text-muted-foreground">Kits are saved in this browser.</p>
      {scope ? <label className="block cursor-pointer rounded border border-white/15 p-2 text-center text-xs">Upload logo<input type="file" aria-label="Upload logo" accept="image/*" disabled={busy} className="block w-full text-xs" onChange={e=>{void uploadImage(e.target.files?.[0]);e.target.value=''}}/></label> : <PageIntro eyebrow="Reusable identity" title="Brand Assets" copy="Keep logos, brand colors, and type choices ready to apply to any Spyda design." action={<><input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={event => uploadImage(event.target.files?.[0])} /><button type="button" onClick={() => fileRef.current?.click()} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground"><Upload className="h-4 w-4" /> Upload logo or image</button></>} />}
      <div className={scope?'grid gap-2':'mt-6 grid gap-3 lg:grid-cols-2'}>
        <div className="rounded-lg border border-white/[0.08] bg-surface p-4"><div className="flex items-center gap-2"><Palette className="h-4 w-4 text-primary" /><h3 className="text-sm font-semibold">Add brand color</h3></div><div className={scope?'mt-2 grid gap-2':'mt-4 grid gap-2 sm:grid-cols-[1fr_140px_auto]'}><input value={colorName} onChange={event => setColorName(event.target.value)} aria-label="Color name" placeholder="Color name" className="h-10 rounded-lg border border-white/[0.08] bg-background px-3 text-sm outline-none focus:border-primary/50" /><label className="flex h-10 items-center gap-2 rounded-lg border border-white/[0.08] bg-background px-2"><input type="color" value={color} onChange={event => setColor(event.target.value.toUpperCase())} className="h-6 w-6 cursor-pointer border-0 bg-transparent" /><input value={color} onChange={event => setColor(event.target.value.toUpperCase())} aria-label="HEX color" className="min-w-0 flex-1 bg-transparent font-mono text-xs outline-none" /></label><button type="button" onClick={()=>{try{addColor()}catch(e){setError(String(e))}}} className="spyda-glass h-10 rounded-lg bg-primary/15 px-4 text-xs font-semibold text-primary">Add</button></div></div>
        <div className="rounded-lg border border-white/[0.08] bg-surface p-4"><div className="flex items-center gap-2"><Type className="h-4 w-4 text-primary" /><h3 className="text-sm font-semibold">Add brand font</h3></div><div className="mt-4 flex gap-2"><input value={fontName} onChange={event => setFontName(event.target.value)} aria-label="Font name" placeholder="Font name" className="h-10 min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-background px-3 text-sm outline-none focus:border-primary/50" /><button type="button" onClick={()=>{try{addFont()}catch(e){setError(String(e))}}} className="spyda-glass h-10 rounded-lg bg-primary/15 px-4 text-xs font-semibold text-primary">Add</button></div></div>
      </div>
      <form className="my-3 grid gap-2 rounded border border-white/10 p-3 text-xs" onSubmit={e=>{e.preventDefault();try{add({kind:'contact',name:contactLabel,value:contact.trim()});setContact('');setError('')}catch(err){setError(String(err))}}}>
        <div className="flex items-center gap-2">Contact detail<SpydaSelect ariaLabel="Contact type" value={contactLabel} onChange={setContactLabel} options={['Phone','Email','Website','Address'].map(v=>({value:v,label:v}))} className="flex h-8 w-32 rounded-lg bg-background px-2.5 text-xs hover:bg-white/[0.06]" menuWidth={150}/></div>
        <input aria-label="Contact value" placeholder={contactLabel} value={contact} onChange={e=>setContact(e.target.value)} className="rounded bg-background p-2"/><button disabled={!contact.trim()} className="text-primary">Save contact</button>
      </form>
      {error && <p className="mt-3 text-xs text-red-300">{error}</p>}
      {!assets.length ? <div className="mt-6"><EmptyLibrary icon={Palette} title="Build your brand kit" copy="Upload a logo, save your HEX colors, and add the fonts you use most often." /></div> : (
        <div className={scope?'grid gap-2':'mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4'}>
          {assets.map(asset => (
            <article key={asset.id} className="rounded-lg border border-white/[0.08] bg-surface p-4">
              <div className={(scope ? "h-12 " : "aspect-[4/3] ") + "flex items-center justify-center overflow-hidden rounded-lg border border-white/[0.06] bg-black/20"}>
                {asset.kind === 'image' && <img src={asset.value} alt={asset.name} className="h-full w-full object-contain p-3" />}
                {asset.kind === 'color' && <div className="h-16 w-16 rounded-full border border-white/20" style={{ backgroundColor: asset.value }} />}
                {asset.kind === 'contact' && <span className="break-all p-1 text-xs">{asset.value}</span>}
                {asset.kind === 'font' && <span className="text-4xl" style={{ fontFamily: asset.value }}>Aa</span>}
              </div>
              <div className="mt-3 flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate text-sm font-semibold">{asset.name}</p><p className="mt-1 truncate text-[10px] uppercase text-muted-foreground">{asset.kind === 'color' ? asset.value : asset.kind}</p></div><button type="button" onClick={() => saveAssets(readJson<BrandAsset[]>(key, []).filter(item => item.id !== asset.id))} title="Delete asset" aria-label="Delete asset" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-red-500/10 hover:text-red-300"><Trash2 className="h-4 w-4" /></button></div>
              <button type="button" disabled={busy||!!hint?.(asset)} onClick={async()=>{setBusy(true);try{await onUseAsset(asset);setError('')}catch(err){setError(String(err))}finally{setBusy(false)}}} className="spyda-glass mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-primary/15 text-xs font-semibold text-primary"><Copy className="h-3.5 w-3.5" /> {hint?.(asset) || (scope ? (asset.kind==='image'?'Insert logo':asset.kind==='contact'?'Insert contact':'Apply to selection') : 'Apply to canvas')}</button>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
