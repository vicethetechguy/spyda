import { describe, expect, it } from 'vitest';
import { HttpError } from '../../api/_billing.js';
import { VIDEO_AI_MODEL } from '../../api/_video-ai.js';
import { buildAssistRequest, readAssistInput, readAssistLimits, readAssistReply } from '../../api/_video-assist.js';

const still = 'data:image/jpeg;base64,AAAA';
const wheel = { x: 0, y: 0, level: 0 };
const grade = { exposure: 0, brightness: 0, contrast: 0.2, saturation: -0.1, vibrance: 0, temperature: 0.3, tint: 0, highlights: 0, shadows: 0, vignette: 0.2, fade: 0, hue: 0 };

describe('Spyda AI on the other studio pages', () => {
  it('reads the request and keeps only real pictures', () => {
    const input = readAssistInput({ page: 'color', request: '  warm look ', context: 'clips', frames: [{ label: 'a', image: still }, { image: 'nope' }], history: [{ role: 'assistant', text: 'ok' }, { role: 'x', text: 'hi' }] });
    expect(input.request).toBe('warm look');
    expect(input.frames).toHaveLength(1);
    expect(input.history.map(turn => turn.role)).toEqual(['assistant', 'user']);
  });

  it('refuses an unknown page or an empty request', () => {
    expect(() => readAssistInput({ page: 'cut', request: 'x' })).toThrow(HttpError);
    expect(() => readAssistInput({ page: 'sound', request: '  ' })).toThrow(HttpError);
  });

  it('builds an Opus 5.5 request with the page schema, the stills and the fallback', () => {
    const request = buildAssistRequest(readAssistInput({ page: 'export', request: 'tiktok', context: 'now: landscape', frames: [{ label: 'Still', image: still }] }));
    expect(request.model).toBe(VIDEO_AI_MODEL);
    expect(request.fallbacks).toBe('default');
    expect(request.output_config.format.schema).toMatchObject({ properties: { format: { enum: ['landscape', 'portrait', 'square', 'post'] } } });
    expect(request.messages[0].content.some((block: any) => block.type === 'image')).toBe(true);
    expect(request.system[0].text).toContain('Export page');
  });

  it('keeps a colour plan inside the clips and the controls', () => {
    const plan = readAssistReply('color', JSON.stringify({ summary: 'Warm.', looks: [{ clips: [0, 1, 7], grade: { ...grade, exposure: 9, hue: 500 }, lift: { x: 3, y: 4, level: 2 }, gamma: wheel, gain: wheel, reason: 'warm' }] }), { clips: 2 }) as any;
    expect(plan.looks[0].clips).toEqual([0, 1]);
    expect(plan.looks[0].grade.exposure).toBe(2);
    expect(plan.looks[0].grade.hue).toBe(180);
    expect(Math.hypot(plan.looks[0].lift.x, plan.looks[0].lift.y)).toBeCloseTo(1);
    expect(plan.looks[0].lift.level).toBe(1);
  });

  it('keeps a media plan to known files, each in one folder', () => {
    const plan = readAssistReply('media', JSON.stringify({ summary: 'Sorted.', folders: [{ name: 'B-roll', items: ['a', 'zz'] }, { name: 'Talk', items: ['a', 'b'] }], favourites: ['b', 'ghost'], add_to_timeline: [], found: ['a'] }), readAssistLimits({ limits: { mediaIds: ['a', 'b'] } })) as any;
    expect(plan.folders).toEqual([{ name: 'B-roll', items: ['a'] }, { name: 'Talk', items: ['b'] }]);
    expect(plan.favourites).toEqual(['b']);
  });

  it('turns an unreadable plan into a refunded error', () => {
    expect(() => readAssistReply('sound', '{"summary": 1}')).toThrow(/refunded/);
    expect(() => readAssistReply('export', 'not json')).toThrow(HttpError);
  });
});
