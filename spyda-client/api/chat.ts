import Anthropic from '@anthropic-ai/sdk';
import { claudeProblem } from './_claude-text.js';
import { buildEditPrompt, chatProviderOrder, readTurns, replyWithClaude, requestChatReply } from './_chat.js';
import { assistWithClaude, readAssistInput, requestAssist } from './_assist.js';
import { claudeAvailable, claudeClientFor, explainClaudeKeyError } from './_claude.js';
import { planOutline, readBuildInput, readLinkedSites, writePages } from './_studio-build.js';
import { readReferences, referencePictures, referencesBlock } from './_references.js';
import { billingSummary, isByok, readModelMode, readPictureMode, requireUser, sendError, withGenerationCharge } from './_billing.js';
import { wantsFlagship } from './_models.js';
import { imageModel, mapOutputSize, mapQuality, normalizeGeneratedImageOutput, requestOpenAiImageEdit } from './_utils.js';

declare const process: {
  env: Record<string, string | undefined>;
};

export const config = {
  maxDuration: 300,
};

function readDimensions(value: any) {
  const width = Number(value?.width);
  const height = Number(value?.height);
  return width > 0 && height > 0 ? { width, height } : null;
}

/**
 * POST { action: 'reply', messages }            -> { ok, reply, edit }
 * POST { action: 'edit', instruction, image }   -> { ok, image, model, billing }
 *
 * Both need a signed-in caller. A reply never spends image-model money; an
 * edit charges credits before the image model runs and refunds on failure.
 */
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  const body = req.body || {};
  try {
    const user = await requireUser(req);

    const openaiKey = String(req.headers?.['x-spyda-openai-key'] || '').trim() || process.env.OPENAI_API_KEY || '';
    const groqKey = String(req.headers?.['x-spyda-groq-key'] || '').trim() || process.env.GROQ_API_KEY || '';

    // Studio: a whole ebook or deck, planned first (free), then written in charged batches.
    if (body.action === 'studio-build') {
      const input = readBuildInput(body);
      if (input.engine !== 'claude' && !openaiKey) return res.status(500).json({ ok: false, error: 'Building ebooks and slides needs OPENAI_API_KEY.' });
      if (input.engine !== 'gpt' && !claudeAvailable(req)) return res.status(503).json({ ok: false, error: 'Claude is not switched on here yet. Pick GPT, or add your own Claude key in Workspace Preferences.' });
      if (input.phase === 'outline') {
        const { outline, question } = await planOutline(input, openaiKey, undefined, claudeClientFor(req));
        return res.status(200).json({ ok: true, ...(outline ? { outline } : { question }) });
      }
      const { result, charge } = await writePages(user.id, input, openaiKey, req);
      return res.status(200).json({ ok: true, ...result, ...(charge ? { billing: billingSummary(charge) } : {}) });
    }

    // Spyda AI in canvas mode: layer operations for the editor to validate and apply.
    if (body.action === 'assist') {
      const keys = { groq: groqKey, openai: openaiKey };
      const mode = readModelMode(req, body.modelMode);
      const input = readAssistInput(body);
      // Websites named in the request are read here, so Spyda AI works from what they actually show.
      input.sites = await readLinkedSites(input.instruction);
      const result = (mode === 'claude' || mode === 'duo') && claudeAvailable(req)
        ? await assistWithClaude(mode, input, keys, claudeClientFor(req))
        : await requestAssist(input, keys, chatProviderOrder(mode, keys), wantsFlagship(mode));
      return res.status(200).json({ ok: true, ...result });
    }

    if (body.action === 'edit' || body.action === 'nft') {
      const collectible = body.action === 'nft';
      // Groq has no image model, so generating a version always needs OpenAI.
      if (!openaiKey) return res.status(500).json({ ok: false, error: 'Generating a new version needs OPENAI_API_KEY.' });
      const instruction = String(body.instruction || '').trim();
      const image = String(body.image || '');
      if (!instruction) return res.status(400).json({ ok: false, error: 'Say what should change.' });
      if (!image.startsWith('data:image/')) return res.status(400).json({ ok: false, error: 'Import the flyer to edit first.' });

      const model = imageModel || 'gpt-image-2';
      const size = collectible ? '1024x1024' : mapOutputSize('flyer', '', model, readDimensions(body.dimensions), true, false);
      const references = [{ sectionId: collectible ? 'subject' : 'flyer', dataUrl: image }];
      if (collectible && typeof body.styleReference === 'string' && body.styleReference.startsWith('data:image/jpeg;base64,')) {
        references.push({ sectionId: 'collection', dataUrl: body.styleReference });
      }
      const { result: output, charge } = await withGenerationCharge(
        user.id,
        readPictureMode(req, body.modelMode),
        isByok(req),
        async () => {
          const payload = await requestOpenAiImageEdit({
            openaiKey,
            model,
            prompt: collectible ? instruction.slice(0, 3000) : buildEditPrompt(instruction),
            outputCompression: collectible ? 95 : 10,
            size,
            quality: mapQuality(collectible ? 'premium' : 'high', model),
            referenceImages: references,
            imageFieldName: 'image[]',
          });
          return normalizeGeneratedImageOutput(payload.data?.[0]?.b64_json || payload.data?.[0]?.url);
        },
        output => collectible ? Boolean(output?.startsWith('data:image/')) : Boolean(output),
      );
      return res.status(200).json({ ok: true, image: output, model, billing: billingSummary(charge) });
    }

    const turns = readTurns(body.messages);
    // "@Project name" material rides on the newest message only.
    const mentioned = readReferences(body.references);
    const references = referencesBlock(mentioned, 'These pictures are reference material, not the flyer being edited.');
    if (references) {
      const last = turns[turns.length - 1];
      turns[turns.length - 1] = { ...last, text: `${last.text}${references}`, images: [...(last.images || []), ...referencePictures(mentioned)] };
    }
    const mode = readModelMode(req, body.modelMode);
    const keys = { groq: groqKey, openai: openaiKey };
    const result = (mode === 'claude' || mode === 'duo') && claudeAvailable(req)
      ? await replyWithClaude(mode, turns, keys, claudeClientFor(req))
      : await requestChatReply(turns, keys, mode);
    return res.status(200).json({ ok: true, ...result });
  } catch (error: any) {
    const explained = explainClaudeKeyError(req, error);
    return sendError(res, explained instanceof Anthropic.APIError ? claudeProblem(explained) : explained, 'Spyda could not answer.');
  }
}
