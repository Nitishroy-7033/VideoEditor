import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FILTERS } from '../src/data/catalog.ts';
import * as L from '../src/model/light.ts';
import { exact, type Lut } from '../src/model/lut.ts';
import { graded } from './grade-math.ts';

const near = (a: number, b: number, by: number, text = '') => assert.ok(Math.abs(a - b) <= by, `${text} ${a} is not near ${b}`);
const nearAll = (a: number[], b: number[], by: number, text = '') => a.forEach((v, i) => near(v, b[i], by, `${text} [${a}]`));

test('light: there and back again, also above white', () => {
  for (let i = 0; i <= 40; i++) near(L.fromLight(L.toLight(i / 10)), i / 10, 1e-6);
  near(L.toLight(0.5), 0.2140, 1e-4);
  nearAll(L.times(L.inverse(L.whiteMatrix(40, -20)), L.whiteMatrix(40, -20)).flat(), L.SAME.flat(), 1e-9);
});

test('exposure: 100 is three stops, and contrast keeps middle grey', () => {
  const grey = L.fromLight(0.05);
  nearAll(graded([grey, grey, grey], { adjust: { exposure: 100 } }), Array(3).fill(L.fromLight(0.4)), 1e-6);
  nearAll(graded([L.PIVOT, L.PIVOT, L.PIVOT], { adjust: { contrast: 80 } }), Array(3).fill(L.PIVOT), 1e-9);
  assert.ok(graded([0.7, 0.7, 0.7], { adjust: { contrast: 50 } })[0] > 0.75 && graded([0.3, 0.3, 0.3], { adjust: { contrast: 50 } })[0] < 0.25);
});

test('white balance: warm is warmer, green is greener, and grey stays as bright', () => {
  assert.equal(L.whiteMatrix(0, 0), L.SAME);
  let last = 0;
  for (let t = -100; t <= 100; t += 5) {
    const [r, g, b] = L.apply(L.whiteMatrix(t, 0), [0.4, 0.4, 0.4]);
    assert.ok(r / b > last, `${t} is not warmer than the one before`);
    last = r / b;
    near(r * L.LUMA[0] + g * L.LUMA[1] + b * L.LUMA[2], 0.4, 0.004, `light at ${t}`);
  }
  const [r, g, b] = L.apply(L.whiteMatrix(0, 60), [0.4, 0.4, 0.4]);
  assert.ok(g < r && g < b, 'more tint is magenta');
  near(L.kelvinOf(-100), 2500, 1); near(L.kelvinOf(0), 6500, 0); near(L.kelvinOf(L.temperatureOf(3200)), 3200, 0.001);
});

test('white balance: a wall in the light of a lamp becomes grey when it is picked', () => {
  for (const [t, g] of [[-70, 0], [55, 20], [-30, -40], [80, -10]]) {
    // The wall as a camera sees it that expects daylight.
    const seen = L.apply(L.inverse(L.whiteMatrix(t, g)), [0.3, 0.3, 0.3]).map((v) => L.fromLight(v) * 255);
    const found = L.whiteFor(seen, { temperature: 0, tint: 0 });
    near(found.temperature, t, 1); near(found.tint, g, 1);
    // Picked again with the sliders of now: they stay.
    const again = L.apply(L.whiteMatrix(found.temperature, found.tint), seen.map((v) => L.toLight(v / 255)) as L.Rgb).map((v) => L.fromLight(v) * 255);
    const second = L.whiteFor(again, found);
    near(second.temperature, found.temperature, 1); near(second.tint, found.tint, 1);
  }
});

