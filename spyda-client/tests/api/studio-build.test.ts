import { afterEach, describe, expect, it, vi } from 'vitest';
import { setBillingDb } from '../../api/_billing.js';
import { referencesBlock } from '../../api/_references.js';
import { buildOutlineMessages, findLinks, pagesInstruction, planOutline, readBuildInput, readLinkedSites, writePages } from '../../api/_studio-build.js';

const outline = { title: 'Coffee 101', look: 'Playfair Display + Inter, #3B2A20 and #F4E9DC', pages: [1, 2, 3, 4, 5].map(n => ({ title: `Page ${n}`, brief: `Point ${n}` })) };
const base = { level: 'advanced', topic: 'A short ebook about coffee', kind: 'ebook', pageSize: { width: 1200, height: 1800 } };

/** One wallet; prices as in studio_page_price. */
function fakeDb() {
  const state = { reserved: [] as Array<{ level: string; pages: number }>, refunded: [] as string[] };
  setBillingDb({
    rpc: async (fn: string, args: any) => {
      if (fn === 'reserve_studio_build_credits') {
        state.reserved.push({ level: args.p_level, pages: args.p_pages });
        const price = { standard: 5, advanced: 20, expert: 35 }[args.p_level as string]!;
        return { data: [{ charge_id: `c${state.reserved.length}`, credits_charged: price * args.p_pages, tokens_awarded: 0, wallet_balance: 1000 }], error: null };
      }
      if (fn === 'refund_generation_credits') {
        state.refunded.push(args.p_charge_id);
        return { data: [{ refunded: true }], error: null };
      }
      throw new Error(`unexpected ${fn}`);
    },
  } as any);
  return state;
}

function openAiReplies(...contents: string[]) {
  const calls: any[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: any) => {
    calls.push(JSON.parse(init.body));
    const content = contents.shift() ?? '';
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
  });
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  setBillingDb(null);
});

describe('Studio build: pages and levels', () => {
  it('checks the level, the page count and the batch', () => {
    expect(readBuildInput({ ...base, phase: 'outline', pages: 20 })).toMatchObject({ phase: 'outline', pages: 20, level: 'advanced' });
    expect(() => readBuildInput({ ...base, phase: 'outline', pages: 51 })).toThrow(/between 1 and 50/);
    expect(() => readBuildInput({ ...base, level: 'genius', phase: 'outline', pages: 5 })).toThrow(/how smart/);
    expect(() => readBuildInput({ ...base, phase: 'pages', outline, from: 4, to: 9 })).toThrow(/not in the outline/);
    expect(readBuildInput({ ...base, phase: 'pages', outline, from: 1, to: 4 })).toMatchObject({ from: 1, to: 4 });
  });

  it('plans exactly the number of pages asked for, on the level\'s model', async () => {
    const calls = openAiReplies(JSON.stringify({ title: 'Coffee 101', look: 'warm', pages: [{ title: 'Cover', brief: 'x' }, { title: 'Beans', brief: 'y' }] }));
    const { outline: planned } = await planOutline(readBuildInput({ ...base, level: 'expert', phase: 'outline', pages: 4 }) as any, 'key', async () => '');
    expect(planned?.pages).toHaveLength(4);
    expect(calls[0].model).toBe('gpt-6.3-astra');
    expect(calls[0].reasoning_effort).toBe('high');
  });

  it('charges each batch by its pages and keeps only new pages', async () => {
    const db = fakeDb();
    openAiReplies(JSON.stringify({ reply: 'ok', operations: [{ op: 'addPage', ref: 'new-1', elements: [] }, { op: 'deletePage', page: 'p1' }, { op: 'addPage', ref: 'new-2', elements: [] }] }));
    const input = readBuildInput({ ...base, phase: 'pages', outline, from: 1, to: 2 }) as any;
    const { result, charge } = await writePages('user-1', input, 'key');
    expect(db.reserved).toEqual([{ level: 'advanced', pages: 2 }]);
    expect(charge?.creditsCharged).toBe(40);
    expect(result.operations.map((op: any) => op.op)).toEqual(['addPage', 'addPage']);
    expect(db.refunded).toEqual([]);
  });

  it('refunds a batch that writes no pages', async () => {
    const db = fakeDb();
    openAiReplies(JSON.stringify({ reply: 'hmm', operations: [] }));
    await expect(writePages('user-1', readBuildInput({ ...base, phase: 'pages', outline, from: 5, to: 5 }) as any, 'key')).rejects.toThrow(/refunded/);
    expect(db.refunded).toEqual(['c1']);
  });

  it('tells the model which pages to write now', () => {
    const text = pagesInstruction(readBuildInput({ ...base, phase: 'pages', outline, from: 3, to: 4 }) as any);
    expect(text).toContain('3. [WRITE NOW] Page 3');
    expect(text).toContain('2. [done] Page 2');
    expect(text).toContain('5. [later] Page 5');
  });
});

