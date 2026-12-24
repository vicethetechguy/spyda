/**
 * Who is calling and whether they can pay, decided on the server.
 *
 * Every endpoint that spends the OpenAI key needs a Supabase access token
 * (`Authorization: Bearer <jwt>`). Image generation also reserves its credits
 * in the database before the image model runs, and refunds them if it fails,
 * so an image costs credits exactly once whatever the browser does afterwards.
 */
import { createClient } from '@supabase/supabase-js';
import { FREE_AI_PER_DAY, isFreePeriod } from '../src/lib/free-period.js';

declare const process: {
  env: Record<string, string | undefined>;
};

export type BillingUser = { id: string };

export type GenerationCharge = {
  chargeId: string;
  creditsCharged: number;
  tokensAwarded: number;
  walletBalance: number;
};

/** The parts of a Supabase client this module uses, so tests can stand in for it. */
export type BillingDb = {
  auth: { getUser(jwt: string): Promise<{ data: { user: { id: string } | null }; error: unknown }> };
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: any; error: any }>;
};

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let cachedDb: BillingDb | null = null;
let dbOverride: BillingDb | null = null;

/** Tests swap the database in; pass null to go back to the real one. */
export function setBillingDb(db: BillingDb | null) {
  dbOverride = db;
}

export function billingDb(): BillingDb {
  if (dbOverride) return dbOverride;
  if (cachedDb) return cachedDb;
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !serviceKey) {
    throw new HttpError(500, 'Spyda billing is not configured on the server (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY).');
  }
  cachedDb = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }) as unknown as BillingDb;
  return cachedDb;
}

