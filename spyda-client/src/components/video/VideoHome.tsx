import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Clapperboard, Copy, MoreHorizontal, Pen, Plus, Search, Trash2, X } from '../ui/icons'
import SyncStatus from '../SyncStatus'
import { spydaConfirm } from '../SpydaDialog'
import { isDull, stillOf } from '../../lib/video/frames'
import { formatById, formatTime, layout } from '../../lib/video/timeline'
import {
  VIDEO_PROJECTS_EVENT, copyVideoProject, deleteVideoProject, isUntouched, listVideoProjects, loadMediaFile, readVideoProject, saveVideoProject, type SavedVideoProject,
} from '../../lib/video/video-projects'

/** Sharp pictures made from the project's own files, kept while Spyda is open. */
const covers = new Map<string, string | null>()

function useCover(project: SavedVideoProject) {
  const clip = project.project.clips[0] ?? project.project.overlays?.[0]
  const media = clip ? project.media.find(item => item.id === clip.mediaId) : project.media.find(item => item.kind !== 'audio')
  const from = clip?.in ?? 0, to = clip?.out ?? media?.duration ?? 0
  const key = media ? `${media.id}:${from.toFixed(1)}:${to.toFixed(1)}` : ''
  const saved = media?.thumbnail ?? project.cover ?? null
  const [cover, setCover] = useState<string | null>(() => covers.get(key) ?? saved)
  useEffect(() => {
    let live = true
    const known = covers.get(key)
    setCover(known ?? saved)
    if (!media || known !== undefined) return
    void (async () => {
      const blob = await loadMediaFile(media.id).catch(() => undefined)
      if (!blob || !live) return
      if (media.kind === 'image') {
        const small = await createImageBitmap(blob).catch(() => null)
        if (!small) return
        const canvas = document.createElement('canvas')
        const scale = Math.min(1, 640 / Math.max(small.width, small.height))
        canvas.width = Math.max(1, Math.round(small.width * scale)); canvas.height = Math.max(1, Math.round(small.height * scale))
        canvas.getContext('2d')!.drawImage(small, 0, 0, canvas.width, canvas.height)
        small.close()
        covers.set(key, canvas.toDataURL('image/webp', 0.85))
      } else {
        const url = URL.createObjectURL(blob)
        const still = await stillOf(url, media.duration, from, to, 560)
        URL.revokeObjectURL(url)
        covers.set(key, still && !await isDull(still) ? still : null)
      }
      if (live) setCover(covers.get(key) ?? saved)
    })()
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, saved])
  return cover
}

