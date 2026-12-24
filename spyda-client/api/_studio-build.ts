import type Anthropic from '@anthropic-ai/sdk';
import { claudeClientFor, claudeKeyFrom, explainClaudeKeyError } from './_claude.js';
import { askClaude, claudeProblem } from './_claude-text.js';
import { reviewOperations } from './_review.js';
import { HttpError, billingDb, refundGenerationCredits, reserveFree, reserveGenerationCredits, type GenerationCharge } from './_billing.js';
import { isFreePeriod } from '../src/lib/free-period.js';
import { buildAssistMessages, readAssistReply, userContent, type AssistResult } from './_assist.js';
import { DEFAULT_OPENAI_TEXT_MODEL, flagshipTextModel, samplingFor } from './_models.js';
import { readReferences, referencesBlock, type Reference } from './_references.js';
import { readWebsite, type SiteFacts } from './_brand-site.js';

declare const process: {
  env: Record<string, string | undefined>;
};

/**
 * Spyda AI building a whole ebook or deck in Studio. The person picks how many
 * pages and how smart the writing is, sees the price and confirms; then
 *   1. "outline": one request plans every page (title and what goes on it)
 *      and one look for the whole document. Not charged.
 *   2. "pages": the app asks for the pages a few at a time. Each batch is
 *      charged (pages x the level's price, reserve_studio_build_credits) before
 *      the model runs and refunded if it fails, so a stopped build costs only
 *      the pages written.
 * The person also picks who builds it: GPT, Claude, or both, where GPT plans,
 * Claude writes and designs, and GPT checks and corrects every page.
 * The pages come back as ordinary Studio operations (addPage ...), checked and
 * applied by the app like any other Spyda AI change.
 */

export const STUDIO_LEVELS = {
  standard: { label: 'Standard', model: () => process.env.OPENAI_CHAT_MODEL || DEFAULT_OPENAI_TEXT_MODEL, effort: 'low' as const, credits: 5 },
  advanced: { label: 'Advanced', model: flagshipTextModel, effort: 'medium' as const, credits: 20 },
  expert: { label: 'Expert', model: flagshipTextModel, effort: 'high' as const, credits: 35 },
};
export type StudioLevel = keyof typeof STUDIO_LEVELS;
export type StudioEngine = 'gpt' | 'claude' | 'duo';
export const MAX_BUILD_PAGES = 50;
export const MAX_BATCH_PAGES = 6;

export type OutlinePage = { title: string; brief: string };
/** `source`: facts read from the websites in the request, carried with the outline so every batch has them. */
export type Outline = { title: string; look: string; pages: OutlinePage[]; source?: string };

type BuildCommon = { level: StudioLevel; engine: StudioEngine; topic: string; kind: 'ebook' | 'presentation'; pageSize: { width: number; height: number }; references: Reference[] };
export type OutlineInput = BuildCommon & { phase: 'outline'; pages: number };
/** `styleSample`: the template being replaced, when its look is wanted (no reference pictures). */
export type PagesInput = BuildCommon & { phase: 'pages'; outline: Outline; from: number; to: number; recent: unknown[]; styleSample: unknown[] };

const text = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);

