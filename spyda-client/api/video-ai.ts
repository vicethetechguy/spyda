import { availableVoices, narrate, requireVoice, speechRequest } from './_video-voices.js';
import { directionInput } from '../src/core/motion-direction.js';
import { planAnimation } from './_animator-director.js';
import { HttpError, withGenerationCharge, billingSummary, requireUser, sendError } from './_billing.js';
import { VIDEO_AI_MODEL, readDirectorInput, planDirector, planCuts, planEdit, readCutInput, readEditInput, readTranscribeInput, transcribe } from './_video-ai.js';
import { planAssist, readAssistInput, readAssistLimits } from './_video-assist.js';
import { claudeAvailable, claudeClientFor, explainClaudeKeyError, withClaudeFee } from './_claude.js';

declare const process: {
  env: Record<string, string | undefined>;
};

export const config = {
  maxDuration: 300,
};

/**
 * POST { action: 'transcribe', audio: 'data:audio/wav;base64,…', offset }
 *   -> { ok, words: [{ word, start, end }] }
 *   Hearing the edit is part of the cut request and is not charged on its own.
 *
 * POST { action: 'cut', request, duration, range, words, silences, clips, frames }
 *   -> { ok, summary, cuts: [{ start, end, kind, reason }], model, billing }
 *   Charged at the 'video-cut' price before Claude runs, refunded if it fails.
 *
 * POST { action: 'edit', request, duration, words, clips, titles, frames }
 *   -> { ok, summary, captions, titles, transitions, model, billing }
 *   The Edit page's plan; same price as a cut plan ('video-cut').
 *
 * POST { action: 'assist', page, request, context, frames, history, limits }
 *   -> { ok, page, plan, model, billing }
 *   Spyda AI on the Color, Sound, Photo, Export, Media and Mixer pages: a plan
 *   in that page's own settings (api/_video-assist.ts). 'video-assist' price.
 *
 * Signed-in callers only; this runs on Spyda's Anthropic and Groq accounts.
 */
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  try {
    const user = await requireUser(req);
    const action = String(req.body?.action || '');

    if (action === 'transcribe') {
      const { audio, offset } = readTranscribeInput(req.body);
      const words = await transcribe(audio, offset);
      return res.status(200).json({ ok: true, words });
    }

    if (action === 'animator') {
      const input = directionInput.safeParse(req.body);
      if (!input.success) throw new HttpError(400, 'Check the animation brief and layer details.');
      if (!claudeAvailable(req)) throw new HttpError(500, 'Configure Claude to use AI motion direction.');
      const { result, charge } = await withClaudeFee(req, user.id, 'video-assist', () => planAnimation(input.data, claudeClientFor(req)));
      return res.status(200).json({ ok: true, variations: result, ...(charge ? { billing: billingSummary(charge) } : {}) });
    }

    if (action === 'cut') {
      if (!claudeAvailable(req)) {
        return res.status(500).json({ ok: false, error: 'ANTHROPIC_API_KEY is not configured, so Spyda AI cannot edit videos yet.' });
      }
      const input = readCutInput(req.body);
      const { result, charge } = await withClaudeFee(req, user.id, 'video-cut', () => planCuts(input, claudeClientFor(req)));
      return res.status(200).json({ ok: true, ...result, model: VIDEO_AI_MODEL, ...(charge ? { billing: billingSummary(charge) } : {}) });
    }

    if (action === 'voices') return res.status(200).json({ ok: true, voices: availableVoices() });
    if (action === 'speech') {
      const request = speechRequest.safeParse(req.body);
      if (!request.success) throw new HttpError(400, 'Choose a voice and enter up to 1,200 characters.');
      const {voice,text} = request.data;
      requireVoice(voice);
      const {result,charge} = await withGenerationCharge(user.id, 'video-assist', false, () => narrate(voice,text));
      return res.status(200).json({ok:true,audio:result,...(charge ? {billing:billingSummary(charge)} : {})});
    }

    if (action === 'director') {
      const input = readDirectorInput(req.body);
      if (!claudeAvailable(req)) throw new HttpError(500, 'Configure a Claude API key to use AI Director.');
      if (input.voice !== 'none') requireVoice(input.voice);
      const run = () => planDirector(input, claudeClientFor(req));
      // Narrated plans use a server-paid speech model even when Claude uses a personal key.
      const { result, charge } = input.voice === 'none'
        ? await withClaudeFee(req, user.id, 'video-cut', run)
        : await withGenerationCharge(user.id, 'video-cut', false, run);
      return res.status(200).json({ ok: true, ...result, ...(charge ? { billing: billingSummary(charge) } : {}) });
    }

    if (action === 'edit') {
      if (!claudeAvailable(req)) {
        return res.status(500).json({ ok: false, error: 'ANTHROPIC_API_KEY is not configured, so Spyda AI cannot edit videos yet.' });
      }
      const input = readEditInput(req.body);
      const { result, charge } = await withClaudeFee(req, user.id, 'video-cut', () => planEdit(input, claudeClientFor(req)));
      return res.status(200).json({ ok: true, ...result, model: VIDEO_AI_MODEL, ...(charge ? { billing: billingSummary(charge) } : {}) });
    }

    if (action === 'assist') {
      if (!claudeAvailable(req)) {
        return res.status(500).json({ ok: false, error: 'ANTHROPIC_API_KEY is not configured, so Spyda AI cannot edit videos yet.' });
      }
      const input = readAssistInput(req.body);
      const limits = readAssistLimits(req.body);
      const { result, charge } = await withClaudeFee(req, user.id, 'video-assist', () => planAssist(input, limits, claudeClientFor(req)));
      return res.status(200).json({ ok: true, page: input.page, plan: result, model: VIDEO_AI_MODEL, ...(charge ? { billing: billingSummary(charge) } : {}) });
    }

    throw new HttpError(400, 'Unknown Spyda AI action.');
  } catch (error: any) {
    return sendError(res, explainClaudeKeyError(req, error), 'Spyda AI could not edit this video.');
  }
}
