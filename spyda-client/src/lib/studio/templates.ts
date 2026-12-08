import {
  SIZES, makeElement, makePage, newStudioId,
  type EffectId, type ElementStyle, type StudioDoc, type StudioElement, type StudioKind, type StudioPage, type TransitionId,
} from './model'

/**
 * Ready-made ebooks and presentations, so nobody starts from a blank page.
 * Each is a full set of styled pages; picture and video boxes are
 * placeholders the user fills with "Replace" (or deletes).
 */

type TextOptions = Partial<ElementStyle> & { anim?: EffectId; delay?: number; name?: string }

const text = (value: string, x: number, y: number, w: number, h: number, options: TextOptions = {}): StudioElement => {
  const { anim = 'fade', delay = 0, name = 'Text', ...style } = options
  const base = makeElement('text')
  return makeElement('text', { name, text: value, x, y, w, h, style: { ...base.style, ...style }, animation: { type: anim, duration: 0.7, delay } })
}

const box = (x: number, y: number, w: number, h: number, fill: string, options: Partial<ElementStyle> & { shape?: StudioElement['shape']; anim?: EffectId; delay?: number } = {}): StudioElement => {
  const { shape = 'rect', anim = 'none', delay = 0, ...style } = options
  const base = makeElement('shape')
  return makeElement('shape', { shape, x, y, w, h, style: { ...base.style, fill, ...style }, animation: { type: anim, duration: 0.7, delay } })
}

const picture = (x: number, y: number, w: number, h: number, name = 'Your picture', options: Partial<ElementStyle> & { anim?: EffectId } = {}): StudioElement => {
  const { anim = 'fade', ...style } = options
  const base = makeElement('image')
  return makeElement('image', { name, x, y, w, h, style: { ...base.style, ...style }, animation: { type: anim, duration: 0.8, delay: 0.1 } })
}

const video = (x: number, y: number, w: number, h: number, name = 'Your video', options: Partial<ElementStyle> = {}): StudioElement => {
  const base = makeElement('video')
  return makeElement('video', { name, x, y, w, h, style: { ...base.style, ...options }, animation: { type: 'zoom-in', duration: 0.7, delay: 0.2 } })
}

const page = (kind: StudioKind, background: Partial<StudioPage['background']>, elements: StudioElement[], transition?: TransitionId, notes = ''): StudioPage =>
  makePage(kind, { background: { color: '#FFFFFF', gradient: null, image: null, dim: 0, ...background }, elements, notes, ...(transition ? { transition: { type: transition, duration: 0.7 } } : {}) })

export type StudioTemplate = { id: string; kind: StudioKind; name: string; description: string; build: () => StudioDoc }

const doc = (kind: StudioKind, title: string, pages: StudioPage[], sizeIndex = 0): StudioDoc => {
  const now = new Date().toISOString()
  return { id: newStudioId('doc'), kind, title, size: SIZES[kind][sizeIndex], pages, createdAt: now, updatedAt: now }
}

/* ── presentations ─────────────────────────────────────────────────── */

