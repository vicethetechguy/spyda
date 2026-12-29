import ElementsButton from '../components/editor/ElementsButton'
import { SecureImage } from '../components/secure/SecureMedia'
import { lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle, ArrowLeft, AtSign, Check, Globe2, ChevronRight, Clapperboard, Download, FileCode2, ImagePlus, Loader2, Lock, LogOut,
  Coins, Mic, PanelLeftClose, PanelLeftOpen, Play, Plus, Search, Shapes, ShieldCheck, Sparkles, Trash2, Type, Upload, Wand2, Wrench, X,
} from '../components/ui/icons'
import PipelinePlayer from '../components/motion/PipelinePlayer'
import StepRail, { type AnimatorTab } from '../components/motion/StepRail'
import BrandMentionMenu from '../components/brand/BrandMentionMenu'
import { motionMarkKey } from '../lib/watermark'
import { isFreePeriod } from '../lib/free-period'
import AmbientField from '../components/AmbientField'
import SpydaSelect from '../components/ui/SpydaSelect'
import { WalletNotificationCenter } from '../components/workspace/WalletNotificationCenter'
import { useAuth } from '../lib/AuthContext'
import { supabase } from '../lib/supabase'
import { useDownload } from '../components/DownloadProvider'
import { spydaConfirm } from '../components/SpydaDialog'
import { BLANK_REFERENCE, motionDocument, type MotionPlayerConfig } from '../lib/motion-harness'
import { MotionFrames, effectFor, renderMotionVideo } from '../lib/motion-export'
import { MOTION_RUN_EVENT, produce, runStage, type MotionRunDetail, type ProductionProgress } from '../lib/motion-pipeline-api'
import {
  IMAGE_KINDS, PIPELINE_FORMATS, STAGES, countRun, creditsSpent, freeReworksLeft, stageCost, MOTION_TOTAL_CREDITS, STAGE_PRICES, type ChargedStage,
  approvals, audioDuration, blobToDataUrl, chosenConcept, deletePipeline, fontFamilyName, invalidateFrom, kindForFile,
  listPipelines, loadFile, newPipeline, productionUnlocked, qcTimes, removeFile, saveFile, savePipeline, sceneTimes,
  shrinkImage, stageStatus, videoFrames,
  type AssetKind, type Brief, type Concept, type Delivery, type Pipeline, type PipelineAsset, type PipelineFormat,
  type Qc, type Research, type Scene, type Script, type Spec, type StageId, type TemplatePick,
} from '../lib/motion-pipeline'
import { SOUND_EFFECTS, renderSoundEffect } from '../lib/video/sound-effects'
import { fetchMarketplaceTemplates, type MarketplaceTemplate } from '../lib/marketplace'

/**
 * /motion: the motion design production pipeline. Ten stages, each on the
 * model chosen for it, with a review gate: animation production stays locked
 * until the concept, storyboard and motion specification are approved.
 */

const DURATIONS = [6, 10, 15, 20, 30, 45, 60]
const MAX_VIDEO = 300 * 1024 * 1024
const MAX_FILE = 25 * 1024 * 1024

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

/* ── small pieces ────────────────────────────────────────────────── */

function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-[24px] border border-white/[0.08] bg-[#0b0f0d]/85 p-5 shadow-none sm:p-6 ${className}`}>{children}</section>
}

function Label({ children }: { children: ReactNode }) {
  return <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{children}</p>
}

function Area({ value, onChange, placeholder, rows = 3, label }: { value: string; onChange: (value: string) => void; placeholder?: string; rows?: number; label?: string }) {
  return (
    <label className="block">
      {label ? <Label>{label}</Label> : null}
      <textarea value={value} onChange={event => onChange(event.target.value)} placeholder={placeholder} rows={rows}
        className="w-full resize-y rounded-2xl border border-white/[0.1] bg-black/30 px-4 py-3 text-[13.5px] leading-relaxed outline-none transition-colors placeholder:text-muted-foreground/50 focus:border-primary/50" />
      <BrandMentionMenu draft={value} setDraft={onChange} className="mt-1.5" />
    </label>
  )
}

function RunButton({ onClick, busy, disabled, children, cost, model }: { onClick: () => void; busy: boolean; disabled?: boolean; children: ReactNode; cost: number; model: string }) {
  return (
    <button type="button" onClick={onClick} disabled={busy || disabled}
      className="group inline-flex h-11 items-center gap-2.5 whitespace-nowrap rounded-full bg-primary pl-5 pr-1.5 font-heading text-[13px] font-semibold text-primary-foreground shadow-[0_12px_34px_rgba(157,250,176,0.2)] transition-all hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] disabled:translate-y-0 disabled:opacity-40 disabled:shadow-none">
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
      {children}
      <span className="whitespace-nowrap rounded-full bg-black/15 px-2.5 py-1 text-[11px]"><span className="hidden sm:inline">{model} · </span>{isFreePeriod() ? 'Free' : cost ? `${cost.toLocaleString()} credits` : 'Free rework'}</span>
    </button>
  )
}

function ApproveBar({ approved, onApprove, onReopen, label, disabled }: { approved: boolean; onApprove: () => void; onReopen: () => void; label: string; disabled?: boolean }) {
  return approved ? (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/[0.08] px-4 py-3">
      <p className="flex items-center gap-2 text-[13px] font-semibold text-primary"><ShieldCheck className="h-4 w-4" /> {label} approved</p>
      <button type="button" onClick={onReopen} className="text-[12px] font-semibold text-muted-foreground hover:text-foreground">Reopen to change</button>
    </div>
  ) : (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/20 bg-amber-300/[0.06] px-4 py-3">
      <p className="text-[12.5px] text-amber-100/90">Review gate: production waits until you approve the {label.toLowerCase()}.</p>
      <button type="button" onClick={onApprove} disabled={disabled}
        className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-[12.5px] font-semibold text-black transition-transform active:scale-[0.97] disabled:opacity-40">
        <Check className="h-3.5 w-3.5" /> Approve {label.toLowerCase()}
      </button>
    </div>
  )
}

