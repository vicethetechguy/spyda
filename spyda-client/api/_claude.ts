import Anthropic from '@anthropic-ai/sdk';
import { HttpError, refundGenerationCredits, reserveGenerationCredits, withGenerationCharge, type GenerationCharge } from './_billing.js';

/**
 * A person's own Claude API key, saved in Workspace Preferences and sent as
 * `x-spyda-anthropic-key` on the requests that use Claude (motion designs, the
 * motion pipeline, the video AI). When it is there, Claude runs on that key;
 * otherwise on Spyda's own ANTHROPIC_API_KEY. The key is never logged or stored
 * here.
 */

const HEADER = 'x-spyda-anthropic-key';

/** Anthropic keys start "sk-ant-"; anything else is ignored rather than sent on. */
export function claudeKeyFrom(req: any): string {
  const key = String(req?.headers?.[HEADER] || '').trim();
  return /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key) ? key : '';
}

/** A client on the person's key, or undefined to use Spyda's (the functions' default). */
export function claudeClientFor(req: any): Anthropic | undefined {
  const key = claudeKeyFrom(req);
  return key ? new Anthropic({ apiKey: key }) : undefined;
}

/** Whether Claude can run for this request: the person's key or Spyda's. */
export function claudeAvailable(req: any): boolean {
  return Boolean(claudeKeyFrom(req) || process.env.ANTHROPIC_API_KEY);
}

/**
 * Anthropic's answer when the person's own key is refused or out of credit,
 * told in their terms. Other errors pass through unchanged.
 */
export function explainClaudeKeyError(req: any, error: any): any {
  if (!claudeKeyFrom(req)) return error;
  const status = Number(error?.status || 0);
  if (status === 401 || status === 403) {
    return new HttpError(400, 'Anthropic refused your Claude API key. Check it in Workspace Preferences, or remove it to use Spyda credits.');
  }
  if (status === 402 || /credit balance is too low/i.test(String(error?.message || ''))) {
    return new HttpError(402, 'Your Anthropic account is out of credit. Add credit at console.anthropic.com, or remove your key in Workspace Preferences.');
  }
  return error;
}

/**
 * Charges for a Claude request. On the person's own key Spyda takes only its
 * 10-credit fee (the 'claude-key' price); if their wallet cannot cover it, the
 * request still runs on their key, uncharged (charge is null then). Without a
 * key it is the normal price for `mode` on Spyda's key. Refunds a failed run.
 */
export async function withClaudeFee<T>(
  req: any,
  userId: string,
  mode: string,
  run: () => Promise<T>,
  succeeded: (result: T) => boolean = () => true,
): Promise<{ result: T; charge: GenerationCharge | null }> {
  if (!claudeKeyFrom(req)) return withGenerationCharge(userId, mode, false, run, succeeded);

  let charge: GenerationCharge | null = null;
  try {
    charge = await reserveGenerationCredits(userId, 'claude-key', false);
  } catch (error) {
    // Not enough credits for the fee: their own key runs it anyway.
    if (!(error instanceof HttpError && error.status === 402)) throw error;
  }
  let result: T;
  try {
    result = await run();
  } catch (error) {
    if (charge) await refundGenerationCredits(charge.chargeId);
    throw error;
  }
  if (!succeeded(result)) {
    if (charge) await refundGenerationCredits(charge.chargeId);
    throw new HttpError(502, charge ? 'Claude returned nothing. Your credits were refunded.' : 'Claude returned nothing.');
  }
  return { result, charge };
}
