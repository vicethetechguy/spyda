import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { HttpError } from './_billing.js';
import { DEFAULT_OPENAI_TEXT_MODEL, samplingFor } from './_models.js';
import { MOTION_CODE_CONTRACT, motionCreativeTemplate } from './_motion-template.js';
import { missedSchema } from './_claude-usage.js';
import { MOTION_FALLBACK_BETA, MOTION_MAX_TOKENS, MOTION_MODEL, readMotionReply, streamWithinLimit, type ClaudeWorkEvent, type MotionResult } from './_motion.js';
import { recordClaudeUsage } from './_claude-usage.js';
import { readWebsite, siteFactsText, type SiteFacts } from './_brand-site.js';

declare const process: {
  env: Record<string, string | undefined>;
};

/**
 * The motion design production pipeline: ten stages, each with the model the
 * Spyda team chose for it.
 *
 *   1 discovery    GPT (vision) reads the brand assets
 *   2 direction    GPT develops concepts           -> approval gate
 *   3 research     Claude Opus 5.6 studies references
 *   4 script       Groq writes hook, story and call to action
 *   5 storyboard   Claude Opus 5.6 suggests scenes -> approval gate
 *   6 spec         Claude Opus 5.6 specifies motion -> approval gate
 *   7 assets       the person uploads; nothing to call
 *   8 production   Claude Opus 5.6 writes the animation (only after all three gates)
 *   9 qc           Claude Opus 5.6 inspects rendered frames
 *  10 delivery     rendered in the browser; nothing to call
 */

export const PIPELINE_STAGES = ['discovery', 'direction', 'research', 'script', 'storyboard', 'spec', 'qc'] as const;
export type PipelineStage = typeof PIPELINE_STAGES[number];

export const STAGE_MODELS: Record<PipelineStage, 'gpt' | 'groq' | 'claude'> = {
  discovery: 'claude',
  direction: 'gpt',
  research: 'claude',
  script: 'groq',
  storyboard: 'claude',
  spec: 'claude',
  qc: 'claude',
};

export const gptModel = () => process.env.OPENAI_CHAT_MODEL || process.env.OPENAI_ANALYSIS_MODEL || DEFAULT_OPENAI_TEXT_MODEL;
export const groqModel = () => process.env.GROQ_CHAT_MODEL || 'qwen/qwen3.8-27b';

/* ── what each stage returns ─────────────────────────────────────── */

const text = () => z.string();
const list = () => z.array(z.string());

export const BriefSchema = z.strictObject({
  brand: text(), audience: text(), purpose: text(), message: text(), emotion: text(), tone: text(),
  palette: list(), fonts: list(), keywords: list(),
});

export const ConceptSchema = z.strictObject({
  name: text(), idea: text(), artDirection: text(), visualStyle: text(), animationLanguage: text(), typography: text(), palette: list(),
});
export const DirectionSchema = z.strictObject({ concepts: z.array(ConceptSchema) });

export const ResearchSchema = z.strictObject({
  summary: text(), typography: text(), composition: text(), colour: text(), transitions: text(), motionStyles: text(),
  techniques: list(),
});

export const ScriptSchema = z.strictObject({
  hook: text(), narrative: text(), cta: text(),
  scenes: z.array(z.strictObject({ title: text(), onScreenText: text(), purpose: text(), seconds: z.number() })),
});

export const SceneSchema = z.strictObject({ title: text(), visual: text(), action: text(), onScreenText: text(), seconds: z.number() });
export const StoryboardSchema = z.strictObject({ note: text(), scenes: z.array(SceneSchema) });

export const SpecSchema = z.strictObject({
  overview: text(), easing: text(), tempo: text(),
  scenes: z.array(z.strictObject({
    title: text(), start: z.number(), end: z.number(),
    elements: z.array(z.strictObject({ element: text(), animation: text(), easing: text(), timing: text() })),
    transitionIn: text(), camera: text(),
    soundCues: z.array(z.strictObject({ at: z.number(), effect: text(), note: text() })),
  })),
});

