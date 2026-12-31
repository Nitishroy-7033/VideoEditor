import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanFormats, firstFormats, formatOf, grouped, largest, tooLarge, workOf } from '../src/features/formats/formats.ts';
import { offEverywhere, onlyHere, putIn, recordedIn, seenIn, seenSomewhere, shownAgain } from '../src/features/formats/spots.ts';

const you = { id: 'y', name: 'YouTube', shape: 'wide' as const, tallest: 2160 };
const insta = { id: 'i', name: 'Instagram', shape: 'tall' as const, tallest: 1080 };
const place = (x: number) => ({ x, y: 0.5, scale: 1 });

test('formats: broken data becomes safe, and a tall stream keeps its layout as the first format', () => {
  assert.deepEqual(cleanFormats(null).list, firstFormats());
  assert.equal(cleanFormats(null, true).list[0].id, 'vertical');
  const f = cleanFormats({ list: [{ id: 'a', name: '', width: 1081, height: 9 }, { id: 'a' }, 5, { id: 'b', name: 'B', width: 'x', height: 99999 }], of: { y: 'b', i: 'gone' } });
  assert.deepEqual(f, { list: [{ id: 'a', name: 'Format', width: 1082, height: 240 }, { id: 'b', name: 'B', width: 1080, height: 3840 }], of: { y: 'b' } });
});

test('formats: each platform gets its own, and the same one is shared', () => {
  const all = cleanFormats(null);
  assert.equal(formatOf(all, you).id, 'horizontal');
  assert.equal(formatOf(all, insta).id, 'vertical');
  assert.deepEqual(grouped(all, [insta, you]).map((g) => [g.format.id, g.takers.map((t) => t.id)]), [['horizontal', ['y']], ['vertical', ['i']]]);
  const same = { ...all, of: { y: 'vertical' } };
  assert.deepEqual(grouped(same, [you, insta]).map((g) => [g.format.id, g.takers.length]), [['vertical', 2]]);
});

test('formats: the recording has the largest size, of equal ones the first', () => {
  const [h, v] = firstFormats();
  assert.equal(largest([h, v]).id, 'horizontal');
  assert.equal(largest([{ ...h, width: 1280, height: 720 }, v]).id, 'vertical');
  assert.equal(workOf([h, v], 30), 72);
});

test('formats: too large for a platform', () => {
  assert.equal(tooLarge({ width: 1080, height: 1920 }, insta), false);
  assert.equal(tooLarge({ width: 1440, height: 2560 }, insta), true);
  assert.equal(tooLarge({ width: 1080, height: 3840 }, insta), true);
});

test('formats: a change in one format moves nothing in the others', () => {
  const cam = { picture: true, place: place(0.2), off: undefined as boolean | undefined };
  // In the second format.
  const a = { ...cam, ...putIn(cam, 'v', { place: place(0.7), sound: true } as never) };
  assert.deepEqual([a.place, seenIn(a, 'v').place, seenIn(a, null).place], [place(0.2), place(0.7), place(0.2)]);
  assert.equal((a as { sound?: boolean }).sound, true, 'what is not layout is for all');
  // In the first format, also when the other one had nothing of its own yet.
  const b = { ...cam, ...onlyHere(cam, ['v'], { place: place(0.9), off: true }) };
  assert.deepEqual([b.place, b.off, seenIn(b, 'v').place, !!seenIn(b, 'v').off], [place(0.9), true, place(0.2), false]);
  // A place that it has by itself is kept as such, and survives being stored.
  const c = JSON.parse(JSON.stringify({ picture: true, ...onlyHere({ picture: true, place: undefined }, ['v'], { place: place(0.9) }) }));
  assert.equal(seenIn(c, 'v').place, undefined);
});

test('formats: hidden here and seen there', () => {
  const cam = { picture: true, sound: true, off: true, spots: { v: { off: false } } };
  assert.equal(seenSomewhere(cam, ['v']), true);
  assert.equal(seenSomewhere(cam, []), false);
  assert.equal(seenSomewhere({ ...cam, kept: true }, ['v']), false);
  assert.equal(seenSomewhere({ ...cam, ...offEverywhere(cam) }, ['v']), false);
  // Shown and hidden again: nothing of its own is left.
  assert.deepEqual(putIn(cam, 'v', { off: true }).spots, { v: {} });
  // The recording in the first format keeps its sound, but nobody sees it.
  const r = recordedIn(cam, null, ['v']) as { off?: boolean; place?: { opacity?: number } };
  assert.deepEqual([r.off, r.place?.opacity], [undefined, 0]);
  assert.equal(recordedIn({ ...cam, sound: false }, null, ['v']).off, true);
  // Sound is the same in every format.
  assert.deepEqual(putIn({ picture: false }, 'v', { off: true }), { off: true });
});

test('formats: a camera that was hidden everywhere comes back only where it was seen', () => {
  const cam = { off: true, spots: { v: { off: false, place: place(0.2) }, s: { off: true } } };
  const hidden = { ...cam, ...offEverywhere(cam) };
  assert.equal(seenSomewhere(hidden, ['v', 's']), false);
  const back = { ...hidden, ...shownAgain(hidden, cam) };
  assert.deepEqual(['v', 's', null].map((f) => !seenIn(back, f).off), [true, false, false]);
  assert.deepEqual(seenIn(back, 'v').place, place(0.2), 'its place stays');
  const all = { ...cam, ...shownAgain(cam) };
  assert.deepEqual(['v', 's', null].map((f) => !seenIn(all, f).off), [true, true, true], 'without a memory every format shows it');
});
