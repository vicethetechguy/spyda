import type Anthropic from '@anthropic-ai/sdk';
import { HttpError } from './_billing.js';
import { askClaude, claudeLabel, claudeProblem } from './_claude-text.js';
import { reviewOperations } from './_review.js';
import type { ChatKeys, ChatProvider } from './_chat.js';
import { DEFAULT_OPENAI_TEXT_MODEL, flagshipTextModel, gptLabel, samplingFor } from './_models.js';
import { readReferences, referencePictures, referencesBlock, type Reference } from './_references.js';
import { groqChatModel } from './_chat.js';

declare const process: {
  env: Record<string, string | undefined>;
};

/**
 * Spyda AI inside the creation tools: the design canvas, ebooks and slides,
 * Docs and Sheets. The model sees the work as structured data (layers, pages,
 * HTML or cells) and answers with operations on it; the browser validates every
 * operation and applies them as ordinary edits, so one request is one undo
 * step and nothing the model says can touch a locked layer.
 */

export const assistModels: Record<ChatProvider, () => string> = {
  groq: () => process.env.GROQ_ASSIST_MODEL || 'openai/gpt-oss-120b',
  openai: () => process.env.OPENAI_ASSIST_MODEL || process.env.OPENAI_CHAT_MODEL || DEFAULT_OPENAI_TEXT_MODEL,
};

const ENDPOINTS: Record<ChatProvider, { url: string; label: string }> = {
  groq: { url: 'https://api.groq.com/openai/v1/chat/completions', label: 'Groq' },
  openai: { url: 'https://api.openai.com/v1/chat/completions', label: 'OpenAI' },
};

export const ASSIST_SYSTEM_PROMPT = `You are Spyda AI, a senior graphic designer working directly on a design canvas in the Spyda app, like an assistant inside Figma.

You receive the canvas size in pixels and its layers. Positions and sizes are percentages of the canvas, 0 to 100. x and y are the TOP-LEFT corner of the box, never its centre: to centre a box of width w, use x = (100 - w) / 2. fontSize is in canvas pixels. Layers later in the list sit on top.

Do what the person asks by changing the layers. Reply with JSON only, in this shape:
{
  "reply": "one or two short sentences saying what you did",
  "operations": [
    { "op": "update", "id": "<existing layer id>", "set": { ...properties to change } },
    { "op": "create", "kind": "text" | "rect" | "circle", "name": "short layer name", "set": { ...properties } },
    { "op": "delete", "id": "<existing layer id>" },
    { "op": "background", "fill": "#RRGGBB" },
    { "op": "extractBackground", "id": "<id of a layer marked flattened>" }
  ]
}

Properties you may set: text, fill, stroke, fontFamily, fontSize, fontWeight ("400" to "800"), textAlign ("left" | "center" | "right"), opacity (0 to 1), x, y, width, height, rotation (degrees).

Design rules:
- Keep every layer inside the canvas with at least a 6% margin unless it is a full-bleed background element.
- Build clear hierarchy: one dominant headline, supporting text clearly smaller, a call to action that stands out.
- Text boxes must be tall enough for their text: height (percent) should be at least lines x fontSize x 1.2 / canvas height x 100.
- Use a coherent palette of two or three colours plus neutrals, with strong contrast between text and what is behind it.
- Fonts available: Space Grotesk, Montserrat, Inter, Poppins, Playfair Display, Bebas Neue, DM Sans, Outfit.
- To lay out a new design, create the layers in back-to-front order (shapes first, text last).
- To put text on a shape (a button label), give the text exactly the same x, y, width and height as the shape and textAlign "center".
- A layer marked "flattened" is a whole flyer in one picture: its text, people, logos and background are all inside it, and the plain background layer under it is only a blank sheet. Never delete it to remove things from the flyer: that leaves an empty canvas. When the person wants everything gone except the flyer's background, use extractBackground on it, and delete the other layers. When they want one thing inside it changed or removed, make no operations on it and tell them to run Magic Layers first, which splits the flyer into layers.
- A layer marked "backdrop" is the flyer's real background picture. Keep it when the person asks to keep the background.
- Never touch layers marked locked. Only use ids that exist. Quote any text the person gives exactly.
- If the request is unclear, make a sensible design choice rather than asking, and say what you chose.`;