function Swatches({ colors }: { colors: string[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {colors.slice(0, 8).map(color => (
        <span key={color} title={color} className="h-6 w-6 rounded-full ring-1 ring-white/15" style={{ background: /^#|^rgb/i.test(color) ? color : undefined }} />
      ))}
    </div>
  )
}

/* ── the page ────────────────────────────────────────────────────── */

const Animator = lazy(() => import('./Animator'))

export default function MotionPipeline() {
  const animator = useLocation().pathname.endsWith('/animator')
  const [tab, setTab] = useState<AnimatorTab>('Flyers')
  const [focus, setFocus] = useState(false)
  const [list, setList] = useState<Pipeline[]>([])
  const [p, setP] = useState<Pipeline | null>(null)
  const [stage, setStage] = useState<StageId>('discovery')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const saveTimer = useRef<number | undefined>(undefined)
  const scroller = useRef<HTMLDivElement>(null)
  const newShowcase = useRef<() => void>(() => undefined)
  const [params, setParams] = useSearchParams()
  const [railOpen, setRailOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1024)
  const navigate = useNavigate()
  const { user } = useAuth()
  const [avatar, setAvatar] = useState<string | null>(null)

  useEffect(() => {
    if (!user) return
    let active = true
    void supabase.from('profiles').select('avatar_url').eq('id', user.id).single()
      .then(({ data }) => { if (active && data?.avatar_url) setAvatar(data.avatar_url) }, () => undefined)
    return () => { active = false }
  }, [user])

  // Count each successful AI run, the way the server prices the next one.
  useEffect(() => {
    const counted = (event: Event) => {
      const detail = (event as CustomEvent<MotionRunDetail>).detail
      if (!detail || !(detail.stage in STAGE_PRICES)) return
      setP(current => {
        if (!current || current.id !== detail.pipelineId) return current
        const next = countRun(current, detail.stage as ChargedStage)
        void savePipeline(next)
        return next
      })
    }
    window.addEventListener(MOTION_RUN_EVENT, counted)
    return () => window.removeEventListener(MOTION_RUN_EVENT, counted)
  }, [])

  useEffect(() => {
    document.title = 'Motion studio · Spyda'
    if (animator) { setP(newPipeline()); return }
    const wanted = params.get('open')
    void listPipelines().then(all => {
      const first = all.find(item => item.id === wanted) ?? all[0] ?? newPipeline()
      if (wanted) setParams({}, { replace: true })
      setList(all.length ? all : [first])
      setP(first)
      if (!all.length) void savePipeline(first)
      const open = STAGES.find(item => stageStatus(first, item.id) === 'ready')
      setStage(open?.id ?? 'discovery')
    })
  }, [])

  const update = useCallback((change: (current: Pipeline) => Pipeline) => {
    setP(current => {
      if (!current) return current
      const next = { ...change(current), updatedAt: Date.now() }
      window.clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(() => { void savePipeline(next).then(listPipelines).then(setList) }, 350)
      return next
    })
  }, [])

  const run = useCallback(async (key: string, task: () => Promise<void>) => {
    setBusy(key); setError('')
    try { await task() } catch (caught) { setError(errorText(caught)) } finally { setBusy(null) }
  }, [])

  const open = (next: Pipeline) => { setP(next); setError(''); setStage(STAGES.find(item => stageStatus(next, item.id) === 'ready')?.id ?? 'discovery') }
  const create = async () => { const next = newPipeline(`Motion ${list.length + 1}`); await savePipeline(next); setList(await listPipelines()); open(next) }
  const remove = async () => {
    if (!p) return
    const sure = await spydaConfirm({ title: `Delete "${p.name}"?`, message: 'Its stages and uploaded files are removed from this device.', confirmLabel: 'Delete', danger: true })
    if (!sure) return
    await deletePipeline(p)
    const rest = await listPipelines()
    setList(rest)
    if (rest[0]) open(rest[0]); else { const fresh = newPipeline(); await savePipeline(fresh); setList([fresh]); open(fresh) }
  }

  if (!p) return <div className="grid min-h-[100dvh] place-items-center bg-[#050807]"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>

  const index = STAGES.findIndex(item => item.id === stage)
  const meta = STAGES[index]
  const pick = (id: StageId) => { setStage(id); setError(''); scroller.current?.scrollTo({ top: 0, behavior: 'smooth' }) }
  const go = (step: number) => { const next = STAGES[index + step]; if (next) pick(next.id) }
  const charged = meta.id in STAGE_PRICES ? meta.id as ChargedStage : null
  const stageProps = { p, update, run, busy, setError }

  const spent = creditsSpent(p)
  const show = (next: AnimatorTab) => {
    setTab(next)
    setFocus(false)
    if (window.innerWidth < 1024) setRailOpen(false)
  }
  const startNew = () => {
    if (window.innerWidth < 1024) setRailOpen(false)
    if (animator) newShowcase.current(); else void create()
  }
  const exit = () => navigate('/workspace')
  const actions = {
    busy: !animator && !!busy, onNew: startNew, onExit: exit,
    onPipeline: animator ? () => { setRailOpen(false); navigate('/motion') } : undefined,
  }
  const railProps = { animator: animator ? { tab, show } : undefined, p, stage, list, onStage: (id: StageId) => { pick(id); if (window.innerWidth < 1024) setRailOpen(false) }, onOpen: open }

  return (
    <div className="relative isolate flex h-[100dvh] overflow-hidden bg-background font-sans text-foreground">
      <AmbientField />

      {railOpen ? <div className="fixed inset-0 z-[55] bg-black/70 backdrop-blur-sm lg:hidden" onClick={() => setRailOpen(false)} /> : null}

      {/* The ten stages: a green pill rail like the workspace sidebar (a drawer on phones). */}
      <div className={`fixed inset-y-0 left-0 z-[60] h-full shrink-0 overflow-hidden transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] lg:relative lg:z-auto ${railOpen ? 'w-[284px] translate-x-0' : 'w-[284px] -translate-x-full lg:w-[76px] lg:translate-x-0'}`}>
        <div className="h-full p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] lg:hidden">
          <StepRail {...railProps} expanded spent={spent} actions={actions} onToggle={() => setRailOpen(false)} />
        </div>
        <div className="hidden h-full py-3 pl-3 pr-1 lg:block">
          <StepRail {...railProps} expanded={railOpen} spent={spent} onToggle={() => setRailOpen(value => !value)} />
        </div>
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* The workspace's top bar. */}
        <div className={`glass glass-strong relative z-50 ${animator ? 'hidden lg:flex' : 'flex'} h-14 shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] px-2 sm:px-4 lg:mx-3 lg:ml-2 lg:mt-3 lg:h-[60px] lg:rounded-[26px] lg:border lg:border-white/[0.12] lg:bg-[linear-gradient(90deg,rgba(15,122,89,0.32)_0%,rgba(11,90,66,0.14)_22%,rgba(14,16,15,0.94)_55%,rgba(12,13,13,0.96)_100%)] lg:pl-2 lg:pr-3 lg:shadow-[0_18px_40px_rgba(0,0,0,0.4)]`}>
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 hidden opacity-50 lg:block [background-image:radial-gradient(1px_1px_at_6%_30%,rgba(255,255,255,0.7),transparent),radial-gradient(1px_1px_at_18%_70%,rgba(255,255,255,0.45),transparent),radial-gradient(1px_1px_at_31%_40%,rgba(255,255,255,0.3),transparent)]" />
          <div className="relative flex min-w-0 flex-1 items-center gap-1 sm:gap-3">
            <button type="button" onClick={() => setRailOpen(value => !value)} aria-label={railOpen ? 'Close stages' : 'Open stages'} title={railOpen ? 'Close stages' : 'Open stages'}
              className="relative shrink-0 rounded-lg p-2 text-muted-foreground transition-colors hover:bg-white/[0.05] hover:text-foreground lg:grid lg:h-10 lg:w-10 lg:place-items-center lg:rounded-full lg:bg-white/[0.08] lg:p-0 lg:text-white/80 lg:ring-1 lg:ring-white/15 lg:hover:bg-white/[0.14] lg:hover:text-white">
              {railOpen ? <PanelLeftClose className="h-[18px] w-[18px]" strokeWidth={1.5} /> : <PanelLeftOpen className="h-[18px] w-[18px]" strokeWidth={1.5} />}
            </button>
            <div className="flex min-w-0 flex-1 items-center gap-2 text-sm">
              <Link to="/workspace" className="hidden shrink-0 text-muted-foreground hover:text-foreground md:inline">My Workspace</Link>
              <span className="hidden text-muted-foreground/30 md:inline">/</span>
              <span className="hidden shrink-0 text-muted-foreground sm:inline">Motion studio</span>
              <span className="hidden text-muted-foreground/30 sm:inline">/</span>
              {animator ? <span className="truncate font-semibold">Flyer Animator</span> : <input value={p.name} onChange={event => update(current => ({ ...current, name: event.target.value.slice(0, 80) }))} aria-label="Project name"
                className="min-w-0 flex-1 truncate rounded-md bg-transparent px-1 font-semibold text-foreground outline-none hover:bg-white/[0.04] focus:bg-white/[0.06]" />}
            </div>
          </div>
          <div className="relative flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <Link to={animator ? '/motion' : '/motion/animator'} className="spyda-glass inline-flex h-8 items-center rounded-lg bg-surface-raised px-2 text-xs font-medium text-foreground transition-colors hover:bg-white/[0.06] sm:px-3">{animator ? 'AI pipeline' : 'Flyer Animator'}</Link>
            <button type="button" onClick={startNew} disabled={!animator && !!busy} aria-label="New project" title="New project"
              className="spyda-glass inline-flex h-8 items-center gap-1.5 rounded-lg bg-surface-raised px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground sm:px-3">
              <Plus className="h-3.5 w-3.5 text-primary" /><span className="hidden sm:inline">New project</span>
            </button>
            {!animator && <>
            <button type="button" onClick={() => void remove()} aria-label="Delete project" title="Delete project" className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-red-300"><Trash2 className="h-4 w-4" /></button>
            </>}
            <WalletNotificationCenter userId={user?.id} onOpenWallet={() => navigate('/workspace?view=wallet')} />
            <button type="button" onClick={() => navigate('/workspace?view=settings')} aria-label="Settings"
              className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-[#22c55e] to-[#16a34a] text-xs font-bold text-primary-foreground shadow-lg shadow-primary/20 ring-2 ring-transparent transition-all hover:ring-primary/50">
              {avatar ? <img src={avatar} alt="Profile" className="h-full w-full object-cover" /> : 'S'}
            </button>
            <button type="button" onClick={exit} title="Save and leave Motion studio" className="spyda-glass hidden h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold hover:bg-white/[0.08] lg:inline-flex"><LogOut className="h-3.5 w-3.5" /> Exit</button>
          </div>
        </div>

        <div ref={scroller} className="relative min-h-0 flex-1 overflow-y-auto slim-scroll">
      {animator ? <Animator tab={tab} show={show} easy={focus} simplify={setFocus} menu={() => setRailOpen(true)} fresh={newShowcase} /> :
      <div className="relative mx-auto max-w-[1080px] px-4 py-6 sm:px-6 lg:py-8">
        <main className="min-w-0 flex-1">
          <div key={stage} className="motion-stage">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Stage {meta.n} of 10 · {meta.model}</p>
            <h1 className="mt-1.5 font-heading text-[26px] font-semibold leading-tight sm:text-[32px]">{meta.title}</h1>
            <p className="mt-1 text-[13.5px] text-muted-foreground">{meta.short} · <span className="text-foreground/70">{meta.model}</span></p>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <SpydaSelect ariaLabel="Video length" value={p.duration} onChange={value => update(current => ({ ...current, duration: value }))}
                options={DURATIONS.map(value => ({ value, label: `${value} seconds` }))}
                className="h-9 min-w-[130px] rounded-full border border-white/[0.09] bg-surface-raised px-3 text-[12.5px] font-medium hover:bg-white/[0.06]" />
              <SpydaSelect ariaLabel="Main shape" value={p.format} onChange={value => update(current => ({ ...current, format: value }))} menuWidth={270}
                options={(Object.keys(PIPELINE_FORMATS) as PipelineFormat[]).map(key => ({ value: key, label: `${PIPELINE_FORMATS[key].label} · ${PIPELINE_FORMATS[key].platforms}` }))}
                className="h-9 min-w-[170px] rounded-full border border-white/[0.09] bg-surface-raised px-3 text-[12.5px] font-medium hover:bg-white/[0.06]" />
              {charged ? (
                <span className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-full border border-primary/20 bg-primary/[0.07] px-3 text-[12px] font-semibold text-primary">
                  <Coins className="h-3.5 w-3.5" />
                  {isFreePeriod() ? 'Free until January 1' : stageCost(p, charged) ? `${STAGE_PRICES[charged].toLocaleString()} credits this stage` : `Free rework · ${freeReworksLeft(p, charged)} left`}
                </span>
              ) : null}
            </div>

            {error ? (
              <p role="alert" className="mt-4 flex items-start gap-2 rounded-2xl border border-amber-300/25 bg-amber-300/[0.07] px-4 py-3 text-[13px] text-amber-100">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
              </p>
            ) : null}

            <div className="mt-5 space-y-4">
              {stage === 'discovery' && <DiscoveryStage {...stageProps} />}
              {stage === 'direction' && <DirectionStage {...stageProps} />}
              {stage === 'research' && <ResearchStage {...stageProps} />}
              {stage === 'script' && <ScriptStage {...stageProps} />}
              {stage === 'storyboard' && <StoryboardStage {...stageProps} />}
              {stage === 'spec' && <SpecStage {...stageProps} />}
              {stage === 'assets' && <AssetsStage {...stageProps} />}
              {stage === 'production' && <ProductionStage {...stageProps} onGo={pick} />}
              {stage === 'qc' && <QcStage {...stageProps} />}
              {stage === 'delivery' && <DeliveryStage {...stageProps} />}
            </div>

            <div className="mt-6 flex items-center justify-between">
              <button type="button" onClick={() => go(-1)} disabled={index === 0} className="inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold text-muted-foreground hover:text-foreground disabled:opacity-0"><ArrowLeft className="h-4 w-4" /> {STAGES[index - 1]?.title}</button>
              <button type="button" onClick={() => go(1)} disabled={index === STAGES.length - 1} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white/[0.06] px-4 text-[13px] font-semibold hover:bg-white/[0.1] disabled:opacity-0">{STAGES[index + 1]?.title} <ChevronRight className="h-4 w-4" /></button>
            </div>
          </div>
        </main>
      </div>}
        </div>
      </div>
    </div>
  )
}

type StageProps = {
  p: Pipeline
  update: (change: (current: Pipeline) => Pipeline) => void
  run: (key: string, task: () => Promise<void>) => Promise<void>
  busy: string | null
  setError: (message: string) => void
}

/* ── files ───────────────────────────────────────────────────────── */

const urlCache = new Map<string, Promise<string>>()
/** A saved file as a data URL, cached; images are scaled to `max` pixels. */
function assetData(asset: PipelineAsset, max = 1024) {
  const key = `${asset.id}:${max}`
  if (!urlCache.has(key)) {
    urlCache.set(key, (async () => {
      const blob = await loadFile(asset.id)
      if (!blob) throw new Error(`${asset.name} is missing from this device.`)
      if (asset.kind === 'font' || asset.kind === 'audio') return blobToDataUrl(blob)
      return shrinkImage(blob, max, ['logo', 'icon', 'illustration'].includes(asset.kind) || blob.type === 'image/png')
    })())
  }
  return urlCache.get(key)!
}

function useAddFiles({ p, update, setError }: Pick<StageProps, 'p' | 'update' | 'setError'>) {
  return async (files: FileList | File[], fallback: AssetKind) => {
    const added: PipelineAsset[] = []
    for (const file of Array.from(files)) {
      const kind = kindForFile(file, fallback)
      if (kind === 'reference' && !/^video\//.test(file.type)) { setError(`${file.name} is not a video.`); continue }
      if (file.size > (kind === 'reference' ? MAX_VIDEO : MAX_FILE)) { setError(`${file.name} is too large.`); continue }
      const id = `${p.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
      try {
        await saveFile(id, file)
        const asset: PipelineAsset = { id, kind, name: file.name.slice(0, 80), type: file.type, size: file.size }
        if (IMAGE_KINDS.includes(kind)) asset.thumb = await shrinkImage(file, 240, true)
        if (kind === 'reference') asset.thumb = (await videoFrames(file, 1, 240))[0]?.image
        if (kind === 'font') asset.family = fontFamilyName(file.name)
        if (kind === 'audio') asset.duration = Math.round(await audioDuration(file))
        added.push(asset)
      } catch (caught) {
        await removeFile(id)
        setError(`${file.name}: ${errorText(caught)}`)
      }
    }
    if (added.length) update(current => ({ ...current, assets: [...current.assets, ...added] }))
  }
}

function Dropzone({ onFiles, accept, label, hint, icon }: { onFiles: (files: FileList) => void; accept: string; label: string; hint: string; icon?: ReactNode }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  return (
    <button type="button" onClick={() => input.current?.click()}
      onDragOver={event => { event.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
      onDrop={event => { event.preventDefault(); setOver(false); if (event.dataTransfer.files.length) onFiles(event.dataTransfer.files) }}
      className={`flex w-full items-center gap-3 rounded-2xl border border-dashed px-4 py-4 text-left transition-colors ${over ? 'border-primary/70 bg-primary/[0.08]' : 'border-white/15 bg-white/[0.02] hover:border-primary/40'}`}>
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/[0.06] text-primary">{icon ?? <Upload className="h-4 w-4" />}</span>
      <span className="min-w-0"><span className="block text-[13px] font-semibold">{label}</span><span className="block text-[11.5px] text-muted-foreground">{hint}</span></span>
      <input ref={input} type="file" multiple accept={accept} className="hidden" onChange={event => { if (event.target.files?.length) onFiles(event.target.files); event.target.value = '' }} />
    </button>
  )
}

function AssetList({ p, update, kinds }: Pick<StageProps, 'p' | 'update'> & { kinds: AssetKind[] }) {
  const items = p.assets.filter(asset => kinds.includes(asset.kind))
  if (!items.length) return null
  const drop = (asset: PipelineAsset) => { void removeFile(asset.id); update(current => ({ ...current, assets: current.assets.filter(item => item.id !== asset.id) })) }
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
      {items.map(asset => (
        <li key={asset.id} className="group relative overflow-hidden rounded-2xl border border-white/[0.08] bg-black/30">
          <div className="grid aspect-[4/3] place-items-center bg-[repeating-conic-gradient(#ffffff08_0_25%,transparent_0_50%)] bg-[length:14px_14px]">
            {asset.thumb ? <SecureImage clean src={asset.thumb} alt="" className="h-full w-full object-contain" />
              : asset.kind === 'font' ? <Type className="h-6 w-6 text-primary" />
                : asset.kind === 'audio' ? <Mic className="h-6 w-6 text-primary" /> : <FileCode2 className="h-6 w-6 text-muted-foreground" />}
          </div>
          <div className="px-2.5 py-2">
            <p className="truncate text-[11.5px] font-semibold">{asset.family ?? asset.name}</p>
            <p className="truncate text-[10.5px] capitalize text-muted-foreground">{asset.kind}{asset.duration ? ` · ${asset.duration}s` : ''}</p>
          </div>
          <button type="button" onClick={() => drop(asset)} aria-label={`Remove ${asset.name}`}
            className="absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-full bg-black/70 text-white opacity-100 transition-opacity hover:text-red-300 sm:opacity-0 sm:group-hover:opacity-100"><X className="h-3.5 w-3.5" /></button>
        </li>
      ))}
    </ul>
  )
}

/* ── 1 creative discovery ────────────────────────────────────────── */

/** A data URL as a file, to keep the website's logo as a brand asset. */
function dataUrlFile(dataUrl: string, name: string) {
  const [head, body] = dataUrl.split(',', 2)
  const type = /data:([^;]+)/.exec(head)?.[1] || 'image/png'
  const binary = atob(body || '')
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  const extension = type === 'image/svg+xml' ? 'svg' : type.split('/')[1] || 'png'
  return new File([bytes], `${name}.${extension}`, { type })
}

function DiscoveryStage(props: StageProps) {
  const { p, update, run, busy } = props
  const addFiles = useAddFiles(props)
  const brief = p.discovery.brief
  const website = p.discovery.website ?? ''
  const setBrief = (patch: Partial<Brief>) => update(current => ({ ...current, discovery: { ...current.discovery, brief: { ...current.discovery.brief!, ...patch } } }))
  const understand = () => run('discovery', async () => {
    const brand = p.assets.filter(asset => asset.kind === 'brand').slice(0, 6)
    const images = await Promise.all(brand.map(async asset => ({ label: `Brand asset: ${asset.name}`, image: await assetData(asset) })))
    const { result, site } = await runStage<Brief>({ pipelineId: p.id, stage: 'discovery', notes: p.discovery.notes, website: website.trim() || undefined, duration: p.duration, format: p.format, images })
    update(current => ({
      ...current,
      discovery: {
        ...current.discovery,
        brief: result,
        site: site ? { url: site.url, name: site.name, fonts: site.fonts, colors: site.colors, at: Date.now() } : current.discovery.site,
      },
    }))
    // Keep the website's logo with the brand assets, so production can use it.
    if (site?.logo) {
      const name = `${(site.name || 'Brand').replace(/[^\w .-]+/g, '').trim().slice(0, 40) || 'Brand'} logo`
      if (!p.assets.some(asset => asset.kind === 'brand' && asset.name.startsWith(name))) {
        await addFiles([dataUrlFile(site.logo.dataUrl, name)], 'brand')
      }
    }
  })
  const ready = Boolean(website.trim() || p.discovery.notes.trim() || p.assets.some(asset => asset.kind === 'brand'))
  return (
    <>
      <Panel>
        <p className="mb-4 text-[13.5px] leading-relaxed text-muted-foreground">Enter your website and Spyda's Claude model reads it: your colours and fonts straight from its code, your logo, and how you describe yourself. From that it writes the brand brief for this video. No website? Upload your brand assets below instead.</p>
        <label className="block">
          <Label>Your website</Label>
          <div className="relative">
            <Globe2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text" inputMode="url" autoComplete="url" spellCheck={false}
              value={website}
              onChange={event => { const value = event.target.value; update(current => ({ ...current, discovery: { ...current.discovery, website: value } })) }}
              onKeyDown={event => { if (event.key === 'Enter' && website.trim() && busy !== 'discovery') understand() }}
              placeholder="yourbrand.com"
              className="h-12 w-full rounded-2xl border border-white/[0.1] bg-black/30 pl-10 pr-4 text-[14px] outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-primary/50"
            />
          </div>
        </label>
        {p.discovery.site ? (
          <p className="mt-2 text-[12px] text-muted-foreground">Read from {p.discovery.site.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}: {[p.discovery.site.fonts.length ? `${p.discovery.site.fonts.length} font${p.discovery.site.fonts.length === 1 ? '' : 's'}` : '', p.discovery.site.colors.length ? `${p.discovery.site.colors.length} colours` : ''].filter(Boolean).join(', ') || 'its words'}.</p>
        ) : null}
        <div className="my-5 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/70" aria-hidden="true"><span className="h-px flex-1 bg-white/[0.08]" />or<span className="h-px flex-1 bg-white/[0.08]" /></div>
        <div>
          <Label>No website? Upload your brand assets</Label>
          <p className="mb-3 text-[12.5px] leading-relaxed text-muted-foreground">Your logo, past designs, product shots or screenshots. Claude reads them for your colours, style and fonts. You can also add them alongside a website.</p>
          <Dropzone onFiles={files => void addFiles(files, 'brand')} accept="image/*" label="Upload brand assets" hint="PNG, JPG, SVG or WebP · up to 6 are read" icon={<ImagePlus className="h-4 w-4" />} />
          <div className="mt-3"><AssetList p={p} update={update} kinds={['brand']} /></div>
        </div>
        <div className="mt-5"><Area label="About this video (optional)" rows={2} value={p.discovery.notes} onChange={notes => update(current => ({ ...current, discovery: { ...current.discovery, notes } }))} placeholder="e.g. Launch video for our new cold brew. Should feel energetic and premium." /></div>
        <div className="mt-4"><RunButton onClick={understand} busy={busy === 'discovery'} disabled={!ready} cost={stageCost(p, 'discovery')} model="Claude">{brief ? 'Read the brand again' : website.trim() ? 'Read my website' : p.assets.some(asset => asset.kind === 'brand') ? 'Read my brand assets' : 'Understand my brand'}</RunButton></div>
      </Panel>
      {brief ? (
        <Panel>
          <div className="flex items-center justify-between gap-3"><h2 className="font-heading text-[18px] font-semibold">The brand brief</h2><Swatches colors={brief.palette} /></div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {(['brand', 'audience', 'purpose', 'message', 'emotion', 'tone'] as const).map(key => (
              <Area key={key} label={key === 'emotion' ? 'Emotional response' : key} rows={2} value={brief[key]} onChange={value => setBrief({ [key]: value })} />
            ))}
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block">
              <Label>Brand fonts</Label>
              <input value={(brief.fonts ?? []).join(', ')} onChange={event => setBrief({ fonts: event.target.value.split(',').map(font => font.trim()).filter(Boolean).slice(0, 4) })}
                placeholder="Headline font, body font"
                className="h-11 w-full rounded-xl border border-white/[0.1] bg-black/30 px-3 text-[13.5px] outline-none focus:border-primary/50" />
            </label>
            <label className="block">
              <Label>Brand colours</Label>
              <input value={brief.palette.join(', ')} onChange={event => setBrief({ palette: event.target.value.split(',').map(color => color.trim()).filter(Boolean).slice(0, 8) })}
                placeholder="#0F172A, #22C55E"
                className="h-11 w-full rounded-xl border border-white/[0.1] bg-black/30 px-3 font-mono text-[12.5px] outline-none focus:border-primary/50" />
            </label>
          </div>
          <p className="mt-3 text-[12px] text-muted-foreground">Keywords: {brief.keywords.join(' · ')}</p>
        </Panel>
      ) : null}
    </>
  )
}

/* ── 2 creative direction ────────────────────────────────────────── */

function DirectionStage({ p, update, run, busy }: StageProps) {
  const concepts = p.direction.concepts ?? []
  const develop = () => run('direction', async () => {
    const { result } = await runStage<{ concepts: Concept[] }>({ pipelineId: p.id, stage: 'direction', notes: p.direction.notes, duration: p.duration, format: p.format, context: { brief: p.discovery.brief } })
    update(current => invalidateFrom({ ...current, direction: { ...current.direction, concepts: result.concepts, chosen: undefined, approved: false } }, 'direction'))
  })
  const choose = (index: number) => update(current => invalidateFrom({ ...current, direction: { ...current.direction, chosen: index, approved: false } }, 'direction'))
  if (!p.discovery.brief) return <Panel><p className="text-[13.5px] text-muted-foreground">Finish creative discovery first: Spyda needs the brand brief to develop concepts.</p></Panel>
  return (
    <>
      <Panel>
        <Area label="Direction notes (optional)" value={p.direction.notes} onChange={notes => update(current => ({ ...current, direction: { ...current.direction, notes } }))} placeholder="Anything to push towards or avoid: e.g. bold 3D type, no stock photos, inspired by Apple product films." />
        <div className="mt-4"><RunButton onClick={develop} busy={busy === 'direction'} cost={stageCost(p, 'direction')} model="GPT">{concepts.length ? 'Develop new concepts' : 'Develop concepts'}</RunButton></div>
      </Panel>
      {concepts.length ? (
        <div className="grid gap-3 xl:grid-cols-3">
          {concepts.map((concept, index) => {
            const chosen = p.direction.chosen === index
            return (
              <button key={concept.name + index} type="button" onClick={() => choose(index)} aria-pressed={chosen}
                className={`spyda-glass rounded-[22px] p-5 text-left transition-all ${chosen ?'bg-primary/[0.07] shadow-none':'bg-[#0b0f0d]/85'}`}>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-heading text-[17px] font-semibold">{concept.name}</h3>
                  <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border ${chosen ? 'border-primary bg-primary text-primary-foreground' : 'border-white/20'}`}>{chosen ? <Check className="h-3 w-3" /> : null}</span>
                </div>
                <p className="mt-2 text-[13px] leading-relaxed">{concept.idea}</p>
                <div className="mt-3"><Swatches colors={concept.palette} /></div>
                <dl className="mt-3 space-y-2 text-[12px] leading-relaxed text-muted-foreground">
                  <div><dt className="font-semibold text-foreground/80">Art direction</dt><dd>{concept.artDirection}</dd></div>
                  <div><dt className="font-semibold text-foreground/80">Visual style</dt><dd>{concept.visualStyle}</dd></div>
                  <div><dt className="font-semibold text-foreground/80">Animation language</dt><dd>{concept.animationLanguage}</dd></div>
                  <div><dt className="font-semibold text-foreground/80">Typography</dt><dd>{concept.typography}</dd></div>
                </dl>
              </button>
            )
          })}
        </div>
      ) : null}
      {concepts.length ? (
        <ApproveBar label="Concept" approved={approvals(p).concept} disabled={p.direction.chosen == null}
          onApprove={() => update(current => ({ ...current, direction: { ...current.direction, approved: true } }))}
          onReopen={() => update(current => invalidateFrom({ ...current, direction: { ...current.direction, approved: false } }, 'direction'))} />
      ) : null}
    </>
  )
}