export const QcSchema = z.strictObject({
  summary: text(), score: z.number(),
  issues: z.array(z.strictObject({ scene: text(), time: z.number(), severity: z.enum(['high', 'medium', 'low']), problem: text(), fix: text() })),
});

const SCHEMAS = {
  discovery: BriefSchema, direction: DirectionSchema, research: ResearchSchema, script: ScriptSchema,
  storyboard: StoryboardSchema, spec: SpecSchema, qc: QcSchema,
} as const;

/** A stage's JSON Schema for structured output (no $schema key; every property required, no extras). */
export function stageJsonSchema(stage: PipelineStage) {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(SCHEMAS[stage]) as Record<string, unknown>;
  return schema;
}

/* ── reading the request ─────────────────────────────────────────── */

const DATA_IMAGE = /^data:(image\/(?:png|jpe?g|webp));base64,(.+)$/i;
const clip = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);
const json = (value: unknown, max = 24_000) => {
  if (value == null || value === '') return '';
  const raw = typeof value === 'string' ? value : JSON.stringify(value, null, 1);
  return raw.slice(0, max);
};
const images = (value: unknown, max: number) => (Array.isArray(value) ? value : [])
  .slice(0, max)
  .map((item: any) => ({ label: clip(item?.label, 120), image: String(item?.image ?? '') }))
  .filter(item => DATA_IMAGE.test(item.image));

export type StageInput = {
  stage: PipelineStage;
  notes: string;
  duration: number;
  format: string;
  images: Array<{ label: string; image: string }>;
  /** Discovery: the brand's website, read on the server (api/_brand-site.ts). */
  website?: string;
  /** Discovery: what was read from the website (set by runStage). */
  site?: SiteFacts;
  /** Earlier stages' approved results, as JSON text. */
  context: Partial<Record<'brief' | 'concept' | 'research' | 'script' | 'storyboard' | 'spec' | 'templates' | 'current' | 'errors' | 'effects', string>>;
};

export function readStageInput(body: any): StageInput {
  const stage = String(body?.stage || '') as PipelineStage;
  if (!PIPELINE_STAGES.includes(stage)) throw new HttpError(400, 'Unknown pipeline stage.');
  const context: StageInput['context'] = {};
  for (const key of ['brief', 'concept', 'research', 'script', 'storyboard', 'spec', 'templates', 'current', 'errors', 'effects'] as const) {
    const value = json(body?.context?.[key]);
    if (value) context[key] = value;
  }
  const input: StageInput = {
    stage,
    notes: clip(body?.notes, 4000),
    duration: Math.min(60, Math.max(4, Math.round(Number(body?.duration) || 15))),
    format: clip(body?.format, 40) || 'portrait',
    images: images(body?.images, stage === 'research' ? 18 : stage === 'qc' ? 14 : 6),
    context,
  };
  if (stage === 'discovery') {
    const website = clip(body?.website, 300);
    if (website) input.website = website;
  }
  if (stage === 'discovery' && !input.website && !input.images.length && !input.notes) throw new HttpError(400, 'Enter your website, upload a brand asset or describe the brand first.');
  if (stage === 'direction' && !context.brief) throw new HttpError(400, 'Finish creative discovery first.');
  if (stage === 'research' && !input.images.length && !context.templates && !input.notes) throw new HttpError(400, 'Add a reference video or pick a template to study.');
  if (stage === 'script' && !context.concept) throw new HttpError(400, 'Approve a concept first.');
  if (stage === 'storyboard' && !context.script) throw new HttpError(400, 'Write the script first.');
  if (stage === 'spec' && !context.storyboard) throw new HttpError(400, 'Approve the storyboard first.');
  if (stage === 'qc' && !input.images.length) throw new HttpError(400, 'Render a preview to inspect first.');
  return input;
}

