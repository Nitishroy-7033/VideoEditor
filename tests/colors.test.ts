import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placed } from '../src/model/arrange.ts';
import { fromHsv, hslToHsv, hsvToHsl, toHsv } from '../src/model/colors.ts';

test('colors: every color comes back the same, through HSV and HSL', () => {
  for (const hex of ['#000000', '#FFFFFF', '#808080', '#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#E0B65A', '#3D8BFF', '#010203', '#FE00FD']) {
    assert.equal(fromHsv(toHsv(hex)), hex);
    assert.equal(fromHsv(hslToHsv(hsvToHsl(toHsv(hex)))), hex, `${hex} through HSL`);
  }
  assert.deepEqual(toHsv('#0000FF'), [240, 100, 100]);
  assert.deepEqual(hsvToHsl([240, 100, 100]), [240, 100, 50]);
  assert.equal(hsvToHsl([200, 0, 50])[0], 200, 'a grey keeps its hue');
});

test('place: a clip touches the edge, also when it is turned or its anchor point is not in the middle', () => {
  const at = { x: 0.5, y: 0.5 };
  const near = (a: number | undefined, b: number) => assert.ok(Math.abs(a! - b) < 1e-9, `${a} is not ${b}`);
  const box = { x: 500, y: 250, w: 200, h: 100, turn: 0 };
  near(placed(at, box, 1000, 500, 'left').x, 0.1);
  near(placed(at, box, 1000, 500, 'right').x, 0.9);
  near(placed(at, box, 1000, 500, 'top').y, 0.1);
  near(placed(at, box, 1000, 500, 'bottom').y, 0.9);
  near(placed(at, { ...box, turn: 90 }, 1000, 500, 'left').x, 0.05);
  near(placed(at, { ...box, x: 600 }, 1000, 500, 'center').x, 0.4);
  assert.deepEqual(Object.keys(placed(at, box, 1000, 500, 'middle')), ['y'], 'the other direction stays');
});
