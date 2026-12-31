import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { HttpError } from './_billing.js';
import { missedSchema, recordClaudeUsage } from './_claude-usage.js';
import { VIDEO_AI_FALLBACK_BETA, VIDEO_AI_MODEL } from './_video-ai.js';

/**
 * Spyda AI on the video studio's other pages (Color, Sound, Photo, Export,
 * Media, Mixer). The person says what they want; Claude returns a plan in
 * the page's own terms (the same settings the page's controls set); the app
 * shows it and applies it only when the person says so.
 *
 * Every plan gives full values for what it touches (not differences), so the
 * app can apply it directly and undo it by putting the old values back.
 */

export const ASSIST_PAGES = ['color', 'sound', 'photo', 'export', 'media', 'mixer'] as const;
export type AssistPage = (typeof ASSIST_PAGES)[number];

const GRADE_KEYS = ['exposure', 'brightness', 'contrast', 'saturation', 'vibrance', 'temperature', 'tint', 'highlights', 'shadows', 'vignette', 'fade', 'hue'] as const;
const ADJUST_KEYS = ['brightness', 'contrast', 'highlights', 'shadows', 'saturation', 'vibrance', 'warmth', 'tint', 'sharpen', 'blur', 'vignette', 'fade', 'grain'] as const;
const PHOTO_FILTER_IDS = ['none', 'vivid', 'warm', 'cool', 'mono', 'noir', 'vintage', 'matte', 'drama', 'airy', 'pop', 'custom'] as const;
const PHOTO_ASPECTS = ['keep', 'free', 'original', '1:1', '4:5', '9:16', '16:9', '3:2'] as const;
const FORMAT_IDS = ['landscape', 'portrait', 'square', 'post'] as const;
const QUALITY_IDS = ['standard', 'high', 'max'] as const;
const BLEND_IDS = ['normal', 'multiply', 'screen', 'overlay', 'add', 'darken', 'lighten', 'difference'] as const;
const MOVE_IDS = ['none', 'fade', 'slide-left', 'slide-right', 'slide-up', 'slide-down', 'zoom', 'pop', 'spin'] as const;
const LANES = ['video', 'voice', 'music', 'sfx'] as const;

/* ── JSON schemas (what Claude must return) ──────────────────────── */

const num = (description?: string) => ({ type: 'number', ...(description ? { description } : {}) });
const obj = (properties: Record<string, unknown>, description?: string) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties, ...(description ? { description } : {}) });
const summary = { type: 'string', description: 'One or two plain sentences for the person: what you will change and why. No jargon.' };
const wheel = (where: string) => obj({ x: num(), y: num(), level: num() }, `${where} wheel: x, y inside the unit circle push the colour (red at +x, the wheel turns through green and blue counter-clockwise, so warm/orange is about x 0.5 y -0.3, teal/cyan about x -0.5 y 0.3); level -1..1 darkens or lightens. 0, 0, 0 leaves it alone.`);

