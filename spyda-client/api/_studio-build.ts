import { HttpError, billingDb, refundGenerationCredits, type GenerationCharge } from './_billing.js';
import { buildAssistMessages, readAssistReply, userContent, type AssistResult } from './_assist.js';
import { DEFAULT_OPENAI_TEXT_MODEL, flagshipTextModel, samplingFor } from './_models.js';
import { readReferences, referencesBlock, type Reference } from './_references.js';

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
 * The pages come back as ordinary Studio operations (addPage ...), checked and
 * applied by the app like any other Spyda AI change.
 */

export const STUDIO_LEVELS = {
  standard: { label: 'Standard', model: () => process.env.OPENAI_CHAT_MODEL || DEFAULT_OPENAI_TEXT_MODEL, effort: 'low' as const, credits: 5 },
  advanced: { label: 'Advanced', model: flagshipTextModel, effort: 'medium' as const, credits: 20 },
  expert: { label: 'Expert', model: flagshipTextModel, effort: 'high' as const, credits: 35 },
};
export type StudioLevel = keyof typeof STUDIO_LEVELS;
export const MAX_BUILD_PAGES = 50;
export const MAX_BATCH_PAGES = 6;

export type OutlinePage = { title: string; brief: string };
export type Outline = { title: string; look: string; pages: OutlinePage[] };

type BuildCommon = { level: StudioLevel; topic: string; kind: 'ebook' | 'presentation'; pageSize: { width: number; height: number }; references: Reference[] };
export type OutlineInput = BuildCommon & { phase: 'outline'; pages: number };
export type PagesInput = BuildCommon & { phase: 'pages'; outline: Outline; from: number; to: number; recent: unknown[] };

const text = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);

export function readBuildInput(body: any): OutlineInput | PagesInput {
  const level = String(body?.level || '') as StudioLevel;
  if (!(level in STUDIO_LEVELS)) throw new HttpError(400, 'Pick how smart Spyda AI should be.');
  const topic = text(body?.topic, 6000);
  if (!topic) throw new HttpError(400, 'Say what the document is about.');
  const kind = body?.kind === 'ebook' ? 'ebook' : 'presentation';
  const width = Math.max(200, Math.min(8000, Number(body?.pageSize?.width) || (kind === 'ebook' ? 1200 : 1920)));
  const height = Math.max(200, Math.min(8000, Number(body?.pageSize?.height) || (kind === 'ebook' ? 1800 : 1080)));
  const common = { level, topic, kind, pageSize: { width, height }, references: readReferences(body?.references) } as const;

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
  if (JSON.stringify(recent).length > 120_000) throw new HttpError(413, 'The last pages are too large to send.');
  return { ...common, phase: 'pages', outline, from, to, recent };
}

/** The outline as the app sends it back (or as the model wrote it), trimmed and checked. */
export function readOutline(value: any): Outline {
  const pages = (Array.isArray(value?.pages) ? value.pages : [])
    .slice(0, MAX_BUILD_PAGES)
    .map((page: any) => ({ title: text(page?.title, 160), brief: text(page?.brief, 900) }))
    .filter((page: OutlinePage) => page.title);
  if (!pages.length) throw new HttpError(502, 'Spyda AI could not plan the pages. Nothing was charged; try again.');
  return { title: text(value?.title, 160) || pages[0].title, look: text(value?.look, 900), pages };
}

const OUTLINE_SYSTEM = `You are Spyda AI, a senior editor and presentation designer. Plan a document before it is written.

Reply with JSON only:
{
  "title": "the document's title",
  "look": "one short style guide for the whole document: two fonts from (Space Grotesk, Montserrat, Inter, Poppins, DM Sans, Outfit, Playfair Display, Bebas Neue), a palette of two or three hex colours plus neutrals, background treatment, heading position, entrance effect and page transition",
  "pages": [ { "title": "page or slide title", "brief": "what this page says: its key points, facts, examples or story beat, in 1-3 sentences" } ]
}

Rules:
- Exactly the number of pages asked for, in reading order: a title page first, then the content, then a closing page (summary, next steps or call to action).
- Pace it well: each page carries one idea; an ebook's chapters may span several pages ("Chapter 2: ... (continued)").
- Be specific to the topic: real points, numbers, examples and names where they help, never placeholders.
- Write in the language of the request.
- Reference material and pictures the person gives are the brief and must be followed strictly. Build the pages from their content and structure. When pictures are given, write the look from what they show (their exact palette as hex, their font style, layout, imagery and mood) so every page looks and feels like them; never fall back to a generic style.`;

