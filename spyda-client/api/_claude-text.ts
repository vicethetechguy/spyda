import Anthropic from '@anthropic-ai/sdk';
import { HttpError } from './_billing.js';
import { recordClaudeUsage } from './_claude-usage.js';

/**
 * Claude as a choice in Spyda AI's chats and in Studio's ebook and slide
 * builder, beside GPT. The prompts are the ones GPT gets (OpenAI chat
 * messages), turned into Claude's shape here, so both work from one brief.
 */

/** ANTHROPIC_TEXT_MODEL overrides it, e.g. claude-opus-5-5 for an account with zero data retention. */
export const claudeTextModel = () => process.env.ANTHROPIC_TEXT_MODEL || 'claude-opus-5-6';
export const CLAUDE_LABEL = 'Claude Opus 5.6';
export const claudeLabel = () => (claudeTextModel() === 'claude-opus-5-6' ? CLAUDE_LABEL : 'Claude');
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

type OpenAiMessage = { role: string; content: any };

/** OpenAI chat messages as Claude's system prompt and turns, pictures included. */
export function toClaudeMessages(messages: OpenAiMessage[]) {
  const system = messages.filter(message => message.role === 'system').map(message => String(message.content)).join('\n\n');
  const turns = messages.filter(message => message.role !== 'system').map(message => {
    const role = message.role === 'assistant' ? 'assistant' as const : 'user' as const;
    if (typeof message.content === 'string') return { role, content: message.content };
    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    for (const part of message.content) {
      if (part.type === 'text') { if (String(part.text).trim()) content.push({ type: 'text', text: part.text }); continue; }
      const image = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/i.exec(String(part.image_url?.url || ''));
      if (!image) continue;
      const kind = image[1].toLowerCase();
      content.push({ type: 'image', source: { type: 'base64', media_type: `image/${kind === 'jpg' ? 'jpeg' : kind}` as 'image/png', data: image[2] } });
    }
    return { role, content };
  });
  // The first turn must be the person's; a trimmed history can start with a reply.
  while (turns.length && turns[0].role === 'assistant') turns.shift();
  return { system, turns };
}

export type ClaudeAsk = {
  /** Named in the Claude costs table (Admin). */
  feature: string;
  messages: OpenAiMessage[];
  effort: 'low' | 'medium' | 'high';
  maxTokens: number;
  client?: Anthropic;
  tools?: Anthropic.Beta.BetaTool[];
  /** Stops before the server's 300-second limit would cut the request off with its credits still taken. */
  timeoutMs?: number;
};

export async function askClaude({ feature, messages, effort, maxTokens, client = new Anthropic(), tools, timeoutMs = 270_000 }: ClaudeAsk) {
  const { system, turns } = toClaudeMessages(messages);
  const message = await client.beta.messages.stream({
    model: claudeTextModel(),
    max_tokens: maxTokens,
    betas: [FALLBACK_BETA],
    fallbacks: 'default',
    output_config: { effort },
    // Every batch of a build sends the same instructions first, so they are cached.
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    messages: turns,
    ...(tools ? { tools } : {}),
  }, { signal: AbortSignal.timeout(timeoutMs) }).finalMessage();
  await recordClaudeUsage(feature, message, client);
  if (message.stop_reason === 'refusal') throw new HttpError(422, 'Claude declined this request. Try asking differently, or pick GPT.');
  if (message.stop_reason === 'max_tokens') throw new HttpError(502, 'Claude ran out of room before finishing. Ask for less at once.');
  const text = message.content.filter(block => block.type === 'text').map(block => (block as { text: string }).text).join('').trim();
  const calls = message.content.filter(block => block.type === 'tool_use') as Array<{ name: string; input: unknown }>;
  return { text, calls };
}

/** Claude's own errors, in words a person can act on; ones already written for people pass through. */
export function claudeProblem(error: any): HttpError {
  if (error instanceof HttpError) return error;
  const status = Number(error?.status || 0);
  console.error('[claude-text]', status, error?.message);
  if (error instanceof Anthropic.APIUserAbortError) return new HttpError(504, 'Claude took too long on this. Try again, or ask for less at once.');
  if (status === 429 || status === 529) return new HttpError(503, 'Claude is very busy right now. Try again in a minute, or pick GPT.');
  return new HttpError(502, 'Claude could not answer right now. Try again, or pick GPT.');
}