export function readBuildInput(body: any): OutlineInput | PagesInput {
  const level = String(body?.level || '') as StudioLevel;
  if (!(level in STUDIO_LEVELS)) throw new HttpError(400, 'Pick how smart Spyda AI should be.');
  const engine: StudioEngine = body?.engine === 'claude' || body?.engine === 'duo' ? body.engine : 'gpt';
  const topic = text(body?.topic, 6000);
  if (!topic) throw new HttpError(400, 'Say what the document is about.');
  const kind = body?.kind === 'ebook' ? 'ebook' : 'presentation';
  const width = Math.max(200, Math.min(8000, Number(body?.pageSize?.width) || (kind === 'ebook' ? 1200 : 1920)));
  const height = Math.max(200, Math.min(8000, Number(body?.pageSize?.height) || (kind === 'ebook' ? 1800 : 1080)));
  const common = { level, engine, topic, kind, pageSize: { width, height }, references: readReferences(body?.references) } as const;

  if (body?.phase === 'outline') {
    const pages = Math.round(Number(body?.pages));
    if (!Number.isFinite(pages) || pages < 1 || pages > MAX_BUILD_PAGES) throw new HttpError(400, `Choose between 1 and ${MAX_BUILD_PAGES} pages.`);
    return { ...common, phase: 'outline', pages };
  }
  if (body?.phase !== 'pages') throw new HttpError(400, 'Unknown build step.');
  const outline = readOutline(body?.outline);
  const from = Math.round(Number(body?.from));
  const to = Math.round(Number(body?.to));
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 1 || to < from || to > outline.pages.length || to - from + 1 > MAX_BATCH_PAGES) {
    throw new HttpError(400, 'Those pages are not in the outline.');
  }
  const recent = Array.isArray(body?.recent) ? body.recent.slice(-2) : [];
  const styleSample = Array.isArray(body?.styleSample) ? body.styleSample.slice(0, 2) : [];
  if (JSON.stringify(recent).length + JSON.stringify(styleSample).length > 160_000) throw new HttpError(413, 'The last pages are too large to send.');
  return { ...common, phase: 'pages', outline, from, to, recent, styleSample };
}

/* ── websites named in the request ───────────────────────────────── */

const NOT_SITES = /\.(js|ts|tsx|jsx|md|pdf|png|jpe?g|gif|svg|webp|docx?|pptx?|xlsx?|csv|txt|json|html?)$/i;