const SCHEMAS: Record<AssistPage, Record<string, unknown>> = {
  color: obj({
    summary,
    looks: {
      type: 'array',
      description: 'One look per group of clips. Usually one look for the whole edit; several only when the request treats clips differently.',
      items: obj({
        clips: { type: 'array', items: { type: 'integer' }, description: 'Clip numbers from the clip list this look applies to.' },
        grade: obj(Object.fromEntries(GRADE_KEYS.map(key => [key, num()])), 'The full grade for these clips (absolute values, 0 = neutral). exposure -2..2 stops; hue -180..180 degrees; vignette and fade 0..1; the rest -1..1. Keep moves tasteful: most looks stay within ±0.4.'),
        lift: wheel('Shadows (lift)'),
        gamma: wheel('Midtones (gamma)'),
        gain: wheel('Highlights (gain)'),
        reason: { type: 'string' },
      }),
    },
  }),
  sound: obj({
    summary,
    lanes: obj(Object.fromEntries(LANES.map(lane => [lane, obj({ volume: num('0..2, 1 = as recorded'), pan: num('-1 left .. 1 right'), mute: { type: 'boolean' }, enhance: { type: 'boolean', description: 'Voice clean-up: noise reduction and presence. Usually only on the voice and video lanes when there is speech.' } })])), 'All four tracks: video (sound of the clips), voice (recorded voice-overs), music, sfx (sound effects).'),
    master: num('Master level 0..1.5'),
    limiter: { type: 'boolean', description: 'Stops the mix clipping. Leave on unless asked.' },
    duck: obj({ on: { type: 'boolean' }, amount: num('0..1, how far music dips under speech') }, 'Music dips automatically while someone speaks.'),
  }),
  photo: obj({
    summary,
    filter: { type: 'string', enum: [...PHOTO_FILTER_IDS], description: 'A built-in look, or "custom" when only the adjustments below set it.' },
    adjust: obj(Object.fromEntries(ADJUST_KEYS.map(key => [key, num()])), 'The full adjustment set (absolute values, 0 = none). sharpen, blur, vignette, fade and grain 0..1; the rest -1..1.'),
    aspect: { type: 'string', enum: [...PHOTO_ASPECTS], description: 'Crop to this shape, centred; "keep" leaves the crop alone.' },
    remove_background: { type: 'boolean', description: 'Cut the subject out (runs in the browser). Only when asked.' },
    texts: {
      type: 'array',
      description: 'Text to add on the photo. Empty unless asked.',
      items: obj({ text: { type: 'string' }, x: num('0..1 centre across'), y: num('0..1 centre down'), size: num('0.03..0.2, share of the photo height'), color: { type: 'string', description: '#rrggbb' }, weight: { type: 'integer', description: '400, 600 or 800' }, shadow: { type: 'boolean' } }),
    },
  }),
  export: obj({
    summary,
    format: { type: 'string', enum: [...FORMAT_IDS], description: 'landscape 16:9, portrait 9:16 (TikTok, Reels, Shorts, Stories), square 1:1, post 4:5 (Instagram and Facebook feed).' },
    fps: { type: 'integer', enum: [24, 30, 60] },
    quality: { type: 'string', enum: [...QUALITY_IDS], description: 'standard (small file), high (default), max (largest, for upload to YouTube or archiving).' },
  }),
  media: obj({
    summary,
    folders: {
      type: 'array',
      description: 'Folders to create or fill. Each file goes in at most one folder. Empty unless the request is about organising.',
      items: obj({ name: { type: 'string' }, items: { type: 'array', items: { type: 'string' }, description: 'File ids from the media list.' } }),
    },
    favourites: { type: 'array', items: { type: 'string' }, description: 'File ids to star. Empty unless asked.' },
    add_to_timeline: { type: 'array', items: { type: 'string' }, description: 'File ids to put into the edit, in this order. Empty unless asked.' },
    found: { type: 'array', items: { type: 'string' }, description: 'File ids that answer a "find" or "which" question, best first. Empty otherwise.' },
  }),
  mixer: obj({
    summary,
    overlays: {
      type: 'array',
      description: 'The overlay clips to change, each with its full settings (copy the current values of anything the request does not touch).',
      items: obj({
        overlay: { type: 'integer', description: 'Overlay number from the overlay list.' },
        blend: { type: 'string', enum: [...BLEND_IDS] },
        opacity: num('0..1'),
        green_screen: obj({ on: { type: 'boolean' }, color: { type: 'string', description: '#rrggbb, the backdrop colour to remove' }, tolerance: num('0..1'), softness: num('0..1'), spill: num('0..1') }),
        style: obj({ radius: num('0..0.5 rounded corners'), border: num('0..0.05'), border_color: { type: 'string' }, shadow: num('0..1') }),
        enter: obj({ type: { type: 'string', enum: [...MOVE_IDS] }, duration: num('0.1..2 s') }),
        exit: obj({ type: { type: 'string', enum: [...MOVE_IDS] }, duration: num('0.1..2 s') }),
        position: obj({ scale: num('0.1..2, 1 = full frame'), x: num('-0.5..0.5 offset across'), y: num('-0.5..0.5 offset down') }),
      }),
    },
  }),
};

