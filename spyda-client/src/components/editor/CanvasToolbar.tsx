import { Image as ImageIcon, MousePointerClick, Shapes, Sparkles, Square, Type, type LucideIcon } from '../ui/icons'
import type { NewLayerKind } from '../../lib/editor-objects'
import { RAIL_FILLED_ICONS } from './rail-icons.generated'

/**
 * The canvas tools: select, the things you can draw, then Spyda AI. A tool
 * column down the left edge on desktop, a floating pill on phones. Each tool
 * names its shortcut.
 */

function CircleGlyph({ className = '' }: { className?: string }) {
  return <span aria-hidden="true" className={`inline-block rounded-full border-[1.6px] border-current ${className}`} />
}

function LineGlyph({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path d="M5 19 19 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

function PenGlyph({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path d="M12 3 18 13l-3 7H9l-3-7 6-10Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M12 3v8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="12" cy="12.5" r="1.4" fill="currentColor" />
    </svg>
  )
}

type Tool = { id: 'select' | 'pen' | Exclude<NewLayerKind, 'path'>; label: string; key: string; icon: LucideIcon | typeof CircleGlyph }

const TOOLS: Tool[] = [
  { id: 'select', label: 'Select', key: 'V', icon: MousePointerClick },
  { id: 'text', label: 'Text', key: 'T', icon: Type },
  { id: 'rect', label: 'Rectangle', key: 'R', icon: Square },
  { id: 'circle', label: 'Ellipse', key: 'O', icon: CircleGlyph },
  { id: 'line', label: 'Line', key: 'L', icon: LineGlyph },
  { id: 'pen', label: 'Pen', key: 'P', icon: PenGlyph },
  { id: 'image', label: 'Image', key: 'I', icon: ImageIcon },
]

type CanvasToolbarProps = {
  onSelectTool: () => void
  onAdd: (kind: NewLayerKind) => void
  onPen: () => void
  penActive: boolean
  onAssist: () => void
  assistActive: boolean
  /** A floating pill (phones), or the tool column down the left edge (desktop). */
  orientation?: 'horizontal' | 'vertical'
  /** Opens the shape library. */
  onShapes?: () => void
  shapesActive?: boolean
  /** The rail (desktop): shown with labels, and the Canvas mode home button. */
  expanded?: boolean
  onToggleExpanded?: () => void
  onHome?: () => void
}

export default function CanvasToolbar(props: CanvasToolbarProps) {
  const { onSelectTool, onAdd, onPen, penActive, onAssist, assistActive, orientation = 'horizontal', onShapes, shapesActive = false } = props
  const vertical = orientation === 'vertical'
  if (vertical) return <ToolRail {...props} />
  const isActive = (id: Tool['id']) => (id === 'pen' ? penActive : id === 'select' ? !penActive : false)
  return (
    <div
      role="toolbar"
      aria-label="Canvas tools"
      aria-orientation={orientation}
      className={vertical
        ? 'flex flex-col items-center gap-1'
        : 'flex items-center gap-0.5 rounded-full border border-white/[0.1] bg-[#121316]/95 p-0.5 shadow-[0_10px_30px_rgba(0,0,0,0.5)] backdrop-blur'}
    >
      {TOOLS.map((tool, index) => (
        <span key={tool.id} className="contents">
          {vertical && (index === 1 || index === 6) ? <span aria-hidden="true" className="my-0.5 h-px w-6 bg-white/10" /> : null}
          <button
            type="button"
            onClick={() => (tool.id === 'select' ? onSelectTool() : tool.id === 'pen' ? onPen() : onAdd(tool.id))}
            aria-pressed={tool.id === 'pen' || tool.id === 'select' ? isActive(tool.id) : undefined}
            title={`${tool.label} (${tool.key})`}
            aria-label={`${tool.label}, shortcut ${tool.key}`}
            className={`group relative flex items-center justify-center transition-colors hover:bg-white/[0.08] hover:text-foreground ${
              vertical ? 'h-8 w-8 rounded-md' : 'h-8 w-8 rounded-full'
            } ${isActive(tool.id)
              ? tool.id === 'pen'
                ? 'bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground'
                : vertical ? 'bg-white/[0.1] text-foreground ring-1 ring-white/15' : 'text-foreground'
              : 'text-muted-foreground'}`}
          >
            <tool.icon className="h-3.5 w-3.5" />
            {vertical ? (
              <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 hidden -translate-y-1/2 whitespace-nowrap rounded-md border border-white/10 bg-[#1b1c1f] px-2 py-1 text-[11px] text-foreground shadow-lg group-hover:block">
                {tool.label} <span className="ml-1 font-mono text-[10px] text-muted-foreground">{tool.key}</span>
              </span>
            ) : null}
          </button>
        </span>
      ))}
      {onShapes ? (
        <button
          type="button"
          data-shapes-toggle
          onClick={onShapes}
          aria-pressed={shapesActive}
          title="Shapes library (S)"
          aria-label="Shapes library, shortcut S"
          className={`group relative flex h-8 w-8 items-center justify-center transition-colors ${vertical ? 'rounded-md' : 'rounded-full'} ${shapesActive ? 'bg-primary/20 text-primary' : 'text-muted-foreground hover:bg-white/[0.08] hover:text-foreground'}`}
        >
          <Shapes className="h-3.5 w-3.5" />
          {vertical ? (
            <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 hidden -translate-y-1/2 whitespace-nowrap rounded-md border border-white/10 bg-[#1b1c1f] px-2 py-1 text-[11px] text-foreground shadow-lg group-hover:block">
              Shapes library <span className="ml-1 font-mono text-[10px] text-muted-foreground">S</span>
            </span>
          ) : null}
        </button>
      ) : null}
      <span className={vertical ? 'my-0.5 h-px w-6 bg-white/10' : 'mx-0.5 h-4 w-px bg-white/10'} />
      <button
        type="button"
        onClick={onAssist}
        aria-pressed={assistActive}
        title="Spyda AI"
        aria-label="Spyda AI"
        className={vertical
          ? `flex h-8 w-8 items-center justify-center rounded-md transition-colors ${assistActive ? 'bg-primary text-primary-foreground' : 'text-primary hover:bg-primary/10'}`
          : `inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[11px] font-semibold transition-colors ${assistActive ? 'bg-primary text-primary-foreground' : 'text-primary hover:bg-primary/10'}`}
      >
        <Sparkles className="h-3.5 w-3.5" />
        {vertical ? null : <span><span className="hidden min-[420px]:inline">Spyda </span>AI</span>}
      </button>
    </div>
  )
}

function ChevronGlyph({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path d="m14.5 6-6 6 6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/**
 * The desktop tool rail: a green glass pill of round tool buttons. The arrow
 * opens it into labelled pills; the tool in use is a white circle (or a white
 * tab that runs into the canvas when the rail is open).
 */
function ToolRail({ onSelectTool, onAdd, onPen, penActive, onAssist, assistActive, onShapes, shapesActive = false, expanded = false, onToggleExpanded, onHome }: CanvasToolbarProps) {
  type Item = { id: string; label: string; key?: string; icon: LucideIcon | typeof CircleGlyph; active: boolean; run: () => void; accent?: boolean }
  const items: (Item | 'gap')[] = [
    ...TOOLS.map((tool, index): Item | 'gap' | (Item | 'gap')[] => {
      const item: Item = {
        id: tool.id,
        label: tool.label,
        key: tool.key,
        icon: tool.icon,
        active: tool.id === 'pen' ? penActive : tool.id === 'select' ? !penActive && !shapesActive && !assistActive : false,
        run: () => (tool.id === 'select' ? onSelectTool() : tool.id === 'pen' ? onPen() : onAdd(tool.id)),
      }
      return index === 1 || index === 6 ? ['gap', item] : item
    }).flat(),
    ...(onShapes ? [{ id: 'shapes', label: 'Elements', key: 'S', icon: Shapes, active: shapesActive, run: onShapes } as Item] : []),
    'gap',
    { id: 'ai', label: 'Spyda AI', icon: Sparkles, active: assistActive, run: onAssist, accent: true },
  ]
  return (
    <div
      role="toolbar"
      aria-label="Canvas tools"
      aria-orientation="vertical"
      className="tool-rail relative flex h-full w-full flex-col overflow-hidden rounded-[22px] border border-transparent bg-[linear-gradient(180deg,#0f7a59_0%,#0b5a42_32%,#08291f_70%,#050c0a_100%)] py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_18px_40px_rgba(0,0,0,0.45)]"
    >
      {/* Soft stars in the glass, as in the reference. */}
      {/* The rim fades out toward the foot, so the bottom has no bright edge the top does not. */}
      <span aria-hidden="true" className="pointer-events-none absolute -inset-px rounded-[22px] border border-white/[0.12] [mask-image:linear-gradient(180deg,#000_0%,#000_45%,transparent_92%)]" />
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-60 [background-image:radial-gradient(1px_1px_at_20%_12%,rgba(255,255,255,0.7),transparent),radial-gradient(1px_1px_at_70%_30%,rgba(255,255,255,0.5),transparent),radial-gradient(1px_1px_at_40%_55%,rgba(255,255,255,0.35),transparent)]" />
      <div className={`relative mb-3 flex items-center ${expanded ? 'justify-between pl-3 pr-2' : 'justify-center'}`}>
        <button type="button" onClick={onHome} title="Canvas mode home" aria-label="Canvas mode home" className="grid h-8 w-8 shrink-0 place-items-center transition-opacity hover:opacity-80">
          <img src="/assets/spyda-logo.png" alt="" className="h-6 w-6 object-contain" />
        </button>
        {onToggleExpanded && expanded ? (
          <button type="button" onClick={onToggleExpanded} aria-label="Collapse the tool rail" title="Collapse" className="grid h-6 w-6 place-items-center text-white/70 transition-colors hover:text-white">
            <ChevronGlyph className="h-4 w-4" />
          </button>
        ) : null}
      </div>
      <div className={`relative flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overflow-x-hidden [scrollbar-width:none] ${expanded ? 'px-2' : 'items-center px-1'}`}>
        {items.map((item, index) => item === 'gap'
          ? <span key={`gap-${index}`} aria-hidden="true" className={`my-1 h-px shrink-0 bg-white/10 ${expanded ? 'mx-1' : 'w-6'}`} />
          : (
            <button
              key={item.id}
              type="button"
              onClick={item.run}
              aria-pressed={item.active}
              title={item.key ? `${item.label} (${item.key})` : item.label}
              aria-label={item.key ? `${item.label}, shortcut ${item.key}` : item.label}
              data-shapes-toggle={item.id === 'shapes' ? '' : undefined}
              className={`group relative flex shrink-0 items-center transition-colors ${expanded ? 'h-9 gap-2.5 rounded-lg px-2' : 'h-9 w-9 justify-center'} ${item.active
                ? item.accent ? 'text-primary' : 'text-white'
                : `${item.accent ? 'text-primary/80' : 'text-white/60'} hover:text-white`} ${expanded && item.active ? 'bg-white/[0.08]' : ''}`}
            >
              <span
                key={item.active ? 'on' : 'off'}
                className={`rail-tool grid place-items-center transition-transform duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] group-active:scale-[0.82] group-active:duration-100 ${RAIL_HOVER[item.id] ?? 'group-hover:scale-110'} ${item.active ? 'rail-tool--pop' : ''}`}
              >
                <RailIcon item={item} />
              </span>
              {expanded ? (
                <>
                  <span className={`truncate text-[12px] ${item.active ? 'font-semibold' : 'font-medium'}`}>{item.label}</span>
                </>
              ) : (
                <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 whitespace-nowrap rounded-md border border-white/10 bg-[#1b1c1f] px-2 py-1 text-[11px] text-foreground shadow-lg group-hover:block">
                  {item.label}
                </span>
              )}
            </button>
          ))}
      </div>
      {onToggleExpanded && !expanded ? (
        <button type="button" onClick={onToggleExpanded} aria-label="Expand the tool rail" title="Show tool names" className="relative mx-auto mt-2 grid h-7 w-7 shrink-0 place-items-center text-white/60 transition-colors hover:text-white">
          <ChevronGlyph className="h-4 w-4 rotate-180" />
        </button>
      ) : null}
    </div>
  )
}

/**
 * How each tool moves when the pointer is over it: a small gesture that says
 * what it does (the cursor points, the pen tilts to write, shapes turn).
 */
const RAIL_HOVER: Record<string, string> = {
  select: 'group-hover:-translate-y-0.5 group-hover:-translate-x-0.5 group-hover:scale-110',
  text: 'group-hover:scale-y-110 group-hover:scale-x-95 group-hover:-translate-y-0.5',
  rect: 'group-hover:rotate-[14deg] group-hover:scale-110',
  circle: 'group-hover:scale-[1.18]',
  line: 'group-hover:-rotate-[22deg] group-hover:scale-110',
  pen: 'group-hover:-rotate-[18deg] group-hover:-translate-y-0.5',
  image: 'group-hover:-rotate-6 group-hover:scale-110',
  shapes: 'group-hover:rotate-45 group-hover:scale-105',
  ai: 'group-hover:rotate-[20deg] group-hover:scale-[1.18]',
}

/** A rail icon: drawn in outline, and filled while its tool is in use. */
function RailIcon({ item }: { item: { id: string; icon: LucideIcon | typeof CircleGlyph; active: boolean } }) {
  const size = 'h-[19px] w-[19px] shrink-0'
  if (!item.active) return <item.icon className={size} />
  const filled = RAIL_FILLED_ICONS[item.id]
  if (filled) return <svg viewBox="0 0 24 24" aria-hidden="true" className={size} dangerouslySetInnerHTML={{ __html: filled }} />
  if (item.id === 'circle') return <span aria-hidden="true" className="grid h-[19px] w-[19px] shrink-0 place-items-center"><span className="h-[15px] w-[15px] rounded-full bg-current" /></span>
  if (item.id === 'line') {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={size}>
        <path d="M5 19 19 5" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
      </svg>
    )
  }
  if (item.id === 'pen') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true" className={size}>
        <path fill="currentColor" fillRule="evenodd" d="M12 2.6 18.6 13l-3.1 7.4H8.5L5.4 13 12 2.6Zm-.75 8.2V3.9h1.5v6.9a1.9 1.9 0 1 1-1.5 0Z" />
      </svg>
    )
  }
  return <item.icon className={size} />
}