const pitch = (): StudioDoc => {
  const k = 'presentation' as const
  const dark = { color: '#0B1210', gradient: { from: '#0B1210', to: '#14382A', angle: 135 } }
  const white = '#FFFFFF', mint = '#9DFAB0', grey = '#B9C7C1'
  return doc(k, 'Pitch deck', [
    page(k, dark, [
      box(8, 14, 6, 1.2, mint, { anim: 'wipe-in' }),
      text('Your company', 8, 20, 70, 22, { size: 150, weight: 800, color: white, valign: 'top', lineHeight: 1, anim: 'rise', name: 'Title' }),
      text('One line that says why you exist.', 8, 48, 60, 10, { size: 52, weight: 400, color: grey, anim: 'fade', delay: 0.3, name: 'Tagline' }),
      text('Pitch · 2027', 8, 84, 40, 6, { size: 30, weight: 600, color: mint, anim: 'fade', delay: 0.6 }),
    ], 'fade'),
    page(k, dark, [
      text('The problem', 8, 10, 60, 10, { size: 90, weight: 800, color: white, anim: 'slide-right' }),
      text('People lose hours every week doing this by hand.\nIt is slow, expensive and easy to get wrong.', 8, 28, 50, 30, { size: 46, weight: 400, color: grey, lineHeight: 1.5, anim: 'fade', delay: 0.2 }),
      picture(62, 14, 30, 72, 'Problem photo', { radius: 28, anim: 'zoom-out' }),
    ], 'push', 'Tell one short story that makes the problem feel real.'),
    page(k, dark, [
      text('Our solution', 8, 10, 60, 10, { size: 90, weight: 800, color: white, anim: 'slide-right' }),
      video(8, 26, 54, 56, 'Product demo', { radius: 20 }),
      text('Show it working in under a minute.', 66, 30, 26, 40, { size: 44, weight: 500, color: grey, lineHeight: 1.4, anim: 'fade', delay: 0.4 }),
    ], 'cube', 'Play the demo, then pause on the moment that matters.'),
    page(k, dark, [
      text('Traction', 8, 10, 60, 10, { size: 90, weight: 800, color: white, anim: 'slide-right' }),
      ...[['12k', 'users'], ['3.4×', 'growth'], ['92%', 'retention']].flatMap(([value, label], i) => [
        box(8 + i * 29, 34, 26, 44, 'rgba(157,250,176,0.08)', { radius: 28, borderWidth: 2, borderColor: 'rgba(157,250,176,0.35)', anim: 'rise', delay: 0.15 * i }),
        text(value, 8 + i * 29, 40, 26, 18, { size: 120, weight: 800, color: mint, align: 'center', valign: 'middle', anim: 'pop', delay: 0.15 * i + 0.2 }),
        text(label, 8 + i * 29, 60, 26, 8, { size: 40, weight: 500, color: grey, align: 'center', anim: 'fade', delay: 0.15 * i + 0.3 }),
      ]),
    ], 'zoom'),
    page(k, dark, [
      text('Thank you', 8, 32, 84, 20, { size: 160, weight: 800, color: white, align: 'center', valign: 'middle', anim: 'blur-in' }),
      text('hello@yourcompany.com', 8, 56, 84, 8, { size: 44, weight: 500, color: mint, align: 'center', anim: 'fade', delay: 0.4 }),
    ], 'iris'),
  ])
}

const report = (): StudioDoc => {
  const k = 'presentation' as const
  const ink = '#14213D', blue = '#2563EB', muted = '#5B6478'
  const light = { color: '#F6F8FC' }
  return doc(k, 'Business report', [
    page(k, { color: '#FFFFFF' }, [
      box(0, 0, 38, 100, blue, { anim: 'slide-right' }),
      text('Quarterly report', 44, 30, 50, 20, { size: 120, weight: 800, color: ink, lineHeight: 1.05, anim: 'rise', name: 'Title' }),
      text('Q1 2027 · Prepared by Your Team', 44, 56, 50, 8, { size: 40, weight: 500, color: muted, anim: 'fade', delay: 0.3 }),
      picture(5, 25, 28, 50, 'Logo or photo', { radius: 24 }),
    ], 'fade'),
    page(k, light, [
      text('Agenda', 8, 10, 60, 10, { size: 84, weight: 800, color: ink, anim: 'slide-right' }),
      ...['Highlights', 'Results by region', 'What we learned', 'Next quarter'].flatMap((item, i) => [
        box(8, 26 + i * 15, 6, 10, blue, { radius: 16, anim: 'pop', delay: 0.1 * i }),
        text(String(i + 1), 8, 26 + i * 15, 6, 10, { size: 44, weight: 800, color: '#FFFFFF', align: 'center', valign: 'middle', anim: 'pop', delay: 0.1 * i }),
        text(item, 17, 26 + i * 15, 60, 10, { size: 50, weight: 600, color: ink, valign: 'middle', anim: 'slide-left', delay: 0.1 * i }),
      ]),
    ], 'push'),
    page(k, light, [
      text('Results', 8, 10, 60, 10, { size: 84, weight: 800, color: ink, anim: 'slide-right' }),
      ...[0.45, 0.62, 0.38, 0.8, 0.7].flatMap((value, i) => [
        box(10 + i * 11, 82 - value * 52, 7, value * 52, i === 3 ? blue : '#BFD0F5', { radius: 10, anim: 'rise', delay: 0.1 * i }),
        text(['Jan', 'Feb', 'Mar', 'Apr', 'May'][i], 8 + i * 11, 84, 11, 6, { size: 30, weight: 500, color: muted, align: 'center' }),
      ]),
      text('Revenue up 38%\nin April after the launch.', 66, 32, 28, 30, { size: 50, weight: 700, color: ink, lineHeight: 1.3, anim: 'fade', delay: 0.6 }),
    ], 'wipe'),
    page(k, { color: blue }, [
      text('Next steps', 8, 14, 84, 12, { size: 96, weight: 800, color: '#FFFFFF', anim: 'rise' }),
      text('1.  Grow the new market\n2.  Hire two engineers\n3.  Launch the mobile app', 8, 34, 70, 40, { size: 56, weight: 500, color: '#E6EEFF', lineHeight: 1.6, anim: 'typewriter', delay: 0.3 }),
    ], 'slide'),
  ])
}