/* ── what each page's assistant knows ────────────────────────────── */

const COMMON = `Spyda is a design app; its video studio has pages: Media, Photo, Cut, Edit, Color, Mixer, Sound and Export. You are Spyda AI. You return a plan in the page's own settings; the person sees it and applies it with one click (and can undo it).
- Do only what the request asks, on this page. Return the current values for anything you do not change.
- If the request belongs on another page (cutting belongs on Cut; captions, titles and transitions on Edit), or cannot be done with this page's settings, change nothing and say so plainly in the summary, naming the page to use.
- The summary is shown to the person: one or two short, friendly sentences.`;

const SYSTEMS: Record<AssistPage, string> = {
  color: `${COMMON}

You are on the Color page: you grade the clips. You get the numbered clips with their current grade and wheels, and stills of the edit. Build looks the way a colourist would: fix exposure and white balance first, then the creative look (contrast, saturation, split-toning with the lift and gain wheels, vignette, fade). "Cinematic" usually means slightly lower saturation, gentle contrast, teal shadows and warm highlights; "warm" or "golden" raises temperature; "match the shots" means grading each clip so they look alike (one look per clip). Look at the stills: do not brighten what is already bright.`,
  sound: `${COMMON}

You are on the Sound page: you set the mix. You get the tracks (video, voice, music, sfx) with their current levels and what is on each. Typical good mix: speech clear at volume 1 with enhance on; music under speech around 0.25-0.45 with ducking on (amount 0.5-0.7); effects around 0.6-0.9; limiter on. A track with nothing on it keeps its settings.`,
  photo: `${COMMON}

You are on the Photo page: you edit one photo (shown to you). You set its filter, adjustments, crop shape, background removal and text. Look at the photo: correct what it needs (dark, flat, colour cast) before adding style. For social posts, 4:5 suits the Instagram feed and 9:16 stories. Text goes where it does not cover faces, with enough contrast (white with shadow on busy pictures).`,
  export: `${COMMON}

You are on the Export page: you pick the frame shape, frame rate and quality for where the video will be posted. TikTok, Reels, Shorts and Stories: portrait, 30 fps. YouTube: landscape, 30 fps (60 for gaming, sport or screen recordings). Instagram or Facebook feed: post (4:5). Film look: 24 fps. If the edit's shape differs from what you pick, say in the summary that the framing will change.`,
  media: `${COMMON}

You are on the Media page: you organise the person's files. You get every file (id, name, kind, length, size, folder, starred, how often it is used in the edit) and small pictures of some of them. You can sort files into folders, star them, put them into the edit in an order, or find files ("which clips show the product?") and list them in found. Use only ids from the list. Never delete anything.`,
  mixer: `${COMMON}

You are on the Mixer page: you set how the overlay clips (on the tracks above the main one) sit on the picture: blend mode, opacity, green screen, rounded corners, border and shadow (picture-in-picture), how they arrive and leave, and their size and position. Use the overlay list's current values and change only what the request needs. Green screen: pick the backdrop colour from the stills (usually around #00b140 for green, #0047bb for blue), tolerance 0.35-0.5, softness about 0.1, spill about 0.3. Picture-in-picture in a corner: scale about 0.3, x ±0.32, y ±0.3, radius 0.08, shadow 0.4.`,
};

/* ── input ───────────────────────────────────────────────────────── */

export type AssistInput = {
  page: AssistPage;
  request: string;
  context: string;
  frames: Array<{ label: string; image: string }>;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
};

const DATA_IMAGE = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/;

