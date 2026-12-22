import React, { useState } from 'react';
import {
  Image,
  Clapperboard,
  Clock,
  FolderKanban,
  Blocks,
  Layers3,
  Palette,
  Wallet,
  Settings,
  LogOut,
  Hash,
  BookOpen,
  GraduationCap,
  Gift,
  ChevronDown,
  ChevronRight,
  HardDrive,
  PaintRoller,
  DesignTools,
  Sparkles,
} from './icons';
import InstallAppButton from '../InstallAppButton';
import BrandMark from '../brand/BrandMark';
import { SlidingPill } from './MotionKit';
import { preloadPage, type PageName } from '../../lib/route-preload';

/** Items that open another page: pointing at one starts its download. */
const PAGE_OF: Record<string, PageName> = { drive: 'drive', design: 'canvas', motion: 'motion', video: 'video', studio: 'studio' };
const warm = (id: string) => { if (PAGE_OF[id]) preloadPage(PAGE_OF[id]); };

/** Spyda AI is the product itself, so its nav item carries the live liquid-metal mark. */
// Takes the lucide icon props so it can sit in the same slot, and ignores them:
// the mark carries its own colour and size.
function SpydaAiIcon(_props: { className?: string; strokeWidth?: number }) {
  return <BrandMark size={18} animated />;
}

export type NavItemData = {
  id: string;
  title: string;
  icon: React.ElementType;
  badge?: number | string;
  shortcut?: string;
  children?: NavItemData[];
};

export type NavGroupData = {
  heading?: string;
  items: NavItemData[];
};

const spydaNavGroups: NavGroupData[] = [
  {
    items: [
      { id: 'canvas', title: 'Spyda AI', icon: SpydaAiIcon },
      { id: 'drive', title: 'Spyda Drive', icon: HardDrive },
      { id: 'brand-assets', title: 'Brand assets', icon: Palette },
      { id: 'design', title: 'Design workspace', icon: DesignTools },
      { id: 'nft-maker', title: 'NFT Maker', icon: Layers3 },
      { id: 'motion', title: 'Motion studio', icon: Sparkles },
      { id: 'video', title: 'Video editor', icon: Clapperboard },
      { id: 'studio', title: 'Ebooks & slides', icon: BookOpen },
      { id: 'gallery', title: 'Gallery', icon: Image },
      { id: 'history', title: 'History', icon: Clock },
      { id: 'tasks', title: 'Tasks', icon: Gift },
    ],
  },
  {
    heading: 'Workspace',
    items: [
      {
        id: 'projects',
        title: 'Projects',
        icon: FolderKanban,
        children: [
          { id: 'p-active', title: 'Active', icon: Hash },
          { id: 'p-archived', title: 'Archived', icon: Hash },
        ],
      },
      { id: 'templates', title: 'Templates', icon: Blocks },
    ],
  },
  {
    heading: 'Documentation',
    items: [
      { id: 'whitepaper', title: 'Whitepaper', icon: BookOpen },
      { id: 'guides', title: 'Knowledge base', icon: GraduationCap },
    ],
  },
];

const spydaAccountItems: NavGroupData = {
  heading: 'Account',
  items: [
    { id: 'wallet', title: 'Wallet', icon: Wallet },
    { id: 'themes', title: 'Themes', icon: PaintRoller },
    { id: 'settings', title: 'Settings', icon: Settings },
    { id: 'logout', title: 'Log out', icon: LogOut },
  ],
};