function ago(value: string) {
  const minutes = Math.round((Date.now() - Date.parse(value)) / 60000)
  if (!Number.isFinite(minutes)) return ''
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`
  const days = Math.round(minutes / 1440)
  return days < 30 ? `${days} d ago` : new Date(value).toLocaleDateString()
}

const length = (project: SavedVideoProject) => {
  const { clips, overlays, titles, audio } = project.project
  return Math.max(0, layout(clips).total, ...(overlays ?? []).map(clip => (clip.start ?? 0) + (clip.out - clip.in) / clip.speed), ...titles.map(title => title.start + title.duration), ...audio.map(track => track.start + track.out - track.in))
}

function ProjectCard({ project, onOpen }: { project: SavedVideoProject; onOpen: () => void }) {
  const cover = useCover(project)
  const [menu, setMenu] = useState(false)
  const [naming, setNaming] = useState(false)
  const size = formatById(project.format)
  const seconds = length(project)
  const clips = project.project.clips.length + (project.project.overlays?.length ?? 0)
  const rename = (name: string) => {
    setNaming(false)
    const now = readVideoProject(project.id)
    if (now && name.trim() && name.trim() !== now.name) saveVideoProject({ ...now, name: name.trim(), updatedAt: new Date().toISOString() })
  }
  const remove = () => void spydaConfirm({ title: `Delete “${project.name}”?`, message: 'Its edit and the files only it uses are removed.', danger: true, confirmLabel: 'Delete' }).then(ok => { if (ok) void deleteVideoProject(project.id) })
  const item = 'flex h-11 w-full items-center gap-2.5 px-3.5 text-left text-[13px] hover:bg-white/[0.07] sm:h-9 sm:text-[12px]'
  return (
    <div className="group relative min-w-0">
      <button type="button" onClick={onOpen} aria-label={`Open ${project.name}`}
        className="relative block aspect-video w-full overflow-hidden rounded-2xl bg-[#131a16] shadow-[0_2px_6px_rgba(0,0,0,0.4),0_18px_34px_-14px_rgba(0,0,0,0.85)] outline-none transition-transform duration-200 ease-out focus-visible:ring-2 focus-visible:ring-primary/70 group-hover:-translate-y-1 active:scale-[0.98] motion-reduce:transform-none">
        {cover ? (
          <>
            <img src={cover} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-50 blur-xl" />
            <span className="absolute inset-0 flex items-center justify-center">
              <img src={cover} alt="" draggable={false} className="h-full object-cover" style={{ aspectRatio: size.width / size.height, maxWidth: '100%' }} />
            </span>
          </>
        ) : <Clapperboard className="absolute inset-0 m-auto h-8 w-8 text-primary/50" />}
        {seconds ? <span className="absolute bottom-2 right-2 rounded-md bg-black/70 px-1.5 font-mono text-[10px] leading-[18px] text-white">{formatTime(seconds).replace(/\.\d$/, '')}</span> : null}
      </button>
      <div className="mt-3 flex items-start gap-1">
        <div className="min-w-0 flex-1 px-0.5">
          {naming ? (
            <input autoFocus defaultValue={project.name} maxLength={80} aria-label="Project name" onFocus={event => event.target.select()} onBlur={event => rename(event.target.value)}
              onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); else if (event.key === 'Escape') { event.currentTarget.value = project.name; event.currentTarget.blur() } }}
              className="h-7 w-full rounded-md bg-white/[0.08] px-2 text-[16px] font-semibold outline-none focus:ring-1 focus:ring-primary/60 sm:text-[13px]" />
          ) : <button type="button" onClick={onOpen} tabIndex={-1} className="block w-full truncate text-left text-[13.5px] font-semibold">{project.name}</button>}
          <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">{[size.name.split(' · ')[0], `${clips} ${clips === 1 ? 'clip' : 'clips'}`, ago(project.updatedAt)].filter(Boolean).join(' · ')}</p>
        </div>
        <button type="button" onClick={() => setMenu(open => !open)} aria-label={`More for ${project.name}`} aria-haspopup="menu" aria-expanded={menu} className="-mr-1 -mt-1.5 grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-white/[0.08] hover:text-foreground sm:-mt-0.5 sm:h-8 sm:w-8"><MoreHorizontal className="h-4 w-4" /></button>
      </div>
      {menu ? (
        <>
          <button type="button" aria-label="Close menu" tabIndex={-1} onClick={() => setMenu(false)} className="fixed inset-0 z-20 cursor-default" />
          <div role="menu" className="absolute bottom-12 right-0 z-30 w-44 overflow-hidden rounded-xl bg-[#1b1f1c] py-1 shadow-[0_18px_44px_rgba(0,0,0,0.6)]">
            <button role="menuitem" type="button" onClick={() => { setMenu(false); setNaming(true) }} className={item}><Pen className="h-3.5 w-3.5" /> Rename</button>
            <button role="menuitem" type="button" onClick={() => { setMenu(false); copyVideoProject(project.id) }} className={item}><Copy className="h-3.5 w-3.5" /> Duplicate</button>
            <button role="menuitem" type="button" onClick={() => { setMenu(false); remove() }} className={`${item} text-red-300`}><Trash2 className="h-3.5 w-3.5" /> Delete</button>
          </div>
        </>
      ) : null}
    </div>
  )
}

/** The video editor's front page: every video you are working on, newest first. */
export default function VideoHome({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const navigate = useNavigate()
  const [projects, setProjects] = useState(listVideoProjects)
  const [query, setQuery] = useState('')
  useEffect(() => {
    const refresh = () => setProjects(listVideoProjects())
    refresh()
    window.addEventListener(VIDEO_PROJECTS_EVENT, refresh)
    window.addEventListener('storage', refresh)
    return () => { window.removeEventListener(VIDEO_PROJECTS_EVENT, refresh); window.removeEventListener('storage', refresh) }
  }, [])
  const mine = useMemo(() => projects.filter(item => !isUntouched(item)), [projects])
  const words = query.toLowerCase().trim()
  const shown = words ? mine.filter(item => item.name.toLowerCase().includes(words)) : mine
  return (
    <main className="themed-page h-[100dvh] overflow-y-auto bg-[#0b0c0d] text-foreground slim-scroll sm:p-2">
      <div className="min-h-full bg-white/[0.025] pb-[max(2.5rem,env(safe-area-inset-bottom))] sm:rounded-[22px]" style={{ backgroundImage: 'radial-gradient(90% 300px at 0% 0%, hsl(var(--primary) / 0.3), transparent), radial-gradient(80% 340px at 100% 0%, hsl(var(--primary) / 0.16), transparent)' }}>
        <div className="mx-auto max-w-[1400px] px-4 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-8 sm:pt-5">
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => navigate('/workspace')} aria-label="Back to Spyda AI" title="Back to Spyda AI" className="grid h-11 w-11 place-items-center rounded-full bg-white/[0.08] transition-colors hover:bg-white/[0.14] active:scale-95"><ArrowLeft className="h-5 w-5" /></button>
            <span className="flex-1" />
            <SyncStatus />
          </div>
          <div className="mb-8 mt-6 flex flex-wrap items-end gap-x-4 gap-y-4 sm:mb-10">
            <h1 className="mr-auto font-heading text-[clamp(28px,4vw,42px)] font-semibold leading-[1.08] tracking-[-0.03em]">Your <span className="text-primary">videos</span></h1>
            {mine.length > 3 ? (
              <label className="order-last flex h-11 w-full items-center gap-2.5 rounded-full bg-black/30 px-4 text-muted-foreground focus-within:shadow-[0_0_0_2px_hsl(var(--primary)/0.7)] sm:order-none sm:w-64">
                <Search className="h-4 w-4 shrink-0" />
                <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search your videos" aria-label="Search your videos" enterKeyHint="search" className="min-w-0 flex-1 bg-transparent text-[16px] text-foreground outline-none placeholder:text-muted-foreground sm:text-[13px]" />
                {query ? <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="grid h-8 w-8 shrink-0 place-items-center rounded-full hover:text-foreground"><X className="h-4 w-4" /></button> : null}
              </label>
            ) : null}
            <button type="button" onClick={onNew} className="inline-flex h-11 items-center gap-2 rounded-full bg-primary px-5 text-[13px] font-semibold text-primary-foreground transition-transform hover:-translate-y-0.5 active:scale-95"><Plus className="h-4 w-4" /> New video</button>
          </div>
          {shown.length ? (
            <div className="grid grid-cols-1 gap-x-6 gap-y-8 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {shown.map(project => <ProjectCard key={project.id} project={project} onOpen={() => onOpen(project.id)} />)}
            </div>
          ) : (
            <div className="flex flex-col items-center py-20 text-center">
              <Clapperboard className="mb-4 h-10 w-10 text-primary" />
              <p className="text-[15px] font-semibold">{words ? `Nothing matches “${query.trim()}”` : 'No videos yet'}</p>
              {words ? null : <p className="mt-1 text-[12.5px] text-muted-foreground">Everything you edit is kept here.</p>}
            </div>
          )}
        </div>
      </div>
    </main>
  )
}
