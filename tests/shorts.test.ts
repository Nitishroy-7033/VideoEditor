import assert from 'node:assert/strict';
import test from 'node:test';
import { captionsIn, shortProject, wholePicture } from '../src/features/shorts/build.ts';
import { linesOf, piecesOf, type Line, type Said } from '../src/features/shorts/lines.ts';
import { apart, breaksOf, chooseAnswer, chooseAsk, clock, endAnswer, endAsk, fitLength, framed, longEnough, lookAnswer, partnerAnswer, partnerAsk, partnersFor, playedFor, readAnswer, readAsks, sameAnswer, settle, shortList, showsNothing, tidy, timesOf, touching, worth, type Moment, type Short } from '../src/features/shorts/pick.ts';
import { TEXT } from '../src/data/catalog.ts';
import { cutOut } from '../src/model/audio.ts';
import { endOf } from '../src/model/project.ts';

/** `count` sentences of 5 seconds, each of 5 words, with 0.5 s between them. */
const talk = (count: number): Said[] => Array.from({ length: count }, (_, n) => ['This', 'is', 'sentence', 'number', `${n}.`].map((text, i) => ({ text, at: n * 5.5 + i, end: n * 5.5 + i + 1 }))).flat();
const lines = (count: number): Line[] => linesOf(talk(count));
const moment = (from: number, to: number, score: number, what = `m${from}`): Moment => ({ from, to, score, what });
const short = (...parts: [number, number][]): Short => ({ title: 'T', why: '', score: 80, parts });

test('a sentence, a pause and a long run of words each begin a new line', () => {
  assert.equal(lines(3).length, 3);
  assert.equal(linesOf([{ text: 'one', at: 0, end: 1 }, { text: 'two', at: 3, end: 4 }]).length, 2);
  const run = linesOf(Array.from({ length: 50 }, (_, i) => ({ text: 'w', at: i, end: i + 1 })));
  assert.deepEqual(run.map((l) => l.to - l.from + 1), [24, 24, 2]);
  assert.equal(linesOf([{ text: 'एक।', at: 0, end: 1 }, { text: 'दो', at: 1, end: 2 }]).length, 2);
});

test('a long video is read in pieces that cover every line and share a few', () => {
  const all = lines(100);
  const pieces = piecesOf(all, 1000);
  assert.ok(pieces.length > 2);
  assert.equal(pieces[0][0], 0);
  assert.equal(pieces[pieces.length - 1][1], 99);
  for (let i = 1; i < pieces.length; i++) assert.equal(pieces[i - 1][1] + 1 - pieces[i][0], 4);
  const asks = readAsks(all, 5, '30-60');
  assert.deepEqual([asks[0].piece[0], asks.at(-1)!.piece[1]], [0, 99]);
  assert.ok(asks.length > 1 && asks.every(({ ask }) => ask.text.includes('of 6 to 11 lines')));
  assert.deepEqual(piecesOf([]), []);
  // One line that is longer than a piece must not stop it.
  assert.deepEqual(piecesOf([{ at: 0, end: 1, text: 'x'.repeat(50), from: 0, to: 0 }, { at: 1, end: 2, text: 'y', from: 1, to: 1 }], 10), [[0, 0], [1, 1]]);
});

test('an answer with wrong numbers or that is broken does no harm', () => {
  const got = readAnswer(JSON.stringify({ stories: [{ first: 3, last: 5, what: 'good', score: 300 }, { first: 99, last: 100, what: 'outside', score: 5 }, { first: 9, last: 7, what: 'turned', score: 20 }, { first: 'a' }] }), [0, 20]);
  assert.deepEqual(got, [{ from: 2, to: 4, what: 'good', score: 100 }, { from: 6, to: 8, what: 'turned', score: 20 }]);
  assert.deepEqual(readAnswer('{"stories": [{"fi', [0, 20]), []);
  assert.deepEqual(readAnswer('null', [0, 20]), []);
});

