import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addCaptions, captionsOf, cuesOf, timesOf, type Cue } from '../src/model/captions.ts';
import * as P from '../src/model/project.ts';
import * as S from '../src/model/subtitles.ts';
import { parseAss, parseSubtitles, toAss, writeSubtitles } from '../src/model/subtitleFiles.ts';
import { groupVoices, voicePrint, VOICE_RATE } from '../src/model/voices.ts';

const style: P.TextStyle = { content: '', font: 'Arial', size: 50, spacing: 0, height: 1.2, weight: 700, align: 'center', textCase: 'none', color: '#FFFFFF', colorAlpha: 100, back: null, border: null, borderWidth: 0, shadow: '#000000', shadowAlpha: 0 };
const cue = (at: number, end: number, text: string, words?: number[]): Cue => ({ at, end, text, words });
const start = () => addCaptions(P.newProject(), [cue(0, 2, 'one two three four', [0, 0.5, 1, 1.5]), cue(2, 4, 'five six', [2, 3])], style, 0.8);
const texts = (p: P.Project) => captionsOf(p).map((i) => i.text!.content);
const near = (a: number[] | undefined, b: number[]) => { assert.equal(a?.length, b.length); a!.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6, `${a} is not ${b}`)); };

test('a corrected text keeps the times of its words', () => {
  const [one] = captionsOf(start());
  near(S.withText(one, 'one too three four').words, [0, 0.5, 1, 1.5]);
  near(S.withText(one, 'one three four').words, [0, 1, 1.5]);
  near(S.withText(one, 'one two and three four').words, [0, 0.5, 0.75, 1, 1.5]);
  near(S.withText(one, 'zero one two three four').words, [0, 0, 0.5, 1, 1.5]);
  assert.equal(S.withText(one, 'x').edited, true);
  const p = start();
  near(captionsOf(S.setWord(p, captionsOf(p)[0].id, 1, 'two and'))[0].words, [0, 0.5, 0.75, 1, 1.5]);
});

test('a word gets another time only between the words beside it', () => {
  const p = start();
  const [one] = captionsOf(p);
  near(captionsOf(S.setWordTime(p, one.id, 1, 0.7))[0].words, [0, 0.7, 1, 1.5]);
  near(captionsOf(S.setWordTime(p, one.id, 1, 9))[0].words, [0, 0.98, 1, 1.5]);
});

test('cut and join are the opposite of each other', () => {
  const p = start();
  const [one] = captionsOf(p);
  const [cut, id] = S.splitBefore(S.markWord(p, one.id, 2, '#FF0000'), one.id, 2)!;
  assert.deepEqual(texts(cut), ['one two', 'three four', 'five six']);
  const second = captionsOf(cut)[1];
  near(second.words, [0, 0.5]);
  assert.deepEqual(second.strong, { 0: '#FF0000' });
  const [joined] = S.mergeSubtitles(cut, [one.id, id])!;
  assert.deepEqual(texts(joined), ['one two three four', 'five six']);
  near(captionsOf(joined)[0].words, [0, 0.5, 1, 1.5]);
  assert.deepEqual(captionsOf(joined)[0].strong, { 2: '#FF0000' });
  assert.equal(S.mergeSubtitles(cut, [one.id, captionsOf(cut)[2].id]), null); // one lies between them
  // The knife of the timeline divides the words as well.
  assert.deepEqual(texts(P.splitItem(p, one.id, 1)![0]), ['one two', 'three four', 'five six']);
});

test('start and end stop at the ones beside it, and the words stay at their time', () => {
  const p = start();
  const [one, two] = captionsOf(p);
  const wide = captionsOf(S.setSpan(p, one.id, 0.4, 9))[0];
  assert.equal(P.endOf(wide), 2);
  near(wide.words, [0, 0.1, 0.6, 1.1]);
  assert.equal(captionsOf(S.setSpan(p, two.id, 1, 4))[1].at, 2);
});

test('find and replace, also in other scripts', () => {
  let p = start();
  const ids = captionsOf(p).map((i) => i.id);
  assert.equal(S.findIn(captionsOf(p), 'TWO').length, 1);
  assert.equal(S.findIn(captionsOf(p), 'TWO', { exact: true }).length, 0);
  assert.equal(S.findIn(captionsOf(p), 'tw', { whole: true }).length, 0);
  const [next, count] = S.replaceIn(p, ids, 'six', '$& seven');
  assert.equal(count, 1);
  assert.deepEqual(texts(next), ['one two three four', 'five $& seven']);
  p = S.setText(p, ids[0], 'नमस्ते दुनिया');
  assert.equal(S.findIn(captionsOf(p), 'नमस्', { whole: true }).length, 0);
  assert.equal(S.findIn(captionsOf(p), 'दुनिया', { whole: true }).length, 1);
});

