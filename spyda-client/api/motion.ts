import { HttpError, billingSummary, friendlyProviderError, readPipelineId, requireUser, sendError, withMotionStageCharge } from './_billing.js';
import { MOTION_MODEL, generateMotion, readMotionInput } from './_motion.js';
import { STAGE_MODELS, produceAnimation, readProductionInput, readStageInput, runStage, type ProductionEvent } from './_motion-pipeline.js';
import { claudeAvailable, claudeClientFor, claudeKeyFrom, explainClaudeKeyError, withClaudeFee } from './_claude.js';

declare const process: {
  env: Record<string, string | undefined>;
};

export const config = {
  maxDuration: 300,
};

/**
 * POST { image, brief, format, duration, previousCode?, runtimeError? }
 *   -> { ok, title, code, model, billing }
 *
 * Signed-in callers only. The motion price is charged before Claude runs and
 * refunded if it fails; personal OpenAI keys do not apply, because motion runs
 * on Spyda's Anthropic account.
 *
 * The production pipeline (src/pages/MotionPipeline.tsx) uses two more actions:
 *
 * POST { action: 'stage', pipelineId, stage, notes, duration, format, images, context }
 *   -> { ok, result, model, billing }
 *   One planning stage (discovery, direction, research, script, storyboard,
 *   spec or qc), on the model chosen for it.
 *
 * A whole motion design costs 6,800 credits, split by stage (MOTION_STAGE_PRICES
 * in _billing.ts): each stage is paid on its first run in a project and the
 * next two runs (reworks, refines) are free.
 *
 * POST { action: 'produce', pipelineId, approvals, context, assets, manifest, fonts, duration, previousCode?, fixes? }
 *   -> { ok, title, code, model, billing }
 *   Stage 8. Refused (409) until the concept, storyboard and motion spec are
 *   approved, here and in the database.
 *   With stream: true the reply is a text/event-stream (one JSON event per
 *   'data:' line; proxies pass it straight through, unlike other types they
 *   may compress and hold back), so the app can show Claude working:
 *   { type: 'status', text } as soon as Claude has the plan,
 *   { type: 'thinking' | 'code', text } as it goes, a heartbeat comment every
 *   few seconds, then { type: 'done', ...the reply } or { type: 'error', error }.
 *   Errors before Claude starts (sign-in, credits, approvals) are ordinary
 *   JSON replies as above.
 */

/**
 * A line-by-line event stream, opened on the first event. Text is gathered
 * and sent a few times a second rather than token by token.
 */
function liveReply(res: any) {
  let started = false;
  let ended = false;
  const pending: Record<'thinking' | 'code', string> = { thinking: '', code: '' };
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let ping: ReturnType<typeof setInterval> | null = null;
  const write = (event: Record<string, unknown>) => { if (!ended) res.write(`data: ${JSON.stringify(event)}\n\n`); };
  const flush = () => {
    flushTimer = null;
    for (const type of ['thinking', 'code'] as const) {
      if (pending[type]) { write({ type, text: pending[type] }); pending[type] = ''; }
    }
  };
  const start = () => {
    if (started) return;
    started = true;
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    // A first comment opens the stream at once; the heartbeat keeps it moving.
    if (!ended) res.write(': open\n\n');
    ping = setInterval(() => { if (!ended) res.write(': ping\n\n'); }, 5000);
  };
  return {
    get started() { return started; },
    send(event: ProductionEvent) {
      start();
      if (event.type === 'thinking' || event.type === 'code') {
        pending[event.type] += event.text;
        if (!flushTimer) flushTimer = setTimeout(flush, 150);
      } else {
        flush();
        write(event);
      }
    },
    finish(event: Record<string, unknown>) {
      if (flushTimer) clearTimeout(flushTimer);
      flush();
      write(event);
      ended = true;
      if (ping) clearInterval(ping);
      res.end();
    },
  };
}
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  try {
    const user = await requireUser(req);
    // The person's own Claude key (Workspace Preferences) or Spyda's.
    const claude = claudeClientFor(req);
    if (!claudeAvailable(req) && req.body?.action !== 'stage') {
      return res.status(500).json({ ok: false, error: 'ANTHROPIC_API_KEY is not configured, so motion design is unavailable.' });
    }
    const action = String(req.body?.action || '');
    if (action === 'stage') {
      const input = readStageInput(req.body);
      const { result, charge } = await withMotionStageCharge(user.id, readPipelineId(req.body), input.stage, () => runStage(input, claude), undefined, Boolean(claudeKeyFrom(req)) && STAGE_MODELS[input.stage] === 'claude');
      return res.status(200).json({ ok: true, result: result.result, model: result.model, ...(result.site ? { site: result.site } : {}), billing: { ...billingSummary(charge), freeReworks: charge.freeReworks } });
    }
    if (action === 'produce') {
      const input = readProductionInput(req.body);
      const live = req.body?.stream === true ? liveReply(res) : null;
      try {
        const { result, charge } = await withMotionStageCharge(user.id, readPipelineId(req.body), 'production', () => {
          // Credits are reserved: open the stream now, before Claude's first word.
          live?.send({ type: 'status', text: 'Claude has your approved plan.' });
          return produceAnimation(input, claude, live ? event => live.send(event) : undefined);
        }, motion => Boolean(motion.code), Boolean(claudeKeyFrom(req)));
        const reply = { ok: true, ...result, model: MOTION_MODEL, billing: { ...billingSummary(charge), freeReworks: charge.freeReworks } };
        if (live?.started) return live.finish({ type: 'done', ...reply });
        return res.status(200).json(reply);
      } catch (error: any) {
        if (!live?.started) throw error;
        const explained = explainClaudeKeyError(req, error);
        const message = explained instanceof HttpError ? explained.message : friendlyProviderError(String(explained?.message || 'Spyda could not finish the animation.'));
        return live.finish({ type: 'error', ok: false, error: message });
      }
    }

    const input = readMotionInput(req.body);
    const { result, charge } = await withClaudeFee(
      req,
      user.id,
      'motion',
      () => generateMotion(input, claude),
      motion => Boolean(motion.code),
    );
    return res.status(200).json({ ok: true, ...result, model: MOTION_MODEL, ...(charge ? { billing: billingSummary(charge) } : {}) });
  } catch (error: any) {
    return sendError(res, explainClaudeKeyError(req, error), 'Spyda could not make this motion design.');
  }
}