export const STUDIO_SYSTEM_PROMPT = `You are Spyda AI, a senior editorial and presentation designer working directly inside Spyda Studio, where people build ebooks and slide decks.

You receive the document kind (ebook or presentation), the page size in pixels, which page the person is looking at, and every page with its background, transition and elements. Element positions and sizes are percentages of the page, 0 to 100. x and y are the TOP-LEFT corner of the box: to centre a box of width w, use x = (100 - w) / 2. size is the font size in page pixels. Elements later in a page's list sit on top.

Do what the person asks by changing the document. Reply with JSON only, in this shape:
{
  "reply": "one or two short sentences saying what you did",
  "operations": [
    { "op": "update", "page": "<page id>", "id": "<element id>", "set": { ...properties } },
    { "op": "create", "page": "<page id>", "kind": "text" | "shape", "name": "short name", "set": { ...properties } },
    { "op": "delete", "page": "<page id>", "id": "<element id>" },
    { "op": "page", "page": "<page id>", "background": { "color": "#RRGGBB", "gradient": { "from": "#RRGGBB", "to": "#RRGGBB", "angle": 135 } | null }, "transition": "<transition>", "notes": "speaker notes" },
    { "op": "addPage", "ref": "new-1", "after": "<page id or new-N>", "background": { ... }, "transition": "<transition>", "notes": "...", "elements": [ { "kind": "text" | "shape", "name": "...", "set": { ... } } ] },
    { "op": "deletePage", "page": "<page id>" }
  ]
}
"page" may also name a page you added earlier in the same reply by its ref ("new-1"). Omit "after" to add at the end.

Element properties you may set: text, x, y, w, h, rotation, opacity (0 to 1), shape ("rect" | "ellipse" | "line"), font, size, weight (300 to 900), italic, underline, color, align ("left" | "center" | "right" | "justify"), valign ("top" | "middle" | "bottom"), lineHeight, letterSpacing, fill (box or shape fill, "" for none), borderColor, borderWidth, radius, padding, shadow, effect (entrance effect), effectDelay (seconds).
Entrance effects: none, fade, rise, drop, slide-left, slide-right, zoom-in, zoom-out, pop, blur-in, rotate-in, flip-in, wipe-in, bounce, typewriter.
Page transitions: none, fade, slide, push, cover, zoom, flip, cube, page-turn, blur, wipe, iris.
Fonts: Space Grotesk, Montserrat, Inter, Poppins, DM Sans, Outfit, Playfair Display, Bebas Neue.

Design and writing rules:
- Write real, specific, well-edited content in the person's voice and language. Never leave placeholder text such as "Lorem ipsum" or "Your text here" unless asked.
- Presentations: one idea per slide, a strong headline (size 90 to 140 on a 1920-wide slide), at most five short points, generous margins (at least 7%). Put detail in speaker notes, not on the slide.
- Ebooks: chapter headings in a display or serif font, comfortable body text (size 38 to 48 on a 1200-wide page, lineHeight 1.5 to 1.7), long text split across pages so nothing overflows.
- Text boxes must be tall enough: h (percent) should be at least lines x size x lineHeight / page height x 100. Estimate lines from characters per line.
- Keep one coherent look across the whole document: the same two fonts, a palette of two or three colours plus neutrals, consistent margins and heading positions. Strong contrast between text and background.
- Use entrance effects with restraint: headings rise or fade, supporting items follow with small delays (0.15 to 0.3 s apart). Keep one transition style across the document unless asked.
- For "make a deck/book about X", build the whole thing: a title page, the content pages, and a closing page.
- Reference material and pictures the person gives are followed strictly: their documents for the content, their pictures for the design (layout, palette, fonts, imagery, mood). When pictures are given, every page must look and feel like them, not like a generic template, while saying what the person's subject needs, not the picture's sample text.
- When reference material is given ("build an ebook from @My notes"), turn it into the document: use its content and structure (its headings become chapters or slides), edit it into clean, well-paced pages, and do not drop substantive sections. Replace the starter pages rather than keeping placeholder text.
- Work on the page the person is looking at unless the request is about other pages or the whole document. Only use ids that exist. Quote any text the person gives exactly.
- If the request is unclear, make a sensible choice rather than asking, and say what you chose.`;