const creative = (): StudioDoc => {
  const k = 'presentation' as const
  const g1 = { color: '#3B0A45', gradient: { from: '#3B0A45', to: '#FF6A3D', angle: 120 } }
  const g2 = { color: '#120A2A', gradient: { from: '#120A2A', to: '#5B2BE0', angle: 160 } }
  return doc(k, 'Bold creative', [
    page(k, g1, [
      box(64, -10, 46, 82, 'rgba(255,255,255,0.12)', { shape: 'ellipse', anim: 'zoom-in' }),
      text('MAKE IT\nBOLD', 7, 18, 70, 50, { size: 210, weight: 400, font: 'Bebas Neue', color: '#FFFFFF', lineHeight: 0.92, anim: 'rotate-in', name: 'Title' }),
      text('A creative presentation', 7, 74, 60, 8, { size: 46, weight: 500, color: '#FFE2D6', anim: 'fade', delay: 0.5 }),
    ], 'zoom'),
    page(k, g2, [
      text('“Great ideas deserve\na great stage.”', 8, 26, 84, 36, { size: 110, weight: 700, font: 'Playfair Display', italic: true, color: '#FFFFFF', align: 'center', valign: 'middle', lineHeight: 1.15, anim: 'blur-in' }),
      text('— Your name', 8, 66, 84, 8, { size: 42, weight: 500, color: '#C9B8FF', align: 'center', anim: 'fade', delay: 0.6 }),
    ], 'flip'),
    page(k, { color: '#FFF5EE' }, [
      text('Three things', 8, 9, 84, 12, { size: 92, weight: 800, color: '#1B1030', anim: 'slide-right' }),
      ...[['#FF6A3D', 'Fast'], ['#5B2BE0', 'Simple'], ['#00B37E', 'Beautiful']].flatMap(([color, label], i) => [
        box(10 + i * 28, 34, 22, 39, color, { shape: 'ellipse', anim: 'bounce', delay: 0.15 * i }),
        text(label, 8 + i * 28, 77, 26, 9, { size: 54, weight: 700, color: '#1B1030', align: 'center', anim: 'rise', delay: 0.15 * i + 0.2 }),
      ]),
    ], 'cube'),
    page(k, g1, [
      picture(0, 0, 50, 100, 'Full-height photo', { anim: 'wipe-in' }),
      text("Let's create\nsomething.", 56, 30, 40, 30, { size: 110, weight: 800, color: '#FFFFFF', lineHeight: 1, anim: 'slide-left', delay: 0.3 }),
    ], 'page-turn'),
  ])
}

