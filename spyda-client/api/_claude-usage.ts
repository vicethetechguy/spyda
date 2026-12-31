import { billingDb } from './_billing.js';

/**
 * What each Claude call really cost: the token counts Anthropic returns with
 * every reply, priced in US dollars, written to claude_usage
 * (20261222000000_claude_usage.sql) and to the server log. Spyda Admin shows
 * the averages (Admin → Claude costs). Recording never fails a request.
 */

/** US dollars per million tokens. Thinking is billed as output. */
const PRICES: Record<string, { input: number; output: number; cacheWrite: number; cacheRead: number }> = {
  'claude-opus-5-6': { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  'claude-opus-5-5': { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
};
const FALLBACK = PRICES['claude-opus-5-6'];

export type ClaudeUsage = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  /** 'fast' when the call ran in fast mode, which costs twice the standard rates. */
  speed?: string | null;
};

export function claudeCostUsd(model: string, usage: ClaudeUsage): number {
  const price = PRICES[model] ?? FALLBACK;
  const cost = (Number(usage.input_tokens) || 0) * price.input
    + (Number(usage.output_tokens) || 0) * price.output
    + (Number(usage.cache_creation_input_tokens) || 0) * price.cacheWrite
    + (Number(usage.cache_read_input_tokens) || 0) * price.cacheRead;
  return Math.round(cost * (usage.speed === 'fast' ? 2 : 1)) / 1_000_000;
}

/** Opus 5.6 can stop with a reply that breaks the JSON shape it was asked for: never use that reply. */
export const missedSchema = (message: { stop_reason?: string | null }) => message.stop_reason === 'schema_enforcement_failed';

/** True when the call ran on the person's own key rather than Spyda's. */
function onOwnKey(client: { apiKey?: string | null } | undefined) {
  const key = client?.apiKey || '';
  return Boolean(key) && key !== (process.env.ANTHROPIC_API_KEY || '');
}

export async function recordClaudeUsage(
  feature: string,
  message: { model?: string; usage?: ClaudeUsage | null; stop_reason?: string | null },
  client?: { apiKey?: string | null },
): Promise<void> {
  try {
    const usage = message.usage ?? {};
    const model = String(message.model || 'claude-opus-5-6');
    const row = {
      feature,
      model,
      own_key: onOwnKey(client),
      input_tokens: Number(usage.input_tokens) || 0,
      output_tokens: Number(usage.output_tokens) || 0,
      cache_write_tokens: Number(usage.cache_creation_input_tokens) || 0,
      cache_read_tokens: Number(usage.cache_read_input_tokens) || 0,
      cost_usd: claudeCostUsd(model, usage),
      stop_reason: message.stop_reason ? String(message.stop_reason) : null,
    };
    console.info('[claude-usage]', JSON.stringify(row));
    const { error } = await (billingDb() as any).from('claude_usage').insert(row);
    if (error) console.warn('[claude-usage] not saved:', error.message);
  } catch (error) {
    console.warn('[claude-usage] not saved:', error instanceof Error ? error.message : error);
  }
}
