import Anthropic from '@anthropic-ai/sdk';
import Groq, { toFile } from 'groq-sdk';
import { z } from 'zod';
import { HttpError } from './_billing.js';

declare const process: {
  env: Record<string, string | undefined>;
};

/**
 * Spyda AI in the video editor's Cut page. The browser sends what the edit
 * sounds like (a transcript with word times, made here by Whisper on Groq),
 * where it goes quiet, and a few stills; Claude Opus 5.5 decides which parts of
 * the timeline to cut and why. The editor applies the cuts itself, as one
 * undoable change, so nothing is re-rendered here.
 */

export const VIDEO_AI_MODEL = 'claude-opus-5-5';
export const VIDEO_AI_FALLBACK_BETA = 'server-side-fallback-2026-07-01';
export const TRANSCRIBE_MODEL = 'whisper-large-v3-turbo';

/** Seconds of 16 kHz mono 16-bit sound per transcription request (about 1.9 MB, under the request size limit). */
export const TRANSCRIBE_CHUNK_SECONDS = 60;

const DATA_JPEG = /^data:image\/(jpeg|png|webp);base64,(.+)$/i;
const DATA_WAV = /^data:audio\/wav;base64,(.+)$/i;

/* ── transcription ───────────────────────────────────────────────── */

export type Word = { word: string; start: number; end: number };

export function readTranscribeInput(body: any): { audio: Buffer; offset: number } {
  const match = DATA_WAV.exec(String(body?.audio || ''));
  if (!match) throw new HttpError(400, 'Send the sound as a WAV data URL.');
  const audio = Buffer.from(match[1], 'base64');
  if (audio.length > 4_000_000) throw new HttpError(413, 'That piece of sound is too long. Send it in shorter pieces.');
  const offset = Math.max(0, Number(body?.offset) || 0);
  return { audio, offset };
}

/** Words with their times on the timeline (the chunk's offset added). */
export async function transcribe(audio: Buffer, offset: number, client?: Groq): Promise<Word[]> {
  const key = process.env.GROQ_API_KEY || '';
  if (!client && !key) throw new HttpError(500, 'GROQ_API_KEY is not configured, so Spyda cannot hear the video.');
  const groq = client ?? new Groq({ apiKey: key });
  const result: any = await groq.audio.transcriptions.create({
    file: await toFile(audio, 'speech.wav', { type: 'audio/wav' }),
    model: TRANSCRIBE_MODEL,
    response_format: 'verbose_json',
    timestamp_granularities: ['word', 'segment'],
  });
  const words: any[] = Array.isArray(result?.words) ? result.words : [];
  return words
    .map(item => ({ word: String(item.word ?? '').trim(), start: Number(item.start) + offset, end: Number(item.end) + offset }))
    .filter(item => item.word && Number.isFinite(item.start) && Number.isFinite(item.end));
}

/* ── the cut plan ────────────────────────────────────────────────── */

export const CUT_KINDS = ['silence', 'filler', 'repeat', 'mistake', 'off-topic', 'trim', 'other'] as const;

const PlanSchema = z.object({
  summary: z.string(),
  cuts: z.array(z.object({
    start: z.number(),
    end: z.number(),
    kind: z.enum(CUT_KINDS),
    reason: z.string(),
  })),
});
export type CutPlan = z.infer<typeof PlanSchema>;

/** The plan's JSON Schema, for structured output. */
export const PLAN_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'cuts'],
  properties: {
    summary: { type: 'string', description: 'One or two plain sentences for the editor: what you cut and what the edit is now.' },
    cuts: {
      type: 'array',
      description: 'Parts of the timeline to remove, in seconds of the timeline, earliest first, not overlapping.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['start', 'end', 'kind', 'reason'],
        properties: {
          start: { type: 'number' },
          end: { type: 'number' },
          kind: { type: 'string', enum: [...CUT_KINDS] },
          reason: { type: 'string', description: 'A few words, shown beside the cut, e.g. "Long pause" or "Repeats the intro".' },
        },
      },
    },
  },
} as const;

