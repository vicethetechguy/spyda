import { billingSummary, readPipelineId, requireUser, sendError, withGenerationCharge, withMotionStageCharge } from './_billing.js';
import { MOTION_MODEL, generateMotion, readMotionInput } from './_motion.js';
import { produceAnimation, readProductionInput, readStageInput, runStage } from './_motion-pipeline.js';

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
 * A whole motion design costs 2,000 credits, split by stage (MOTION_STAGE_PRICES
 * in _billing.ts): each stage is paid on its first run in a project and the
 * next two runs (reworks, refines) are free.
 *
 * POST { action: 'produce', pipelineId, approvals, context, assets, manifest, fonts, duration, previousCode?, fixes? }
 *   -> { ok, title, code, model, billing }
 *   Stage 8. Refused (409) until the concept, storyboard and motion spec are
 *   approved, here and in the database.
 */
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  try {
    const user = await requireUser(req);
    if (!process.env.ANTHROPIC_API_KEY && req.body?.action !== 'stage') {
      return res.status(500).json({ ok: false, error: 'ANTHROPIC_API_KEY is not configured, so motion design is unavailable.' });
    }
    const action = String(req.body?.action || '');
    if (action === 'stage') {
      const input = readStageInput(req.body);
      const { result, charge } = await withMotionStageCharge(user.id, readPipelineId(req.body), input.stage, () => runStage(input));
      return res.status(200).json({ ok: true, result: result.result, model: result.model, billing: { ...billingSummary(charge), freeReworks: charge.freeReworks } });
    }
    if (action === 'produce') {
      const input = readProductionInput(req.body);
      const { result, charge } = await withMotionStageCharge(user.id, readPipelineId(req.body), 'production', () => produceAnimation(input), motion => Boolean(motion.code));
      return res.status(200).json({ ok: true, ...result, model: MOTION_MODEL, billing: { ...billingSummary(charge), freeReworks: charge.freeReworks } });
    }

    const input = readMotionInput(req.body);
    const { result, charge } = await withGenerationCharge(
      user.id,
      'motion',
      false,
      () => generateMotion(input),
      motion => Boolean(motion.code),
    );
    return res.status(200).json({ ok: true, ...result, model: MOTION_MODEL, billing: billingSummary(charge) });
  } catch (error: any) {
    return sendError(res, error, 'Spyda could not make this motion design.');
  }
}
