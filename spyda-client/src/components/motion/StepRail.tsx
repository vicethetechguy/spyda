import { isFreePeriod } from '../../lib/free-period'
import {
  Check, ChevronRight, Clapperboard, Coins, Lock, LogOut, Palette, Pen, Plus, Rocket, ScanSearch, Shapes, ShieldCheck,
  SlidersHorizontal, Checklist, LayoutTemplate, VideoLibrary, type LucideIcon,
} from '../ui/icons'
import SpydaSelect from '../ui/SpydaSelect'
import {
  MOTION_TOTAL_CREDITS, STAGES, STAGE_PRICES, stageCost, stageStatus,
  type ChargedStage, type Pipeline, type StageId, type StageStatus,
} from '../../lib/motion-pipeline'

/** One icon per stage of the pipeline. */
export const STAGE_ICONS: Record<StageId, LucideIcon> = {
  discovery: ScanSearch,
  direction: Palette,
  research: VideoLibrary,
  script: Pen,
  storyboard: LayoutTemplate,
  spec: SlidersHorizontal,
  assets: Shapes,
  production: Clapperboard,
  qc: Checklist,
  delivery: Rocket,
}

const tools = [
  ['Flyers', LayoutTemplate, 'Artwork and projects'],
  ['Stage', Clapperboard, 'Presentation and camera'],
  ['Layers', Shapes, 'Timing and keyframes'],
  ['Looks', Palette, 'Colours and effects'],
  ['Brand', ShieldCheck, 'Logo and social details'],
  ['Audio', SlidersHorizontal, 'Soundtrack and cues'],
  ['AI', Pen, 'Motion brief'],
  ['Export', Rocket, 'Video, GIF and stills'],
] as const
export type AnimatorTab = typeof tools[number][0]

function StatusDot({ status }: { status: StageStatus }) {
  if (status === 'approved') return <span className="absolute -bottom-0.5 -right-0.5 grid h-4 w-4 place-items-center rounded-full bg-primary text-primary-foreground ring-2 ring-[#0a4a37]"><ShieldCheck className="h-2.5 w-2.5" /></span>
  if (status === 'done') return <span className="absolute -bottom-0.5 -right-0.5 grid h-4 w-4 place-items-center rounded-full bg-[#9dfab0] text-[#0b3d2e] ring-2 ring-[#0a4a37]"><Check className="h-2.5 w-2.5" strokeWidth={3} /></span>
  if (status === 'locked') return <span className="absolute -bottom-0.5 -right-0.5 grid h-4 w-4 place-items-center rounded-full bg-[#1b2622] text-white/70 ring-2 ring-[#0a4a37]"><Lock className="h-2.5 w-2.5" /></span>
  return null
}

/**
 * Motion studio's sidebar: the ten stages in the workspace's green pill rail,
 * each with its icon and its state (done, approved, locked). Round icons when
 * narrow; names, models and prices beside them when open.
 */
