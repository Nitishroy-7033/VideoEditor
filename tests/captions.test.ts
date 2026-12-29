import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addCaptions, captionsOf, cuesOf, wordAt } from '../src/model/captions.ts';
import * as P from '../src/model/project.ts';

const style = { content: '', font: 'Arial', size: 48, spacing: 0, height: 1.2, weight: 700, align: 'center', textCase: 'none', color: '#FFFFFF', colorAlpha: 100, back: null, border: null, borderWidth: 0, shadow: '#000000', shadowAlpha: 0 } as P.TextStyle;
const heard = (words: string, from = 0, step = 0.4) => words.split(' ').map((text, i) => ({ text: ` ${text}`, at: from + i * step, end: from + i * step + step * 0.9 }));

test('heard words become captions at sentences, pauses and the most letters', () => {
  const cues = cuesOf([...heard('Hello there. How are you'), ...heard('fine', 5)], 40);
  assert.deepEqual(cues.map((c) => c.text), ['Hello there.', 'How are you', 'fine']);
  assert.deepEqual(cues.map((c) => c.words!.length), [2, 3, 1]);
  assert.ok(cues.every((c, i) => c.end > c.at && c.end <= (cues[i + 1]?.at ?? Infinity)));
  assert.ok(cuesOf(heard('one two three four five six'), 10).every((c) => c.text.length <= 10));
  assert.deepEqual(cuesOf([], 40), []);
});

test('the said word follows the clip through cut, trim and a changed text', () => {
  let p = addCaptions(P.newProject(), cuesOf(heard('one two three four', 2, 1), 40), style, 0.8);
  const [item] = captionsOf(p);
  assert.deepEqual([-1, 0, 1.5, 3.2].map((t) => wordAt(item, t)), [-1, 0, 1, 3]);
  p = P.trimItem(p, item.id, 'l', 3.5);
  assert.equal(wordAt(captionsOf(p)[0], 0), 1); // at 3.5 s "two" is said
  const [cut, second] = P.splitItem(p, item.id, 5)!;
  // Each half keeps only the words that are said in it.
  assert.deepEqual([item.id, second].map((id) => P.itemById(cut, id)!.text!.content), ['one two three', 'four']);
  assert.equal(wordAt(P.itemById(cut, second)!, 0.1), 0);
  assert.equal(wordAt(P.itemById(cut, item.id)!, 0.6), 2);
  // Another number of words: the known times do not fit any more, so they are spread evenly.
  const other = P.updateItem(p, item.id, { text: { ...style, content: 'a b' } });
  const last = captionsOf(other)[0];
  assert.equal(wordAt(last, 0), 0);
  assert.equal(wordAt(last, P.lengthOf(last) - 0.05), 1);
});