describe('Reference material is the brief', () => {
  const picture = { name: 'Mood board', kind: 'image', text: '', image: 'data:image/png;base64,AAAA' };

  it('asks for the pictures\' look and feel to be followed strictly', () => {
    const block = referencesBlock([picture, { name: 'Notes', kind: 'doc', text: 'Chapter 1' }]);
    expect(block).toMatch(/Follow it strictly/);
    expect(block).toMatch(/LOOKS and FEELS, and that must be followed strictly/);
    expect(block).toMatch(/looks and feels like them/);
  });

  it('shows the pictures to the model when planning', () => {
    const input = readBuildInput({ ...base, phase: 'outline', pages: 3, references: [picture] }) as any;
    const content = buildOutlineMessages(input)[1].content as any[];
    expect(content.some(part => part.type === 'image_url')).toBe(true);
  });
});

describe('Studio build: the subject comes from the person and their website', () => {
  const site = { url: 'https://acme.io/', name: 'Acme', title: 'Acme | Payroll for Africa', description: 'Payroll in 30 seconds', headings: ['Pay your team'], text: 'Acme pays 4,000 teams.', fonts: [], googleFonts: [], colors: [{ hex: '#112233', count: 9, names: [] }], themeColor: '' };

  it('finds the website links in a request, not file names or emails', () => {
    expect(findLinks('Pitch deck for my project https://acme.io/about, see also spyda.xyz.')).toEqual(['https://acme.io/about', 'spyda.xyz']);
    expect(findLinks('Use notes.pdf and mail me at me@acme.io')).toEqual([]);
  });

  it('reads the websites, and says when one cannot be read', async () => {
    const text = await readLinkedSites('Deck for acme.io and broken.example', async url => {
      if (url.includes('broken')) throw new Error('no answer');
      return site as any;
    });
    expect(text).toContain('Acme pays 4,000 teams.');
    expect(text).toContain('broken.example: could not be read (no answer)');
  });

  it('plans with the website facts and keeps them for every batch', async () => {
    const calls = openAiReplies(JSON.stringify({ title: 'Acme', look: 'navy', pages: [{ title: 'Cover', brief: 'Acme' }], question: '' }));
    const { outline: planned } = await planOutline(readBuildInput({ ...base, kind: 'presentation', phase: 'outline', pages: 1, topic: 'Pitch deck for acme.io' }) as any, 'key', async () => 'Acme pays 4,000 teams.');
    expect(JSON.stringify(calls[0].messages)).toContain('Acme pays 4,000 teams.');
    expect(planned?.source).toBe('Acme pays 4,000 teams.');
    const text = pagesInstruction(readBuildInput({ ...base, phase: 'pages', outline: planned, from: 1, to: 1 }) as any);
    expect(text).toContain('Facts about the subject, read from its website');
  });

  it('asks instead of inventing when there is nothing to go on', async () => {
    openAiReplies(JSON.stringify({ title: '', look: '', pages: [], question: 'What does Zorblax do and who is it for?' }));
    const result = await planOutline(readBuildInput({ ...base, phase: 'outline', pages: 10, topic: 'Pitch deck for Zorblax' }) as any, 'key', async () => '');
    expect(result.outline).toBeUndefined();
    expect(result.question).toMatch(/Zorblax/);
  });

  it('reuses a replaced template\'s design but none of its words', () => {
    const text = pagesInstruction(readBuildInput({ ...base, phase: 'pages', outline, from: 1, to: 1, styleSample: [{ id: 'p1' }] }) as any);
    expect(text).toContain('reuse its design');
    expect(text).toContain('none of its text');
  });

  it('treats a design picture\'s words as sample text', () => {
    const block = referencesBlock([{ name: 'Look', kind: 'image', text: '', image: 'data:image/png;base64,AAAA' }]);
    expect(block).toMatch(/sample text, so replace them with the person's own subject/);
  });
});

describe('Every Spyda AI request reads the websites it names', () => {
  it('passes what the website shows to the edit path, and forbids "I cannot access it"', async () => {
    const { buildAssistMessages } = await import('../../api/_assist.js');
    const messages = buildAssistMessages({ surface: 'studio', instruction: 'Use the colours of spydadesign.xyz on all slides', document: { pages: [] }, references: [], sites: 'Website https://spydadesign.xyz/ (read just now):\nBrand colours in its CSS, most used first: #9DFAB0' });
    const text = JSON.stringify(messages[1].content);
    expect(text).toContain('#9DFAB0');
    expect(text).toContain('Do not say you cannot access these websites');
  });
});
