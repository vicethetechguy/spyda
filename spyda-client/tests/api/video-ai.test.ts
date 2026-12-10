import { describe, expect, it } from 'vitest';
import { HttpError } from '../../api/_billing.js';
import { VIDEO_AI_MODEL, buildCutRequest, buildEditRequest, readCutInput, readCutReply, readEditInput, readEditReply } from '../../api/_video-ai.js';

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

describe('video AI edit plan', () => {
  const clips = [{ start: 0, end: 5, name: 'A' }, { start: 5, end: 10, name: 'B' }, { start: 10, end: 15, name: 'C' }];

  it('reads the request with clips, titles and stills', () => {
    const input = readEditInput({
      request: 'add captions', duration: 15, words: [{ word: 'hi', start: 1, end: 1.2 }],
      clips: clips.map(item => ({ ...item, transition: 'cut' })), titles: [{ start: 0, duration: 2, text: 'Hello' }, { start: 1, duration: 0, text: 'x' }],
      frames: [{ t: 1, image: still }],
    });
    expect(input.clips).toHaveLength(3);
    expect(input.titles).toHaveLength(1);
    const request = buildEditRequest(input);
    expect(request.model).toBe(VIDEO_AI_MODEL);
    expect(request.output_config.format.type).toBe('json_schema');
    expect(JSON.stringify(request.messages)).toContain('2: 10-15 C, cut');
  });

  it('checks the reply: sorted captions without overlaps, titles inside the edit, transitions on real clips', () => {
    const reply = JSON.stringify({
      summary: 'Done.',
      captions: [{ start: 2, end: 4, text: 'second' }, { start: 0.5, end: 2.5, text: 'first' }, { start: 9, end: 9.1, text: 'too short' }, { start: 14, end: 20, text: 'last' }],
      titles: [{ start: 30, duration: 50, text: 'Late', style: 'big', reason: 'x' }],
      transitions: [{ after_clip: 0, type: 'crossfade', reason: 'a' }, { after_clip: 0, type: 'whip', reason: 'dup' }, { after_clip: 2, type: 'wipe', reason: 'last clip' }],
    });
    const plan = readEditReply(reply, { duration: 15, clips });
    expect(plan.captions.map(item => item.text)).toEqual(['first', 'second', 'last']);
    expect(plan.captions[0].end).toBe(2);
    expect(plan.captions[2].end).toBe(15);
    expect(plan.titles[0]).toMatchObject({ start: 14.5, duration: 10 });
    expect(plan.transitions).toEqual([{ after_clip: 0, type: 'crossfade', reason: 'a' }]);
    expect(() => readEditReply('{"summary":"x"}', { duration: 15, clips })).toThrow(HttpError);
  });
});