export function buildOutlineMessages(input: OutlineInput) {
  const noun = input.kind === 'ebook' ? 'ebook pages' : 'presentation slides';
  const references = referencesBlock(input.references, 'Describe their design in the look so every page can match it.');
  return [
    { role: 'system', content: OUTLINE_SYSTEM },
    { role: 'user', content: userContent(`Plan ${input.pages} ${noun} (${input.pageSize.width} x ${input.pageSize.height} px) about:\n${input.topic}${references}`, input.references) },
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
    `The full plan:\n${plan}`,
    `Write ${noun}s ${input.from} to ${input.to} now: one "addPage" operation each, in order, with no "after" (they go at the end), complete content and design, following the plan, the style guide and the person's reference material and pictures strictly (their content, their look and their feel), so they match the ${noun}s already written (the last ones are in the document). Do not change, delete or repeat any existing ${noun}. Write nothing for the ${noun}s marked done or later.`,
  ].join('\n\n');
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

export async function planOutline(input: OutlineInput, key: string) {
  const { content, model } = await openAiJson(input.level, buildOutlineMessages(input), key);
  let parsed: unknown;
  try { parsed = JSON.parse(content.slice(content.indexOf('{'), content.lastIndexOf('}') + 1)); } catch { throw new HttpError(502, 'Spyda AI could not plan the pages. Nothing was charged; try again.'); }
  const outline = readOutline(parsed);
  // Exactly the number asked for: extra pages are dropped; a short plan is padded with closing pages.
  outline.pages = outline.pages.slice(0, input.pages);
  while (outline.pages.length < input.pages) outline.pages.push({ title: `${outline.title} (continued)`, brief: 'Continue the topic with the next most useful point.' });
  return { outline, model };
}

export async function reserveStudioCredits(userId: string, level: StudioLevel, pages: number): Promise<GenerationCharge> {
  const { data, error } = await billingDb().rpc('reserve_studio_build_credits', { p_user_id: userId, p_level: level, p_pages: pages });
  if (error) {
    const message = String(error.message || '');
    if (error.code === 'P0001' || /not enough/i.test(message)) throw new HttpError(402, 'Not enough Spyda credits for these pages. Top up your wallet and continue.');
    if (/reserve_studio_build_credits/.test(message) && /does not exist|could not find/i.test(message)) throw new HttpError(503, 'Paid ebook and slide building is not switched on yet (the studio build price migration has not been applied).');
    throw new HttpError(500, 'Spyda could not charge credits for these pages.');
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.charge_id) throw new HttpError(500, 'Spyda could not charge credits for these pages.');
  return { chargeId: String(row.charge_id), creditsCharged: Number(row.credits_charged || 0), tokensAwarded: Number(row.tokens_awarded || 0), walletBalance: Number(row.wallet_balance || 0) };
}

/** One batch of pages: charged first, refunded if the model fails or writes no page. */
export async function writePages(userId: string, input: PagesInput, key: string): Promise<{ result: AssistResult; charge: GenerationCharge; model: string }> {
  const count = input.to - input.from + 1;
  const charge = await reserveStudioCredits(userId, input.level, count);
  try {
    const messages = buildAssistMessages({
      surface: 'studio',
      instruction: pagesInstruction(input),
      document: { kind: input.kind, title: input.outline.title, pageSize: input.pageSize, pagesSoFar: input.from - 1, lastPages: input.recent },
      references: input.references,
    });
    const { content, model } = await openAiJson(input.level, messages, key);
    const result = readAssistReply(content);
    const added = result.operations.filter((op: any) => op && op.op === 'addPage').length;
    if (!added) throw new HttpError(502, 'Spyda AI wrote no pages this time. Those credits were refunded; try again.');
    // Only new pages: nothing written earlier can be changed by a batch.
    result.operations = result.operations.filter((op: any) => op && op.op === 'addPage').slice(0, count);
    return { result, charge, model };
  } catch (error) {
    await refundGenerationCredits(charge.chargeId);
    if (error instanceof HttpError && !/refunded/i.test(error.message)) throw new HttpError(error.status, `${error.message} Those credits were refunded.`);
    throw error;
  }
}