const lesson = (): StudioDoc => {
  const k = 'presentation' as const
  const sky = { color: '#EAF6FF' }, ink = '#0F2A44', accent = '#0EA5E9', sun = '#FDBA2D'
  return doc(k, 'Lesson', [
    page(k, sky, [
      box(70, 8, 22, 39, sun, { shape: 'ellipse', anim: 'pop' }),
      text('Lesson 1', 8, 20, 60, 10, { size: 54, weight: 700, color: accent, anim: 'fade' }),
      text('How plants grow', 8, 32, 64, 26, { size: 140, weight: 800, color: ink, lineHeight: 1, anim: 'rise', delay: 0.15, name: 'Title' }),
      text('Science · Year 4', 8, 66, 60, 8, { size: 40, weight: 500, color: '#4B6680', anim: 'fade', delay: 0.4 }),
    ], 'fade'),
    page(k, sky, [
      text('Today we will learn', 8, 10, 84, 10, { size: 80, weight: 800, color: ink, anim: 'slide-right' }),
      ...['What a seed needs', 'How roots and leaves work', 'Why plants need light'].flatMap((item, i) => [
        box(8, 28 + i * 18, 84, 14, '#FFFFFF', { radius: 24, shadow: true, anim: 'rise', delay: 0.12 * i }),
        text(`✓  ${item}`, 11, 28 + i * 18, 78, 14, { size: 50, weight: 600, color: ink, valign: 'middle', anim: 'rise', delay: 0.12 * i }),
      ]),
    ], 'push'),
    page(k, sky, [
      text('Watch', 8, 9, 40, 10, { size: 80, weight: 800, color: ink, anim: 'slide-right' }),
      video(8, 24, 56, 64, 'Lesson video', { radius: 24 }),
      text('Watch the seed sprout over two weeks. What changes first?', 68, 30, 26, 40, { size: 44, weight: 500, color: '#284A66', lineHeight: 1.45, anim: 'fade', delay: 0.4 }),
    ], 'zoom', 'Pause the video after the roots appear and ask the class.'),
    page(k, { color: ink }, [
      text('Quick quiz', 8, 12, 84, 10, { size: 84, weight: 800, color: '#FFFFFF', anim: 'rise' }),
      text('What three things does a seed need to grow?', 8, 30, 84, 16, { size: 62, weight: 600, color: '#BFE6FA', lineHeight: 1.3, anim: 'typewriter', delay: 0.3 }),
      ...['Water', 'Warmth', 'Light'].map((answer, i) => text(answer, 8 + i * 29, 62, 26, 14, { size: 54, weight: 700, color: ink, fill: sun, radius: 30, align: 'center', valign: 'middle', anim: 'pop', delay: 0.8 + 0.2 * i })),
    ], 'iris'),
  ])
}

/* ── ebooks ────────────────────────────────────────────────────────── */

const novel = (): StudioDoc => {
  const k = 'ebook' as const
  const paper = { color: '#F7F3EA' }, ink = '#1D1A16', soft = '#5A5148'
  const body = 'It was the kind of morning that made promises. The fog sat low over the harbour, and the boats knocked softly against the pier as if asking to be let go.\n\nShe had read the letter three times before she understood it. Then she folded it, put on her coat, and walked out into the grey.'
  return doc(k, 'Novel', [
    page(k, { color: '#1D1A16', gradient: { from: '#1D1A16', to: '#3A2E22', angle: 170 } }, [
      picture(0, 0, 100, 62, 'Cover art', { anim: 'fade' }),
      text('THE LAST\nHARBOUR', 8, 64, 84, 20, { size: 150, weight: 700, font: 'Playfair Display', color: '#F7F3EA', align: 'center', valign: 'middle', lineHeight: 1, anim: 'rise', name: 'Title' }),
      text('A NOVEL BY YOUR NAME', 8, 88, 84, 5, { size: 36, weight: 500, color: '#D8C9A8', align: 'center', letterSpacing: 6, anim: 'fade', delay: 0.4 }),
    ], 'page-turn'),
    page(k, paper, [
      text('The Last Harbour', 10, 36, 80, 10, { size: 96, weight: 700, font: 'Playfair Display', color: ink, align: 'center', anim: 'fade' }),
      box(44, 49, 12, 0.4, soft),
      text('Your Name', 10, 52, 80, 6, { size: 44, weight: 400, color: soft, align: 'center', anim: 'fade', delay: 0.3 }),
    ], 'page-turn'),
    page(k, paper, [
      text('ONE', 10, 14, 80, 6, { size: 40, weight: 600, color: soft, align: 'center', letterSpacing: 10 }),
      text('The Letter', 10, 21, 80, 9, { size: 100, weight: 700, font: 'Playfair Display', color: ink, align: 'center', anim: 'fade' }),
      text(body, 12, 36, 76, 54, { size: 46, weight: 400, font: 'Playfair Display', color: ink, lineHeight: 1.7, align: 'justify', anim: 'none' }),
    ], 'page-turn'),
    page(k, paper, [
      text(body, 12, 8, 76, 80, { size: 46, weight: 400, font: 'Playfair Display', color: ink, lineHeight: 1.7, align: 'justify', anim: 'none' }),
      text('— 3 —', 10, 92, 80, 4, { size: 30, color: soft, align: 'center', anim: 'none' }),
    ], 'page-turn'),
  ])
}

