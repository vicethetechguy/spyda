import { userContent } from './_assist.js';
import { samplingFor } from './_models.js';
import type { Reference } from './_references.js';

/**
 * GPT and Claude working together: Claude does the work, then GPT reads it as
 * a second pair of eyes and sends back only the operations it would correct.
 * Sending corrections rather than a second version keeps it quick and keeps
 * Claude's design intact.
 */

const REVIEW_SYSTEM = `You are the second pair of eyes on work another designer just did in the Spyda app. You get the rules they worked under, the request with the document, and their draft: a numbered list of operations.

Look for real problems only: wrong or invented facts, spelling and grammar, wording that does not answer the request, text that will not fit its box, elements outside the page or overlapping by accident, weak contrast, broken consistency between pages, and operations that break the rules. Leave taste alone: do not restyle or rewrite good work.

Reply with JSON only:
{ "fixes": [ { "index": <operation number>, "operation": { the whole corrected operation, same "op" as the original } } ] }
Return { "fixes": [] } when the draft is good.`;

/** The draft with GPT's corrections put in. Anything malformed or of another kind is ignored. */
export function applyFixes(operations: unknown[], raw: string): { operations: unknown[]; fixed: number } {
  const parsed = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
  if (!Array.isArray(parsed?.fixes)) throw new Error('The review came back in the wrong shape.');
  const out = [...operations];
  let fixed = 0;
  for (const fix of parsed.fixes) {
    const at = Number(fix?.index) - 1;
    const original = out[at] as any;
    if (!original || !fix.operation || fix.operation.op !== original.op) continue;
    // A new page keeps its name, so later operations still find it.
    out[at] = { ...fix.operation, ...(original.ref ? { ref: original.ref } : {}) };
    fixed++;
  }
  return { operations: out, fixed };
}

export async function reviewOperations(
  input: { messages: Array<{ role: string; content: any }>; operations: unknown[]; references: Reference[] },
  key: string,
  model: string,
  effort: 'low' | 'medium' = 'low',
) {
  const [rules, request] = input.messages;
  const asked = typeof request.content === 'string' ? request.content : request.content.find((part: any) => part.type === 'text')?.text || '';
  const draft = input.operations.map((operation, index) => `${index + 1}. ${JSON.stringify(operation)}`).join('\n');
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      ...samplingFor(model, 0.2, effort),
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: REVIEW_SYSTEM },
        { role: 'user', content: userContent(`Rules the designer worked under:\n${rules.content}\n\n---\nThe request and document:\n${asked}\n\n---\nThe draft:\n${draft}`, input.references) },
      ],
    }),
    // The draft is already good to use: a slow review is dropped rather than waited for.
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok) throw new Error(`Review failed (${response.status}).`);
  const payload = await response.json();
  return applyFixes(input.operations, String(payload?.choices?.[0]?.message?.content || ''));
}
