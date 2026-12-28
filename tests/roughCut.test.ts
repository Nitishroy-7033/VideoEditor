import assert from 'node:assert/strict';
import { test } from 'node:test';
import { captionsOf } from '../src/model/captions.ts';
import { endOf, newItem, newProject, type Project, type TextStyle } from '../src/model/project.ts';
import { findTakes, linesOf, roughCut, spokenClips } from '../src/model/roughCut.ts';

/** Words half a second apart. */
const said = (at: number, text: string) => text.split(' ').map((t, i) => ({ text: t, at: at + i * 0.5, end: at + i * 0.5 + 0.4 }));
const film = (...clips: { at: number; end: number; start?: number; speed?: number }[]): Project => {
  const p = newProject('Film');
  const track = p.tracks.filter((t) => t.kind === 'video').at(-1)!.id;
  return { ...p, items: clips.map((c, i) => newItem({ type: 'video', name: `c${i}`, media: `m${i}`, source: 60, speed: 1, start: 0, ...c, track, end: (c.start ?? 0) + (c.end - c.at) * (c.speed ?? 1) })) };
};
const STYLE = { content: '' } as TextStyle;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

test('a script is cut into sentences and lines', () => {
  assert.deepEqual(linesOf('One two. Three!\n\n- \nनमस्ते दुनिया। Four'), ['One two.', 'Three!', 'नमस्ते दुनिया।', 'Four']);
});

test('the last good take wins, in the order of the script', () => {
  const p = film({ at: 0, end: 20 });
  const heard = [...said(1, 'and this is the end now'), ...said(6, 'welcome to my channel friends'), ...said(12, 'Welcome, to my channel friends.')];
  const { takes, missing } = findTakes(p, spokenClips(p), 'Welcome to my channel friends. And this is the end now. Nobody ever said this line.', heard);
  assert.deepEqual(missing, ['Nobody ever said this line.']);
  assert.deepEqual(takes.map((t) => t.words[0].at), [12, 1]);
  const made = roughCut(p, takes, STYLE, 0.8, 40);
  const clips = made.items.filter((i) => i.type === 'video');
  near(clips[0].start, 11.85);
  near(clips[0].end, 14.7);
  assert.equal(clips[1].at, endOf(clips[0]));
  assert.deepEqual(captionsOf(made).map((c) => c.text!.content), ['Welcome to my channel friends.', 'And this is the end now.']);
  near(captionsOf(made)[0].at, 0.15);
  assert.equal(p.items.length, 1);
  assert.notEqual(made.id, p.id);
});

test('a broken last take does not win over a good one, and a wrong word is still the line', () => {
  const p = film({ at: 0, end: 30 });
  const heard = [...said(1, 'today we bake a very good bread'), ...said(8, 'today we make a uh')];
  const { takes } = findTakes(p, spokenClips(p), 'Today we bake a really good bread', heard);
  assert.equal(takes.length, 1);
  assert.equal(takes[0].from, 0.85);
  assert.deepEqual(takes[0].words.map((w) => w.text), ['Today', 'we', 'bake', 'a', 'really', 'good', 'bread']);
  near(takes[0].words[4].at, 3); // between "a" and "good"
});

test('a take never goes over the end of a clip, and speed is taken into account', () => {
  const p = film({ at: 0, end: 2 }, { at: 2, end: 6, start: 10, speed: 2 });
  assert.deepEqual(findTakes(p, spokenClips(p), 'one two three four', said(1, 'one two three four')).takes, []);
  const { takes } = findTakes(p, spokenClips(p), 'one two three', said(3, 'one two three'));
  const clip = roughCut(p, takes, STYLE, 0.8, 40).items.find((i) => i.type === 'video')!;
  near(clip.start, 10 + 0.85 * 2);
  near(endOf(clip), 0.15 + 1.4 + 0.3);
});

test('lines that were said together stay one clip', () => {
  const p = film({ at: 0, end: 20 });
  const { takes } = findTakes(p, spokenClips(p), 'One two three. Four five six.', [...said(1, 'one two three'), ...said(2.7, 'four five six')]);
  const made = roughCut(p, takes, STYLE, 0.8, 40);
  assert.equal(made.items.filter((i) => i.type === 'video').length, 1);
  assert.equal(captionsOf(made).length, 2);
});