test('a story begins and ends at the long pauses around its strong part', () => {
  // Stories of 8 lines with 1.5 s before each, and 0.3 s between their lines.
  const said = Array.from({ length: 48 }, (_, n) => ({ text: `${n}.`, at: n * 5.3 + Math.floor(n / 8) * 1.2, end: n * 5.3 + Math.floor(n / 8) * 1.2 + 5 }));
  const all = linesOf(said);
  const breaks = breaksOf(all)!;
  assert.equal(all.length, 48);
  assert.deepEqual([breaks[7], breaks[8], breaks[48]].map(Math.round), [0, 1, 1]);
  const at = (m: Moment, length: '15-30' | '30-60' | '60-90') => { const f = framed(all, m, length, breaks); return [f.from, f.to]; };
  assert.deepEqual(at(moment(13, 14, 90), '30-60'), [8, 15]); // found in the middle of the second story
  assert.deepEqual(at(moment(16, 23, 90), '30-60'), [16, 23]);
  assert.deepEqual(at(moment(13, 14, 90), '60-90'), [8, 15]); // 42 s: one whole story is better than two that were put together
  for (const length of ['15-30', '30-60', '60-90'] as const) for (let i = 0; i < 40; i++) assert.ok(playedFor(all, at(moment(i, i + 8, 50), length) as [number, number]) <= Number(length.slice(3)));
  // A line that does not end its sentence is not the last one.
  const cut = all.map((l, i) => (i === 15 ? { ...l, text: 'It is,' } : l));
  assert.equal(framed(all, moment(9, 12, 90), '30-60', breaks).to, 15);
  assert.ok(framed(cut, moment(9, 12, 90), '30-60', breaks).to < 15);
  // Pauses that are all alike say nothing.
  assert.equal(breaksOf(lines(60)), null);
  assert.equal(breaksOf(all.slice(0, 10)), null);
});

test('short moments are offered only when there are too few others', () => {
  const all = lines(60);
  const moments = [moment(0, 0, 90), moment(5, 6, 90), moment(10, 14, 90), moment(20, 25, 90)]; // 5, 10, 27 and 32 s
  assert.deepEqual(worth(all, moments, '30-60', 2).map((m) => m.from), [10, 20]);
  assert.deepEqual(worth(all, moments, '30-60', 5).map((m) => m.from), [5, 10, 20]);
});

test('of stories that share lines only the best one stays', () => {
  assert.deepEqual(apart([moment(0, 9, 85), moment(8, 20, 95), moment(8, 20, 90), moment(30, 40, 50)]).map((m) => [m.from, m.score]), [[8, 95], [30, 50]]);
});

test('no line is in two moments, and the better moment keeps its lines', () => {
  const kept = tidy([moment(0, 6, 50), moment(5, 8, 90), moment(5, 8, 40), moment(20, 22, 10)]);
  assert.deepEqual(kept.map((m) => [m.from, m.to, m.score]), [[0, 4, 50], [5, 8, 90], [20, 22, 10]]);
  assert.equal(shortList(Array.from({ length: 60 }, (_, i) => moment(i, i, i))).length, 36);
});

test('moments that touch become one, when one alone is too short', () => {
  const all = lines(40);
  const both = touching(all, [moment(3, 5, 60, 'a'), moment(6, 8, 90, 'b'), moment(20, 22, 50)], '30-60');
  assert.deepEqual(both, [{ from: 3, to: 8, score: 90, what: 'b' }, moment(20, 22, 50)]);
  assert.equal(touching(all, [moment(3, 9, 60), moment(10, 16, 90)], '30-60').length, 2);
  // One line alone means little, so it goes to the story just before it. Further away it stays alone.
  assert.deepEqual(touching(all, [moment(3, 7, 90), moment(9, 9, 80)], '30-60').map((m) => [m.from, m.to]), [[3, 9]]);
  assert.equal(touching(all, [moment(3, 7, 90), moment(11, 11, 80)], '30-60').length, 2);
  assert.equal(longEnough(all, [short([3, 3]), short([5, 8])], '30-60').length, 1);
});

test('there are as many Shorts as wanted: what the AI leaves out comes from the best moments', () => {
  const moments = [moment(0, 3, 50), moment(10, 12, 95), moment(20, 22, 70), moment(30, 32, 90)];
  const made = chooseAnswer(JSON.stringify({ shorts: [{ moment: 4, title: 'First', why: 'w', score: 90 }, { moment: 4, title: 'Again' }, { moment: 99, title: 'Wrong' }] }), moments, 3);
  assert.deepEqual(made.map((s) => [s.own, s.title, s.parts]), [[3, 'First', [[30, 32]]], [1, 'm10', [[10, 12]]], [2, 'm20', [[20, 22]]]]);
  assert.equal(chooseAnswer('{}', moments, 10).length, 4);
  assert.deepEqual(chooseAnswer('nonsense', [], 3), []);
});