/* ── the prompts ─────────────────────────────────────────────────── */

const ROLE = 'You are Spyda, a motion design director inside the Spyda design app, working through a ten-stage production pipeline with the person. Write in plain, specific language a designer can act on. No filler, no hype.';

function facts(input: StageInput) {
  const c = input.context;
  return [
    `Video: ${input.duration} seconds, ${input.format} format.`,
    c.brief && `Creative discovery (the brand brief):\n${c.brief}`,
    c.concept && `The approved concept:\n${c.concept}`,
    c.research && `Visual research findings:\n${c.research}`,
    c.script && `The script:\n${c.script}`,
    c.storyboard && `The approved storyboard:\n${c.storyboard}`,
    c.spec && `The approved motion specification:\n${c.spec}`,
    c.templates && `Templates the person picked as references:\n${c.templates}`,
    input.notes && `The person's notes:\n${input.notes}`,
    input.site && `The brand's website, as read by Spyda:\n${siteFactsText(input.site)}`,
  ].filter(Boolean).join('\n\n');
}

export const STAGE_TASKS: Record<PipelineStage, (input: StageInput) => string> = {
  discovery: input => `Stage 1, creative discovery. Study ${input.site ? 'the brand\'s website (read for you below: its words, the colours and fonts in its CSS, and its logo, attached)' : 'the brand assets attached (logos, past designs, product photos, screenshots)'}${input.site && input.images.length ? ', the brand assets attached' : ''} and the notes. Work out the brand (who they are and what they offer, in two or three sentences), its audience, the purpose of this motion piece, the single message it must land, and the emotional response it should leave. If the notes do not say what the video is for, propose the most useful purpose for this brand. Tone: the brand's voice in a few words. Palette: the brand's own colours as hex codes, most important first (3 to 6)${input.site ? '; take them from the website\'s CSS (CSS variables named brand, primary or accent and the most used non-neutral colours are the strongest signals; include the main background and text colours only if they define the look), never invent colours' : ''}. Fonts: the brand's font families, the headline font first then the body font, named exactly as they would be on Google Fonts${input.site ? '; take them from the website\'s CSS, and if none are clear, suggest the closest Google Fonts for its look' : '; if they cannot be seen, suggest the Google Fonts that best fit the brand'} (1 to 3). Keywords: 4 to 8 words that capture the brand's feel.`,
  direction: () => `Stage 2, creative direction. Develop exactly three distinct concepts for this motion piece. Each needs a short memorable name, the core idea in one or two sentences, the art direction, the visual style, the animation language (how things move: weight, speed, rhythm, signature moves), typography, and a palette of hex codes rooted in the brand. Make them genuinely different from each other: for example one bold and kinetic, one refined and cinematic, one playful or experimental.`,
  research: () => `Stage 3, visual research. The attached frames come from the motion design videos and templates the person chose as references (each labelled). Deconstruct them: the typography and how type is treated and animated, composition and layout, colour and lighting, transitions between scenes, and motion styles (easing, speed, rhythm, camera). Techniques: list the specific, reproducible techniques that make them look premium (for example "masked line reveals with 80 ms stagger", "whip-pan blur transitions"). Then say in the summary how to adapt this to the approved concept.`,
  script: input => `Stage 4, script and storytelling. Write the script for a ${input.duration}-second motion piece: a hook that stops the scroll in the first 1.5 seconds, the narrative in one or two sentences, the scene progression (3 to 7 scenes, each with its on-screen text, what it achieves, and its length in seconds; the lengths add up to ${input.duration}), and a clear call to action. On-screen text must be short: motion design is read in a glance.`,
  storyboard: input => `Stage 5, storyboard development. ${input.context.current ? 'Revise the current storyboard below as the person asks; keep the scenes they did not mention.' : 'Suggest a storyboard from the script.'} For each scene: a title, what it looks like (composition, elements, colours, where the type sits), what happens in it (the action), the on-screen text, and its length in seconds. The lengths add up to ${input.duration}. Note: one sentence on the board as a whole.${input.context.current ? `\n\nCurrent storyboard:\n${input.context.current}` : ''}`,
  spec: input => `Stage 6, motion specification. Turn the approved storyboard into a precise motion spec for the animator. Overview: the motion language in two sentences. Easing: the house easing curves (name them, e.g. "easeOutExpo for entrances, easeInOutCubic for moves"). Tempo: the beat the cuts follow (e.g. "120 BPM, cuts on the bar"). Then per scene: start and end in seconds (back to back from 0 to ${input.duration}), every animated element with its animation, easing and timing (e.g. "0.0-0.6 s, 80 ms stagger"), the transition into the scene, the camera movement, and sound cues. Sound cues use only these effect ids, at seconds of the whole video: ${input.context.effects || 'whoosh, swipe, impact, riser, pop, click, shimmer, glitch'}.`,
  qc: () => `Stage 9, preview and quality control. The attached frames are rendered from the animation (each labelled with its scene and time), with any player errors below. Inspect them like a senior motion designer doing a final review: text cut off or overflowing, text too small or low contrast, elements colliding, empty or broken frames, off-brand colours, scenes that do not match the storyboard or spec, weak hierarchy, unbalanced composition. Score the piece from 0 to 100. List each problem with its scene, time, severity, what is wrong and the exact fix for the animator. If it is ready, say so and return no issues.`,
};