/* ── 3 visual research ───────────────────────────────────────────── */

function TemplatePicker({ picked, onClose, onToggle }: { picked: TemplatePick[]; onClose: () => void; onToggle: (pick: TemplatePick) => void }) {
  const [templates, setTemplates] = useState<MarketplaceTemplate[] | null>(null)
  const [query, setQuery] = useState('')
  const [failed, setFailed] = useState('')
  useEffect(() => {
    fetchMarketplaceTemplates()
      .then(all => setTemplates([...all.filter(item => item.kind === 'motion'), ...all.filter(item => item.kind !== 'motion')]))
      .catch(caught => { setFailed(errorText(caught)); setTemplates([]) })
  }, [])
  const shown = (templates ?? []).filter(item => `${item.name} ${item.category} ${item.description ?? ''}`.toLowerCase().includes(query.toLowerCase())).slice(0, 60)
  return createPortal(
    <div className="spyda-dialog fixed inset-0 z-[200] flex items-end justify-center p-3 sm:items-center sm:p-6" onPointerDown={event => { if (event.target === event.currentTarget) onClose() }}>
      <div aria-hidden="true" className="spyda-dialog__backdrop pointer-events-none absolute inset-0 bg-black/70 backdrop-blur-[6px]" />
      <div role="dialog" aria-modal="true" aria-label="Pick templates" className="spyda-dialog__card relative flex max-h-[86dvh] w-full max-w-3xl flex-col rounded-[26px] border border-white/10 bg-[#0d1210] p-5">
        <div className="flex items-center gap-2">
          <AtSign className="h-4 w-4 text-primary" /><h2 className="flex-1 font-heading text-[17px] font-semibold">@templates</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/[0.08]"><X className="h-4 w-4" /></button>
        </div>
        <label className="mt-3 flex h-10 items-center gap-2 rounded-full border border-white/10 bg-black/30 px-3.5">
          <Search className="h-4 w-4 text-muted-foreground" />
          <input autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder="Search templates" className="min-w-0 flex-1 bg-transparent text-[13px] outline-none" />
        </label>
        <div className="mt-4 min-h-0 flex-1 overflow-y-auto slim-scroll">
          {templates == null ? <div className="grid h-40 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div> : null}
          {failed ? <p className="text-[13px] text-amber-200">{failed}</p> : null}
          {templates && !shown.length && !failed ? <p className="py-10 text-center text-[13px] text-muted-foreground">No templates found.</p> : null}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {shown.map(item => {
              const on = picked.some(pick => pick.id === item.id)
              return (
                <button key={item.id} type="button" onClick={() => onToggle({ id: item.id, name: item.name, description: item.description ?? item.category, image: item.image_url })}
                  aria-pressed={on} className={`overflow-hidden rounded-2xl border text-left transition-colors ${on ? 'border-primary/70 ring-1 ring-primary/40' : 'border-white/[0.08] hover:border-white/20'}`}>
                  <div className="relative aspect-[4/5] bg-black/40">
                    <SecureImage clean src={item.image_url} alt="" className="h-full w-full object-cover" />
                    {item.kind === 'motion' ? <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-primary">Motion</span> : null}
                    {on ? <span className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-primary text-primary-foreground"><Check className="h-3 w-3" /></span> : null}
                  </div>
                  <p className="truncate px-2.5 py-2 text-[12px] font-semibold">{item.name}</p>
                </button>
              )
            })}
          </div>
        </div>
        <button type="button" onClick={onClose} className="mt-4 h-11 rounded-full bg-primary font-heading text-[13px] font-semibold text-primary-foreground">Done · {picked.length} picked</button>
      </div>
    </div>,
    document.body,
  )
}

function ResearchStage(props: StageProps) {
  const { p, update, run, busy } = props
  const addFiles = useAddFiles(props)
  const [picking, setPicking] = useState(false)
  const analysis = p.research.analysis
  const toggle = (pick: TemplatePick) => update(current => ({
    ...current,
    research: { ...current.research, templates: current.research.templates.some(item => item.id === pick.id) ? current.research.templates.filter(item => item.id !== pick.id) : [...current.research.templates, pick].slice(0, 6) },
  }))
  const setNotes = (value: string) => {
    if (/@templates?\b/i.test(value)) { setPicking(true); value = value.replace(/@templates?\b\s?/gi, '') }
    update(current => ({ ...current, research: { ...current.research, notes: value } }))
  }
  const analyse = () => run('research', async () => {
    const videos = p.assets.filter(asset => asset.kind === 'reference').slice(0, 3)
    const images: Array<{ label: string; image: string }> = []
    for (const [index, asset] of videos.entries()) {
      const blob = await loadFile(asset.id)
      if (!blob) continue
      const frames = await videoFrames(blob, videos.length > 2 ? 5 : 6)
      frames.forEach(frame => images.push({ label: `Reference video ${index + 1} (${asset.name}) at ${frame.t}s`, image: frame.image }))
    }
    for (const pick of p.research.templates) {
      try {
        const blob = await (await fetch(pick.image)).blob()
        images.push({ label: `Template "${pick.name}"`, image: await shrinkImage(blob, 768) })
      } catch { /* a template whose picture cannot load is described in text only */ }
    }
    const { result } = await runStage<Research>({ pipelineId: p.id,
      stage: 'research', notes: p.research.notes, duration: p.duration, format: p.format, images: images.slice(0, 18),
      context: { brief: p.discovery.brief, concept: chosenConcept(p), templates: p.research.templates.map(pick => `${pick.name}: ${pick.description}`).join('\n') },
    })
    update(current => ({ ...current, research: { ...current.research, analysis: result } }))
  })
  return (
    <>
      <Panel>
        <p className="mb-4 text-[13.5px] leading-relaxed text-muted-foreground">Upload motion design videos you love, or type <span className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-primary">@templates</span> to pick from Spyda templates. Claude Opus 5.5 studies their typography, composition, colour, transitions and motion.</p>
        <Dropzone onFiles={files => void addFiles(files, 'reference')} accept="video/*" label="Upload reference videos" hint="MP4, MOV or WebM · up to 3 are studied" icon={<Clapperboard className="h-4 w-4" />} />
        <div className="mt-3"><AssetList p={p} update={update} kinds={['reference']} /></div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setPicking(true)} className="spyda-glass inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold"><AtSign className="h-3.5 w-3.5 text-primary" /> templates</button>
          {p.research.templates.map(pick => (
            <span key={pick.id} className="inline-flex h-9 items-center gap-2 rounded-full bg-white/[0.06] pl-1 pr-2 text-[12px]">
              <SecureImage clean src={pick.image} alt="" className="h-7 w-7 rounded-full object-cover" /> {pick.name}
              <button type="button" onClick={() => toggle(pick)} aria-label={`Remove ${pick.name}`} className="text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" /></button>
            </span>
          ))}
        </div>
        <div className="mt-4"><Area label="What to look for (optional)" value={p.research.notes} onChange={setNotes} placeholder="e.g. the kinetic type in the first video, the glass transitions in the second · type @templates to pick templates" /></div>
        <div className="mt-4"><RunButton onClick={analyse} busy={busy === 'research'} cost={stageCost(p, 'research')} model="Claude Opus 5.5">{analysis ? 'Analyse again' : 'Analyse references'}</RunButton></div>
      </Panel>
      {analysis ? (
        <Panel>
          <h2 className="font-heading text-[18px] font-semibold">What the references do</h2>
          <p className="mt-2 text-[13.5px] leading-relaxed">{analysis.summary}</p>
          <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            {(['typography', 'composition', 'colour', 'transitions', 'motionStyles'] as const).map(key => (
              <div key={key} className="rounded-2xl bg-white/[0.03] p-3.5"><dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-primary">{key === 'motionStyles' ? 'Motion styles' : key}</dt><dd className="mt-1 text-[12.5px] leading-relaxed text-foreground/85">{analysis[key]}</dd></div>
            ))}
          </dl>
          <ul className="mt-4 space-y-1.5">{analysis.techniques.map(item => <li key={item} className="flex gap-2 text-[12.5px]"><Wand2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" /> {item}</li>)}</ul>
        </Panel>
      ) : null}
      {picking ? <TemplatePicker picked={p.research.templates} onToggle={toggle} onClose={() => setPicking(false)} /> : null}
    </>
  )
}

/* ── 4 script ────────────────────────────────────────────────────── */

function ScriptStage({ p, update, run, busy }: StageProps) {
  const script = p.script.script
  const setScript = (patch: Partial<Script>) => update(current => ({ ...current, script: { ...current.script, script: { ...current.script.script!, ...patch } } }))
  const write = () => run('script', async () => {
    const { result } = await runStage<Script>({ pipelineId: p.id, stage: 'script', notes: p.script.notes, duration: p.duration, format: p.format, context: { brief: p.discovery.brief, concept: chosenConcept(p), research: p.research.analysis } })
    update(current => ({ ...current, script: { ...current.script, script: result } }))
  })
  if (!approvals(p).concept) return <Panel><p className="text-[13.5px] text-muted-foreground">Approve a concept in Creative direction first: the script is written for it.</p></Panel>
  return (
    <>
      <Panel>
        <Area label="Script notes (optional)" value={p.script.notes} onChange={notes => update(current => ({ ...current, script: { ...current.script, notes } }))} placeholder="e.g. Must say 'Now in stores', open with a question, end on the website." />
        <div className="mt-4"><RunButton onClick={write} busy={busy === 'script'} cost={stageCost(p, 'script')} model="Groq">{script ? 'Rewrite the script' : 'Write the script'}</RunButton></div>
      </Panel>
      {script ? (
        <Panel>
          <div className="grid gap-3 sm:grid-cols-2">
            <Area label="Hook" rows={2} value={script.hook} onChange={hook => setScript({ hook })} />
            <Area label="Call to action" rows={2} value={script.cta} onChange={cta => setScript({ cta })} />
          </div>
          <div className="mt-3"><Area label="Narrative" rows={2} value={script.narrative} onChange={narrative => setScript({ narrative })} /></div>
          <Label>Scene progression</Label>
          <ol className="space-y-2">
            {script.scenes.map((scene, index) => (
              <li key={index} className="flex gap-3 rounded-2xl bg-white/[0.03] p-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary/15 text-[12px] font-semibold text-primary">{index + 1}</span>
                <div className="min-w-0 flex-1 text-[12.5px]"><p className="font-semibold">{scene.title} <span className="font-normal text-muted-foreground">· {scene.seconds}s</span></p><p className="mt-0.5">“{scene.onScreenText}”</p><p className="mt-0.5 text-muted-foreground">{scene.purpose}</p></div>
              </li>
            ))}
          </ol>
        </Panel>
      ) : null}
    </>
  )
}

/* ── 5 storyboard ────────────────────────────────────────────────── */

function StoryboardStage({ p, update, run, busy }: StageProps) {
  const scenes = p.storyboard.scenes
  const times = sceneTimes(scenes, p.duration)
  const edit = (change: (list: Scene[]) => Scene[]) => update(current => invalidateFrom({ ...current, storyboard: { ...current.storyboard, scenes: change(current.storyboard.scenes), approved: false } }, 'storyboard'))
  const suggest = (revise: boolean) => run('storyboard', async () => {
    const { result } = await runStage<{ note: string; scenes: Scene[] }>({ pipelineId: p.id,
      stage: 'storyboard', notes: revise ? p.storyboard.message : '', duration: p.duration, format: p.format,
      context: { brief: p.discovery.brief, concept: chosenConcept(p), research: p.research.analysis, script: p.script.script, ...(revise && scenes.length ? { current: scenes } : {}) },
    })
    update(current => invalidateFrom({ ...current, storyboard: { ...current.storyboard, scenes: result.scenes, note: result.note, message: revise ? '' : current.storyboard.message, approved: false } }, 'storyboard'))
  })
  if (!p.script.script) return <Panel><p className="text-[13.5px] text-muted-foreground">Write the script first: the storyboard turns its scenes into pictures and action.</p></Panel>
  return (
    <>
      <Panel>
        <p className="mb-4 text-[13.5px] leading-relaxed text-muted-foreground">Define what each scene looks like and what happens in it. Let Claude Opus 5.5 suggest a storyboard, edit any scene, add your own, or describe a change in a message.</p>
        <div className="flex flex-wrap gap-2">
          <RunButton onClick={() => suggest(false)} busy={busy === 'storyboard' && !p.storyboard.message} cost={stageCost(p, 'storyboard')} model="Claude Opus 5.5">{scenes.length ? 'Suggest a new storyboard' : 'Suggest a storyboard'}</RunButton>
          <button type="button" onClick={() => edit(list => [...list, { title: `Scene ${list.length + 1}`, visual: '', action: '', onScreenText: '', seconds: 3 }])}
            className="spyda-glass inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold"><Plus className="h-4 w-4" /> Write a scene myself</button>
        </div>
      </Panel>
      {scenes.map((scene, index) => (
        <Panel key={index} className="!p-4 sm:!p-5">
          <div className="flex items-center gap-2">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary/15 text-[12px] font-semibold text-primary">{index + 1}</span>
            <input value={scene.title} onChange={event => edit(list => list.map((item, i) => i === index ? { ...item, title: event.target.value } : item))} aria-label="Scene title" className="min-w-0 flex-1 bg-transparent font-heading text-[15px] font-semibold outline-none" />
            <span className="text-[11px] tabular-nums text-muted-foreground">{times[index]?.start.toFixed(1)}–{times[index]?.end.toFixed(1)}s</span>
            <label className="flex items-center gap-1 text-[11px] text-muted-foreground"><input type="number" min={0.5} max={60} step={0.5} value={scene.seconds} onChange={event => edit(list => list.map((item, i) => i === index ? { ...item, seconds: Math.max(0.5, Number(event.target.value) || 1) } : item))} className="h-7 w-14 rounded-lg border border-white/10 bg-black/40 px-1.5 text-center text-[12px] text-foreground outline-none" />s</label>
            <button type="button" onClick={() => edit(list => list.filter((_, i) => i !== index))} aria-label={`Remove scene ${index + 1}`} className="grid h-7 w-7 place-items-center rounded-full text-muted-foreground hover:text-red-300"><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Area label="What it looks like" rows={3} value={scene.visual} onChange={visual => edit(list => list.map((item, i) => i === index ? { ...item, visual } : item))} />
            <Area label="What happens" rows={3} value={scene.action} onChange={action => edit(list => list.map((item, i) => i === index ? { ...item, action } : item))} />
            <Area label="On-screen text" rows={3} value={scene.onScreenText} onChange={onScreenText => edit(list => list.map((item, i) => i === index ? { ...item, onScreenText } : item))} />
          </div>
        </Panel>
      ))}
      {scenes.length ? (
        <>
          <Panel>
            <Area label="Ask Claude to change the storyboard" value={p.storyboard.message} onChange={message => update(current => ({ ...current, storyboard: { ...current.storyboard, message } }))} placeholder="e.g. Merge scenes 2 and 3, and end on a close-up of the logo." />
            <div className="mt-3"><RunButton onClick={() => suggest(true)} busy={busy === 'storyboard' && Boolean(p.storyboard.message)} disabled={!p.storyboard.message.trim()} cost={stageCost(p, 'storyboard')} model="Claude Opus 5.5">Revise with this message</RunButton></div>
          </Panel>
          <ApproveBar label="Storyboard" approved={p.storyboard.approved} disabled={!scenes.length}
            onApprove={() => update(current => ({ ...current, storyboard: { ...current.storyboard, approved: true } }))}
            onReopen={() => update(current => invalidateFrom({ ...current, storyboard: { ...current.storyboard, approved: false } }, 'storyboard'))} />
        </>
      ) : null}
    </>
  )
}

/* ── 6 motion specification ──────────────────────────────────────── */

function auditionEffect(id: string) {
  const effect = effectFor(id)
  if (!effect) return
  void renderSoundEffect(effect).then(file => { const url = URL.createObjectURL(file); const audio = new Audio(url); audio.onended = () => URL.revokeObjectURL(url); void audio.play() })
}

function SpecStage({ p, update, run, busy }: StageProps) {
  const spec = p.spec.spec
  const write = () => run('spec', async () => {
    const times = sceneTimes(p.storyboard.scenes, p.duration)
    const { result } = await runStage<Spec>({ pipelineId: p.id,
      stage: 'spec', notes: p.spec.notes, duration: p.duration, format: p.format,
      context: {
        concept: chosenConcept(p), research: p.research.analysis, script: p.script.script,
        storyboard: p.storyboard.scenes.map((scene, index) => ({ ...scene, start: times[index].start, end: times[index].end })),
        effects: SOUND_EFFECTS.map(effect => `${effect.id} (${effect.name})`).join(', '),
      },
    })
    update(current => ({ ...current, spec: { ...current.spec, spec: result, approved: false } }))
  })
  if (!p.storyboard.approved) return <Panel><p className="text-[13.5px] text-muted-foreground">Approve the storyboard first: the motion spec times every scene in it.</p></Panel>
  return (
    <>
      <Panel>
        <Area label="Motion notes (optional)" value={p.spec.notes} onChange={notes => update(current => ({ ...current, spec: { ...current.spec, notes } }))} placeholder="e.g. Snappy, cuts on the beat, one slow push-in at the end." />
        <div className="mt-4"><RunButton onClick={write} busy={busy === 'spec'} cost={stageCost(p, 'spec')} model="Claude Opus 5.5">{spec ? 'Rewrite the spec' : 'Write the motion spec'}</RunButton></div>
      </Panel>
      {spec ? (
        <>
          <Panel>
            <p className="text-[13.5px] leading-relaxed">{spec.overview}</p>
            <div className="mt-3 flex flex-wrap gap-2 text-[12px]">
              <span className="rounded-full bg-white/[0.05] px-3 py-1">Easing: {spec.easing}</span>
              <span className="rounded-full bg-white/[0.05] px-3 py-1">Tempo: {spec.tempo}</span>
            </div>
          </Panel>
          {spec.scenes.map((scene, index) => (
            <Panel key={index} className="!p-4 sm:!p-5">
              <div className="flex flex-wrap items-baseline gap-2">
                <h3 className="font-heading text-[15px] font-semibold">{index + 1}. {scene.title}</h3>
                <span className="text-[11.5px] tabular-nums text-muted-foreground">{scene.start.toFixed(1)}–{scene.end.toFixed(1)}s</span>
              </div>
              <p className="mt-1 text-[12px] text-muted-foreground">In: {scene.transitionIn} · Camera: {scene.camera}</p>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[480px] text-left text-[12px]">
                  <thead className="text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground"><tr><th className="py-1 pr-3 font-semibold">Element</th><th className="py-1 pr-3 font-semibold">Animation</th><th className="py-1 pr-3 font-semibold">Easing</th><th className="py-1 font-semibold">Timing</th></tr></thead>
                  <tbody>{scene.elements.map((item, i) => <tr key={i} className="border-t border-white/[0.05] align-top"><td className="py-1.5 pr-3 font-semibold">{item.element}</td><td className="py-1.5 pr-3">{item.animation}</td><td className="py-1.5 pr-3 text-muted-foreground">{item.easing}</td><td className="py-1.5 tabular-nums text-muted-foreground">{item.timing}</td></tr>)}</tbody>
                </table>
              </div>
              {scene.soundCues.length ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {scene.soundCues.map((cue, i) => (
                    <button key={i} type="button" onClick={() => auditionEffect(cue.effect)} title={cue.note || 'Play this sound'}
                      className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-[11.5px] font-semibold text-primary ring-1 ring-primary/25 hover:bg-primary/20">
                      <Play className="h-3 w-3" /> {effectFor(cue.effect)?.name ?? cue.effect} · {cue.at.toFixed(1)}s
                    </button>
                  ))}
                </div>
              ) : null}
            </Panel>
          ))}
          <ApproveBar label="Motion spec" approved={p.spec.approved}
            onApprove={() => update(current => ({ ...current, spec: { ...current.spec, approved: true } }))}
            onReopen={() => update(current => ({ ...current, spec: { ...current.spec, approved: false } }))} />
        </>
      ) : null}
    </>
  )
}

/* ── 7 assets ────────────────────────────────────────────────────── */

const ASSET_ZONES: Array<{ kind: AssetKind; label: string; hint: string; accept: string }> = [
  { kind: 'logo', label: 'Logos', hint: 'PNG or SVG with transparency is best', accept: 'image/*' },
  { kind: 'photo', label: 'Photographs', hint: 'Product shots, people, places', accept: 'image/*' },
  { kind: 'illustration', label: 'Illustrations', hint: 'Characters, scenes, 3D renders', accept: 'image/*' },
  { kind: 'icon', label: 'Icons', hint: 'Small marks and symbols', accept: 'image/*' },
  { kind: 'texture', label: 'Textures', hint: 'Grain, paper, gradients, patterns', accept: 'image/*' },
  { kind: 'font', label: 'Fonts', hint: 'TTF, OTF, WOFF or WOFF2', accept: '.ttf,.otf,.woff,.woff2' },
  { kind: 'audio', label: 'Music and audio', hint: 'MP3, WAV or M4A · laid under the video', accept: 'audio/*' },
]

function AssetsStage(props: StageProps) {
  const { p, update } = props
  const addFiles = useAddFiles(props)
  return (
    <>
      <Panel>
        <p className="text-[13.5px] leading-relaxed text-muted-foreground">Upload what must appear in the video. Claude Opus 5.5 takes care of the effects, sound effects and transitions from the motion spec, so you only bring your own material.</p>
        <ElementsButton onPicture={file => addFiles([file], 'illustration')} className="mt-3 inline-flex h-11 items-center gap-2 rounded-full bg-primary/15 px-4 text-[13px] font-semibold text-primary transition-transform active:scale-[0.97] lg:h-10"><Shapes className="h-4 w-4" /> Elements and Browser</ElementsButton>
      </Panel>
      {ASSET_ZONES.map(zone => (
        <Panel key={zone.kind} className="!p-4 sm:!p-5">
          <Dropzone onFiles={files => void addFiles(files, zone.kind)} accept={zone.accept} label={zone.label} hint={zone.hint}
            icon={zone.kind === 'font' ? <Type className="h-4 w-4" /> : zone.kind === 'audio' ? <Mic className="h-4 w-4" /> : <ImagePlus className="h-4 w-4" />} />
          <div className="mt-3"><AssetList p={p} update={update} kinds={[zone.kind]} /></div>
        </Panel>
      ))}
    </>
  )
}

/* ── shared by 8, 9 and 10 ───────────────────────────────────────── */

const PRODUCTION_KINDS: AssetKind[] = ['logo', 'photo', 'illustration', 'icon', 'texture', 'brand']

function productionImages(p: Pipeline) {
  return PRODUCTION_KINDS.flatMap(kind => p.assets.filter(asset => asset.kind === kind)).slice(0, 10)
}

/** The player's assets: images at video resolution and the uploaded fonts. */
function usePlayerAssets(p: Pipeline) {
  const ids = productionImages(p).map(asset => asset.id).concat(p.assets.filter(asset => asset.kind === 'font').map(asset => asset.id)).join(',')
  const [assets, setAssets] = useState<{ images: Record<string, string>; fontFaces: Array<{ family: string; url: string }> } | null>(null)
  useEffect(() => {
    let live = true
    setAssets(null)
    void (async () => {
      const images: Record<string, string> = {}
      for (const asset of productionImages(p)) images[asset.name] = await assetData(asset, 1600).catch(() => '')
      const fontFaces = await Promise.all(p.assets.filter(asset => asset.kind === 'font').map(async asset => ({ family: asset.family ?? asset.name, url: await assetData(asset).catch(() => '') })))
      if (live) setAssets({ images: Object.fromEntries(Object.entries(images).filter(([, url]) => url)), fontFaces: fontFaces.filter(font => font.url) })
    })()
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids])
  return assets
}

function playerFor(p: Pipeline, assets: NonNullable<ReturnType<typeof usePlayerAssets>>, format: PipelineFormat = p.format): MotionPlayerConfig {
  const first = Object.values(assets.images)[0]
  return {
    code: p.production.code ?? '', reference: first ?? BLANK_REFERENCE, format: 'portrait', duration: p.duration,
    size: { width: PIPELINE_FORMATS[format].width, height: PIPELINE_FORMATS[format].height }, images: assets.images, fontFaces: assets.fontFaces,
  }
}

function specScenes(p: Pipeline) {
  return p.spec.spec?.scenes.map(scene => ({ title: scene.title, start: scene.start, end: scene.end })) ?? []
}

async function produceVersion(p: Pipeline, fixes?: string, onProgress?: (event: ProductionProgress) => void) {
  const images = productionImages(p)
  const assets = await Promise.all(images.map(async asset => ({ name: asset.name, kind: asset.kind, image: await assetData(asset) })))
  const manifest = [
    ...images.map(asset => `- "${asset.name}" (${asset.kind})`),
    ...p.assets.filter(asset => asset.kind === 'font').map(asset => `- Font family "${asset.family}"`),
    ...p.assets.filter(asset => asset.kind === 'audio').map(asset => `- Music "${asset.name}" (${asset.duration ?? '?'} s), laid under the video by the app`),
  ].join('\n')
  const times = sceneTimes(p.storyboard.scenes, p.duration)
  return produce({
    pipelineId: p.id,
    approvals: approvals(p),
    context: {
      brief: p.discovery.brief, concept: chosenConcept(p), research: p.research.analysis, script: p.script.script,
      storyboard: p.storyboard.scenes.map((scene, index) => ({ ...scene, start: times[index]?.start, end: times[index]?.end })),
      spec: p.spec.spec,
    },
    assets, manifest, fonts: p.assets.filter(asset => asset.kind === 'font').map(asset => asset.family ?? asset.name),
    duration: p.duration, notes: p.production.notes,
    ...(fixes && p.production.code ? { previousCode: p.production.code, fixes } : {}),
  }, onProgress)
}

/* ── 8 production ────────────────────────────────────────────────── */

type LiveBuild = { started: number; thinking: string; code: string; note?: string; connected?: boolean }

/**
 * Claude at work, the way Claude Code shows it: which step it is on, a running
 * clock, the gist of its plan, then the animation code as it is written.
 */
function LiveBuildView({ live }: { live: LiveBuild }) {
  const [now, setNow] = useState(() => Date.now())
  const codeRef = useRef<HTMLPreElement>(null)
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer) }, [])
  useEffect(() => { const el = codeRef.current; if (el) el.scrollTop = el.scrollHeight }, [live.code])
  const seconds = Math.max(0, Math.floor((now - live.started) / 1000))
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  const lines = live.code.trim() ? live.code.trimEnd().split('\n').length : 0
  const phase = live.code ? 2 : live.thinking || live.connected ? 1 : 0
  const steps = ['Reading the approved plan', 'Planning the scenes', lines ? `Writing the animation · ${lines} lines` : 'Writing the animation']
  const plan = live.thinking.trim().split('\n').filter(Boolean).slice(-4).join('\n')
  const tail = live.code.split('\n').slice(-22).join('\n')
  return (
    <div className="mt-4 overflow-hidden rounded-2xl border border-primary/20 bg-black/40" role="status" aria-live="polite" aria-label="Claude is building the animation">
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-2.5">
        <span className="flex items-center gap-2 text-[12.5px] font-semibold"><span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary/60" /><span className="relative inline-flex h-2 w-2 rounded-full bg-primary" /></span>Claude Opus 5.5 is building your animation</span>
        <span className="font-mono text-[12px] tabular-nums text-muted-foreground">{clock}</span>
      </div>
      <ol className="space-y-1.5 px-4 py-3">
        {steps.map((label, index) => (
          <li key={label} className={`flex items-center gap-2 text-[12.5px] ${index < phase ? 'text-muted-foreground' : index === phase ? 'text-foreground' : 'text-muted-foreground/50'}`}>
            {index < phase ? <Check className="h-3.5 w-3.5 text-primary" /> : index === phase ? <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" /> : <span className="h-3.5 w-3.5 rounded-full border border-white/15" />}
            {label}
          </li>
        ))}
      </ol>
      {live.note ? <p className="px-4 pb-2 text-[12px] text-amber-100/80">{live.note}</p> : null}
      {plan && !live.code ? <p className="whitespace-pre-line border-t border-white/[0.06] px-4 py-3 text-[12.5px] italic leading-relaxed text-muted-foreground">{plan.slice(-600)}</p> : null}
      {live.code ? (
        <pre ref={codeRef} className="max-h-[300px] overflow-hidden border-t border-white/[0.06] px-4 py-3 font-mono text-[11px] leading-[1.55] text-primary/80 [mask-image:linear-gradient(to_bottom,transparent,black_28%)]">{tail}</pre>
      ) : null}
      {phase === 1 && !plan && seconds > 40 ? <p className="border-t border-white/[0.06] px-4 py-2 text-[11.5px] text-muted-foreground">Claude is still planning the scenes. Longer storyboards take a little while before the first line appears.</p> : null}
      {phase === 0 && seconds > 30 ? <p className="border-t border-white/[0.06] px-4 py-2 text-[11.5px] text-amber-100/80">Still waiting for the server to answer. Your connection may be slow; it keeps trying until Spyda&apos;s time limit.</p> : null}
      {seconds > 200 ? <p className="border-t border-white/[0.06] px-4 py-2 text-[11.5px] text-muted-foreground">Nearly there. If Claude runs past Spyda&apos;s time limit it stops and your credits are refunded.</p> : null}
    </div>
  )
}


function ProductionStage({ p, update, run, busy, onGo }: StageProps & { onGo: (stage: StageId) => void }) {
  const gate = approvals(p)
  const assets = usePlayerAssets(p)
  const config = useMemo(() => (assets && p.production.code ? playerFor(p, assets) : null), [assets, p])
  const [live, setLive] = useState<LiveBuild | null>(null)
  const build = () => run('production', async () => {
    setLive({ started: Date.now(), thinking: '', code: '' })
    try {
      const result = await produceVersion(p, undefined, event => setLive(current => {
        if (!current) return current
        if (event.type === 'retry') return { ...current, note: event.reason }
        if (event.type === 'status') return { ...current, connected: true }
        return { ...current, [event.type]: (current[event.type] + event.text).slice(-60_000) }
      }))
      update(current => ({ ...current, production: { ...current.production, title: result.title, code: result.code, version: current.production.version + 1, error: undefined }, qc: {} }))
    } finally {
      setLive(null)
    }
  })
  const gates: Array<{ ok: boolean; label: string; stage: StageId }> = [
    { ok: gate.concept, label: 'Concept approved', stage: 'direction' },
    { ok: gate.storyboard, label: 'Storyboard approved', stage: 'storyboard' },
    { ok: gate.spec, label: 'Motion specification approved', stage: 'spec' },
  ]
  return (
    <>
      <Panel>
        <h2 className="flex items-center gap-2 font-heading text-[16px] font-semibold"><ShieldCheck className="h-4 w-4 text-primary" /> Review gate</h2>
        <ul className="mt-3 space-y-2">
          {gates.map(item => (
            <li key={item.label} className="flex items-center justify-between gap-3 rounded-2xl bg-white/[0.03] px-3.5 py-2.5">
              <span className={`flex items-center gap-2 text-[13px] ${item.ok ? 'text-foreground' : 'text-muted-foreground'}`}>{item.ok ? <Check className="h-4 w-4 text-primary" /> : <Lock className="h-4 w-4" />} {item.label}</span>
              {!item.ok ? <button type="button" onClick={() => onGo(item.stage)} className="text-[12px] font-semibold text-primary hover:underline">Review</button> : null}
            </li>
          ))}
        </ul>
        {!productionUnlocked(p) ? <p className="mt-3 text-[12.5px] text-amber-100/80">Full animation production starts only after all three are approved.</p> : null}
      </Panel>
      {productionUnlocked(p) ? (
        <Panel>
          <Area label="Production notes (optional)" value={p.production.notes} onChange={notes => update(current => ({ ...current, production: { ...current.production, notes } }))} placeholder="Anything for the animator: e.g. keep the logo on screen for the last 2 seconds." />
          <p className="mt-3 text-[12px] text-muted-foreground">Claude Opus 5.5 builds every scene from the approved plan with your {productionImages(p).length} images{p.assets.some(asset => asset.kind === 'font') ? ' and fonts' : ''}, and lines up the sound cues. You can watch it work below; it usually takes one to four minutes.</p>
          <div className="mt-4"><RunButton onClick={build} busy={busy === 'production'} cost={stageCost(p, 'production')} model="Claude Opus 5.5">{p.production.code ? 'Rebuild from the plan' : 'Produce the animation'}</RunButton></div>
          {busy === 'production' && live ? <LiveBuildView live={live} /> : null}
        </Panel>
      ) : null}
      {config ? (
        <Panel>
          <div className="mb-3 flex items-center justify-between gap-3"><h2 className="font-heading text-[16px] font-semibold">{p.production.title} <span className="text-[12px] font-normal text-muted-foreground">· version {p.production.version}</span></h2>
            <button type="button" onClick={() => onGo('qc')} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-primary">Inspect <ChevronRight className="h-3.5 w-3.5" /></button></div>
          <PipelinePlayer config={config} markKey={p.production.code ? motionMarkKey(p.production.code) : undefined} scenes={specScenes(p)} onError={message => update(current => ({ ...current, production: { ...current.production, error: message } }))} />
        </Panel>
      ) : p.production.code ? <Panel><Loader2 className="h-5 w-5 animate-spin text-primary" /></Panel> : null}
    </>
  )
}

/* ── 9 preview and quality control ───────────────────────────────── */

function QcStage({ p, update, run, busy }: StageProps) {
  const assets = usePlayerAssets(p)
  const config = useMemo(() => (assets && p.production.code ? playerFor(p, assets) : null), [assets, p])
  const [shots, setShots] = useState<Array<{ t: number; scene: string; image: string }>>([])
  const [skip, setSkip] = useState<Set<number>>(new Set())
  const qc: Qc | undefined = p.qc.checkedVersion === p.production.version ? p.qc.qc : undefined
  if (!p.production.code || !config) return <Panel><p className="text-[13.5px] text-muted-foreground">{p.production.code ? 'Loading the preview…' : 'Produce the animation first, then inspect it here.'}</p></Panel>

  const inspect = () => run('qc', async () => {
    const frames = new MotionFrames(config)
    let rendered: Array<{ t: number; scene: string; image: string }> = []
    let playerError = p.production.error ?? ''
    try {
      await frames.whenReady()
      for (const point of qcTimes(p.spec.spec, p.duration)) rendered.push({ ...point, image: await frames.snapshot(point.t, 640) })
    } catch (caught) {
      playerError = errorText(caught)
    } finally {
      frames.dispose()
    }
    rendered = rendered.filter(shot => shot.image)
    setShots(rendered)
    if (!rendered.length) throw new Error(`The animation could not be rendered: ${playerError || 'no frames came back.'} Refine it below or rebuild in Animation production.`)
    const { result } = await runStage<Qc>({ pipelineId: p.id,
      stage: 'qc', duration: p.duration, format: p.format,
      images: rendered.map(shot => ({ label: `Scene "${shot.scene}" at ${shot.t.toFixed(1)}s`, image: shot.image })),
      context: { storyboard: p.storyboard.scenes, spec: p.spec.spec, concept: chosenConcept(p), ...(playerError ? { errors: playerError } : {}) },
    })
    setSkip(new Set())
    update(current => ({ ...current, qc: { qc: result, checkedVersion: current.production.version } }))
  })

  const fixes = [
    ...(qc?.issues ?? []).filter((_, index) => !skip.has(index)).map(issue => `- [${issue.severity}] ${issue.scene} at ${issue.time.toFixed(1)}s: ${issue.problem} Fix: ${issue.fix}`),
    ...(p.production.error ? [`- The player reported this error: ${p.production.error}`] : []),
  ].join('\n')
  const refine = () => run('refine', async () => {
    const result = await produceVersion(p, fixes)
    update(current => ({ ...current, production: { ...current.production, title: result.title, code: result.code, version: current.production.version + 1, error: undefined }, qc: {} }))
    setShots([])
  })

  return (
    <>
      <Panel>
        <PipelinePlayer config={config} markKey={p.production.code ? motionMarkKey(p.production.code) : undefined} scenes={specScenes(p)} onError={message => update(current => ({ ...current, production: { ...current.production, error: message } }))} />
        <p className="mt-3 text-[12px] text-muted-foreground">Pick a scene to loop it on its own. Inspection renders frames from every scene and Claude Opus 5.5 reviews them.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <RunButton onClick={inspect} busy={busy === 'qc'} cost={stageCost(p, 'qc')} model="Claude Opus 5.5">{qc ? 'Inspect again' : 'Render previews and inspect'}</RunButton>
        </div>
      </Panel>
      {shots.length ? (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          {shots.map((shot, index) => (
            <figure key={index} className="overflow-hidden rounded-xl border border-white/[0.08] bg-black/40">
              <SecureImage src={shot.image} alt={`${shot.scene} at ${shot.t.toFixed(1)} seconds`} className="w-full" />
              <figcaption className="truncate px-2 py-1 text-[10.5px] text-muted-foreground">{shot.t.toFixed(1)}s · {shot.scene}</figcaption>
            </figure>
          ))}
        </div>
      ) : null}
      {qc ? (
        <Panel>
          <div className="flex items-center gap-4">
            <div className={`grid h-16 w-16 shrink-0 place-items-center rounded-full font-heading text-[22px] font-semibold ring-2 ${qc.score >= 85 ? 'text-primary ring-primary/50' : qc.score >= 65 ? 'text-amber-200 ring-amber-200/40' : 'text-red-300 ring-red-300/40'}`}>{qc.score}</div>
            <p className="text-[13.5px] leading-relaxed">{qc.summary}</p>
          </div>
          {qc.issues.length ? (
            <ul className="mt-4 space-y-2">
              {qc.issues.map((issue, index) => (
                <li key={index}>
                  <label className="flex cursor-pointer gap-3 rounded-2xl bg-white/[0.03] p-3.5">
                    <input type="checkbox" checked={!skip.has(index)} onChange={() => setSkip(current => { const next = new Set(current); if (next.has(index)) next.delete(index); else next.add(index); return next })} className="mt-1 h-4 w-4 shrink-0 accent-[#9dfab0]" />
                    <span className="min-w-0 text-[12.5px] leading-relaxed">
                      <span className={`mr-2 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${issue.severity === 'high' ? 'bg-red-400/15 text-red-300' : issue.severity === 'medium' ? 'bg-amber-300/15 text-amber-200' : 'bg-white/10 text-muted-foreground'}`}>{issue.severity}</span>
                      <span className="font-semibold">{issue.scene} · {issue.time.toFixed(1)}s</span>
                      <span className="block">{issue.problem}</span>
                      <span className="block text-muted-foreground">Fix: {issue.fix}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          ) : <p className="mt-4 flex items-center gap-2 text-[13px] text-primary"><Check className="h-4 w-4" /> No problems found: ready for delivery.</p>}
        </Panel>
      ) : null}
      {fixes ? (
        <Panel>
          <p className="text-[13px] text-muted-foreground">Claude rebuilds the animation with the checked fixes and keeps everything else.</p>
          <div className="mt-3"><RunButton onClick={refine} busy={busy === 'refine'} cost={stageCost(p, 'production')} model="Claude Opus 5.5"><Wrench className="h-4 w-4" /> Refine with these fixes</RunButton></div>
        </Panel>
      ) : null}
    </>
  )
}

/* ── 10 final rendering and delivery ─────────────────────────────── */

function DeliveryStage({ p, update }: StageProps) {
  const saveFileAs = useDownload()
  const assets = usePlayerAssets(p)
  const music = p.assets.find(asset => asset.kind === 'audio')
  const [progress, setProgress] = useState<{ format: PipelineFormat; share: number; label: string } | null>(null)
  const [files, setFiles] = useState<Partial<Record<PipelineFormat, Blob>>>({})
  const [failed, setFailed] = useState('')
  const stop = useRef<AbortController | null>(null)
  if (!p.production.code) return <Panel><p className="text-[13.5px] text-muted-foreground">Produce and inspect the animation first.</p></Panel>

  const cues = (p.spec.spec?.scenes ?? []).flatMap(scene => scene.soundCues)
  const name = (p.production.title || p.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'spyda-motion'
  const toggle = (format: PipelineFormat) => update(current => ({ ...current, delivery: { ...current.delivery, formats: current.delivery.formats.includes(format) ? current.delivery.formats.filter(item => item !== format) : [...current.delivery.formats, format] } }))

  const exportAll = async () => {
    if (!assets) return
    setFailed('')
    stop.current = new AbortController()
    const musicBlob = music && p.delivery.music ? (await loadFile(music.id)) ?? null : null
    for (const format of p.delivery.formats) {
      try {
        setProgress({ format, share: 0, label: 'Starting…' })
        const result = await renderMotionVideo({
          config: playerFor(p, assets, format), cues, music: musicBlob, signal: stop.current.signal,
          onProgress: (share, label) => setProgress({ format, share, label }),
        })
        setFiles(current => ({ ...current, [format]: result.blob }))
        const record: Delivery = { format, ok: result.ok, checks: result.checks, size: result.blob.size, extension: result.extension, at: Date.now() }
        update(current => ({ ...current, delivery: { ...current.delivery, results: [...current.delivery.results.filter(item => item.format !== format), record] } }))
      } catch (caught) {
        setFailed(`${PIPELINE_FORMATS[format].label}: ${errorText(caught)}`)
        if (stop.current.signal.aborted) break
      }
    }
    setProgress(null)
  }

  return (
    <>
      <Panel>
        <Label>Platform versions</Label>
        <div className="grid gap-2 sm:grid-cols-2">
          {(Object.keys(PIPELINE_FORMATS) as PipelineFormat[]).map(format => {
            const on = p.delivery.formats.includes(format)
            const info = PIPELINE_FORMATS[format]
            return (
              <button key={format} type="button" onClick={() => toggle(format)} aria-pressed={on} disabled={Boolean(progress)}
                className={`spyda-glass flex items-center gap-3 rounded-2xl p-3.5 text-left transition-colors ${on ?'bg-primary/[0.07]':''}`}>
                <span className="grid h-10 w-10 shrink-0 place-items-center"><span className="block rounded-[4px] border-2 border-current text-primary" style={{ width: info.width > info.height ? 30 : (30 * info.width) / info.height, height: info.height > info.width ? 30 : (30 * info.height) / info.width }} /></span>
                <span className="min-w-0 flex-1"><span className="block text-[13px] font-semibold">{info.label} · {info.width}×{info.height}</span><span className="block truncate text-[11.5px] text-muted-foreground">{info.platforms}</span></span>
                <span className={`grid h-5 w-5 place-items-center rounded-full border ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-white/20'}`}>{on ? <Check className="h-3 w-3" /> : null}</span>
              </button>
            )
          })}
        </div>
        <label className={`mt-4 flex items-center gap-3 rounded-2xl bg-white/[0.03] p-3.5 text-[13px] ${music ? 'cursor-pointer' : 'opacity-60'}`}>
          <input type="checkbox" disabled={!music} checked={Boolean(music) && p.delivery.music} onChange={event => update(current => ({ ...current, delivery: { ...current.delivery, music: event.target.checked } }))} className="h-4 w-4 accent-[#9dfab0]" />
          <span>{music ? <>Lay <span className="font-semibold">{music.name}</span> under the video</> : 'No music uploaded (Asset preparation)'}{cues.length ? ` · ${cues.length} sound cues from the spec` : ''}</span>
        </label>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void exportAll()} disabled={Boolean(progress) || !assets || !p.delivery.formats.length}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-primary px-5 font-heading text-[13px] font-semibold text-primary-foreground shadow-[0_12px_34px_rgba(157,250,176,0.2)] transition-transform active:scale-[0.98] disabled:opacity-40">
            {progress ? <Loader2 className="h-4 w-4 animate-spin" /> : <Clapperboard className="h-4 w-4" />} Export {p.delivery.formats.length} version{p.delivery.formats.length === 1 ? '' : 's'}
          </button>
          {progress ? <button type="button" onClick={() => stop.current?.abort()} className="h-11 rounded-full px-4 text-[13px] font-semibold text-muted-foreground hover:text-foreground">Stop</button> : null}
          <button type="button" onClick={() => { if (assets) void saveFileAs({ name: `${name}.html`, kind: 'file', project: `motion:${p.id}`, title: 'Download the motion file', unlocks: [p.production.code ? motionMarkKey(p.production.code) : null], produce: async () => new Blob([motionDocument(playerFor(p, assets), { standalone: true })], { type: 'text/html' }) }) }}
            className="spyda-glass inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold"><FileCode2 className="h-4 w-4" /> HTML</button>
        </div>
        {progress ? (
          <div className="mt-4">
            <div className="flex justify-between text-[12px] text-muted-foreground"><span>{PIPELINE_FORMATS[progress.format].label} · {progress.label}</span><span className="tabular-nums">{Math.round(progress.share * 100)}%</span></div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.07]"><div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${progress.share * 100}%` }} /></div>
          </div>
        ) : null}
        {failed ? <p role="alert" className="mt-3 text-[12.5px] text-amber-200">{failed}</p> : null}
      </Panel>
      {p.delivery.results.length ? (
        <Panel>
          <h2 className="font-heading text-[16px] font-semibold">Quality check</h2>
          <ul className="mt-3 space-y-2.5">
            {p.delivery.results.map(result => (
              <li key={result.format} className="flex flex-wrap items-center gap-3 rounded-2xl bg-white/[0.03] p-3.5">
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${result.ok ? 'bg-primary/15 text-primary' : 'bg-amber-300/15 text-amber-200'}`}>{result.ok ? <Check className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold">{PIPELINE_FORMATS[result.format].label} · {PIPELINE_FORMATS[result.format].platforms}</p>
                  <p className="text-[11.5px] text-muted-foreground">{result.checks.join('  ')}</p>
                </div>
                {files[result.format] ? (
                  <button type="button" onClick={() => void saveFileAs({ name: `${name}-${PIPELINE_FORMATS[result.format].label.replace(':', 'x')}.${result.extension}`, kind: 'video', project: `motion:${p.id}`, title: 'Download your motion video', unlocks: [p.production.code ? motionMarkKey(p.production.code) : null], produce: async () => files[result.format]! })}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 text-[12px] font-semibold text-primary-foreground"><Download className="h-3.5 w-3.5" /> Download</button>
                ) : <span className="text-[11px] text-muted-foreground">Export again to download</span>}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </>
  )
}