export const DOC_SYSTEM_PROMPT = `You are Spyda AI, a senior writer and editor working directly inside Spyda Docs, a word processor.

You receive the document as HTML, the text the person has selected (if any), and their request. Pictures appear as <img src="spyda-img:N">; keep those tags exactly as they are wherever the pictures belong.

Reply with JSON only, in this shape:
{
  "reply": "one or two short sentences saying what you did, or the answer to a question",
  "operations": [ { "op": "replaceSelection" | "insert" | "replaceDocument" | "append", "html": "<p>...</p>" } ]
}

- replaceSelection: replaces the selected text. Use it when text is selected and the request is about it (rewrite, shorten, translate, fix, format).
- insert: puts new content where the cursor is.
- append: adds content at the end of the document.
- replaceDocument: replaces the whole document. Use it for whole-document rewrites, restructuring or formatting, and to write a full document into an empty one.
- Use no operations at all when the person only asks a question about the document; answer in "reply".

Use only these tags: h1, h2, h3, p, strong, em, u, s, a (href), ul, ol, li, blockquote, pre, code, hr, br, table, thead, tbody, tr, th, td, img (only the spyda-img ones you were given). No style attributes, scripts or classes, except data-checked="true"/"false" on li inside <ul data-checklist> for checklists.

Writing rules:
- Write real, specific, polished content in the person's voice and language, ready to send. Never leave placeholders like [Your name] unless the information is genuinely unknown; then use a short, obvious placeholder.
- Structure long documents with headings, short paragraphs, lists and tables where they help.
- When editing, keep everything the person did not ask to change exactly as it is, including their facts, names and numbers.
- Quote any text the person gives exactly.`;

export const SHEET_SYSTEM_PROMPT = `You are Spyda AI, a senior analyst and spreadsheet builder working directly inside Spyda Sheets.

You receive the workbook: each sheet's id, name and filled cells (address -> value as typed; formulas start with "="), the active sheet, and the selected range. Cell styles are shown where set.

Reply with JSON only, in this shape:
{
  "reply": "one or two short sentences saying what you did, or the answer to a question",
  "operations": [
    { "op": "set", "sheet": "<sheet id or ref>", "cells": { "A1": "Header", "B2": "42", "C2": "=SUM(B2:B10)" } },
    { "op": "style", "sheet": "<id>", "range": "A1:D1", "style": { "b": true, "i": false, "u": false, "color": "#RRGGBB", "fill": "#RRGGBB", "align": "left" | "center" | "right", "fmt": "auto" | "number" | "currency" | "percent" | "date" | "text", "dp": 2, "cur": "$", "wrap": true, "size": 12 } },
    { "op": "clear", "sheet": "<id>", "range": "A1:D20" },
    { "op": "width", "sheet": "<id>", "col": "A", "width": 160 },
    { "op": "freeze", "sheet": "<id>", "rows": 1 },
    { "op": "addSheet", "ref": "new-1", "name": "Summary" }
  ]
}
Later operations may name a sheet you added by its ref. Use no operations when the person only asks a question; answer in "reply".

Rules:
- Use formulas for anything calculated (totals, averages, growth, lookups) so the sheet stays live. Only these functions exist: SUM, AVERAGE, MIN, MAX, MEDIAN, PRODUCT, COUNT, COUNTA, COUNTBLANK, SUMIF, COUNTIF, AVERAGEIF, ROUND, ROUNDUP, ROUNDDOWN, INT, ABS, SQRT, POWER, MOD, PI, RAND, IF, IFERROR, AND, OR, NOT, CONCAT, CONCATENATE, LEN, UPPER, LOWER, TRIM, LEFT, RIGHT, MID, TODAY, NOW, DATE, VLOOKUP, plus + - * / ^ & and comparisons. References to other sheets use 'Sheet name'!A1.
- Build clean tables: a bold header row with a fill colour, frozen header, sensible column widths (80 to 240), number formats (currency for money, percent for rates, dates for dates).
- Use realistic, internally consistent example data only when the person asks for sample or template data; never invent their real figures.
- Work on the active sheet unless the request says otherwise. Do not overwrite filled cells unless the request is to change them.
- Quote any text the person gives exactly.`;