test('only moments that are free and not too long together can be joined', () => {
  const all = lines(60);
  const moments = [moment(0, 3, 90), moment(10, 13, 90), moment(20, 28, 90), moment(40, 42, 90)];
  assert.deepEqual(partnersFor(all, moments, 2, new Set(), '30-60'), []); // a whole story alone
  assert.deepEqual(partnersFor(all, moments, 0, new Set([0, 3]), '30-60'), [1]);
  assert.deepEqual(partnersFor(all, moments, 0, new Set([0]), '30-60'), [1, 3]);
  assert.match(JSON.stringify(partnerAsk(all, moments, 0, [1, 3]).schema), /"enum":\[0,2,4\]/);
  assert.equal(partnerAnswer('{"common":"x","number":4}', [1, 3]), 3);
  assert.equal(partnerAnswer('{"common":"nothing","number":0}', [1, 3]), null);
  assert.equal(partnerAnswer('{"common":"x","number":3}', [1, 3]), null);
  assert.deepEqual([sameAnswer('{"same":"yes"}'), sameAnswer('{"same":"no"}'), sameAnswer('{"sa')], [true, false, false]);
});

test('a Short gets about the length it was asked for, and does not take lines of others', () => {
  const all = lines(40);
  const long = (parts: [number, number][]) => parts.reduce((n, p) => n + playedFor(all, p), 0);
  assert.ok(long(fitLength(all, [[0, 20]], '30-60', () => true)) <= 60);
  const grown = fitLength(all, [[10, 10]], '30-60', () => true);
  assert.ok(long(grown) >= 15 && long(grown) <= 60);
  assert.equal(grown[0][0], 10); // never filled up from before its beginning
  assert.deepEqual(fitLength(all, [[10, 10]], '30-60', () => false), [[10, 10]]);
  // Nothing comes in from behind a long pause.
  const apart = [...all.slice(0, 11), ...all.slice(11).map((l) => ({ ...l, at: l.at + 30, end: l.end + 30 }))];
  assert.equal(fitLength(apart, [[10, 10]], '30-60', () => true)[0][1], 10);
});

test('a part ends where its thought ends, and no line is in two Shorts', () => {
  const all = lines(40);
  const [a, b] = settle(all, [short([5, 9]), short([12, 16])], [[13], [14]], '15-30');
  assert.ok(a.parts[0][0] === 5 && a.parts[0][1] <= 11);
  assert.deepEqual(b.parts, [[12, 14]]);
  assert.ok(settle(all, [short([5, 9])], [[12]], '60-90', [[10, 12]])[0].parts.every(([, y]) => y <= 9));
  // A line or two between two parts come in, so no cut is heard there.
  assert.deepEqual(settle(all, [short([5, 6], [8, 9])], [[null, null]], '15-30')[0].parts, [[5, 9]]);
});

test('a part that begins in the middle of a sentence gets its beginning', () => {
  const all = lines(10).map((l, i) => ({ ...l, text: i === 3 ? 'And then a very long' : l.text }));
  assert.deepEqual(settle(all, [short([4, 6])], [[6]], '15-30')[0].parts, [[3, 6]]);
});

test('every line is asked for, and the end is before the first line of something else', () => {
  const all = lines(40);
  assert.deepEqual(Object.keys((endAsk(all, 'T', [1, 3]).schema as { properties: object }).properties), ['2', '3', '4', '5', '6', '7', '8', '9', '10', '11']);
  const say = (yes: number[]) => JSON.stringify(Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 2, yes.includes(i + 2) ? 'yes' : 'no'])));
  assert.equal(endAnswer(say([2, 3, 4, 5, 6, 9]), all, [1, 3]), 5);
  assert.equal(endAnswer(say([2]), all, [1, 4]), 2); // half of it stays
  assert.equal(endAnswer('broken', all, [1, 3]), null);
});

