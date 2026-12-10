import { describe, expect, it } from 'vitest';
import { HttpError } from '../../api/_billing.js';
import { VIDEO_AI_MODEL, buildCutRequest, readCutInput, readCutReply } from '../../api/_video-ai.js';

const still = 'data:image/jpeg;base64,AAAA';

describe('video AI cut plan', () => {
  it('reads and clamps the request', () => {
    const input = readCutInput({
      request: '  remove the pauses ',
      duration: 30,
      range: { start: -5, end: 99 },
      words: [{ word: 'hello', start: 1, end: 1.4 }, { word: '', start: 2, end: 3 }],
      silences: [{ start: 4, end: 6 }, { start: 8, end: 7 }],
      clips: [{ start: 0, end: 30, name: 'Talk.mp4' }],
      frames: [{ t: 1, image: still }, { t: 2, image: 'not an image' }],
    });
    expect(input.request).toBe('remove the pauses');
    expect(input.range).toEqual({ start: 0, end: 30 });
    expect(input.words).toHaveLength(1);
    expect(input.silences).toHaveLength(1);
    expect(input.frames).toHaveLength(1);
  });

  it('refuses an empty request or edit', () => {
    expect(() => readCutInput({ request: '', duration: 10 })).toThrow(HttpError);
    expect(() => readCutInput({ request: 'cut', duration: 0 })).toThrow(HttpError);
  });

  it('builds an Opus 5.5 request with structured output, stills and the transcript', () => {
    const input = readCutInput({
      request: 'remove filler words', duration: 10, range: { start: 0, end: 10 },
      words: [{ word: 'um', start: 1.234, end: 1.5 }], silences: [], clips: [], frames: [{ t: 2, image: still }],
    });
    const request = buildCutRequest(input) as any;
    expect(request.model).toBe(VIDEO_AI_MODEL);
    expect(request.model).toBe('claude-opus-5-5');
    expect(request.thinking).toBeUndefined();
    expect(request.output_config.format.type).toBe('json_schema');
    expect(request.fallbacks).toBe('default');
    const content = request.messages[0].content;
    expect(content.some((block: any) => block.type === 'image' && block.source.media_type === 'image/jpeg')).toBe(true);
    expect(content.at(-1).text).toContain('1.23-1.5 um');
  });

  it('checks the reply: clamps to the range, sorts, merges and drops slivers', () => {
    const plan = readCutReply(JSON.stringify({
      summary: 'Removed two pauses.',
      cuts: [
        { start: 8, end: 12, kind: 'silence', reason: 'Long pause' },
        { start: 2, end: 3, kind: 'filler', reason: 'Um' },
        { start: 2.5, end: 4, kind: 'silence', reason: 'Pause' },
        { start: 5, end: 5.02, kind: 'other', reason: 'Too small' },
      ],
    }), { range: { start: 0, end: 10 } });
    expect(plan.cuts.map((cut: { start: number; end: number }) => [cut.start, cut.end])).toEqual([[2, 4], [8, 10]]);
  });

  it('rejects an unreadable reply', () => {
    expect(() => readCutReply('not json', { range: { start: 0, end: 10 } })).toThrow(HttpError);
    expect(() => readCutReply('{"summary":1}', { range: { start: 0, end: 10 } })).toThrow(HttpError);
  });
});