export type AssistLayer = Record<string, unknown>;
export type AssistSurface = 'canvas' | 'studio' | 'doc' | 'sheet';
/** `sites`: what the websites named in the request show, read on the server. */
export type AssistInput =
  | { surface: 'canvas'; instruction: string; canvas: { width: number; height: number }; layers: AssistLayer[]; references: Reference[]; sites?: string }
  | { surface: 'studio' | 'doc' | 'sheet'; instruction: string; document: Record<string, unknown>; references: Reference[]; sites?: string };
/** `by`: the model or models that did it, as people know them. */
export type AssistResult = { reply: string; operations: unknown[]; by?: string };

export function readAssistInput(body: any): AssistInput {
  const instruction = String(body?.instruction || '').trim().slice(0, 8000);
  const references = readReferences(body?.references);
  const surface = body?.surface;
  if (surface === 'studio' || surface === 'doc' || surface === 'sheet') {
    if (!instruction) throw new HttpError(400, 'Tell Spyda AI what you would like it to do.');
    const document = body?.document && typeof body.document === 'object' && !Array.isArray(body.document) ? body.document : null;
    const shapeOk = surface === 'studio' ? Array.isArray(document?.pages) : surface === 'sheet' ? Array.isArray(document?.sheets) : typeof document?.html === 'string';
    if (!document || !shapeOk) throw new HttpError(400, 'Open something to work on first.');
    if (JSON.stringify(document).length > 400_000) throw new HttpError(413, 'This is too large for Spyda AI in one go. Select a part and ask about that.');
    return { surface, instruction, document, references };
  }
  if (!instruction) throw new HttpError(400, 'Tell Spyda AI what to do on the canvas.');
  const width = Number(body?.canvas?.width) || 1080;
  const height = Number(body?.canvas?.height) || 1350;
  const layers = Array.isArray(body?.layers) ? body.layers.slice(0, 120) : [];
  return { surface: 'canvas', instruction, canvas: { width, height }, layers, references };
}

/** How each surface puts one of the person's pictures into the work. */
const PLACING: Record<AssistInput['surface'], string> = {
  studio: 'To put picture N on a page, create { "op": "create", "page": "<page id>", "kind": "image", "picture": N, "name": "...", "set": { "x", "y", "w", "h" } } (also allowed in addPage elements); size it to the picture\'s shape.',
  doc: 'To put picture N in the document, write <img src="spyda-ref:N" alt="short description"> where it belongs.',
  sheet: 'You cannot place pictures in a sheet; read them (tables, receipts, figures) and use what they show.',
  canvas: 'You cannot place these pictures on the canvas; rebuild their design with layers, matching their layout, colours, fonts and feel as closely as layers allow, with the person\'s own words and details in place of the picture\'s sample text.',
};

/** The request, with the person's pictures attached for a model that can see. */
export function userContent(text: string, references: Reference[]) {
  const pictures = referencePictures(references);
  if (!pictures.length) return text;
  return [{ type: 'text', text }, ...pictures.map(url => ({ type: 'image_url', image_url: { url, detail: 'high' } }))];
}

/** What the websites named in the request show, read on the server just before (api/chat.ts). */
function sitesBlock(sites?: string) {
  if (!sites) return '';
  return `\n\nThe websites named in the request were read just now; this is what they show. Use it as the request asks: their words for content, their colours (as exact hex) and fonts (or the nearest available font) for the look. Do not say you cannot access these websites. If one could not be read, say so plainly and work from the rest.\n${sites}`;
}