test('questions stay small enough for the AI, also in scripts with many bytes', () => {
  const hindi = lines(400).map((l) => ({ ...l, text: 'यह एक बहुत लंबा वाक्य है जो कुछ कहता है।'.repeat(3) }));
  const bytes = (s: string) => new TextEncoder().encode(s).length;
  assert.ok(readAsks(hindi, 10, '30-60').every(({ ask }) => bytes(ask.text) < 12000));
  assert.ok(bytes(chooseAsk(hindi, Array.from({ length: 36 }, (_, i) => moment(i * 10, i * 10 + 9, 50)), 10).text) < 17000);
});

test('a picture that shows nothing sends a Short to the end', () => {
  const black = Array.from({ length: 100 }, (_, i) => i % 2);
  const face = Array.from({ length: 100 }, (_, i) => i * 2);
  assert.equal(showsNothing([black, black]), true);
  assert.equal(showsNothing([black, face]), false);
  assert.equal(showsNothing([]), false);
  assert.equal(lookAnswer('{"seen":"black","picture":0}', short([0, 1]), true).score, 40);
  // The AI gives 0, or more than 100, to a screen that can be seen well. Such a number is not used.
  assert.deepEqual([lookAnswer('{"seen":"a screen","picture":0}', short([0, 1]))].map((s) => [s.score, s.bad]), [[74, false]]);
  assert.equal(lookAnswer('{"seen":"a screen","picture":213}', short([0, 1])).score, 74);
  assert.equal(lookAnswer('{"seen":"a person","picture":100}', short([0, 1])).score, 84);
  assert.equal(lookAnswer('', short([0, 1])).bad, false);
});

test('the cut leaves room around the words, but the next word is not heard', () => {
  const all = linesOf([{ text: 'a.', at: 1, end: 2 }, { text: 'b.', at: 2.05, end: 3 }, { text: 'c.', at: 3.1, end: 4 }]);
  const [[from, to]] = timesOf(all, [[1, 1]], 10);
  assert.ok(from >= 2 && from <= 2.05);
  assert.ok(to >= 3 && to <= 3.1);
  assert.deepEqual(timesOf(all, [[0, 2]], 4.1), [[0.88, 4.1]]);
});

test('a Short is a project of its own with its parts in order and the right words on them', () => {
  const said = talk(20);
  const times: [number, number][] = [[55, 60.2], [11, 16.2]];
  const p = shortProject({ id: 'm', name: 'talk.mp4', duration: 120 }, times, 'Title');
  assert.equal(p.ratio, '9:16');
  assert.deepEqual(p.items.map((i) => [i.start, i.end]), times);
  assert.equal(p.items[1].at, endOf(p.items[0]));
  const made = captionsIn(p, 'm', times, said, TEXT, 0.8);
  const captions = made.items.filter((i) => i.caption).sort((a, b) => a.at - b.at);
  const words = captions.map((c) => c.text!.content).join(' ');
  assert.match(words, /^This is sentence number 10\. This is sentence number 2\.$/);
  // No caption goes over the cut.
  assert.ok(captions.every((c) => endOf(c) <= p.items[1].at + 0.01 || c.at >= p.items[1].at - 0.01));
});

test('a picture without a person is shown whole on a soft copy of itself', () => {
  const p = wholePicture(shortProject({ id: 'm', name: 'a.mp4', duration: 60 }, [[1, 5], [10, 12]], 'T'));
  assert.equal(p.background.kind, 'blur');
  assert.deepEqual(p.items.map((i) => i.fit), ['fit', 'fit']);
});

test('a word that begins in a pause that is cut out is still written', () => {
  const said = [{ text: 'box.', at: 1, end: 2 }, { text: 'It', at: 2.1, end: 2.8 }, { text: 'costs', at: 2.9, end: 3.4 }];
  let p = shortProject({ id: 'm', name: 'talk.mp4', duration: 9 }, [[0.9, 3.7]], 'T');
  p = cutOut(p, p.items[0].id, [[1.2, 1.9]]); // on the timeline: 2.1 to 2.8 in the file
  const words = captionsIn(p, 'm', [[0.9, 3.7]], said, TEXT, 0.8).items.filter((i) => i.caption).sort((a, b) => a.at - b.at);
  assert.equal(words.map((c) => c.text!.content).join(' '), 'box. It costs');
});

test('times are written with minutes and hours', () => {
  assert.equal(clock(41), '0:41');
  assert.equal(clock(2530), '42:10');
  assert.equal(clock(3725), '1:02:05');
});