test('white picker: the picked color becomes a clean white, also when other sliders change the light', () => {
  const seen = L.apply(L.inverse(L.whiteMatrix(-50, 10)), [0.2, 0.2, 0.2]).map((v) => L.fromLight(v) * 255);
  for (const adjust of [{}, { contrast: 40, whites: -30 }, { brightness: -20 }]) {
    const light = (now: object) => graded(seen.map((v) => v / 255) as L.Rgb, { adjust: { ...adjust, ...now } }).reduce((s, v, i) => s + v * L.LUMA[i], 0);
    const found = L.whitePoint(seen, light);
    nearAll(graded(seen.map((v) => v / 255) as L.Rgb, { adjust: { ...adjust, ...found } }), Array(3).fill(L.WHITE), 0.012);
  }
  // It can never get there: the values stay in their range.
  const { exposure } = L.whitePoint([13, 13, 13], () => 0);
  assert.ok(exposure > 0 && exposure <= 100);
  assert.ok(L.castLeft([200, 40, 40], L.whiteFor([200, 40, 40], { temperature: 0, tint: 0 })) > 0.06, 'red never becomes grey');
});

test('hue: a whole turn changes nothing, and grey never changes', () => {
  nearAll(L.hueMatrix(360).flat(), L.SAME.flat(), 1e-9);
  for (const d of [30, 90, 200]) {
    nearAll(L.apply(L.hueMatrix(d), [0.5, 0.5, 0.5]), [0.5, 0.5, 0.5], 1e-3);
    const c = L.apply(L.hueMatrix(d), [0.7, 0.3, 0.2]);
    near(c.reduce((s, v, i) => s + v * L.LUMA[i], 0), 0.7 * L.LUMA[0] + 0.3 * L.LUMA[1] + 0.2 * L.LUMA[2], 2e-3, 'as bright as before');
  }
});

test('ready filters: strength 0 is no change, half is half way, and each one does something', () => {
  for (const f of FILTERS) {
    assert.equal(L.lookOf(f.steps, 0), null);
    if (f.id === 'none') continue;
    const full = L.lookOf(f.steps, 1)!;
    const c = L.apply(full.by, [0.7, 0.4, 0.3]).map((v, i) => v + full.add[i]);
    assert.ok(Math.hypot(c[0] - 0.7, c[1] - 0.4, c[2] - 0.3) > 0.03, f.name);
    assert.ok([...full.by.flat(), ...full.add, full.blur].every(Number.isFinite), f.name);
  }
  const mono = L.lookOf([['grey', 0, 1]], 1)!;
  const [r, g, b] = L.apply(mono.by, [0.9, 0.2, 0.1]);
  near(r, g, 1e-9); near(g, b, 1e-9);
  nearAll(L.lookOf([['brightness', 1, 1.2]], 0.5)!.by.flat(), L.SAME.flat().map((v) => v * 1.1), 1e-9);
  near(L.lookOf(FILTERS.find((f) => f.id === 'dream')!.steps, 1)!.blur, 0.8, 1e-9);
});

test('order: exposure comes before the curves, so a curve brings back what was too bright', () => {
  const c = graded([0.8, 0.8, 0.8], { adjust: { exposure: 50 }, wheels: { low: { x: 0, y: 0, light: 0 }, mid: { x: 0, y: 0, light: 0 }, high: { x: 0, y: 0, light: -0.6 } } });
  const d = graded([0.9, 0.9, 0.9], { adjust: { exposure: 50 }, wheels: { low: { x: 0, y: 0, light: 0 }, mid: { x: 0, y: 0, light: 0 }, high: { x: 0, y: 0, light: -0.6 } } });
  assert.ok(d[0] > c[0] + 0.03 && d[0] < 1, 'both were above white, and are still two values');
});

test('a LUT that was stored with 8 bits is read as before', () => {
  const old = { id: 'a', name: 'a', cube: false, size: 2, data: new Uint8Array([0, 51, 255, 255, 255, 102, 0, 255]), low: [0, 0, 0], high: [1, 1, 1] } as unknown as Lut;
  nearAll([...exact(old).data], [0, 0.2, 1, 1, 1, 0.4, 0, 1], 1e-6);
  assert.equal(exact(exact(old)).data.length, 8);
});