export function readAssistInput(body: any): AssistInput {
  const page = String(body?.page || '') as AssistPage;
  if (!ASSIST_PAGES.includes(page)) throw new HttpError(400, 'Spyda AI does not work on this page yet.');
  const request = String(body?.request ?? '').trim().slice(0, 3000);
  if (!request) throw new HttpError(400, 'Tell Spyda AI what you want.');
  const context = typeof body?.context === 'string' ? body.context.slice(0, 24000) : JSON.stringify(body?.context ?? {}).slice(0, 24000);
  const frames = (Array.isArray(body?.frames) ? body.frames.slice(0, 6) : [])
    .map((frame: any) => ({ label: String(frame?.label ?? '').slice(0, 120), image: String(frame?.image ?? '') }))
    .filter((frame: { image: string }) => DATA_IMAGE.test(frame.image) && frame.image.length < 1_500_000);
  const history = (Array.isArray(body?.history) ? body.history.slice(-6) : [])
    .map((turn: any) => ({ role: turn?.role === 'assistant' ? 'assistant' as const : 'user' as const, text: String(turn?.text ?? '').slice(0, 1200) }))
    .filter((turn: { text: string }) => turn.text);
  return { page, request, context, frames, history };
}

export function buildAssistRequest(input: AssistInput) {
  const content: any[] = [];
  for (const frame of input.frames) {
    const [, type, data] = DATA_IMAGE.exec(frame.image)!;
    content.push({ type: 'text', text: frame.label || 'Picture:' });
    content.push({ type: 'image', source: { type: 'base64', media_type: `image/${type === 'jpg' ? 'jpeg' : type}`, data } });
  }
  const earlier = input.history.length ? `Earlier in this conversation:\n${input.history.map(turn => `${turn.role === 'user' ? 'Person' : 'Spyda AI'}: ${turn.text}`).join('\n')}\n\n` : '';
  content.push({ type: 'text', text: `${earlier}What the page has now:\n${input.context}\n\nThe person asks: ${input.request}` });
  return {
    model: VIDEO_AI_MODEL,
    max_tokens: 16000,
    betas: [VIDEO_AI_FALLBACK_BETA],
    fallbacks: 'default' as const,
    output_config: { effort: 'medium' as const, format: { type: 'json_schema' as const, schema: SCHEMAS[input.page] } },
    system: [{ type: 'text' as const, text: SYSTEMS[input.page], cache_control: { type: 'ephemeral' as const } }],
    messages: [{ role: 'user' as const, content }],
  };
}

/* ── checking the plan ───────────────────────────────────────────── */

const clamp = (value: number, min: number, max: number) => (Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : 0);
const round = (value: number) => Math.round(value * 1000) / 1000;
const hex = (value: string, fallback: string) => (/^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim().toLowerCase() : fallback);
const Wheel = z.object({ x: z.number(), y: z.number(), level: z.number() });
const wheelOf = (wheel: z.infer<typeof Wheel>) => {
  const length = Math.hypot(wheel.x, wheel.y);
  const scale = length > 1 ? 1 / length : 1;
  return { x: round(clamp(wheel.x * scale, -1, 1)), y: round(clamp(wheel.y * scale, -1, 1)), level: round(clamp(wheel.level, -1, 1)) };
};
const Move = z.object({ type: z.enum(MOVE_IDS), duration: z.number() });