export default function StepRail({ animator, p, stage, list, expanded, spent, onStage, onOpen, onToggle, actions }: {
  animator?: { tab: AnimatorTab, show: (tab: AnimatorTab) => void }
  p: Pipeline
  stage: StageId
  list: Pipeline[]
  expanded: boolean
  spent: number
  onStage: (id: StageId) => void
  onOpen: (pipeline: Pipeline) => void
  onToggle: () => void
  /** The phone drawer's way to start a project or leave; computers have these in the top bar. */
  actions?: { busy: boolean; onNew: () => void; onExit: () => void; onPipeline?: () => void }
}) {
  const used = Math.min(1, spent / MOTION_TOTAL_CREDITS)
  return (
    <nav
      aria-label="Stages"
      className="relative flex h-full w-full flex-col overflow-hidden rounded-[26px] border border-white/[0.12] bg-[linear-gradient(180deg,#0f7a59_0%,#0b5a42_32%,#08291f_70%,#050c0a_100%)] py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_18px_40px_rgba(0,0,0,0.45)]"
    >
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-60 [background-image:radial-gradient(1px_1px_at_20%_12%,rgba(255,255,255,0.7),transparent),radial-gradient(1px_1px_at_70%_30%,rgba(255,255,255,0.5),transparent),radial-gradient(1px_1px_at_40%_55%,rgba(255,255,255,0.35),transparent)]" />

      <div className={`relative mb-2 shrink-0 border-b border-white/10 pb-3 ${expanded ? 'mx-2 px-1' : 'mx-2'}`}>
        <div className={`flex items-center ${expanded ? 'gap-2.5' : 'justify-center'}`}>
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/[0.12] ring-1 ring-white/20">
            <img src="/assets/spyda-logo.png" alt="Spyda" className="h-6 w-6 object-contain" />
          </span>
          {expanded ? (
            <span className="pill-label min-w-0 whitespace-nowrap">
              <span className="block truncate text-[13px] font-semibold text-white">Motion studio</span>
              <span className="block text-[10px] text-white/60">{animator ? 'Flyer Animator' : '10 stages · one review gate'}</span>
            </span>
          ) : null}
        </div>
        {!animator && expanded && list.length > 1 ? (
          <SpydaSelect
            ariaLabel="Open a project"
            value={p.id}
            onChange={id => { const next = list.find(item => item.id === id); if (next) onOpen(next) }}
            options={list.map(item => ({ value: item.id, label: item.name || 'Untitled motion' }))}
            menuWidth={250}
            className="pill-label mt-3 h-9 w-full rounded-full border border-white/15 bg-black/20 px-3 text-[12px] font-medium text-white hover:bg-black/30"
          />
        ) : null}
      </div>

      <ol className={`relative flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overflow-x-hidden py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${expanded ? 'px-2' : 'items-center px-1'}`}>
        {(animator ? tools.map(([title, Icon, model], index) => ({
          id: title, n: index + 1, title, Icon, model
        })) : STAGES).map(item => {
          const tool = 'Icon' in item
          const id = item.id as StageId
          const status = tool ? 'ready' : stageStatus(p, id)
          const active = item.id === (animator?.tab ?? stage)
          const Icon = tool ? item.Icon : STAGE_ICONS[id]
          const price = !tool && id in STAGE_PRICES ? stageCost(p, item.id as ChargedStage) : null
          const dim = status === 'locked' || status === 'waiting'
          return (
            <li key={item.id} className={expanded ? '' : 'flex flex-col items-center'}>
              {item.id === 'production' ? (
                expanded
                  ? <span className="pill-label my-1.5 flex items-center gap-2 px-2 text-[9.5px] font-semibold uppercase tracking-[0.16em] text-amber-200/85"><span className="h-px flex-1 bg-amber-200/25" />Review gate<span className="h-px flex-1 bg-amber-200/25" /></span>
                  : <span aria-hidden="true" title="Review gate" className="my-1.5 block h-px w-6 bg-amber-200/40" />
              ) : null}
              <button
                type="button"
                onClick={() => tool ? animator?.show(item.title) : onStage(id)}
                aria-current={active ? 'step' : undefined}
                aria-label={`Stage ${item.n}: ${item.title}`}
                title={expanded ? undefined : `${item.n}. ${item.title}`}
                className={`group relative flex shrink-0 items-center transition-colors ${expanded ? 'h-12 w-full gap-3 rounded-full pl-1 pr-3' : 'h-10 w-10 justify-center rounded-full'} ${
                  active ? 'text-white' : dim ? 'text-white/45 hover:text-white/80' : 'text-white/75 hover:text-white'
                } ${expanded && active ? 'bg-white/[0.1]' : expanded ? 'hover:bg-white/[0.06]' : ''}`}
              >
                <span className={`relative grid h-10 w-10 shrink-0 place-items-center rounded-full transition-transform duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] group-hover:scale-110 group-active:scale-[0.88] ${
                  active ? 'bg-white text-[#0b3d2e] shadow-[0_4px_14px_rgba(0,0,0,0.35)]' : 'bg-white/[0.06] ring-1 ring-white/10'
                }`}>
                  <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
                  <StatusDot status={status} />
                </span>
                {expanded ? (
                  <span className="pill-label min-w-0 flex-1 text-left">
                    <span className={`block truncate text-[13px] ${active ? 'font-semibold' : 'font-medium'}`}><span className="mr-1 tabular-nums text-white/45">{item.n}</span>{item.title}</span>
                    <span className="block truncate text-[10.5px] text-white/55">
                      {item.model}{price == null ? '' : isFreePeriod() ? ' · free' : price ? ` · ${price.toLocaleString()} cr` : ' · free rework'}
                    </span>
                  </span>
                ) : null}
                {!expanded ? (
                  <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 whitespace-nowrap rounded-md border border-white/10 bg-[#1b1c1f] px-2 py-1 text-[11px] text-foreground shadow-lg group-hover:block">
                    {item.n}. {item.title}
                  </span>
                ) : null}
              </button>
            </li>
          )
        })}
      </ol>

      <div className={`relative mt-2 flex flex-col gap-2 border-t border-white/10 pt-2.5 ${expanded ? 'px-3' : 'items-center px-1'}`}>
        {animator ? null : expanded ? (
          <div className="pill-label rounded-2xl bg-black/25 p-3 ring-1 ring-white/10">
            <p className="flex items-center gap-1.5 text-[11.5px] font-semibold text-white"><Coins className="h-3.5 w-3.5 text-[#9dfab0]" /> {isFreePeriod() ? 'Free until January 1' : `${MOTION_TOTAL_CREDITS.toLocaleString()} credits a video`}</p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-[#9dfab0] transition-[width] duration-500" style={{ width: `${used * 100}%` }} />
            </div>
            <p className="mt-1.5 text-[10.5px] text-white/60">{isFreePeriod() ? 'No credits used' : `${spent.toLocaleString()} used · two free reworks per stage`}</p>
          </div>
        ) : (
          <span title={isFreePeriod() ? 'Free until January 1' : `${spent.toLocaleString()} of ${MOTION_TOTAL_CREDITS.toLocaleString()} credits used`} className="grid h-10 w-10 place-items-center rounded-full bg-black/25 text-[#9dfab0] ring-1 ring-white/10"><Coins className="h-4 w-4" /></span>
        )}
        {actions ? (
          <div className="pill-label grid grid-cols-2 gap-2 text-[12.5px] font-semibold">
            {actions.onPipeline ? <button type="button" onClick={actions.onPipeline} className="col-span-2 h-11 rounded-full text-white/75 ring-1 ring-white/15 transition-colors active:bg-white/[0.08]">Go to AI pipeline</button> : null}
            <button type="button" onClick={actions.onNew} disabled={actions.busy} className="flex h-11 items-center justify-center gap-1.5 rounded-full bg-[#9dfab0] text-[#0b3d2e] transition-transform active:scale-[0.97] disabled:opacity-40"><Plus className="h-4 w-4" /> New project</button>
            <button type="button" onClick={actions.onExit} className="flex h-11 items-center justify-center gap-1.5 rounded-full bg-white/[0.12] text-white ring-1 ring-white/20 transition-transform active:scale-[0.97]"><LogOut className="h-4 w-4" /> Exit</button>
          </div>
        ) : null}
        <button type="button" onClick={onToggle} aria-label={expanded ? 'Show icons only' : 'Show names'} title={expanded ? 'Show icons only' : 'Show names'}
          className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-white/60 transition-colors hover:bg-white/[0.08] hover:text-white ${expanded ? 'self-end' : ''}`}>
          <ChevronRight className={`h-4 w-4 transition-transform ${expanded ? 'rotate-180' : ''}`} strokeWidth={2} />
        </button>
      </div>
    </nav>
  )
}