/** Up to two website addresses in the request: full links, or bare domains like spyda.xyz. */
export function findLinks(topic: string): string[] {
  const found: string[] = [];
  for (const match of topic.matchAll(/\bhttps?:\/\/[^\s<>"'()]+|\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,12}(?:\/[^\s<>"'()]*)?/gi)) {
    const link = match[0].replace(/[.,;:!?]+$/, '');
    if (match.index && topic[match.index - 1] === '@') continue; // an email address or an @mention
    if (!/^https?:/i.test(link) && NOT_SITES.test(link.split('/')[0])) continue;
    if (!found.some(seen => seen.replace(/^https?:\/\//i, '') === link.replace(/^https?:\/\//i, ''))) found.push(link);
    if (found.length === 2) break;
  }
  return found;
}

/** What the websites say, as text for the planner: the content only (the look comes from the person's pictures or the plan). */
export async function readLinkedSites(topic: string, read: (url: string) => Promise<SiteFacts> = readWebsite) {
  const links = findLinks(topic);
  const parts = await Promise.all(links.map(async link => {
    try {
      const site = await read(link);
      return [
        `Website ${site.url} (read just now):`,
        `Name: ${site.name}`,
        site.title && `Page title: ${site.title}`,
        site.description && `Description: ${site.description}`,
        site.headings.length ? `Headings: ${site.headings.join(' / ')}` : '',
        `Page text:\n${site.text}`,
        // Its look, for when the person asks for the website's style or gave no reference pictures.
        site.colors.length ? `Brand colours in its CSS, most used first: ${site.colors.slice(0, 8).map(color => `${color.hex}${color.names.length ? ` (${color.names.slice(0, 2).join(', ')})` : ''}`).join('; ')}` : '',
        site.themeColor ? `Theme colour: ${site.themeColor}` : '',
        site.fonts.length ? `Fonts in its CSS, most used first: ${site.fonts.slice(0, 5).join(', ')}` : '',
      ].filter(Boolean).join('\n');
    } catch (error) {
      return `Website ${link}: could not be read (${error instanceof Error ? error.message : 'no answer'}).`;
    }
  }));
  return parts.join('\n\n').slice(0, 12_000);
}

/** The outline as the app sends it back (or as the model wrote it), trimmed and checked. */
export function readOutline(value: any): Outline {
  const pages = (Array.isArray(value?.pages) ? value.pages : [])
    .slice(0, MAX_BUILD_PAGES)
    .map((page: any) => ({ title: text(page?.title, 160), brief: text(page?.brief, 900) }))
    .filter((page: OutlinePage) => page.title);
  if (!pages.length) throw new HttpError(502, 'Spyda AI could not plan the pages. Nothing was charged; try again.');
  const source = text(value?.source, 12_000);
  return { title: text(value?.title, 160) || pages[0].title, look: text(value?.look, 900), pages, ...(source ? { source } : {}) };
}

const OUTLINE_SYSTEM = `You are Spyda AI, a senior editor and presentation designer. Plan a document before it is written.

Reply with JSON only:
{
  "title": "the document's title",
  "look": "one short style guide for the whole document: two fonts from (Space Grotesk, Montserrat, Inter, Poppins, DM Sans, Outfit, Playfair Display, Bebas Neue), a palette of two or three hex colours plus neutrals, background treatment, heading position, entrance effect and page transition",
  "pages": [ { "title": "page or slide title", "brief": "what this page says: its key points, facts, examples or story beat, in 1-3 sentences" } ],
  "question": ""
}

Rules:
- Exactly the number of pages asked for, in reading order: a title page first, then the content, then a closing page (summary, next steps or call to action).
- Pace it well: each page carries one idea; an ebook's chapters may span several pages ("Chapter 2: ... (continued)").
- Be specific to the subject: real points, numbers, examples and names where they help, never placeholders.
- Write in the language of the request.
- Content and look come from different places. The CONTENT (what the pages say) comes from the person's request, their documents and the website text given to you: a pitch deck for a project is about that project, its problem, product, market, traction, team and ask. The LOOK comes from the person's reference pictures, followed strictly: their exact palette as hex, font style, layout, imagery and mood, so every page looks and feels like them. Never fill the pages with the words of a reference picture or a template; those are design samples, unless the person says the picture is their content (notes, a document, a screenshot of their material).
- With no reference pictures, take the look from the website's brand colours when given, else choose one that suits the subject.
- Never invent facts about a real, named project, company, product or person. If the document is about one and you have no real facts about it (nothing in the request, the documents or the website text, or the website could not be read), return "pages": [] and put in "question" one short, friendly message saying what you could not find and asking for what you need (what it is and does, who it is for, the problem it solves, traction, team, what they are asking for), so the person can answer in one reply. Otherwise "question" is "". General subjects ("an ebook about saving money") never need a question.`;

export function buildOutlineMessages(input: OutlineInput, source = '') {
  const noun = input.kind === 'ebook' ? 'ebook pages' : 'presentation slides';
  const references = referencesBlock(input.references, 'Describe their design in the look so every page can match it.');
  const sites = source ? `\n\nWhat the websites in the request say (use it for the content):\n${source}` : '';
  return [
    { role: 'system', content: OUTLINE_SYSTEM },
    { role: 'user', content: userContent(`Plan ${input.pages} ${noun} (${input.pageSize.width} x ${input.pageSize.height} px) about:\n${input.topic}${sites}${references}`, input.references) },
  ];
}

/** The instruction for one batch, sent with Studio's usual system prompt. */
export function pagesInstruction(input: PagesInput) {
  const total = input.outline.pages.length;
  const noun = input.kind === 'ebook' ? 'page' : 'slide';
  const plan = input.outline.pages.map((page, index) => {
    const n = index + 1;
    const mark = n >= input.from && n <= input.to ? 'WRITE NOW' : n < input.from ? 'done' : 'later';
    return `${n}. [${mark}] ${page.title} — ${page.brief}`;
  }).join('\n');
  return [
    `You are building "${input.outline.title}", a ${total}-${noun} ${input.kind}, a few ${noun}s at a time. The person asked for: ${input.topic}`,
    `Style guide for every ${noun}: ${input.outline.look || 'choose one and keep it.'}`,
    input.outline.source ? `Facts about the subject, read from its website. Use them for the content, and invent nothing beyond them and the request:\n${input.outline.source}` : '',
    `The full plan:\n${plan}`,
    input.styleSample.length ? `"styleSample" in the document is the template the person chose: reuse its design (fonts, colours, backgrounds, layout, shapes) but none of its text.` : '',
    `Write ${noun}s ${input.from} to ${input.to} now: one "addPage" operation each, in order, with no "after" (they go at the end). The words come from the plan and the facts above; the design follows the style guide and the person's reference pictures strictly (their look and feel), never their sample text. Match the ${noun}s already written (the last ones are in the document). Do not change, delete or repeat any existing ${noun}. Write nothing for the ${noun}s marked done or later.`,
  ].filter(Boolean).join('\n\n');
}

/** Spyda's OpenAI call with the level's model and effort, JSON back. */
async function openAiJson(level: StudioLevel, messages: unknown[], key: string) {
  const { model, effort } = STUDIO_LEVELS[level];
  const name = model();
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: name, ...samplingFor(name, 0.5, effort), response_format: { type: 'json_object' }, messages }),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new HttpError(502, `OpenAI: ${err?.error?.message || 'Spyda AI is unavailable right now.'}`);
  }
  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) throw new HttpError(502, 'Spyda AI returned nothing.');
  return { content, model: name };
}

/** The same request to Claude, at the level's effort. */
async function claudeJson(input: BuildCommon, messages: any[], feature: string, client?: Anthropic) {
  try {
    const { text: content } = await askClaude({
      feature, messages, client, maxTokens: 48000,
      effort: STUDIO_LEVELS[input.level].effort,
      timeoutMs: input.engine === 'duo' ? 185_000 : undefined,
    });
    if (!content) throw new HttpError(502, 'Claude returned nothing.');
    return { content, model: 'claude' };
  } catch (error) { throw Number((error as any)?.status) && !(error instanceof HttpError) ? error : claudeProblem(error); }
}

/**
 * The plan, or a question when the document is about something Spyda has no
 * facts on (a named project with no details and no readable website).
 */
export async function planOutline(input: OutlineInput, key: string, readSites = readLinkedSites, client?: Anthropic): Promise<{ outline?: Outline; question?: string; model: string }> {
  const source = await readSites(input.topic);
  const { content, model } = input.engine === 'claude'
    ? await claudeJson(input, buildOutlineMessages(input, source), 'studio-plan', client)
    : await openAiJson(input.level, buildOutlineMessages(input, source), key);
  let parsed: any;
  try { parsed = JSON.parse(content.slice(content.indexOf('{'), content.lastIndexOf('}') + 1)); } catch { throw new HttpError(502, 'Spyda AI could not plan the pages. Nothing was charged; try again.'); }
  const question = text(parsed?.question, 1200);
  if (question && !(Array.isArray(parsed?.pages) && parsed.pages.length)) return { question, model };
  const outline = readOutline({ ...parsed, source });
  // Exactly the number asked for: extra pages are dropped; a short plan is padded with closing pages.
  outline.pages = outline.pages.slice(0, input.pages);
  while (outline.pages.length < input.pages) outline.pages.push({ title: `${outline.title} (continued)`, brief: 'Continue the topic with the next most useful point.' });
  return { outline, model };
}

/** What a page is worth, to count free use against the daily limit while Spyda is free. The database keeps the real prices. */
const PAGE_WORTH: Record<string, number> = {
  standard: 5, advanced: 20, expert: 35,
  'claude-standard': 40, 'claude-advanced': 55, 'claude-expert': 85,
  'review-standard': 10, 'review-advanced': 15, 'review-expert': 60,
};

/** `price`: 'standard' for GPT, 'claude-standard' for Claude, 'review-standard' for GPT checking Claude's pages. */
export async function reserveStudioCredits(userId: string, price: string, pages: number): Promise<GenerationCharge> {
  if (isFreePeriod()) return reserveFree(userId, `studio-${price}`, (PAGE_WORTH[price] ?? 85) * pages);
  const { data, error } = await billingDb().rpc('reserve_studio_build_credits', { p_user_id: userId, p_level: price, p_pages: pages });
  if (error) {
    const message = String(error.message || '');
    if (error.code === 'P0001' || /not enough/i.test(message)) throw new HttpError(402, 'Not enough Spyda credits for these pages. Top up your wallet and continue.');
    if (/reserve_studio_build_credits/.test(message) && /does not exist|could not find/i.test(message)) throw new HttpError(503, 'Paid ebook and slide building is not switched on yet (the studio build price migration has not been applied).');
    if (error.code === '22023' && price.includes('-')) throw new HttpError(503, 'Building with Claude is not switched on yet (the Claude studio prices migration has not been applied). GPT still works.');
    throw new HttpError(500, 'Spyda could not charge credits for these pages.');
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.charge_id) throw new HttpError(500, 'Spyda could not charge credits for these pages.');
  return { chargeId: String(row.charge_id), creditsCharged: Number(row.credits_charged || 0), tokensAwarded: Number(row.tokens_awarded || 0), walletBalance: Number(row.wallet_balance || 0) };
}

/**
 * Takes the credits for one batch. Claude on the person's own key costs only
 * Spyda's 10-credit fee, and still runs when the wallet cannot cover it.
 */
async function reserveBatch(userId: string, input: PagesInput, ownKey: boolean) {
  const count = input.to - input.from + 1;
  if (input.engine === 'gpt') return { writing: await reserveStudioCredits(userId, input.level, count), review: null };
  const writing = ownKey
    ? await reserveGenerationCredits(userId, 'claude-key', false).catch(error => { if (error instanceof HttpError && error.status === 402) return null; throw error; })
    : await reserveStudioCredits(userId, `claude-${input.level}`, count);
  if (input.engine === 'claude') return { writing, review: null };
  try {
    return { writing, review: await reserveStudioCredits(userId, `review-${input.level}`, count) };
  } catch (error) {
    if (writing) await refundGenerationCredits(writing.chargeId);
    throw error;
  }
}

/** Both charges of a batch as one, for the app's receipt. */
function together(writing: GenerationCharge | null, review: GenerationCharge | null): GenerationCharge | null {
  if (!writing || !review) return writing ?? review;
  return { chargeId: writing.chargeId, creditsCharged: writing.creditsCharged + review.creditsCharged, tokensAwarded: writing.tokensAwarded + review.tokensAwarded, walletBalance: review.walletBalance };
}

/** One batch of pages: charged first, refunded if the model fails or writes no page. */
export async function writePages(userId: string, input: PagesInput, key: string, req?: any): Promise<{ result: AssistResult & { reviewed?: boolean }; charge: GenerationCharge | null; model: string }> {
  const count = input.to - input.from + 1;
  const { writing, review } = await reserveBatch(userId, input, Boolean(claudeKeyFrom(req)));
  try {
    const messages = buildAssistMessages({
      surface: 'studio',
      instruction: pagesInstruction(input),
      document: { kind: input.kind, title: input.outline.title, pageSize: input.pageSize, pagesSoFar: input.from - 1, lastPages: input.recent, ...(input.styleSample.length ? { styleSample: input.styleSample } : {}) },
      references: input.references,
    });
    const { content, model } = input.engine === 'gpt'
      ? await openAiJson(input.level, messages, key)
      : await claudeJson(input, messages, 'studio-build', claudeClientFor(req));
    const result: AssistResult & { reviewed?: boolean } = readAssistReply(content);
    // Only new pages: nothing written earlier can be changed by a batch.
    result.operations = result.operations.filter((op: any) => op && op.op === 'addPage').slice(0, count);
    if (!result.operations.length) throw new HttpError(502, 'Spyda AI wrote no pages this time. Those credits were refunded; try again.');
    if (!review) return { result, charge: writing, model };
    try {
      const { operations } = await reviewOperations({ messages, operations: result.operations, references: input.references }, key, input.level === 'expert' ? flagshipTextModel() : STUDIO_LEVELS.standard.model(), input.level === 'expert' ? 'medium' : 'low');
      return { result: { ...result, operations, reviewed: true }, charge: together(writing, review), model };
    } catch (error) {
      // Claude's pages are good to use as they are; only the check is given back.
      console.warn('[studio-build] review skipped:', error instanceof Error ? error.message : error);
      await refundGenerationCredits(review.chargeId);
      return { result: { ...result, reviewed: false }, charge: writing, model };
    }
  } catch (raw) {
    for (const charge of [writing, review]) if (charge) await refundGenerationCredits(charge.chargeId);
    const explained = explainClaudeKeyError(req, raw);
    // A reply that was not valid JSON, or a provider's own error, in plain words.
    const error = explained instanceof HttpError ? explained : raw instanceof SyntaxError ? new HttpError(502, 'Spyda AI sent back pages it had not finished.') : input.engine === 'gpt' ? raw : claudeProblem(raw);
    if (error instanceof HttpError && !/refunded/i.test(error.message)) throw new HttpError(error.status, `${error.message} Those credits were refunded.`);
    throw error;
  }
}