const PARSERS = {
  color: z.object({
    summary: z.string(),
    looks: z.array(z.object({ clips: z.array(z.number().int()), grade: z.object(Object.fromEntries(GRADE_KEYS.map(key => [key, z.number()])) as Record<(typeof GRADE_KEYS)[number], z.ZodNumber>), lift: Wheel, gamma: Wheel, gain: Wheel, reason: z.string() })),
  }),
  sound: z.object({
    summary: z.string(),
    lanes: z.object(Object.fromEntries(LANES.map(lane => [lane, z.object({ volume: z.number(), pan: z.number(), mute: z.boolean(), enhance: z.boolean() })])) as Record<(typeof LANES)[number], z.ZodObject<any>>),
    master: z.number(), limiter: z.boolean(), duck: z.object({ on: z.boolean(), amount: z.number() }),
  }),
  photo: z.object({
    summary: z.string(), filter: z.enum(PHOTO_FILTER_IDS),
    adjust: z.object(Object.fromEntries(ADJUST_KEYS.map(key => [key, z.number()])) as Record<(typeof ADJUST_KEYS)[number], z.ZodNumber>),
    aspect: z.enum(PHOTO_ASPECTS), remove_background: z.boolean(),
    texts: z.array(z.object({ text: z.string(), x: z.number(), y: z.number(), size: z.number(), color: z.string(), weight: z.number(), shadow: z.boolean() })),
  }),
  export: z.object({ summary: z.string(), format: z.enum(FORMAT_IDS), fps: z.number().int(), quality: z.enum(QUALITY_IDS) }),
  media: z.object({ summary: z.string(), folders: z.array(z.object({ name: z.string(), items: z.array(z.string()) })), favourites: z.array(z.string()), add_to_timeline: z.array(z.string()), found: z.array(z.string()) }),
  mixer: z.object({
    summary: z.string(),
    overlays: z.array(z.object({
      overlay: z.number().int(), blend: z.enum(BLEND_IDS), opacity: z.number(),
      green_screen: z.object({ on: z.boolean(), color: z.string(), tolerance: z.number(), softness: z.number(), spill: z.number() }),
      style: z.object({ radius: z.number(), border: z.number(), border_color: z.string(), shadow: z.number() }),
      enter: Move, exit: Move,
      position: z.object({ scale: z.number(), x: z.number(), y: z.number() }),
    })),
  }),
};

/** The limits the app's own controls have, so a plan can never set something the page could not. */
export type AssistLimits = { clips?: number; overlays?: number; mediaIds?: string[] };

export function readAssistReply(page: AssistPage, text: string, limits: AssistLimits = {}) {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { throw new HttpError(502, 'Spyda AI returned an unreadable plan. Your credits were refunded; try again.'); }
  const result = PARSERS[page].safeParse(parsed);
  if (!result.success) throw new HttpError(502, 'Spyda AI returned an unreadable plan. Your credits were refunded; try again.');
  const plan: any = result.data;
  const summaryText = String(plan.summary).trim().slice(0, 600);

  switch (page) {
    case 'color': {
      const count = limits.clips ?? Infinity;
      const looks = plan.looks.slice(0, 50).map((look: any) => ({
        clips: [...new Set<number>(look.clips.filter((index: number) => index >= 0 && index < count))],
        grade: Object.fromEntries(GRADE_KEYS.map(key => [key, round(key === 'exposure' ? clamp(look.grade[key], -2, 2) : key === 'hue' ? clamp(look.grade[key], -180, 180) : key === 'vignette' || key === 'fade' ? clamp(look.grade[key], 0, 1) : clamp(look.grade[key], -1, 1))])),
        lift: wheelOf(look.lift), gamma: wheelOf(look.gamma), gain: wheelOf(look.gain),
        reason: String(look.reason).slice(0, 160),
      })).filter((look: any) => look.clips.length);
      return { summary: summaryText, looks };
    }
    case 'sound':
      return {
        summary: summaryText,
        lanes: Object.fromEntries(LANES.map(lane => [lane, { volume: round(clamp(plan.lanes[lane].volume, 0, 2)), pan: round(clamp(plan.lanes[lane].pan, -1, 1)), mute: plan.lanes[lane].mute, enhance: plan.lanes[lane].enhance }])),
        master: round(clamp(plan.master, 0, 1.5)), limiter: plan.limiter, duck: { on: plan.duck.on, amount: round(clamp(plan.duck.amount, 0, 1)) },
      };
    case 'photo':
      return {
        summary: summaryText, filter: plan.filter,
        adjust: Object.fromEntries(ADJUST_KEYS.map(key => [key, round(['sharpen', 'blur', 'vignette', 'fade', 'grain'].includes(key) ? clamp(plan.adjust[key], 0, 1) : clamp(plan.adjust[key], -1, 1))])),
        aspect: plan.aspect, remove_background: plan.remove_background,
        texts: plan.texts.slice(0, 6).map((item: any) => ({
          text: String(item.text).trim().slice(0, 160), x: round(clamp(item.x, 0.05, 0.95)), y: round(clamp(item.y, 0.05, 0.95)), size: round(clamp(item.size, 0.03, 0.2)),
          color: hex(item.color, '#ffffff'), weight: [400, 600, 800].includes(Math.round(item.weight)) ? Math.round(item.weight) : 700, shadow: item.shadow,
        })).filter((item: any) => item.text),
      };
    case 'export':
      return { summary: summaryText, format: plan.format, fps: [24, 30, 60].includes(plan.fps) ? plan.fps : 30, quality: plan.quality };
    case 'media': {
      const known = new Set(limits.mediaIds ?? []);
      const ids = (list: string[]) => [...new Set(list.filter(id => !limits.mediaIds || known.has(id)))];
      const placed = new Set<string>();
      const folders = plan.folders.slice(0, 20).map((folder: any) => ({ name: String(folder.name).trim().slice(0, 40), items: ids(folder.items).filter(id => !placed.has(id) && placed.add(id)) })).filter((folder: any) => folder.name && folder.items.length);
      return { summary: summaryText, folders, favourites: ids(plan.favourites), add_to_timeline: ids(plan.add_to_timeline).slice(0, 100), found: ids(plan.found).slice(0, 50) };
    }
    case 'mixer': {
      const count = limits.overlays ?? Infinity;
      const seen = new Set<number>();
      const overlays = plan.overlays.filter((item: any) => item.overlay >= 0 && item.overlay < count && !seen.has(item.overlay) && seen.add(item.overlay)).map((item: any) => ({
        overlay: item.overlay, blend: item.blend, opacity: round(clamp(item.opacity, 0, 1)),
        green_screen: { on: item.green_screen.on, color: hex(item.green_screen.color, '#00b140'), tolerance: round(clamp(item.green_screen.tolerance, 0, 1)), softness: round(clamp(item.green_screen.softness, 0, 1)), spill: round(clamp(item.green_screen.spill, 0, 1)) },
        style: { radius: round(clamp(item.style.radius, 0, 0.5)), border: round(clamp(item.style.border, 0, 0.05)), border_color: hex(item.style.border_color, '#ffffff'), shadow: round(clamp(item.style.shadow, 0, 1)) },
        enter: { type: item.enter.type, duration: round(clamp(item.enter.duration, 0.1, 2)) },
        exit: { type: item.exit.type, duration: round(clamp(item.exit.duration, 0.1, 2)) },
        position: { scale: round(clamp(item.position.scale, 0.1, 2)), x: round(clamp(item.position.x, -0.5, 0.5)), y: round(clamp(item.position.y, -0.5, 0.5)) },
      }));
      return { summary: summaryText, overlays };
    }
  }
}

