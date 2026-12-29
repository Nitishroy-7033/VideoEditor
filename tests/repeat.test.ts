import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TEXT } from '../src/data/catalog.ts';
import { needsScene } from '../src/model/arrange.ts';
import { styleCaptions } from '../src/model/captions.ts';
import * as P from '../src/model/project.ts';
import { roundsAt } from '../src/model/repeat.ts';

const near = (a: number, b: number, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const clip = (stops: Partial<P.Stop>[] = []) => P.newItem({
  type: 'image', name: 'i', at: 5, end: 20, loop: { kind: 'sway', amount: 50, seconds: 2 },
  ...(stops.length && { auto: { 'loop.seconds': stops.map((s) => ({ at: 0, value: 1, ease: 'linear' as const, ...s })) } }),
});

test('the same seconds all the time: the time divided by them', () => {
  near(roundsAt(clip(), 8), 1.5);
  near(roundsAt(clip([{ at: 4, value: 2 }]), 8), 1.5);
  near(roundsAt(clip([{ at: 1, value: 2 }, { at: 9, value: 2, ease: 'smooth' }]), 18), 6.5);
});
test('changing seconds are added up exactly', () => {
  // From 1 to 4 seconds in 6 s, evenly: ln(4) / 3 * 6 rounds.
  const i = clip([{ at: 2, value: 1 }, { at: 8, value: 4 }]);
  near(roundsAt(i, 7), 2);
  near(roundsAt(i, 13), 2 + Math.log(4) * 2, 1e-5);
  near(roundsAt(i, 10), 2 + Math.log(2.5) * 2, 1e-5); // half of the way
  near(roundsAt(i, 17), 2 + Math.log(4) * 2 + 1, 1e-5);
  // The largest change there is.
  near(roundsAt(clip([{ at: 0, value: 0.2 }, { at: 10, value: 10 }]), 15), (Math.log(50) / 9.8) * 10, 1e-3);
  // A jump keeps the first value until the next keyframe.
  near(roundsAt(clip([{ at: 0, value: 1, ease: 'hold' }, { at: 4, value: 2 }]), 11), 5);
});
test('the movement never jumps and never goes back, with every way from one keyframe to the next', () => {
  for (const ease of ['linear', 'smooth', 'in', 'out', 'hold', 'curve'] as const) {
    const i = clip([{ at: 1, value: 0.2, ease }, { at: 3, value: 5, ease }, { at: 3.5, value: 0.5, ease }, { at: 8, value: 10 }]);
    let last = roundsAt(i, 5);
    near(last, 0);
    for (let t = 5; t < 16; t += 1 / 120) {
      const now = roundsAt(i, t);
      assert.ok(now >= last - 1e-9 && now - last <= 5 / 120 + 1e-3, `${ease} at ${t}: ${last} to ${now}`);
      last = now;
    }
  }
});
test('after a trim the rounds begin at the new start, also between two keyframes', () => {
  const i = clip([{ at: -3, value: 1 }, { at: 3, value: 4 }]);
  near(roundsAt(i, 5), 0);
  near(roundsAt(i, 8), (Math.log(4) - Math.log(2.5)) * 2, 1e-5);
});
test('it is quick enough for a motion blur', () => {
  const i = clip(Array.from({ length: 12 }, (_, n) => ({ at: n, value: 1 + (n % 3), ease: 'curve' as const })));
  roundsAt(i, 6);
  const began = performance.now();
  for (let n = 0; n < 160; n++) roundsAt(i, 6 + n / 40); // ten pictures
  assert.ok(performance.now() - began < 250, `${performance.now() - began} ms`);
});

test('a blend mode in a keyframe needs the scene too', () => {
  const p = P.placeItem(P.newProject(), P.newItem({ type: 'image', name: 'i' }));
  assert.equal(needsScene(p.items[0]), false);
  assert.equal(needsScene(P.setStop(P.setStop(p.items[0], 'blend', 0), 'blend', 2, 'screen')), true);
});
test('a caption that gets the look of another one loses its own keyframes for it', () => {
  const text = (at: number, color: string) => P.newItem({ type: 'text', name: 't', caption: true, at, end: 2, text: { ...TEXT, content: String(at), color } });
  let p = P.placeItem(P.placeItem(P.newProject(), text(0, '#FF0000')), text(3, '#0000FF'));
  p = { ...p, items: p.items.map((i) => P.setStop(P.setStop(i, 'text.color', i.at), 'crop.l', i.at)) };
  const next = styleCaptions(p, P.posed(p.items[0], 0)).items;
  assert.deepEqual(next.map((i) => [P.posed(i, i.at).text!.color, i.text!.content, Object.keys(i.auto!)]), [['#FF0000', '0', ['text.color', 'crop.l']], ['#FF0000', '3', ['crop.l']]]);
});
test('the keyframes of the next lines and of the said word go away with them', () => {
  let p = P.placeItem(P.newProject(), P.newItem({ type: 'text', name: 't', text: { ...TEXT, rest: { size: 50, color: '#FFFFFF' }, spoken: { kind: 'color', color: '#FF0000' } } }));
  const { id } = p.items[0];
  for (const path of ['text.rest.size', 'text.rest.color', 'text.spoken.color', 'text.bar']) p = { ...p, items: [P.setStop(p.items[0], path, 0)] };
  p = P.editItem(p, id, { text: { ...p.items[0].text!, rest: undefined } }, 1);
  assert.deepEqual(Object.keys(p.items[0].auto!), ['text.spoken.color', 'text.bar']);
  p = P.editItem(p, id, { text: { ...p.items[0].text!, spoken: undefined } }, 1);
  assert.deepEqual(Object.keys(p.items[0].auto!), ['text.bar']);
});

test('an own curve that goes past its keyframes gives no size, opacity or crop below zero, but a place and a turn may go there. An amount stays between them', () => {
  const curve: P.Curve = [0.3, -0.3, 0.7, 1.3];
  const way = (path: string, from: unknown, to: unknown) => { const i = P.setStop(P.setStop(P.newItem({ type: 'image', name: 'i' }), path, 0, from), path, 2, to); i.auto![path] = i.auto![path].map((s) => ({ ...s, ease: 'curve', curve })); return P.valueAt(i, path, 0.2); };
  for (const path of ['scale', 'opacity', 'crop.l', 'smear']) assert.equal(way(path, 0, 1), 0, path); // a canvas takes an opacity below zero for a full one
  for (const path of ['x', 'turn', 'skewX', 'masks.m.x', 'masks.m.turn']) assert.ok(way(path, 0, 1) < -0.01, path);
  assert.equal(way('adjust.contrast', -10, 50), -10); // an amount stays between its keyframes
});