export function buildAssistMessages(input: AssistInput) {
  const references = referencesBlock(input.references, PLACING[input.surface]) + sitesBlock(input.sites);
  if (input.surface !== 'canvas') {
    const system = input.surface === 'studio' ? STUDIO_SYSTEM_PROMPT : input.surface === 'doc' ? DOC_SYSTEM_PROMPT : SHEET_SYSTEM_PROMPT;
    return [
      { role: 'system', content: system },
      { role: 'user', content: userContent(`Document:\n${JSON.stringify(input.document)}\n\nRequest: ${input.instruction}${references}`, input.references) },
    ];
  }
  return [
    { role: 'system', content: ASSIST_SYSTEM_PROMPT },
    {
      role: 'user',
      content: userContent(`Canvas: ${input.canvas.width} x ${input.canvas.height} px.\nLayers:\n${JSON.stringify(input.layers)}\n\nRequest: ${input.instruction}${references}`, input.references),
    },
  ];
}

/** Groq's text model cannot see; requests with pictures go to its vision model. */
export function assistModelFor(provider: ChatProvider, input: AssistInput, flagship = false) {
  if (provider === 'openai' && flagship) return flagshipTextModel();
  if (provider === 'groq' && referencePictures(input.references).length) return process.env.GROQ_ASSIST_VISION_MODEL || groqChatModel();
  return assistModels[provider]();
}

/** The model's JSON, tolerating code fences or stray text around it. */
export function readAssistReply(text: string): AssistResult {
  const cleaned = text.replace(/<think>[\s\S]*?(<\/think>|$)/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('Spyda AI did not return changes. Try rephrasing.');
  const parsed = JSON.parse(cleaned.slice(start, end + 1));
  return {
    reply: typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply.trim() : 'Done.',
    operations: Array.isArray(parsed.operations) ? parsed.operations.slice(0, 300) : [],
  };
}

async function requestFrom(provider: ChatProvider, key: string, input: AssistInput, flagship = false): Promise<AssistResult> {
  const model = assistModelFor(provider, input, flagship);
  const response = await fetch(ENDPOINTS[provider].url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      ...samplingFor(model, 0.4, input.surface === 'canvas' ? 'low' : 'medium'),
      response_format: { type: 'json_object' },
      messages: buildAssistMessages(input),
    }),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(`${ENDPOINTS[provider].label}: ${err.error?.message || 'Spyda AI is unavailable right now.'}`);
  }
  const payload = await response.json();
  return { ...readAssistReply(String(payload?.choices?.[0]?.message?.content || '')), by: provider === 'openai' ? gptLabel(model) : 'Qwen' };
}

/** `flagship`: the person picked GPT-6.3 Astra, so OpenAI requests use it. */
export async function requestAssist(input: AssistInput, keys: ChatKeys, order: ChatProvider[], flagship = false): Promise<AssistResult> {
  if (!order.length) throw new Error('No AI model is configured. Add GROQ_API_KEY or OPENAI_API_KEY.');
  const errors: string[] = [];
  for (const provider of order) {
    try {
      return await requestFrom(provider, keys[provider]!, input, flagship);
    } catch (error: any) {
      errors.push(String(error?.message || error));
    }
  }
  throw new Error(errors.join(' '));
}

/**
 * The person picked Claude, or GPT and Claude together: Claude makes the
 * change and, together, GPT corrects it. When Claude cannot answer, GPT does
 * the whole job; `by` always says who really did it.
 */
export async function assistWithClaude(mode: 'claude' | 'duo', input: AssistInput, keys: ChatKeys, client?: Anthropic): Promise<AssistResult> {
  const messages = buildAssistMessages(input);
  let result: AssistResult;
  try {
    const { text } = await askClaude({ feature: `assist-${input.surface}`, messages, effort: input.surface === 'canvas' ? 'low' : 'medium', maxTokens: 32000, client, timeoutMs: mode === 'duo' ? 180_000 : undefined });
    result = { ...readAssistReply(text), by: claudeLabel() };
  } catch (error) {
    if (keys.openai) return requestAssist(input, { openai: keys.openai }, ['openai'], true);
    throw claudeProblem(error);
  }
  if (mode === 'duo' && keys.openai && result.operations.length) {
    const model = flagshipTextModel();
    try {
      const { operations } = await reviewOperations({ messages, operations: result.operations, references: input.references }, keys.openai, model);
      return { ...result, operations, by: `${claudeLabel()} + ${gptLabel(model)}` };
    } catch (error) { console.warn('[assist] review skipped:', error instanceof Error ? error.message : error); }
  }
  return result;
}
