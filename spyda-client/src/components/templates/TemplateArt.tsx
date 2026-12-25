import type { ReactNode } from 'react'

/**
 * The little designs on the front of the template tiles. Posts and videos show
 * real Spyda flyers; the rest are drawn, each in its format's own shape.
 */

const photo = (n: number) => `/assets/spyda-sample-${String(n).padStart(2, '0')}.jpeg`

function Photo({ n, at = '50% 20%', children }: { n: number; at?: string; children?: ReactNode }) {
  return (
    <>
      <img src={photo(n)} alt="" loading="lazy" decoding="async" draggable={false} className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: at }} />
      {children}
    </>
  )
}
const Play = () => (
  <span className="absolute left-1/2 top-1/2 grid h-[26px] w-[26px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/45 backdrop-blur-[2px]">
    <span className="ml-[3px] h-0 w-0 border-y-[6px] border-l-[10px] border-y-transparent border-l-white" />
  </span>
)
const Track = () => <span className="absolute inset-x-[9%] bottom-[9%] h-[3px] rounded-full bg-white/50"><span className="block h-full w-2/5 rounded-full bg-white" /></span>

function Draw({ w, h, bg = '#fff', children }: { w: number; h: number; bg?: string; children: ReactNode }) {
  return <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMin slice" className="absolute inset-0 h-full w-full" style={{ background: bg }} aria-hidden="true">{children}</svg>
}
/** A line of writing. */
const L = ({ x, y, w, h = 4, c = '#1b2430', o = 1 }: { x: number; y: number; w: number; h?: number; c?: string; o?: number }) => <rect x={x} y={y} width={w} height={h} rx={h / 2} fill={c} opacity={o} />