export function bearerToken(req: any): string {
  const header = String(req?.headers?.authorization || req?.headers?.Authorization || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

/** The signed-in caller, or a 401. */
export async function requireUser(req: any): Promise<BillingUser> {
  const jwt = bearerToken(req);
  if (!jwt) throw new HttpError(401, 'Sign in to use Spyda.');
  const { data, error } = await billingDb().auth.getUser(jwt);
  const id = data?.user?.id;
  if (error || !id) throw new HttpError(401, 'Your session has expired. Sign in again.');
  return { id };
}

/** 'groq' (Qwen 3.8 27B + GPT-Image 2.6), 'openai' (GPT-6.2 Sol), 'openai-astra' (GPT-6.3 Astra) 'groq-only' (Groq alone, no images), 'claude' (Claude) or 'duo' (GPT and Claude together), as the app sends it. */
export function readModelMode(req: any, fallback?: unknown): string {
  const value = String(req?.headers?.['x-spyda-model-mode'] || fallback || '').trim().toLowerCase();
  if (value === 'groq-only') return 'groq-only';
  if (value === 'openai-astra' || value === 'claude' || value === 'duo') return value;
  return value === 'groq' ? 'groq' : 'openai';
}

/** The price of a new picture. Claude makes none: GPT-Image draws it, at the flagship's price. */
export function readPictureMode(req: any, fallback?: unknown): string {
  const mode = readModelMode(req, fallback);
  return mode === 'claude' || mode === 'duo' ? 'openai-astra' : mode;
}

/** Groq has no image model, so "Groq only" cannot make a new image. */
export const GROQ_ONLY_NO_IMAGES = 'Groq only can chat and edit in Canvas mode, but it cannot make new images. Pick another model beside the message box to generate a version.';

/** The caller pays with their own OpenAI key when they send one. */
export function isByok(req: any): boolean {
  return Boolean(String(req?.headers?.['x-spyda-openai-key'] || '').trim());
}

/**
 * What each AI job is worth, only to count free use against the daily limit
 * while Spyda is free. The database keeps the real prices.
 */
const FREE_WORTH: Record<string, number> = {
  motion: 1500, 'video-cut': 700, 'video-assist': 250, 'motion-plan': 10,
  'magic-claude': 150, 'magic-gpt': 300, 'magic-ultra': 700, 'magic-repair': 100,
  'openai-astra': 60, openai: 30, groq: 20,
};
const FREE_ID = 'free:';

/**
 * The charge for AI work while Spyda is free (src/lib/free-period.ts): nothing
 * leaves the wallet and no SPYDA is earned. `worth` is what the work normally
 * costs, noted in generation_charges as an already settled row so one account
 * cannot run up an unlimited bill; 0 is work on the person's own key.
 */
export async function reserveFree(userId: string, modelMode: string, worth: number): Promise<GenerationCharge> {
  const db = billingDb() as any;
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const [wallet, used] = await Promise.all([
    db.from('profiles').select('wallet_balance').eq('id', userId).maybeSingle(),
    worth ? db.from('generation_charges').select('amount').eq('user_id', userId).like('model_mode', `${FREE_ID}%`).gte('created_at', since) : { data: [] },
  ]);
  if (wallet.error) throw new HttpError(500, 'Spyda could not open your wallet. Try again in a moment.');
  if (!wallet.data) throw new HttpError(402, 'No Spyda wallet was found for this account.');
  if (used.error) console.error('Spyda could not read free AI use', used.error);
  const total = ((used.data ?? []) as Array<{ amount: number }>).reduce((sum, row) => sum + Number(row.amount || 0), 0);
  if (total + worth > FREE_AI_PER_DAY) {
    throw new HttpError(429, "You have used today's free Spyda AI. It opens again within 24 hours. Your downloads and all the editors stay free.");
  }
  let chargeId = '';
  if (worth) {
    const { data, error } = await db.from('generation_charges')
      .insert({ user_id: userId, model_mode: FREE_ID + modelMode, amount: worth, status: 'refunded' }).select('id').single();
    // The gift still works if the note cannot be saved.
    if (error) console.error('Spyda could not note free AI use', error);
    else chargeId = FREE_ID + data.id;
  }
  return { chargeId, creditsCharged: 0, tokensAwarded: 0, walletBalance: Number(wallet.data.wallet_balance || 0) };
}

/** Takes the credits now; the database decides the price and awards SPYDA. */
export async function reserveGenerationCredits(userId: string, modelMode: string, byok: boolean): Promise<GenerationCharge> {
  if (isFreePeriod()) {
    // Magic Layers, motion and video always run on Spyda's keys, so a personal key does not make them free of cost.
    const ownKey = modelMode === 'claude-key' || (byok && /^(groq|openai|openai-astra)$/.test(modelMode));
    const worth = ownKey ? 0 : FREE_WORTH[modelMode];
    if (worth === undefined) throw new HttpError(400, 'Unknown generation model.');
    return reserveFree(userId, modelMode, worth);
  }
  const { data, error } = await billingDb().rpc('reserve_generation_credits', {
    p_user_id: userId,
    p_model_mode: modelMode,
    p_byok: byok,
  });
  if (error) {
    const message = String(error.message || '');
    if (error.code === 'P0001' || /not enough/i.test(message)) {
      throw new HttpError(402, 'Not enough Spyda credits for this generation. Top up your wallet and try again.');
    }
    if (error.code === '22023' && modelMode.startsWith('magic-')) {
      throw new HttpError(503, 'Magic Layers prices are not set up yet (migration 20261229000000_magic_layers_prices.sql). Standard still works.');
    }
    if (error.code === '22023') throw new HttpError(400, 'Unknown generation model.');
    if (error.code === 'P0002') throw new HttpError(402, 'No Spyda wallet was found for this account.');
    throw new HttpError(500, 'Spyda could not charge credits for this generation.');
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.charge_id) throw new HttpError(500, 'Spyda could not charge credits for this generation.');
  return {
    chargeId: String(row.charge_id),
    creditsCharged: Number(row.credits_charged || 0),
    tokensAwarded: Number(row.tokens_awarded || 0),
    walletBalance: Number(row.wallet_balance || 0),
  };
}

/** Gives the credits back. Never throws: a failed refund must not hide the original error. */
export async function refundGenerationCredits(chargeId: string): Promise<boolean> {
  // Free work on the person's own key has nothing to give back.
  if (!chargeId) return false;
  try {
    if (chargeId.startsWith(FREE_ID)) {
      const { error } = await (billingDb() as any).from('generation_charges').delete().eq('id', chargeId.slice(FREE_ID.length));
      if (error) console.error('Spyda could not give back free AI use', chargeId, error);
      return !error;
    }
    const { data, error } = await billingDb().rpc('refund_generation_credits', { p_charge_id: chargeId });
    if (error) {
      console.error('Spyda could not refund generation charge', chargeId, error);
      return false;
    }
    const row = Array.isArray(data) ? data[0] : data;
    return Boolean(row?.refunded);
  } catch (error) {
    console.error('Spyda could not refund generation charge', chargeId, error);
    return false;
  }
}

/**
 * Charges first, runs the generation, refunds if it throws or produced nothing.
 * The charge details come back so the app can show the SPYDA award.
 */
export async function withGenerationCharge<T>(
  userId: string,
  modelMode: string,
  byok: boolean,
  run: () => Promise<T>,
  succeeded: (result: T) => boolean = () => true,
): Promise<{ result: T; charge: GenerationCharge }> {
  if (modelMode === 'groq-only') throw new HttpError(400, GROQ_ONLY_NO_IMAGES);
  const charge = await reserveGenerationCredits(userId, modelMode, byok);
  let result: T;
  try {
    result = await run();
  } catch (error) {
    await refundGenerationCredits(charge.chargeId);
    throw error;
  }
  if (!succeeded(result)) {
    await refundGenerationCredits(charge.chargeId);
    throw new HttpError(502, 'The image model returned no picture. Your credits were refunded.');
  }
  return { result, charge };
}

/**
 * Motion studio: 2,000 credits for one motion design, split across its stages.
 * The database keeps the prices (motion_stage_price) and decides each run:
 * the first run of a stage in a project is paid and the next two are free.
 */
export const MOTION_STAGE_PRICES = {
  discovery: 400,
  direction: 150,
  research: 800,
  script: 100,
  storyboard: 800,
  spec: 800,
  production: 3000,
  qc: 750,
} as const;
export type MotionChargedStage = keyof typeof MOTION_STAGE_PRICES;

const MOTION_PRICING_MISSING = 'Motion studio prices are not set up yet (migration 20261213000000_motion_pipeline_stage_pricing.sql).';

export async function withMotionStageCharge<T>(
  userId: string,
  pipelineId: string,
  stage: MotionChargedStage,
  run: () => Promise<T>,
  succeeded: (result: T) => boolean = () => true,
  /** Claude runs this stage on the person's own key: Spyda's 10-credit fee instead of the stage price. */
  ownKey = false,
): Promise<{ result: T; charge: GenerationCharge & { freeReworks: number } }> {
  if (isFreePeriod()) return withFreeMotionStage(userId, pipelineId, stage, run, succeeded, ownKey);
  const { data, error } = await billingDb().rpc('reserve_motion_stage', { p_user_id: userId, p_pipeline_id: pipelineId, p_stage: stage, ...(ownKey ? { p_own_key: true } : {}) });
  if (error) {
    const message = String(error.message || '');
    if (error.code === 'P0001' || /not enough/i.test(message)) {
      throw new HttpError(402, `This stage uses ${MOTION_STAGE_PRICES[stage]} credits. Top up your wallet and try again.`);
    }
    if (error.code === 'P0003') throw new HttpError(409, message || 'Approve the concept, storyboard and motion specification before production.');
    if (error.code === '22023') throw new HttpError(400, 'Unknown motion stage.');
    if (error.code === 'P0002') throw new HttpError(402, 'No Spyda wallet was found for this account.');
    if (error.code === '42883' || error.code === 'PGRST202' || /could not find the function|does not exist/i.test(message)) {
      throw new HttpError(503, MOTION_PRICING_MISSING);
    }
    throw new HttpError(500, 'Spyda could not charge credits for this stage.');
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.run_id) throw new HttpError(500, 'Spyda could not charge credits for this stage.');
  const refund = async () => {
    try {
      const { error: refundError } = await billingDb().rpc('refund_motion_stage', { p_run_id: row.run_id });
      if (refundError) console.error('Spyda could not refund motion stage', row.run_id, refundError);
    } catch (refundError) {
      console.error('Spyda could not refund motion stage', row.run_id, refundError);
    }
  };
  let result: T;
  try {
    result = await run();
  } catch (runError) {
    await refund();
    throw runError;
  }
  if (!succeeded(result)) {
    await refund();
    throw new HttpError(502, 'Claude returned no animation. Your credits were refunded.');
  }
  return {
    result,
    charge: {
      chargeId: String(row.charge_id || ''),
      creditsCharged: Number(row.credits_charged || 0),
      tokensAwarded: Number(row.tokens_awarded || 0),
      walletBalance: Number(row.wallet_balance || 0),
      freeReworks: Number(row.free_reworks || 0),
    },
  };
}

/**
 * A motion stage while Spyda is free. The run is still written down, so the
 * review gate holds and a project started now carries on after the gift ends.
 */
async function withFreeMotionStage<T>(userId: string, pipelineId: string, stage: MotionChargedStage, run: () => Promise<T>, succeeded: (result: T) => boolean, ownKey: boolean) {
  const runs = () => (billingDb() as any).from('motion_pipeline_runs');
  const { data, error } = await runs().select('stage').eq('user_id', userId).eq('pipeline_id', pipelineId).eq('status', 'active');
  if (error) console.error('Spyda could not read the motion project', pipelineId, error);
  const done = ((data ?? []) as Array<{ stage: string }>).map(row => row.stage);
  if (!error && stage === 'production' && !['direction', 'storyboard', 'spec'].every(needed => done.includes(needed))) {
    throw new HttpError(409, 'Approve the concept, storyboard and motion specification before production.');
  }
  const charge = await reserveFree(userId, `motion-${stage}`, ownKey ? 0 : MOTION_STAGE_PRICES[stage]);
  let result: T;
  try {
    result = await run();
    if (!succeeded(result)) throw new HttpError(502, 'Claude returned no animation. Please try again.');
  } catch (runError) {
    await refundGenerationCredits(charge.chargeId);
    throw runError;
  }
  const { error: noteError } = await runs().insert({ user_id: userId, pipeline_id: pipelineId, stage });
  if (noteError) console.error('Spyda could not note the motion stage', pipelineId, stage, noteError);
  return { result, charge: { ...charge, freeReworks: ownKey ? 0 : 2 - (done.filter(name => name === stage).length % 3) } };
}

/** The pipeline project id the page sends, checked. */
export function readPipelineId(body: any): string {
  const id = String(body?.pipelineId || '');
  if (!/^motion-[a-z0-9-]{4,60}$/.test(id)) throw new HttpError(400, 'Missing motion project.');
  return id;
}

export function billingSummary(charge: GenerationCharge) {
  return {
    creditsCharged: charge.creditsCharged,
    tokensAwarded: charge.tokensAwarded,
    walletBalance: charge.walletBalance,
  };
}

/**
 * An AI provider's account problem (no credits, quota, billing, rate limit)
 * is Spyda's to fix, not the user's: say so plainly instead of passing on the
 * provider's message and its billing link. The charge was already refunded.
 */
export function friendlyProviderError(message: string): string {
  if (/no credits|insufficient_quota|exceeded your current quota|billing|quota/i.test(message)) {
    return "Spyda's image service is unavailable right now. Your credits were refunded. Please try again a little later.";
  }
  if (/rate limit|too many requests/i.test(message)) {
    return 'Spyda is very busy right now. Your credits were refunded. Please try again in a minute.';
  }
  return message;
}

export function sendError(res: any, error: any, fallback: string) {
  if (error instanceof HttpError) return res.status(error.status).json({ ok: false, error: error.message });
  return res.status(500).json({ ok: false, error: friendlyProviderError(String(error?.message || fallback)) });
}