export function readAssistLimits(body: any): AssistLimits {
  const limits: AssistLimits = {};
  if (Number.isFinite(Number(body?.limits?.clips))) limits.clips = Math.max(0, Math.floor(Number(body.limits.clips)));
  if (Number.isFinite(Number(body?.limits?.overlays))) limits.overlays = Math.max(0, Math.floor(Number(body.limits.overlays)));
  if (Array.isArray(body?.limits?.mediaIds)) limits.mediaIds = body.limits.mediaIds.slice(0, 2000).map((id: unknown) => String(id).slice(0, 120));
  return limits;
}

export async function planAssist(input: AssistInput, limits: AssistLimits, client = new Anthropic()) {
  const message = await client.beta.messages.stream(buildAssistRequest(input) as any).finalMessage();
  await recordClaudeUsage(`video-${input.page}`, message, client);
  if (message.stop_reason === 'refusal') throw new HttpError(422, 'Spyda AI declined this request. Your credits were refunded; try asking differently.');
  if (message.stop_reason === 'max_tokens') throw new HttpError(502, 'The plan was too long to finish. Your credits were refunded; try a smaller request.');
  if (missedSchema(message)) throw new HttpError(502, 'Spyda AI returned an unreadable plan. Your credits were refunded; try again.');
  const text = message.content.filter(block => block.type === 'text').map(block => (block as { text: string }).text).join('');
  return readAssistReply(input.page, text, limits);
}