export function stageMessages(input: StageInput) {
  const errors = input.context.errors ? `\n\nPlayer errors:\n${input.context.errors}` : '';
  return { system: ROLE, prompt: `${STAGE_TASKS[input.stage](input)}\n\n${facts(input)}${errors}` };
}

/* ── the calls ───────────────────────────────────────────────────── */

export function buildClaudeStageRequest(input: StageInput) {
  const { system, prompt } = stageMessages(input);
  const content: any[] = [];
  const logo = input.site?.logo && DATA_IMAGE.exec(input.site.logo.dataUrl);
  if (logo) {
    content.push({ type: 'text', text: `The brand's logo (${input.site!.logo!.source}, from its website):` });
    content.push({ type: 'image', source: { type: 'base64', media_type: logo[1].toLowerCase().replace('jpg', 'jpeg'), data: logo[2] } });
  }
  for (const item of input.images) {
    const [, mediaType, data] = DATA_IMAGE.exec(item.image)!;
    if (item.label) content.push({ type: 'text', text: `${item.label}:` });
    content.push({ type: 'image', source: { type: 'base64', media_type: mediaType.toLowerCase().replace('jpg', 'jpeg'), data } });
  }
  content.push({ type: 'text', text: prompt });
  return {
    model: MOTION_MODEL,
    max_tokens: 16000,
    betas: [MOTION_FALLBACK_BETA],
    fallbacks: 'default' as const,
    output_config: { effort: 'medium' as const, format: { type: 'json_schema' as const, schema: stageJsonSchema(input.stage) } },
    system: [{ type: 'text' as const, text: system, cache_control: { type: 'ephemeral' as const } }],
    messages: [{ role: 'user' as const, content }],
  };
}

export function buildOpenAiStageRequest(input: StageInput) {
  const { system, prompt } = stageMessages(input);
  const content: any[] = input.images.flatMap(item => [
    ...(item.label ? [{ type: 'text', text: `${item.label}:` }] : []),
    { type: 'image_url', image_url: { url: item.image, detail: 'high' } },
  ]);
  content.push({ type: 'text', text: prompt });
  return {
    model: gptModel(),
    ...samplingFor(gptModel(), input.stage === 'direction' ? 0.9 : 0.4, 'medium'),
    messages: [{ role: 'system', content: system }, { role: 'user', content }],
    response_format: { type: 'json_schema', json_schema: { name: `spyda_${input.stage}`, strict: true, schema: stageJsonSchema(input.stage) } },
  };
}