export type CutInput = {
  request: string;
  /** The whole edit's length, and the part the person wants worked on. */
  duration: number;
  range: { start: number; end: number };
  words: Word[];
  silences: Array<{ start: number; end: number }>;
  clips: Array<{ start: number; end: number; name: string }>;
  frames: Array<{ t: number; image: string }>;
};

const round = (value: number) => Math.round(value * 100) / 100;

export function readCutInput(body: any): CutInput {
  const request = String(body?.request || '').trim().slice(0, 2000);
  if (!request) throw new HttpError(400, 'Say what you want Spyda AI to cut.');
  const duration = Number(body?.duration);
  if (!(duration > 0) || duration > 60 * 60 * 3) throw new HttpError(400, 'The edit is empty, or longer than three hours.');
  const rangeStart = Math.max(0, Number(body?.range?.start) || 0);
  const rangeEnd = Math.min(duration, Number(body?.range?.end) || duration);
  const list = (value: unknown, max: number) => (Array.isArray(value) ? value.slice(0, max) : []);
  const words = list(body?.words, 40_000)
    .map((item: any) => ({ word: String(item?.word ?? '').slice(0, 60), start: Number(item?.start), end: Number(item?.end) }))
    .filter(item => item.word && Number.isFinite(item.start) && Number.isFinite(item.end));
  const silences = list(body?.silences, 5_000)
    .map((item: any) => ({ start: Number(item?.start), end: Number(item?.end) }))
    .filter(item => Number.isFinite(item.start) && item.end > item.start);
  const clips = list(body?.clips, 500)
    .map((item: any) => ({ start: Number(item?.start), end: Number(item?.end), name: String(item?.name ?? '').slice(0, 120) }))
    .filter(item => Number.isFinite(item.start) && item.end > item.start);
  const frames = list(body?.frames, 24)
    .map((item: any) => ({ t: Number(item?.t), image: String(item?.image ?? '') }))
    .filter(item => Number.isFinite(item.t) && DATA_JPEG.test(item.image));
  return { request, duration, range: { start: rangeStart, end: Math.max(rangeStart, rangeEnd) }, words, silences, clips, frames };
}

const SYSTEM = `You are Spyda AI, the cutting assistant in Spyda's video editor. You decide which parts of a timeline to remove; the editor removes them and closes the gaps (a ripple cut), so everything after a cut moves earlier.

You get the person's request, the clips on the main track, a transcript with the time of every word (in seconds of the timeline), the quiet stretches the editor measured, and a few stills with their times.

How to cut well:
- Only cut inside the work range you are given. Times are seconds of the timeline; keep two decimals.
- Cut on word boundaries: start a cut at the end of the last word you keep, end it at the start of the next word you keep. Never cut through a word.
- Pauses: shorten long pauses rather than removing them completely; leave about 0.25 s of air between sentences so speech still breathes.
- Filler words ("um", "uh", "erm", "you know" used as filler, "like" used as filler): cut the word and the gap it leaves, not the words around it.
- Repeats and false starts: when the speaker says something twice, keep the better (usually the last, complete) take.
- When asked for a length ("make it 30 seconds", "best moment"), keep complete thoughts: start on the beginning of a sentence and end on the end of one. Use the stills to prefer moments that also look good.
- Silent footage (no words): use the stills and the clip list; cut what the request asks for, or say there is nothing to cut.
- Do not invent words. If the request cannot be done with cuts, return no cuts and say why in the summary.
- Cuts are earliest first and never overlap. Do not cut less than 0.1 s.

The summary is shown to the person: one or two plain sentences, no jargon, saying what you cut and roughly how much time it saves.`;