test('fillers: sounds always, words only between commas', () => {
  assert.deepEqual(S.fillersIn('Um, I like, you know, this'), [0, 3, 4]);
  assert.deepEqual(S.fillersIn('Do you know him'), []);
  assert.deepEqual(S.fillersIn('Er geht um acht', 'de'), []);
  let p = addCaptions(P.newProject(), [cue(0, 2, 'Um, hello there', [0, 1, 1.5]), cue(3, 4, 'uh')], style, 0.8);
  const [after, count] = S.removeFillers(p, captionsOf(p).map((i) => i.id));
  assert.equal(count, 2);
  assert.deepEqual(texts(after), ['Hello there']);
  near(captionsOf(after)[0].words, [1, 1.5]);
});

test('large letters and stops, across subtitles', () => {
  const p = addCaptions(P.newProject(), [cue(0, 1, 'hello there ,my friend'), cue(1, 2, 'how are you? i am fine'), cue(5, 6, 'good')], style, 0.8);
  assert.deepEqual(texts(S.polish(p, p.items.map((i) => i.id), 'en')), ['Hello there, my friend', 'how are you? I am fine.', 'Good.']);
  const n = addCaptions(P.newProject(), [cue(0, 1, 'it costs 3.5 at 10:30')], style, 0.8);
  assert.deepEqual(texts(S.polish(n, n.items.map((i) => i.id), 'en')), ['It costs 3.5 at 10:30.']);
});

test('timing: time to read, small holes closed, never into the next one', () => {
  const p = addCaptions(P.newProject(), [cue(0, 0.3, 'a text that needs some time'), cue(1.4, 2, 'b'), cue(2.1, 3, 'c')], style, 0.8);
  assert.deepEqual(captionsOf(S.retime(p, p.items.map((i) => i.id))).map((i) => Math.round(P.endOf(i) * 100) / 100), [1.4, 2.1, 3]);
});

test('no subtitle while nothing is said', () => {
  const p = addCaptions(P.newProject(), [cue(0, 10, 'one two three', [0, 0.4, 6])], style, 0.8);
  const out = captionsOf(S.removeSilence(p, p.items.map((i) => i.id)));
  assert.deepEqual(out.map((i) => [i.text!.content, i.at]), [['one two', 0], ['three', 6]]);
  assert.ok(P.endOf(out[0]) < 1.5 && P.endOf(out[1]) < 7.5);
});

test('long ones are cut into lines that fit', () => {
  const p = addCaptions(P.newProject(), [cue(0, 8, 'one two three four five six seven eight')], style, 0.8);
  const out = captionsOf(S.fitLines(p, p.items.map((i) => i.id), 10, 2));
  assert.equal(out.length, 3);
  assert.equal(out.map((i) => i.text!.content).join(' '), 'one two three four five six seven eight');
  for (const i of out) { const m = S.measure(i); assert.ok(m.lines <= 2 && m.cpl <= 10); }
});

test('a translation has its own layer and never changes the original', () => {
  const p = S.setText(start(), 'none', '');
  const [track] = S.subtitleTracks(p);
  const ones = captionsOf(p);
  let q = S.addTranslation(p, track.id, 'es', 'Spanish', new Map(ones.map((i) => [i.id, `es ${i.text!.content}`])));
  assert.deepEqual(texts(q), texts(p));
  const [, es] = S.subtitleTracks(q);
  assert.equal(es.lang, 'es');
  let rows = S.pairsOf(q, track.id, es.id);
  assert.deepEqual(rows.map((r) => [r.one!.text!.content, r.two!.text!.content]), [['one two three four', 'es one two three four'], ['five six', 'es five six']]);
  assert.notEqual(rows[0].one!.y, rows[0].two!.y);
  // Corrected by hand, then translated again: it stays. The other one is new.
  q = S.setText(q, rows[0].two!.id, 'mine');
  q = S.addTranslation(q, track.id, 'es', 'Spanish', new Map(ones.map((i) => [i.id, 'new'])));
  assert.deepEqual(S.cuesIn(q, es.id).map((i) => i.text!.content), ['mine', 'new']);
  assert.equal(S.subtitleTracks(q).length, 2);
  q = S.setText(q, ones[0].id, 'other');
  rows = S.pairsOf(q, track.id, es.id);
  assert.deepEqual(rows.map(S.isOld), [true, false]);
  q = S.setSpan(q, ones[1].id, 2.5, 3.5);
  assert.deepEqual(S.cuesIn(S.followTimes(q, es.id), es.id).map((i) => [i.at, P.endOf(i)]), [[0, 2], [2.5, 3.5]]);
  assert.deepEqual(S.subtitleTracks(S.showLanguages(q, [es.id])).map((t) => !!t.hidden), [true, false]);
  // New captions of the original do not go to the layer of the translation.
  assert.equal(captionsOf(addCaptions(q, [cue(8, 9, 'more')], style, 0.8)).length, 3);
});