const ART: Record<string, () => ReactNode> = {
  'ig-post': () => <Photo n={5} />,
  story: () => <Photo n={1} at="50% 10%"><span className="absolute inset-x-[7%] top-[4%] flex gap-[3px]">{[1, 0.45, 0.45].map((o, i) => <span key={i} className="h-[2.5px] flex-1 rounded-full bg-white" style={{ opacity: o }} />)}</span></Photo>,
  square: () => <Photo n={6} />,
  'fb-post': () => <Photo n={4} at="50% 42%" />,
  'x-post': () => <Photo n={12} at="60% 34%" />,
  'yt-thumb': () => <Photo n={2} at="50% 62%"><Play /></Photo>,
  tiktok: () => <Photo n={9} at="50% 40%"><Play /></Photo>,
  pin: () => <Photo n={10} at="70% 30%" />,
  poster: () => <Photo n={3} at="50% 0%" />,
  video: () => <Photo n={7} at="58% 30%"><Play /></Photo>,
  'wide-video': () => <Photo n={8} at="60% 72%"><Play /><Track /></Photo>,
  motion: () => <Photo n={11} at="50% 0%"><Play /></Photo>,
  'square-ad': () => <Photo n={8} />,
  'fb-cover': () => <Photo n={6} at="50% 30%" />,

  'biz-card': () => (
    <Draw w={140} h={80} bg="#123b2f">
      <rect x="124" width="16" height="80" fill="#9dfab0" /><circle cx="22" cy="22" r="8" fill="#9dfab0" /><path d="M18 22l3 3 6-6" stroke="#123b2f" strokeWidth="2" fill="none" />
      <L x={36} y={17} w={54} h={5} c="#fff" /><L x={36} y={25} w={34} h={3} c="#fff" o={0.5} />
      {[48, 60].map(y => <g key={y}><circle cx="18" cy={y + 2} r="3" fill="#9dfab0" /><L x={27} y={y} w={y === 48 ? 58 : 44} c="#fff" o={0.75} /></g>)}
    </Draw>
  ),
  logo: () => (
    <Draw w={100} h={100} bg="#c8f31d">
      <g transform="translate(50 48)">{Array.from({ length: 8 }, (_, i) => <path key={i} d="M0-31C10-29 15-20 12-10L4-14C5-20 4-26 0-31Z" fill="#10150a" transform={`rotate(${i * 45})`} />)}<circle r="6" fill="#10150a" /></g>
    </Draw>
  ),
  a4: () => (
    <Draw w={100} h={141} bg="#fdf3df">
      {Array.from({ length: 10 }, (_, i) => <rect key={i} x={i * 10} width="5" height="6" fill="#ff5a3c" />)}
      <text x="50" y="30" textAnchor="middle" fontSize="17" fontWeight="900" fill="#1c2b6b" fontFamily="inherit">SUMMER</text>
      <text x="50" y="45" textAnchor="middle" fontSize="17" fontWeight="900" fill="#ff5a3c" fontFamily="inherit">FAIR</text>
      <circle cx="50" cy="80" r="23" fill="#ffc83d" />{Array.from({ length: 12 }, (_, i) => <path key={i} d="M50 50l3 5h-6z" fill="#ff5a3c" transform={`rotate(${i * 30} 50 80)`} />)}
      <circle cx="43" cy="76" r="2.4" fill="#1c2b6b" /><circle cx="57" cy="76" r="2.4" fill="#1c2b6b" /><path d="M41 85q9 9 18 0" stroke="#1c2b6b" strokeWidth="2.6" fill="none" strokeLinecap="round" />
      <L x={24} y={116} w={52} h={6} c="#1c2b6b" />
    </Draw>
  ),
  a5: () => (
    <Draw w={100} h={141} bg="#0f5c4a">
      <circle cx="78" cy="30" r="34" fill="#17a673" /><text x="12" y="38" fontSize="24" fontWeight="900" fill="#fff" fontFamily="inherit">50%</text><text x="12" y="54" fontSize="12" fontWeight="800" fill="#c8f31d" fontFamily="inherit">OFF TODAY</text>
      <path d="M30 78h40l5 46H25z" fill="#ffc83d" /><path d="M40 84v-8a10 10 0 0 1 20 0v8" stroke="#0f5c4a" strokeWidth="3" fill="none" />
    </Draw>
  ),
  letter: () => (
    <Draw w={100} h={129} bg="#eef2ff">
      <path d="M0 0h100v52Q50 74 0 52z" fill="#4a5dff" /><text x="50" y="26" textAnchor="middle" fontSize="14" fontWeight="900" fill="#fff" fontFamily="inherit">OPEN DAY</text><L x={28} y={34} w={44} c="#fff" o={0.7} />
      <circle cx="50" cy="62" r="16" fill="#ffc83d" /><path d="M42 66v-9l8-6 8 6v9z" fill="#1c2b6b" /><L x={20} y={90} w={60} c="#1c2b6b" /><L x={28} y={99} w={44} c="#1c2b6b" o={0.4} />
    </Draw>
  ),
  invite: () => (
    <Draw w={100} h={140} bg="#dbe7ff">
      {Array.from({ length: 10 }, (_, i) => <rect key={i} x={i * 10} width="5" height="140" fill="#fff" opacity=".75" />)}
      <ellipse cx="50" cy="66" rx="36" ry="50" fill="#fffaf0" stroke="#e8743b" strokeWidth="3" />
      <text x="50" y="42" textAnchor="middle" fontSize="9.5" fontStyle="italic" fontFamily="Georgia, serif" fill="#24408f">You're invited</text>
      <path d="M34 92h32v-14H34zM39 78h22V67H39z" fill="#fff" stroke="#24408f" strokeWidth="1.6" /><path d="M34 84q4 5 8 0t8 0 8 0 8 0" stroke="#e8743b" strokeWidth="1.6" fill="none" />
      {[44, 50, 56].map(x => <g key={x}><path d={`M${x} 67v-8`} stroke="#24408f" strokeWidth="1.6" /><circle cx={x} cy="56" r="1.8" fill="#ffb02e" /></g>)}
    </Draw>
  ),
  menu: () => (
    <Draw w={100} h={141} bg="#fffdf8">
      <rect width="100" height="30" fill="#7a1f2b" /><text x="50" y="20" textAnchor="middle" fontSize="13" fontStyle="italic" fontFamily="Georgia, serif" fill="#ffe3b5">Menu</text>
      {[['#ff8a3d', '#ffd166'], ['#3fb27f', '#c8f31d'], ['#e5484d', '#ffb3a7']].map(([a, b], i) => <g key={a} transform={`translate(0 ${40 + i * 30})`}><circle cx="24" cy="11" r="11" fill="#efe6d8" /><circle cx="24" cy="11" r="7.5" fill={a} /><circle cx="26" cy="9" r="3" fill={b} /><L x={44} y={4} w={34} c="#7a1f2b" /><L x={44} y={12} w={44} h={3} o={0.3} /></g>)}
    </Draw>
  ),
  resume: () => (
    <Draw w={100} h={141}>
      <rect width="34" height="141" fill="#1c2b6b" /><circle cx="17" cy="20" r="10" fill="#ffd9c2" /><path d="M7 21a10 10 0 0 1 20 0q-10-9-20 0" fill="#2a1a14" />
      {[42, 50, 58, 74, 82, 90].map((y, i) => <L key={y} x={7} y={y} w={i % 3 === 2 ? 12 : 20} h={3} c="#fff" o={0.65} />)}
      <L x={42} y={13} w={44} h={7} c="#1c2b6b" /><L x={42} y={24} w={28} h={3} c="#ff7a2f" />
      {[38, 70, 102].map(y => <g key={y}><L x={42} y={y} w={22} c="#ff7a2f" />{[8, 14, 20].map((d, i) => <L key={d} x={42} y={y + d} w={50 - i * 9} h={3} o={0.28} />)}</g>)}
    </Draw>
  ),
  invoice: () => (
    <Draw w={100} h={141} bg="#fffdf5">
      <text x="10" y="22" fontSize="13" fontWeight="900" fill="#e2622b" fontFamily="inherit">INVOICE</text><rect x="74" y="11" width="15" height="15" rx="4" fill="#ffb88a" /><L x={10} y={30} w={34} h={3} o={0.3} />
      {[44, 58, 72, 86].map(y => <g key={y}><rect x="10" y={y} width="50" height="8" rx="4" fill="#ffd3b5" /><rect x="66" y={y} width="24" height="8" rx="4" fill="#ffb88a" /></g>)}
      <rect x="54" y="106" width="36" height="13" rx="5" fill="#e2622b" />
    </Draw>
  ),
  certificate: () => (
    <Draw w={141} h={100} bg="#0f8f8f">
      <rect x="6" y="6" width="129" height="88" fill="#fff" /><rect x="10" y="10" width="121" height="80" fill="none" stroke="#0f8f8f" strokeWidth="1.5" />
      <text x="70" y="33" textAnchor="middle" fontSize="12" fontFamily="Georgia, serif" fill="#0b4d4d">Certificate</text><L x={42} y={42} w={57} h={3} o={0.3} /><L x={34} y={53} w={73} h={6} c="#9fe3e3" />
      <L x={22} y={77} w={28} h={2} o={0.4} /><path d="M100 74l-5 14 7-3 6 5 1-15" fill="#e5484d" />{Array.from({ length: 8 }, (_, i) => <circle key={i} cx="104" cy="61" r="4" fill="#ffc83d" transform={`rotate(${i * 45} 104 69)`} />)}<circle cx="104" cy="69" r="7" fill="#ffb02e" />
    </Draw>
  ),
  brochure: () => (
    <Draw w={141} h={100} bg="#25106b">
      <rect x="47" width="47" height="100" fill="#ff6b4a" /><rect x="94" width="47" height="100" fill="#3b1fa3" />
      <circle cx="23" cy="34" r="14" fill="#ffc83d" /><path d="M9 34a14 14 0 0 0 28 0" fill="#ff6b4a" /><L x={9} y={62} w={29} c="#fff" /><L x={9} y={71} w={20} h={3} c="#fff" o={0.5} />
      {[18, 38, 58, 78].map(y => <L key={y} x={56} y={y} w={29} h={6} c="#fff" o={0.85} />)}
      <rect x="102" y="14" width="31" height="36" rx="15.5" fill="#9dfab0" /><circle cx="117.500" cy="30" r="7" fill="#25106b" /><L x={103} y={62} w={29} c="#fff" /><L x={103} y={71} w={20} h={3} c="#fff" o={0.5} />
    </Draw>
  ),
  collage: () => (
    <span className="absolute inset-0 grid grid-cols-3 grid-rows-2 gap-[3px] bg-[#fff8ea] p-[4px]">
      {[[2, '50% 70%', 'col-span-2'], [12, '65% 30%', ''], [8, '70% 60%', ''], [5, '50% 68%', 'col-span-2']].map(([n, at, span]) => <img key={n as number} src={photo(n as number)} alt="" loading="lazy" decoding="async" draggable={false} className={`h-full min-h-0 w-full min-w-0 rounded-[3px] object-cover ${span}`} style={{ objectPosition: at as string }} />)}
    </span>
  ),
  bio: () => (
    <Draw w={90} h={150} bg="#4a2bd6">
      <circle cx="45" cy="26" r="42" fill="#e27bff" opacity=".45" /><circle cx="45" cy="32" r="17" fill="#fff" /><circle cx="45" cy="32" r="15" fill="#ffc83d" /><circle cx="45" cy="28" r="6" fill="#5b2a18" /><path d="M33 41a12 12 0 0 1 24 0q-12 9-24 0" fill="#ff6b4a" />
      <L x={27} y={56} w={36} c="#fff" />{[70, 86, 102].map(y => <rect key={y} x="12" y={y} width="66" height="11" rx="5.500" fill="#fff" opacity=".92" />)}
    </Draw>
  ),
  presentation: () => (
    <Draw w={160} h={90} bg="#ff7a2f">
      <circle cx="132" cy="8" r="52" fill="#ff5470" opacity=".7" /><L x={14} y={22} w={56} h={8} c="#fff" /><L x={14} y={37} w={44} c="#fff" o={0.75} /><L x={14} y={46} w={50} c="#fff" o={0.75} /><rect x="14" y="62" width="30" height="11" rx="5.500" fill="#fff" />
      <g fill="none" strokeWidth="13" transform="rotate(-90 114 45)">{[['#1c2b6b', 0, 52], ['#ffd166', 52, 38], ['#ff3d6e', 90, 34], ['#7a3cff', 124, 33.400]].map(([c, from, length]) => <circle key={c} cx="114" cy="45" r="25" stroke={c as string} strokeDasharray={`${length} 157.1`} strokeDashoffset={-(from as number)} />)}</g>
    </Draw>
  ),
  ebook: () => (
    <Draw w={100} h={141} bg="#102b52">
      <rect width="8" height="141" fill="#081a35" /><circle cx="58" cy="52" r="26" fill="#ffb02e" /><path d="M8 88l26-26 20 20 14-12 32 30v41H8z" fill="#1f6f8b" /><path d="M8 110l30-18 24 16 38-22v55H8z" fill="#9dfab0" />
      <L x={20} y={12} w={52} h={7} c="#fff" /><L x={20} y={23} w={34} h={3} c="#fff" o={0.6} />
    </Draw>
  ),
  'web-banner': () => (
    <Draw w={160} h={90} bg="#10281f">
      <circle cx="122" cy="46" r="38" fill="#17a673" /><circle cx="122" cy="46" r="24" fill="#9dfab0" /><path d="M112 32l24 14-24 14z" fill="#10281f" /><L x={12} y={9} w={16} c="#9dfab0" /><L x={12} y={32} w={62} h={8} c="#fff" /><L x={12} y={45} w={46} c="#fff" o={0.6} /><rect x="12" y="58" width="34" height="12" rx="6" fill="#9dfab0" />
    </Draw>
  ),
  leaderboard: () => (
    <Draw w={160} h={60} bg="#ffc83d">
      <path d="M116 0h44v60h-60z" fill="#ff5470" /><text x="12" y="28" fontSize="17" fontWeight="900" fill="#1b2430" fontFamily="inherit">BIG SALE</text><L x={12} y={38} w={56} /><rect x="116" y="21" width="34" height="17" rx="8.500" fill="#fff" />
    </Draw>
  ),
  'email-header': () => (
    <Draw w={160} h={72} bg="#24408f">
      <path d="M0 72V48l34-24 26 20 30-30 40 34 30-16v40z" fill="#4a7dff" /><circle cx="126" cy="18" r="9" fill="#ffc83d" /><L x={34} y={14} w={60} h={7} c="#fff" /><L x={34} y={26} w={38} c="#fff" o={0.7} />
    </Draw>
  ),
  'phone-wallpaper': () => (
    <Draw w={100} h={180} bg="#ff8fc7">
      <circle cx="22" cy="78" r="36" fill="#ffd166" /><circle cx="84" cy="62" r="30" fill="#7a3cff" /><circle cx="70" cy="118" r="38" fill="#17c3b2" /><path d="M14 74q8 10 17 0" stroke="#7a2b52" strokeWidth="3" fill="none" strokeLinecap="round" /><circle cx="15" cy="66" r="2.500" fill="#7a2b52" /><circle cx="30" cy="66" r="2.500" fill="#7a2b52" />
      <text x="50" y="34" textAnchor="middle" fontSize="22" fontWeight="700" fill="#fff" fontFamily="inherit">12:00</text>
    </Draw>
  ),
  'desktop-wallpaper': () => (
    <Draw w={160} h={90} bg="#ffb37a">
      <rect width="160" height="34" fill="#ff8f8f" opacity=".7" /><circle cx="108" cy="46" r="15" fill="#fff1c2" /><path d="M0 62q34-24 70-6t90-10v44H0z" fill="#8f5bd6" /><path d="M0 74q44-18 86 0t74-6v22H0z" fill="#3a2380" />
    </Draw>
  ),
}

export default function TemplateArt({ id }: { id: string }) {
  return <>{(ART[id] ?? ART['ig-post'])()}</>
}