/** The words as compact lines: "12.34-12.61 hello". */
function wordLines(words: Word[], range: { start: number; end: number }) {
  return words
    .filter(item => item.end >= range.start - 2 && item.start <= range.end + 2)
    .map(item => `${round(item.start)}-${round(item.end)} ${item.word}`)
    .join('\n');
}

/** The request, built apart from the call so it can be tested without the network. */
export function buildCutRequest(input: CutInput) {
  const facts = [
    `The person asks: ${input.request}`,
    `The edit is ${round(input.duration)} s long. Work range: ${round(input.range.start)} s to ${round(input.range.end)} s. Only cut inside it.`,
    `Clips on the main track:\n${input.clips.map(item => `${round(item.start)}-${round(item.end)} ${item.name}`).join('\n') || '(none)'}`,
    `Quiet stretches (no speech or sound above the noise floor):\n${input.silences.map(item => `${round(item.start)}-${round(item.end)}`).join('\n') || '(none found)'}`,
    `Transcript, one word per line as start-end word:\n${wordLines(input.words, input.range) || '(no speech found)'}`,
  ].join('\n\n');

  const content: any[] = [];
  for (const frame of input.frames) {
    const [, type, data] = DATA_JPEG.exec(frame.image)!;
    content.push({ type: 'text', text: `Still at ${round(frame.t)} s:` });
    content.push({ type: 'image', source: { type: 'base64', media_type: `image/${type.toLowerCase()}`, data } });
  }
  content.push({ type: 'text', text: facts });

  return {
    model: VIDEO_AI_MODEL,
    max_tokens: 32000,
    betas: [VIDEO_AI_FALLBACK_BETA],
    fallbacks: 'default' as const,
    output_config: {
      effort: 'high' as const,
      format: { type: 'json_schema' as const, schema: PLAN_JSON_SCHEMA },
    },
    system: [{ type: 'text' as const, text: SYSTEM, cache_control: { type: 'ephemeral' as const } }],
    messages: [{ role: 'user' as const, content }],
  };
}

/** Checks the plan: valid JSON, cuts inside the range, sorted, merged, none tiny. */
export function readCutReply(text: string, input: Pick<CutInput, 'range'>): CutPlan {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { throw new HttpError(502, 'Spyda AI returned an unreadable plan. Your credits were refunded; try again.'); }
  const plan = PlanSchema.safeParse(parsed);
  if (!plan.success) throw new HttpError(502, 'Spyda AI returned an unreadable plan. Your credits were refunded; try again.');
  const { start: lo, end: hi } = input.range;
  const cuts = plan.data.cuts
    .map(cut => ({ ...cut, start: round(Math.max(lo, Math.min(cut.start, cut.end))), end: round(Math.min(hi, Math.max(cut.start, cut.end))), reason: cut.reason.slice(0, 140) }))
    .filter(cut => cut.end - cut.start >= 0.1)
    .sort((a, b) => a.start - b.start);
  const merged: CutPlan['cuts'] = [];
  for (const cut of cuts) {
    const last = merged[merged.length - 1];
    if (last && cut.start <= last.end) { last.end = Math.max(last.end, cut.end); continue; }
    merged.push({ ...cut });
  }
  return { summary: plan.data.summary.slice(0, 600), cuts: merged };
}

export async function planCuts(input: CutInput, client = new Anthropic()): Promise<CutPlan> {
  const stream = client.beta.messages.stream(buildCutRequest(input) as any);
  const message = await stream.finalMessage();
  if (message.stop_reason === 'refusal') {
    throw new HttpError(422, 'Spyda AI declined this request. Your credits were refunded; try asking differently.');
  }
  if (message.stop_reason === 'max_tokens') {
    throw new HttpError(502, 'The plan was too long to finish. Your credits were refunded; try a shorter part of the edit.');
  }
  const text = message.content
    .filter(block => block.type === 'text')
    .map(block => (block as { text: string }).text)
    .join('');
  return readCutReply(text, input);
}