export function buildGroqStageRequest(input: StageInput) {
  const { system, prompt } = stageMessages(input);
  return {
    model: groqModel(),
    temperature: 0.7,
    messages: [
      { role: 'system', content: `${system}\nReply with one JSON object only, matching this JSON Schema exactly:\n${JSON.stringify(stageJsonSchema(input.stage))}` },
      { role: 'user', content: prompt },
    ],
    response_format: { type: 'json_object' },
  };
}

/** Parses and checks a stage reply, then tidies numbers the schema cannot bound. */
export function readStageReply(stage: PipelineStage, raw: string, duration: number) {
  const cleaned = raw.replace(/<think>[\s\S]*?(<\/think>|$)/gi, '').replace(/^```(?:json)?\s*|```\s*$/g, '').trim();
  let parsed: unknown;
  try { parsed = JSON.parse(cleaned); } catch { throw new HttpError(502, 'Spyda returned an unreadable answer for this stage. Your credits were refunded; try again.'); }
  const result = SCHEMAS[stage].safeParse(parsed);
  if (!result.success) throw new HttpError(502, 'Spyda returned an incomplete answer for this stage. Your credits were refunded; try again.');
  const data: any = result.data;
  if (stage === 'direction') data.concepts = data.concepts.slice(0, 3);
  if (stage === 'qc') data.score = Math.round(Math.min(100, Math.max(0, data.score)));
  if (stage === 'spec') {
    data.scenes = data.scenes.map((scene: any) => ({
      ...scene,
      start: Math.max(0, Math.min(duration, scene.start)),
      end: Math.max(0, Math.min(duration, scene.end)),
      soundCues: scene.soundCues.filter((cue: any) => cue.at >= 0 && cue.at < duration).slice(0, 8),
    }));
  }
  if (stage === 'storyboard' || stage === 'script') {
    data.scenes = data.scenes.slice(0, 10).map((scene: any) => ({ ...scene, seconds: Math.max(0.5, Math.min(duration, scene.seconds)) }));
  }
  return data;
}

async function callJson(url: string, key: string, body: unknown, label: string) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload: any = await response.json().catch(() => ({}));
  if (!response.ok) throw new HttpError(502, `${label}: ${payload?.error?.message || 'the model is unavailable right now.'}`);
  return String(payload?.choices?.[0]?.message?.content || '');
}

export async function runStage(input: StageInput, client?: Anthropic) {
  const model = STAGE_MODELS[input.stage];
  let raw = '';
  if (model === 'claude') {
    if (!process.env.ANTHROPIC_API_KEY && !client) throw new HttpError(500, 'ANTHROPIC_API_KEY is not configured, so Claude stages are unavailable.');
    if (input.website && !input.site) input.site = await readWebsite(input.website);
    const message = await (client ?? new Anthropic()).beta.messages.stream(buildClaudeStageRequest(input) as any).finalMessage();
    await recordClaudeUsage(`motion-${input.stage}`, message, client);
    if (message.stop_reason === 'refusal') throw new HttpError(422, 'Claude declined this stage. Your credits were refunded; adjust the inputs and try again.');
    if (message.stop_reason === 'max_tokens' || missedSchema(message)) throw new HttpError(502, 'Spyda returned an incomplete answer for this stage. Your credits were refunded; try again.');
    raw = message.content.filter(block => block.type === 'text').map(block => (block as { text: string }).text).join('');
  } else if (model === 'gpt') {
    const key = process.env.OPENAI_API_KEY || '';
    if (!key) throw new HttpError(500, 'OPENAI_API_KEY is not configured, so GPT stages are unavailable.');
    raw = await callJson('https://api.openai.com/v1/chat/completions', key, buildOpenAiStageRequest(input), 'GPT');
  } else {
    const key = process.env.GROQ_API_KEY || '';
    if (!key) throw new HttpError(500, 'GROQ_API_KEY is not configured, so the script stage is unavailable.');
    raw = await callJson('https://api.groq.com/openai/v1/chat/completions', key, buildGroqStageRequest(input), 'Groq');
  }
  return {
    result: readStageReply(input.stage, raw, input.duration),
    model: model === 'claude' ? MOTION_MODEL : model === 'gpt' ? gptModel() : groqModel(),
    // What the website gave, for the app to show and keep (the logo becomes a brand asset).
    site: input.site ? { url: input.site.url, name: input.site.name, fonts: input.site.fonts, colors: input.site.colors.slice(0, 8).map(color => color.hex), logo: input.site.logo } : undefined,
  };
}