const guide = (): StudioDoc => {
  const k = 'ebook' as const
  const ink = '#0E1B2C', teal = '#0F766E', mint = '#CCFBF1'
  return doc(k, 'How-to guide', [
    page(k, { color: '#0F766E', gradient: { from: '#0F766E', to: '#0E1B2C', angle: 160 } }, [
      text('THE COMPLETE GUIDE', 9, 12, 82, 5, { size: 38, weight: 700, color: mint, letterSpacing: 6, anim: 'fade' }),
      text('Start Your Online Business', 9, 19, 82, 26, { size: 140, weight: 800, color: '#FFFFFF', lineHeight: 1.02, anim: 'rise', name: 'Title' }),
      picture(9, 52, 82, 34, 'Cover photo', { radius: 28 }),
      text('Your Name', 9, 90, 82, 5, { size: 40, weight: 600, color: mint, anim: 'fade', delay: 0.4 }),
    ], 'fade'),
    page(k, { color: '#FFFFFF' }, [
      text('Contents', 9, 8, 82, 8, { size: 90, weight: 800, color: ink }),
      text('1   Find your idea\n2   Build your first page\n3   Get your first customer\n4   Grow week by week\n5   Checklist', 9, 22, 82, 50, { size: 54, weight: 500, color: ink, lineHeight: 2, anim: 'fade' }),
    ], 'slide'),
    page(k, { color: '#FFFFFF' }, [
      text('1', 9, 7, 20, 10, { size: 150, weight: 800, color: teal }),
      text('Find your idea', 9, 18, 82, 7, { size: 80, weight: 800, color: ink }),
      text('The best ideas solve a problem you already understand. Write down three problems you or your friends face every week, and who would pay to make them go away.', 9, 28, 82, 26, { size: 44, weight: 400, color: '#2F3D4F', lineHeight: 1.6 }),
      text('TIP\nStart small: one product, one customer, one channel.', 9, 60, 82, 18, { size: 42, weight: 600, color: ink, fill: mint, radius: 28, padding: 46, lineHeight: 1.45, anim: 'rise' }),
      video(9, 81, 82, 15, 'Short explainer video', { radius: 20 }),
    ], 'slide'),
    page(k, { color: '#FFFFFF' }, [
      text('Checklist', 9, 8, 82, 8, { size: 90, weight: 800, color: ink }),
      ...['Pick one problem', 'Talk to five people', 'Make a simple page', 'Ask for the first sale', 'Learn and repeat'].flatMap((item, i) => [
        box(9, 22 + i * 13, 5, 3.4, '#FFFFFF', { radius: 10, borderWidth: 4, borderColor: teal }),
        text(item, 17, 20.8 + i * 13, 74, 6, { size: 50, weight: 500, color: ink, valign: 'middle', anim: 'slide-left', delay: 0.1 * i }),
      ]),
    ], 'slide'),
  ])
}

const recipes = (): StudioDoc => {
  const k = 'ebook' as const
  const cream = { color: '#FFF8F0' }, brown = '#5B2C12', orange = '#E8590C'
  return doc(k, 'Recipe book', [
    page(k, { color: '#E8590C', gradient: { from: '#E8590C', to: '#9A3412', angle: 165 } }, [
      picture(8, 8, 84, 52, 'Dish photo', { radius: 40, shadow: true }),
      text('Family Recipes', 8, 66, 84, 14, { size: 130, weight: 700, font: 'Playfair Display', color: '#FFFFFF', align: 'center', anim: 'rise', name: 'Title' }),
      text('30 dishes we love', 8, 82, 84, 5, { size: 44, weight: 500, color: '#FFE8D6', align: 'center', anim: 'fade', delay: 0.3 }),
    ], 'page-turn'),
    page(k, cream, [
      picture(0, 0, 100, 34, 'Recipe photo'),
      text('Jollof Rice', 8, 37, 84, 8, { size: 96, weight: 700, font: 'Playfair Display', color: brown, anim: 'fade' }),
      text('Serves 4 · 45 minutes', 8, 46, 84, 4, { size: 36, weight: 600, color: orange }),
      text('Ingredients\n\n2 cups rice\n4 tomatoes\n1 red pepper\n1 onion\nStock, thyme, bay leaf', 8, 53, 36, 42, { size: 36, weight: 500, color: brown, fill: '#FFE8D6', radius: 28, padding: 40, lineHeight: 1.5 }),
      text('1. Blend the tomatoes, pepper and onion.\n\n2. Fry the blend until it darkens.\n\n3. Add the rice, stock and spices.\n\n4. Cover and cook on low until tender.', 48, 53, 44, 42, { size: 36, weight: 400, color: brown, lineHeight: 1.45 }),
    ], 'page-turn'),
    page(k, cream, [
      text('Notes', 8, 8, 84, 8, { size: 96, weight: 700, font: 'Playfair Display', color: brown }),
      ...Array.from({ length: 10 }, (_, i) => box(8, 22 + i * 7, 84, 0.25, '#E8C8AE')),
    ], 'page-turn'),
  ])
}

