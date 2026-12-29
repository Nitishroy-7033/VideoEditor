import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as P from '../src/model/project.ts';
import { canKeep, fits, freeName, makePreset, partOf, usePreset } from '../src/model/presets.ts';

const video = (more: Partial<P.Item> = {}) => P.newItem({ type: 'video', name: 'A', media: 'm1', at: 4, track: 't1', ...more });
const text = (content: string, more: Partial<P.Item> = {}) => P.newItem({ type: 'text', name: 'T', text: { ...P.newItem({ type: 'text', name: 'x' }).text!, ...({} as object), content, font: 'Inter', size: 60, spacing: 0, height: 1.2, weight: 700, align: 'center', textCase: 'none', color: '#ffffff', colorAlpha: 100, back: null, border: null, borderWidth: 0, shadow: '#000000', shadowAlpha: 0 } as P.TextStyle, ...more });

test('a clip look keeps colors, place and sound, but not the file, time or layer', () => {
  const v = video({ opacity: 0.5, filter: 'warm', volume: 1.5, adjust: { ...P.NO_ADJUST, exposure: 20 }, auto: { opacity: [{ time: 0, value: 0 } as P.Stop], start: [] } });
  const part = partOf(v, 'look');
  assert.equal(part.opacity, 0.5);
  assert.equal(part.adjust?.exposure, 20);
  assert.equal(part.volume, 1.5);
  for (const k of ['media', 'at', 'track', 'start', 'end', 'id'] as const) assert.equal(part[k], undefined, k);
  assert.deepEqual(Object.keys(part.auto ?? {}), ['opacity']);
});

test('using a look changes only what it keeps, and keeps the other keyframes', () => {
  const p = makePreset(video({ opacity: 0.4, auto: { opacity: [{ time: 1, value: 1 } as P.Stop] } }), 'look', 'Soft');
  const b = video({ media: 'm2', at: 10, auto: { 'effects.e.amount': [{ time: 0, value: 1 } as P.Stop], opacity: [{ time: 5, value: 0 } as P.Stop] } });
  const out = usePreset(b, p);
  assert.equal(out.opacity, 0.4);
  assert.equal(out.media, 'm2');
  assert.equal(out.at, 10);
  assert.equal(out.id, b.id);
  assert.deepEqual(out.auto?.opacity, [{ time: 1, value: 1 }]);
  assert.ok(out.auto?.['effects.e.amount']);
});

test('a text style keeps the look of the words but not the words', () => {
  const t = text('Hello', { opacity: 0.8 });
  assert.ok(canKeep(t, 'text'));
  assert.ok(!canKeep(video(), 'text'));
  const p = makePreset({ ...t, text: { ...t.text!, color: '#ff0000', size: 90 } }, 'text', 'Red title');
  assert.equal((p.part.text as Partial<P.TextStyle>).content, undefined);
  const other = text('Bye');
  const out = usePreset(other, p);
  assert.equal(out.text?.content, 'Bye');
  assert.equal(out.text?.color, '#ff0000');
  assert.equal(out.text?.size, 90);
  assert.ok(!fits(p, video()));
  assert.equal(usePreset(video(), p).text, undefined);
});

test('a sound takes only the sound part of a look, and effects never go on a sound', () => {
  const look = makePreset(video({ volume: 0.3, opacity: 0.2 }), 'look', 'Quiet');
  const sound = P.newItem({ type: 'audio', name: 'S' });
  const out = usePreset(sound, look);
  assert.equal(out.volume, 0.3);
  assert.equal(out.opacity, sound.opacity);
  const fx = makePreset(video({ filter: 'warm' }), 'effects', 'Warm');
  assert.ok(!fits(fx, sound));
  assert.equal(fx.part.opacity, undefined);
  assert.equal(fx.part.filter, 'warm');
});

test('a whole clip keeps everything but its place, and is added rather than used on a clip', () => {
  const v = video({ link: 'l1', opacity: 0.7 });
  const p = makePreset(v, 'clip', 'Intro');
  assert.equal(p.part.media, 'm1');
  assert.equal(p.part.opacity, 0.7);
  assert.equal(p.part.at, undefined);
  assert.equal(p.part.link, undefined);
  assert.ok(!fits(p, video()));
});

test('names are not given twice', () => {
  const a = makePreset(video(), 'look', 'Mine');
  assert.equal(freeName([a], 'look', 'Mine'), 'Mine 2');
  assert.equal(freeName([a, { ...a, name: 'Mine 2' }], 'look', 'Mine'), 'Mine 3');
  assert.equal(freeName([a], 'text', 'Mine'), 'Mine');
});