/* ── stage 8: production ─────────────────────────────────────────── */

export const PIPELINE_FORMATS = {
  portrait: { width: 1080, height: 1350 },
  story: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
  landscape: { width: 1920, height: 1080 },
} as const;

/** The output rules of the single-design contract, with the pipeline's own way of handing over assets. */
export const PIPELINE_CODE_CONTRACT = `How the master prompt applies inside Spyda's production pipeline:
- The concept, storyboard and motion specification below were approved by the person. Build exactly that: the same scenes, in the same order, with each scene starting and ending at the spec's times, and the spec's animations, easing, transitions and camera moves. Do not add or drop scenes.
- The reference findings describe the look to match. The brand brief and concept give the brand, palette and type.
- The attached images are the person's assets, each labelled with its name and kind. Use them where the storyboard calls for them (logos, product photos, illustrations, icons, textures). Never redraw a logo by hand when the logo is supplied.
- Sound is handled by the app: it lays the music and the spec's sound cues under your animation at the spec's times. Land the visual beats (hits, reveals, transitions) exactly on those cue times so picture and sound lock together. Do not produce audio.
- The same code is rendered at 1080x1350, 1080x1920, 1080x1080 and 1920x1080 for different platforms. Lay everything out from width and height (for example a unit u = Math.min(width, height) / 100), keep a safe area of 6% of the short side, and make every scene compose well in all four shapes.
- Your deliverable is the animation code. The app plays and renders it, then checks rendered frames; do the quality pass mentally before replying.
- The person watches you write it live, and there is a time limit: plan briefly, then write compact code. Reuse helper functions across scenes, keep comments to one line per scene, and do not write the same drawing code twice.

Assets in the player:
- assets.images: an object of HTMLImageElement by asset name (already loaded), for example assets.images['logo.png'].
- assets.reference: the first image, the same object as one in assets.images. It may be a plain placeholder when there are no images.
- Fonts the person uploaded are already registered; use them by the family names listed below in ctx.font. Other families load from GOOGLE_FONTS as usual.

${MOTION_CODE_CONTRACT.slice(MOTION_CODE_CONTRACT.indexOf('Output rules.'))}`;

export type ProductionInput = {
  duration: number;
  plan: string;
  assets: Array<{ name: string; kind: string; image: string }>;
  manifest: string;
  fonts: string[];
  previousCode?: string;
  fixes?: string;
};