const kids = (): StudioDoc => {
  const k = 'ebook' as const
  const square = 2 // square book
  const storyPage = (background: string, words: string, accent: string, transition: TransitionId) => page(k, { color: background }, [
    box(-8, 58, 70, 52, accent, { shape: 'ellipse', anim: 'zoom-in' }),
    picture(18, 10, 64, 46, 'Story picture', { radius: 48, anim: 'pop' }),
    text(words, 8, 62, 84, 30, { size: 78, weight: 700, font: 'Poppins', color: '#1F1A3D', align: 'center', valign: 'middle', lineHeight: 1.3, anim: 'typewriter', delay: 0.3 }),
  ], transition)
  return doc(k, "Children's story", [
    page(k, { color: '#FFD84D' }, [
      box(60, -10, 55, 55, '#FF8FB1', { shape: 'ellipse', anim: 'pop' }),
      box(-15, 70, 50, 50, '#7DD3FC', { shape: 'ellipse', anim: 'pop', delay: 0.15 }),
      text('Milo and\nthe Moon', 8, 22, 84, 34, { size: 150, weight: 800, font: 'Poppins', color: '#1F1A3D', align: 'center', valign: 'middle', lineHeight: 1, anim: 'bounce', name: 'Title' }),
      text('written by Your Name', 8, 62, 84, 6, { size: 46, weight: 600, color: '#3B2F7A', align: 'center', anim: 'fade', delay: 0.5 }),
    ], 'zoom'),
    storyPage('#E0F2FE', 'Milo looked up.\nThe Moon looked down.', '#BAE6FD', 'page-turn'),
    storyPage('#FCE7F3', '"Can I come up?"\nasked Milo.', '#FBCFE8', 'page-turn'),
    storyPage('#DCFCE7', '"Only in your dreams,"\nsmiled the Moon.', '#BBF7D0', 'page-turn'),
    page(k, { color: '#1F1A3D' }, [
      box(35, 20, 30, 30, '#FFD84D', { shape: 'ellipse', anim: 'zoom-in', shadow: true }),
      text('The End', 8, 60, 84, 14, { size: 140, weight: 800, font: 'Poppins', color: '#FFFFFF', align: 'center', valign: 'middle', anim: 'rise', delay: 0.3 }),
    ], 'iris'),
  ], square)
}

export const STUDIO_TEMPLATES: StudioTemplate[] = [
  { id: 'pitch', kind: 'presentation', name: 'Pitch deck', description: 'Dark and confident: problem, demo video, traction, thank you.', build: pitch },
  { id: 'report', kind: 'presentation', name: 'Business report', description: 'Clean and clear: agenda, bar chart, next steps.', build: report },
  { id: 'creative', kind: 'presentation', name: 'Bold creative', description: 'Big type, gradients and playful shapes.', build: creative },
  { id: 'lesson', kind: 'presentation', name: 'Lesson', description: 'Friendly class slides with a video and a quiz.', build: lesson },
  { id: 'novel', kind: 'ebook', name: 'Novel', description: 'Classic cover, title page and chapter pages.', build: novel },
  { id: 'guide', kind: 'ebook', name: 'How-to guide', description: 'Cover, contents, chapters with tips, video and a checklist.', build: guide },
  { id: 'recipes', kind: 'ebook', name: 'Recipe book', description: 'Warm cover, recipe pages with ingredients and steps.', build: recipes },
  { id: 'kids', kind: 'ebook', name: "Children's story", description: 'Square picture book with big words and bright colours.', build: kids },
]