function WorkspaceSwitcher({
  selected,
  onSelect,
}: {
  selected?: string;
  onSelect?: (ws: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [internalSelected, setInternalSelected] = useState('My Workspace');

  const current = selected || internalSelected;
  const handleSelect = onSelect || setInternalSelected;

  return (
    <div className="relative">
      <div
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center justify-between px-2 py-2 mb-4 rounded-lg hover:bg-white/5 cursor-pointer transition-colors select-none group"
      >
        <div className="flex items-center gap-3">
          <img
            src="/assets/spyda-logo.png"
            alt="Spyda"
            className="h-8 w-8 shrink-0 object-contain"
          />
          <div className="flex flex-col overflow-hidden">
            <span className="text-[13px] font-heading font-medium leading-none mb-1 text-foreground truncate max-w-[120px]">
              {current}
            </span>
            <span className="text-[11px] text-muted-foreground leading-none">
              Design workspace
            </span>
          </div>
        </div>
        <ChevronDown
          className="w-4 h-4 text-muted-foreground/50 group-hover:text-foreground/70 transition-colors shrink-0"
          strokeWidth={1.5}
        />
      </div>

      {isOpen && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setIsOpen(false)}
          />
          <div className="absolute top-[52px] left-0 w-full bg-card border border-border/50 rounded-lg shadow-xl z-50 py-1 flex flex-col gap-0.5 animate-in fade-in zoom-in-95 duration-100">
            {['My Workspace', 'Team Workspace'].map((ws) => (
              <div
                key={ws}
                onClick={() => {
                  handleSelect(ws);
                  setIsOpen(false);
                }}
                className={`px-3 py-2 mx-1 text-[13px] rounded-md cursor-pointer transition-colors ${
                  current === ws
                    ? 'bg-primary/10 text-primary font-medium'
                    : 'text-foreground/80 hover:bg-white/5'
                }`}
              >
                {ws}
              </div>
            ))}
            <div className="h-px bg-border/50 my-1 mx-2" />
            <div className="px-3 py-2 mx-1 text-[13px] text-muted-foreground hover:bg-white/5 rounded-md cursor-pointer flex items-center gap-2 transition-colors">
              <span className="text-[16px] leading-none mb-0.5">+</span> Create
              Workspace
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function NavItem({
  item,
  activeId,
  onSelect,
  level = 0,
}: {
  item: NavItemData;
  activeId: string;
  onSelect: (id: string) => void;
  level?: number;
}) {
  const isActive = activeId === item.id;
  const hasChildren = !!item.children;
  const [isOpen, setIsOpen] = useState(false);

  const handleClick = () => {
    if (hasChildren) {
      setIsOpen(!isOpen);
      onSelect(item.id);
    } else {
      onSelect(item.id);
    }
  };

  return (
    <div className="flex flex-col w-full">
      <div
        className={`group flex items-center justify-between px-2.5 py-[7px] rounded-[6px] cursor-pointer transition-all duration-200 select-none
          ${
            isActive
              ? 'border-l-2 border-primary bg-primary/5 text-primary font-medium'
              : 'text-muted-foreground hover:bg-white/5 hover:text-foreground/90'
          }
        `}
        style={{ paddingLeft: `${level * 12 + 10}px` }}
        onClick={handleClick}
      >
        <div className="flex items-center gap-2.5">
          <item.icon
            className={`w-[16px] h-[16px] transition-colors
              ${
                isActive
                  ? 'text-primary'
                  : 'text-muted-foreground/70 group-hover:text-foreground/70'
              }
            `}
            strokeWidth={1.5}
          />
          <span className="text-[13px] font-sans tracking-wide truncate">
            {item.title}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {item.shortcut && (
            <kbd className="hidden group-hover:inline-flex items-center justify-center h-5 px-1.5 text-[10px] font-medium font-mono text-muted-foreground/60 bg-background/50 border border-border/50 rounded-[4px] shadow-xs">
              {item.shortcut}
            </kbd>
          )}
          {item.badge && (
            <span className="flex items-center justify-center min-w-[20px] h-5 px-1.5 text-[10px] font-medium rounded-full bg-primary/15 text-primary">
              {item.badge}
            </span>
          )}
          {hasChildren && (
            <ChevronRight
              className={`w-3.5 h-3.5 text-muted-foreground/50 transition-transform duration-200 ${
                isOpen ? 'rotate-90' : ''
              }`}
              strokeWidth={2}
            />
          )}
        </div>
      </div>

      {hasChildren && (
        <div
          className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${
            isOpen
              ? 'grid-rows-[1fr] opacity-100'
              : 'grid-rows-[0fr] opacity-0'
          }`}
        >
          <div className="overflow-hidden min-h-0 relative flex flex-col gap-0.5 mt-0.5">
            <div
              className="absolute top-0 bottom-0 border-l border-white/5"
              style={{ left: `${level * 12 + 17.5}px` }}
            />
            {item.children!.map((child) => (
              <NavItem
                key={child.id}
                item={child}
                activeId={activeId}
                onSelect={onSelect}
                level={level + 1}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** One round icon in the collapsed rail; the label lives in the tooltip. */
function RailItem({ item, active, onSelect }: { item: NavItemData; active: boolean; onSelect: (id: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(item.id)}
      title={item.title}
      aria-label={item.title}
      aria-current={active ? 'page' : undefined}
      className={`relative flex h-10 w-10 items-center justify-center rounded-full transition-all duration-200 ${
        active && item.icon === SpydaAiIcon
          ? // The chrome mark disappears on solid green, so its active state is a lit ring.
            'bg-[#0b1412] ring-2 ring-primary shadow-[0_2px_8px_rgba(157,250,176,0.12)]'
          : active
          ? 'bg-primary text-primary-foreground shadow-[0_2px_8px_rgba(157,250,176,0.12)]'
          : 'spyda-glass text-muted-foreground hover:-translate-y-0.5 hover:text-foreground'
      }`}
    >
      <item.icon className="h-[17px] w-[17px]" strokeWidth={1.7} />
      {item.badge ? (
        <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-foreground ring-2 ring-[#08090a]">
          {item.badge}
        </span>
      ) : null}
    </button>
  );
}

function SidebarRail({ currentId, onSelect, taskBadge, className }: {
  currentId: string;
  onSelect: (id: string) => void;
  taskBadge?: number;
  className: string;
}) {
  const items = spydaNavGroups.flatMap(group => group.items);
  const isActive = (item: NavItemData) =>
    item.id === currentId || Boolean(item.children?.some(child => child.id === currentId));
  return (
    <nav aria-label="Workspace" className={`flex h-full w-[76px] flex-col items-center border-r border-white/[0.06] bg-[#08090a] py-4 ${className}`}>
      <img src="/assets/spyda-logo.png" alt="Spyda" className="mb-5 h-9 w-9 object-contain" />
      <div className="flex min-h-0 flex-1 flex-col items-center gap-2.5 overflow-y-auto px-2 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map(item => (
          <RailItem
            key={item.id}
            item={item.id === 'tasks' ? { ...item, badge: taskBadge } : item}
            active={isActive(item)}
            onSelect={onSelect}
          />
        ))}
      </div>
      <div className="mt-3 flex flex-col items-center gap-2.5 border-t border-white/[0.06] pt-3">
        {spydaAccountItems.items.map(item => (
          <RailItem key={item.id} item={item} active={item.id === currentId} onSelect={onSelect} />
        ))}
      </div>
    </nav>
  );
}

/** One button in the green pill rail: a round icon, its label beside it when the rail is open. */
function PillItem({ item, active, expanded, onSelect, pillId }: { item: NavItemData; active: boolean; expanded: boolean; onSelect: (id: string) => void; pillId: string }) {
  const isMark = item.icon === SpydaAiIcon;
  return (
    <button
      type="button"
      onClick={() => onSelect(item.id)}
      onPointerEnter={() => warm(item.id)}
      onFocus={() => warm(item.id)}
      title={expanded ? undefined : item.title}
      aria-label={item.title}
      aria-current={active ? 'page' : undefined}
      className={`group relative flex shrink-0 items-center transition-colors ${expanded ? 'h-10 w-full gap-3 rounded-full pl-1 pr-3' : 'h-10 w-10 justify-center rounded-full'} ${
        active ? 'text-white' : 'text-white/65 hover:text-white'
      } ${expanded && active ? 'bg-white/[0.1]' : expanded ? 'hover:bg-white/[0.06]' : ''}`}
    >
      <span
        className={`relative isolate grid h-10 w-10 shrink-0 place-items-center rounded-full transition-[transform,color] duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] group-hover:scale-110 group-active:scale-[0.88] ${
          active
            ? isMark
              ? ''
              : 'text-[#0b3d2e]'
            : ''
        }`}
      >
        {active ? <SlidingPill id={pillId} className={`rounded-full shadow-[0_4px_14px_rgba(0,0,0,0.35)] ${isMark ? 'bg-[#0b1412] ring-2 ring-white/90' : 'bg-white'}`} /> : null}
        <item.icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
      </span>
      {expanded ? <span className={`pill-label min-w-0 flex-1 truncate whitespace-nowrap text-left text-[13px] ${active ? 'font-semibold' : 'font-medium'}`}>{item.title}</span> : null}
      {item.badge ? (
        <span className={`flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-foreground ring-2 ring-[#0b5a42] ${expanded ? '' : 'absolute -right-0.5 -top-0.5'}`}>
          {item.badge}
        </span>
      ) : null}
      {!expanded ? (
        <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 whitespace-nowrap rounded-md border border-white/10 bg-[#1b1c1f] px-2 py-1 text-[11px] text-foreground shadow-lg group-hover:block">
          {item.title}
        </span>
      ) : null}
    </button>
  );
}

/**
 * The desktop sidebar, in the design editor's style: a floating green glass
 * pill with the Spyda mark on top. Round icons when narrow; names beside them
 * when open.
 */
function PillRail({ currentId, onSelect, taskBadge, expanded, onToggle, className }: {
  currentId: string;
  onSelect: (id: string) => void;
  taskBadge?: number;
  expanded: boolean;
  onToggle?: () => void;
  className: string;
}) {
  // The phone drawer and the desktop rail are both in the page, so each has its own highlight.
  const pillId = React.useId();
  const isActive = (item: NavItemData) =>
    item.id === currentId || Boolean(item.children?.some(child => child.id === currentId));
  return (
    <nav
      aria-label="Workspace"
      className={`relative flex h-full flex-col overflow-hidden rounded-[26px] border border-transparent bg-[linear-gradient(180deg,#0f7a59_0%,#0b5a42_32%,#08291f_70%,#050c0a_100%)] py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_18px_40px_rgba(0,0,0,0.45)] w-full ${className}`}
    >
      {/* The rim fades out toward the foot, so the bottom has no bright edge the top does not. */}
      <span aria-hidden="true" className="pointer-events-none absolute -inset-px rounded-[26px] border border-white/[0.12] [mask-image:linear-gradient(180deg,#000_0%,#000_45%,transparent_92%)]" />
      {/* Soft stars in the glass, as on the editor's rail. */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-60 [background-image:radial-gradient(1px_1px_at_20%_12%,rgba(255,255,255,0.7),transparent),radial-gradient(1px_1px_at_70%_30%,rgba(255,255,255,0.5),transparent),radial-gradient(1px_1px_at_40%_55%,rgba(255,255,255,0.35),transparent)]" />
      <div className={`relative mb-2 flex shrink-0 items-center border-b border-white/10 pb-3 ${expanded ? 'mx-2 gap-2.5 px-1' : 'mx-2 justify-center'}`}>
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/[0.12] ring-1 ring-white/20">
          <img src="/assets/spyda-logo.png" alt="Spyda" className="h-6 w-6 object-contain" />
        </span>
        {expanded ? (
          <span className="pill-label min-w-0 whitespace-nowrap">
            <span className="block truncate text-[13px] font-semibold text-white">My Workspace</span>
            <span className="block text-[10px] text-white/60">Spyda</span>
          </span>
        ) : null}
      </div>
      <div className={`relative flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overflow-x-hidden py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${expanded ? 'px-2' : 'items-center px-1'}`}>
        {spydaNavGroups.map((group, index) => (
          <React.Fragment key={index}>
            {index > 0 ? (
              expanded && group.heading
                ? <span className="pill-label mt-2 whitespace-nowrap px-3 pb-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/45">{group.heading}</span>
                : <span aria-hidden="true" className="my-1 h-px w-6 shrink-0 self-center bg-white/10" />
            ) : null}
            {group.items.map(item => (
              <PillItem
                key={item.id}
                item={item.id === 'tasks' ? { ...item, badge: taskBadge } : item}
                active={isActive(item)}
                expanded={expanded}
                onSelect={onSelect}
                pillId={pillId}
              />
            ))}
          </React.Fragment>
        ))}
      </div>
      <div className={`relative mt-2 flex flex-col gap-1 border-t border-white/10 pt-2 ${expanded ? 'px-2' : 'items-center px-1'}`}>
        {expanded ? <div className="pill-label mb-1"><InstallAppButton /></div> : null}
        {spydaAccountItems.items.map(item => (
          <PillItem key={item.id} item={item} active={item.id === currentId} expanded={expanded} onSelect={onSelect} pillId={pillId} />
        ))}
        {onToggle ? (
          <button type="button" onClick={onToggle} aria-label={expanded ? 'Show icons only' : 'Show names'} title={expanded ? 'Show icons only' : 'Show names'}
            className={`mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-full text-white/60 transition-colors hover:bg-white/[0.08] hover:text-white ${expanded ? 'self-end' : ''}`}>
            <ChevronRight className={`h-4 w-4 transition-transform ${expanded ? 'rotate-180' : ''}`} strokeWidth={2} />
          </button>
        ) : null}
      </div>
    </nav>
  );
}

export function SidebarNav({
  className = '',
  activeId,
  onSelect,
  activeWorkspace,
  onWorkspaceSelect,
  taskBadge,
  compact = false,
  pill = false,
  onToggle,
}: {
  className?: string;
  activeId?: string;
  onSelect?: (id: string) => void;
  activeWorkspace?: string;
  onWorkspaceSelect?: (ws: string) => void;
  taskBadge?: number;
  /** The icon rail: round icons only, labels as tooltips. */
  compact?: boolean;
  /** Desktop: the green pill rail (narrow when `compact`, with names when not). */
  pill?: boolean;
  /** Pill rail: switches between icons only and names. */
  onToggle?: () => void;
}) {
  const [internalId, setInternalId] = useState('canvas');
  const currentId = activeId !== undefined ? activeId : internalId;
  const handleSelect = onSelect || setInternalId;

  if (pill) {
    return <PillRail currentId={currentId} onSelect={handleSelect} taskBadge={taskBadge} expanded={!compact} onToggle={onToggle} className={className} />;
  }

  if (compact) {
    return <SidebarRail currentId={currentId} onSelect={handleSelect} taskBadge={taskBadge} className={className} />;
  }

  return (
    <div
      className={`flex flex-col w-[260px] h-full bg-[#08090a] border-r border-border/50 p-3 font-sans ${className}`}
    >
      <WorkspaceSwitcher
        selected={activeWorkspace}
        onSelect={onWorkspaceSelect}
      />

      <div className="flex-1 overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] flex flex-col gap-4 mt-2">
        {spydaNavGroups.map((group, idx) => (
          <div key={idx} className="flex flex-col gap-0.5">
            {group.heading && (
              <span className="px-2.5 mb-1 text-[11px] font-heading font-semibold tracking-wider text-muted-foreground/50 uppercase">
                {group.heading}
              </span>
            )}
            {group.items.map((item) => (
              <NavItem
                key={item.id}
                item={item.id === 'tasks' ? { ...item, badge: taskBadge } : item}
                activeId={currentId}
                onSelect={handleSelect}
              />
            ))}
          </div>
        ))}
      </div>

      <div className="mt-auto pt-4 border-t border-border/50 flex flex-col gap-0.5">
        <div className="mb-2">
          <InstallAppButton />
        </div>
        {spydaAccountItems.heading && (
          <span className="px-2.5 mb-1 text-[11px] font-heading font-semibold tracking-wider text-muted-foreground/50 uppercase">
            {spydaAccountItems.heading}
          </span>
        )}
        {spydaAccountItems.items.map((item) => (
          <NavItem
            key={item.id}
            item={item}
            activeId={currentId}
            onSelect={handleSelect}
          />
        ))}
      </div>
    </div>
  );
}

export default SidebarNav;