export function readProductionInput(body: any): ProductionInput {
  const approvals = body?.approvals ?? {};
  if (!(approvals.concept === true && approvals.storyboard === true && approvals.spec === true)) {
    throw new HttpError(409, 'Approve the concept, storyboard and motion specification before full animation production.');
  }
  const context = body?.context ?? {};
  if (!context.concept || !context.storyboard || !context.spec) throw new HttpError(409, 'The approved concept, storyboard and motion specification are missing.');
  const plan = [
    `Brand brief:\n${json(context.brief, 6000)}`,
    `Approved concept:\n${json(context.concept, 6000)}`,
    context.research && `Visual research findings:\n${json(context.research, 8000)}`,
    `Script:\n${json(context.script, 8000)}`,
    `Approved storyboard:\n${json(context.storyboard, 12000)}`,
    `Approved motion specification:\n${json(context.spec, 20000)}`,
    body?.notes && `The person's notes for production:\n${clip(body.notes, 3000)}`,
  ].filter(Boolean).join('\n\n');
  const assets = (Array.isArray(body?.assets) ? body.assets : []).slice(0, 10)
    .map((item: any) => ({ name: clip(item?.name, 80), kind: clip(item?.kind, 30), image: String(item?.image ?? '') }))
    .filter((item: { image: string; name: string }) => item.name && DATA_IMAGE.test(item.image));
  const fonts = (Array.isArray(body?.fonts) ? body.fonts : []).slice(0, 8).map((name: unknown) => clip(name, 60)).filter(Boolean);
  const manifest = clip(body?.manifest, 3000);
  const previousCode = typeof body?.previousCode === 'string' && body.previousCode.trim() ? body.previousCode.slice(0, 120_000) : undefined;
  const fixes = clip(body?.fixes, 6000) || undefined;
  return { duration: Math.min(60, Math.max(4, Math.round(Number(body?.duration) || 15))), plan, assets, manifest, fonts, previousCode, fixes };
}

export function buildProductionRequest(input: ProductionInput) {
  const content: any[] = [];
  for (const asset of input.assets) {
    const [, mediaType, data] = DATA_IMAGE.exec(asset.image)!;
    content.push({ type: 'text', text: `Asset "${asset.name}" (${asset.kind}):` });
    content.push({ type: 'image', source: { type: 'base64', media_type: mediaType.toLowerCase().replace('jpg', 'jpeg'), data } });
  }
  const lines = [
    `Stage 8, animation production. Duration: ${input.duration} seconds. Default canvas 1080 x 1350; it is also rendered in the other three shapes.`,
    input.plan,
    `Assets the person uploaded:\n${input.manifest || '(no files: build everything in code)'}`,
    `Uploaded font families: ${input.fonts.length ? input.fonts.join(', ') : '(none)'}`,
  ];
  if (input.previousCode) {
    lines.push(
      input.fixes ? `Stage 9 quality control found these problems. Fix every one and keep everything else:\n${input.fixes}` : 'Revise the previous version to follow the plan.',
      `Previous version:\n\`\`\`javascript\n${input.previousCode}\n\`\`\``,
    );
  }
  content.push({ type: 'text', text: lines.join('\n\n') });
  return {
    model: MOTION_MODEL,
    // Medium effort plans briefly and 32k tokens is ample code; a run that would
    // pass the 300-second server limit is stopped and refunded.
    max_tokens: MOTION_MAX_TOKENS,
    betas: [MOTION_FALLBACK_BETA],
    fallbacks: 'default' as const,
    thinking: { type: 'adaptive' as const, display: 'summarized' as const },
    output_config: { effort: 'medium' as const },
    system: [
      { type: 'text' as const, text: motionCreativeTemplate() },
      { type: 'text' as const, text: PIPELINE_CODE_CONTRACT, cache_control: { type: 'ephemeral' as const } },
    ],
    messages: [{ role: 'user' as const, content }],
  };
}

/** What the person sees while Claude works (see streamWithinLimit in _motion.ts). */
export type ProductionEvent = ClaudeWorkEvent;

export async function produceAnimation(input: ProductionInput, client = new Anthropic(), onEvent?: (event: ProductionEvent) => void): Promise<MotionResult> {
  const message = await streamWithinLimit(client, buildProductionRequest(input), onEvent);
  await recordClaudeUsage('motion-production', message, client);
  if (message.stop_reason === 'refusal') throw new HttpError(422, 'Claude declined to animate this. Your credits were refunded; adjust the plan and try again.');
  if (message.stop_reason === 'max_tokens') throw new HttpError(502, 'The animation was too long to finish. Your credits were refunded; simplify the storyboard.');
  return readMotionReply(message.content.filter(block => block.type === 'text').map(block => (block as { text: string }).text).join('\n'));
}