test('listening again leaves corrected ones alone', () => {
  let p = start();
  const [one] = captionsOf(p);
  p = S.setText(p, one.id, 'mine');
  const heard = [cue(0, 2, 'heard a'), cue(2, 4, 'heard b')];
  let [q, cues] = S.clearFor(p, heard, 0, 4, true);
  assert.deepEqual(texts(addCaptions(q, cues, style, 0.8)), ['mine', 'heard b']);
  [q, cues] = S.clearFor(p, heard, 0, 4, false);
  q = addCaptions(q, cues, style, 0.8);
  assert.deepEqual(texts(q), ['heard a', 'heard b']);
  assert.ok(q.items.some((i) => i.text?.content === 'mine' && q.tracks.find((t) => t.id === i.track)!.hidden));
  // Only a part of the time.
  [q, cues] = S.clearFor(start(), [cue(2, 4, 'heard b')], 2, 4, true);
  assert.deepEqual(texts(addCaptions(q, cues, style, 0.8)), ['one two three four', 'heard b']);
});

test('files: SRT, VTT and ASS come back as they were', () => {
  const items = captionsOf(start()).map((i, n) => ({ ...i, speaker: `Person ${n + 1}`, text: { ...i.text!, border: '#123456', borderWidth: 4, spoken: { kind: 'karaoke' as const, color: '#FFE14D' } } }));
  for (const kind of ['srt', 'vtt', 'ass'] as const) {
    const back = parseSubtitles(writeSubtitles(kind, items, '16:9'), `a.${kind}`);
    assert.deepEqual(back.map((c) => [c.at, c.end, c.text]), [[0, 2, 'one two three four'], [2, 4, 'five six']], kind);
  }
  const ass = toAss(items, '9:16');
  assert.match(ass, /PlayResX: 1080\nPlayResY: 1920/);
  assert.match(ass, /&H004DE1FF/); // blue, green, red
  assert.match(ass, /\{\\kf50\}one/);
  near(parseAss(ass)[0].words, [0, 0.5, 1, 1.5]);
  assert.equal(parseAss(ass)[1].speaker, 'Person 2');
  assert.match(writeSubtitles('vtt', items, '16:9'), /^WEBVTT\n\n00:00:00\.000 --> 00:00:02\.000\n<v Person 1>one <00:00:00\.500>two/);
});

test('heard words carry how sure they are', () => {
  const [c] = cuesOf([{ text: ' a', at: 0, end: 1, sure: 0.9 }, { text: ' b', at: 1, end: 2, sure: 0.3 }], 40);
  assert.deepEqual(c.sure, [0.9, 0.3]);
});

test('keywords are the words that carry the most', () => {
  assert.deepEqual(S.keywordsIn('we made $3000 in the first week'), [2, 5]);
  assert.deepEqual(timesOf(captionsOf(start())[1]), [0, 1]);
});

test('voices: a deep one and a high one are told apart', () => {
  // A row of pulses through two resonances, like a mouth.
  const say = (hz: number, tone: number, seed: number) => {
    const out = new Float32Array(VOICE_RATE);
    let [a, b] = [0, 0];
    for (let i = 0; i < out.length; i++) {
      const pulse = (i + seed) % Math.round(VOICE_RATE / hz) === 0 ? 1 : 0;
      const v = pulse + 2 * 0.97 * Math.cos((2 * Math.PI * tone) / VOICE_RATE) * a - 0.94 * b;
      [a, b] = [v, a];
      out[i] = v * 0.2;
    }
    return voicePrint(out);
  };
  const prints = [say(110, 600, 0), say(220, 900, 3), say(114, 620, 9), null, say(214, 880, 5), say(108, 590, 7)];
  assert.deepEqual(groupVoices(prints, 2), [0, 1, 0, 0, 1, 0]);
  assert.equal(voicePrint(new Float32Array(16000)), null);
});
