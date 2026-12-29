import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isGraded, wheelColor, wheelNumbers, wheelOf } from '../src/engine/chroma.ts';
import * as G from '../src/model/grade.ts';
import { inGamut, kneeOf, rolled, spaceOf, SPACES, toDisplay, toScreen } from '../src/model/spaces.ts';
import { cubePicture, cubeText, isReady, LUT_GROUPS, lutFromPicture, parseCube, READY_LOOKS, readyLook } from '../src/model/lut.ts';
import * as P from '../src/model/project.ts';
import { graded } from './grade-math.ts';

const video = (extra: Partial<P.Item> = {}): P.Item => P.newItem({ type: 'video', name: 'a', media: 'm', at: 1, end: 4, source: 4, ...extra });
const near = (a: number, b: number, by: number, text = '') => assert.ok(Math.abs(a - b) <= by, `${text} ${a} is not near ${b}`);

test('curve: goes through its points, never above or below them, and never turns back', () => {
  const points: G.Point[] = [[0, 0], [0.2, 0.05], [0.25, 0.8], [0.7, 0.82], [1, 1]];
  const read = G.curveReader(points);
  for (const [x, y] of points) near(read(x), y, 1e-9);
  let last = 0;
  for (let i = 0; i <= 1000; i++) { const y = read(i / 1000); assert.ok(y >= last - 1e-9, `it goes down at ${i / 1000}`); last = y; }
  const hill = G.curveReader([[0, 0.5], [0.5, 0.9], [1, 0.5]]);
  for (let i = 0; i <= 100; i++) assert.ok(hill(i / 100) <= 0.9 + 1e-9);
  assert.equal(G.curveReader([[0.2, 0.1], [0.8, 0.9]])(0), 0.1);
  near(G.curveReader([[0, 0], [1, 1]])(0.37), 0.37, 1e-9);
});

test('curve by color: the end goes on into the beginning', () => {
  const read = G.hueReader([[0.05, 0.9], [0.5, 0.5], [0.9, 0.6]]);
  near(read(0), read(1), 1e-6);
  near(read(0.9995), read(0.0005), 0.02);
  assert.equal(G.hueReader([])(0.3), 0.5);
  assert.ok(G.hueReader([[0.5, 0.7]])(0.1) > 0.69);
});

test('curve: points stay in order, the ends stay, and an unchanged curve is not kept', () => {
  const p = G.startCurve('all');
  const three = G.addPoint(p, 0.5, 0.7)!;
  assert.equal(three.length, 3);
  assert.equal(G.addPoint(three, 0.505, 0.1), null);
  assert.ok(G.movePoint(three, 1, 5, 5)[1][0] < 1);
  assert.equal(G.movePoint(three, 1, 0.4, 5)[1][1], 1);
  assert.equal(G.removePoint('all', three, 0).length, 3);
  assert.equal(G.removePoint('all', three, 1).length, 2);
  assert.equal(G.removePoint('hueSat', G.startCurve('hueSat'), 0).length, 5);
  assert.equal(G.withCurve(undefined, 'red', p), undefined);
  assert.equal(G.withCurve({ curves: { red: three } }, 'red', undefined), undefined);
  assert.deepEqual(G.withCurve({ curves: { red: three }, lut: { id: 'x', amount: 1 } }, 'red', undefined), { lut: { id: 'x', amount: 1 } });
});

test('tone: each slider moves its own part of the light, and nothing turns around', () => {
  assert.equal(G.toneCurve({}), null);
  assert.equal(G.bakeTables({}), null);
  const at = (a: Partial<P.Adjust>, x: number) => G.curveReader(G.toneCurve(a)!)(x);
  assert.ok(at({ shadows: 60 }, 0.25) > 0.3 && Math.abs(at({ shadows: 60 }, 0.8) - 0.8) < 0.02);
  assert.ok(at({ highlights: -60 }, 0.75) < 0.7 && Math.abs(at({ highlights: -60 }, 0.2) - 0.2) < 0.02);
  assert.ok(at({ whites: 80 }, 0.95) > 0.99);
  assert.ok(at({ whites: -80 }, 1) < 0.9);
  assert.equal(at({ blacks: -80 }, 0.05), 0);
  assert.ok(at({ blacks: 80 }, 0) > 0.1);
  for (const highlights of [-100, 100]) for (const shadows of [-100, 100]) for (const whites of [-100, 0, 100]) for (const blacks of [-100, 0, 100]) {
    const table = G.bakeTables({ highlights, shadows, whites, blacks })!;
    for (let i = 1; i < G.TABLE; i++) assert.ok(table[i * 4] >= table[i * 4 - 4], `${[highlights, shadows, whites, blacks]} turns around at ${i}`);
  }
});

test('tables: no change means exactly the same value', () => {
  const t = G.bakeTables({ shadows: 1 }, { hueSat: [[0, 0.5], [0.5, 0.75]] })!;
  for (let i = 0; i < G.TABLE; i++) {
    near(t[(G.TABLE + i) * 4], i / (G.TABLE - 1), 1e-7, 'a curve that is not there changes nothing');
    assert.equal(t[(2 * G.TABLE + i) * 4], G.LEVEL, 'the hue stays');
  }
  near(G.falseTable()[(2 * G.TABLE - 1) * 4], 235 / 255, 1e-6);
});

test('one color only: like the clicked one', () => {
  const [h, s, l] = G.toHsl(255, 128, 0);
  near(h, 30, 0.3); near(s, 100, 0.01); near(l, 50, 0.01);
  const only = G.onlyLike(200, 40, 40);
  assert.equal(only.hue, 0);
  assert.ok(only.sat[0] < 67 && only.sat[1] > 67);
  assert.equal(G.onlyLike(128, 128, 128).width, 180, 'grey has no color');
  assert.equal(G.onlyLike(200, 40, 40, { ...only, toHue: 90 }).toHue, 90, 'the change stays');
  const [skin] = G.toHsl(224, 172, 140);
  assert.ok(Math.abs(skin - G.SKIN.hue) < G.SKIN.width);
});

test('grade: an old clip without the new values is plain, and can be reset and copied', () => {
  const old = video();
  assert.equal(old.adjust.highlights, undefined);
  assert.equal(isGraded(old), false);
  assert.equal(isGraded({ ...old, adjust: { ...old.adjust, vibrance: 20 } }), true);
  assert.equal(isGraded({ ...old, wheels: { ...P.NO_WHEELS, all: { x: 0, y: 0, light: 0.1 } } }), true);
  const colored = video({
    adjust: { ...old.adjust, shadows: 40 }, grade: { lut: { id: 'look:teal', amount: 0.5 } }, filter: 'mono',
    auto: { 'adjust.shadows': [{ at: 0, value: 0 }, { at: 2, value: 40 }], volume: [{ at: 0, value: 1 }] } as P.Item['auto'],
  });
  const g = G.gradeOf(colored, colored.at + 2);
  assert.equal(g.adjust.shadows, 40);
  const other = { ...old, ...G.gradeChange(old, g) };
  assert.deepEqual([other.adjust.shadows, other.grade, other.filter], [40, { lut: { id: 'look:teal', amount: 0.5 } }, 'mono']);
  const plain = G.ungraded(colored);
  assert.equal(isGraded(plain), false);
  assert.deepEqual(Object.keys(plain.auto ?? {}), ['volume'], 'other keyframes stay');
});

test('grade: values of the new sliders can have keyframes', () => {
  const item = P.setStop(video(), 'adjust.shadows', 1, 0);
  const moved = P.setStop(item, 'adjust.shadows', 3, 80);
  near(P.posed(moved, moved.at + 1).adjust.shadows!, 40, 1);
  const lut = P.setStop(P.setStop(video({ grade: { lut: { id: 'a', amount: 1 } } }), 'grade.lut.amount', 1, 0), 'grade.lut.amount', 3, 1);
  near(P.posed(lut, lut.at + 1).grade!.lut!.amount, 0.5, 0.01);
});

const keyed = (path: string, stops: [at: number, value: unknown][], extra: Partial<P.Item> = {}) =>
  stops.reduce((i, [at, value]) => P.setStop(i, path, i.at + at, value), video(extra));

test('curve with keyframes: between two with other points it has the points of both, and never too many', () => {
  const [a, b]: G.Point[][] = [[[0, 0], [0.3, 0.5], [1, 1]], [[0, 0], [0.5, 0.4], [0.7, 0.9], [1, 1]]];
  assert.deepEqual(G.mixCurves(a, b, 0.5).map((p) => p[0]), [0, 0.3, 0.5, 0.7, 1]);
  // A point on the line stays when it belongs to the longer curve, so it does not come and go. One that changes nothing is not taken over.
  assert.equal(G.mixCurves([[0, 0], [0.5, 0.5], [1, 1]], [[0, 0], [1, 1]], 0.5).length, 3);
  assert.deepEqual(G.mixCurves([[0, 0], [0.5, 0.5], [1, 1]], [[0, 0], [0.2, 0.2], [0.8, 0.8], [1, 1]], 0.5).map((p) => p[0]), [0, 0.2, 0.8, 1]);
  // Someone who bends the curve again and again between two keyframes.
  let last = a;
  for (let i = 0; i < 60; i++) {
    last = G.mixCurves(i % 2 ? a : b, last, 0.5);
    const n = 1 + (i % (last.length - 2));
    last = G.movePoint(last, n, last[n][0] + 0.03 * (i % 3), last[n][1] + (i % 5 ? 0.05 : -0.2));
    assert.ok(last.length <= 16, `${last.length} points`);
    last.forEach((p, k) => assert.ok(!k || p[0] > last[k - 1][0], 'in order'));
  }
  // The colors are a circle: what is behind the last point goes on to the first one.
  const level = G.startCurve('hueSat');
  const [first] = G.mixCurves(level, [[0.1, 0.9], [0.5, 0.5], [0.95, 0.9]], 0.999, true);
  assert.ok(first[1] > 0.85, `it is ${first[1]} at the red end`);
  assert.equal(G.mixCurves(level, [], 0.5, true).length, 6);
});

test('curve with keyframes: a straight line is a keyframe too, and only the changed curve gets one', () => {
  const bent: G.Point[] = [[0, 0], [0.5, 0.8], [1, 1]];
  const item = keyed('grade.curves.red', [[0, G.startCurve('red')], [2, bent]]);
  const p = { ...P.newProject(), items: [item] };
  const change = (time: number, key: G.CurveKey, points?: G.Point[]) => P.editItem(p, item.id, { grade: G.withCurve(P.posed(item, time).grade, key, points) }, time).items[0];
  const straight = change(item.at + 2, 'red', [[0, 0], [1, 1]]);
  assert.deepEqual(straight.auto!['grade.curves.red'].map((s) => s.value), [G.startCurve('red'), G.startCurve('red')]);
  const third = change(item.at + 1, 'red', G.movePoint(P.posed(item, item.at + 1).grade!.curves!.red!, 1, 0.5, 0.1));
  assert.deepEqual(third.auto!['grade.curves.red'].map((s) => s.value.length), [2, 3, 3]);
  for (const time of [0, 0.06, 1, 2]) assert.equal(change(item.at + time, 'green', bent).auto!['grade.curves.red'].length, 2, `at ${time}`);
  // Copied at the start it has no curve at all.
  assert.equal(G.gradeOf(item, item.at).grade, undefined);
  assert.equal(G.gradeOf(item, item.at + 2).grade!.curves!.red!.length, 3);
});

test('wheels and the choice of one color with keyframes', () => {
  const item = keyed('wheels.low', [[0, P.NO_WHEEL], [2, { x: 1, y: 0, light: 0.5 }]], { grade: { only: G.SKIN } });
  near(P.posed(item, item.at + 1).wheels!.low.x, 0.5, 1e-9);
  assert.deepEqual(P.posed(item, item.at + 1).wheels!.high, P.NO_WHEEL);
  assert.equal(isGraded(P.posed(item, item.at)), true, 'the choice alone');
  const both = P.setStop(P.setStop(item, 'grade.only.width', item.at, 10), 'grade.only.width', item.at + 2, 50);
  const shown = G.onlyChosen(P.setStop(both, 'volume', item.at, 1));
  assert.deepEqual(Object.keys(shown.auto!).sort(), ['grade.only.width', 'volume']);
  const now = P.posed(shown, item.at + 1);
  assert.deepEqual([now.grade!.only!.width, now.wheels], [30, undefined]);
  assert.deepEqual(P.posed(G.ungraded(both), item.at + 1).grade, undefined);
});

test('keyframes: a slow start does not make a keyframe for a curve that nobody touched', () => {
  const start = G.startCurve('hueSat');
  let item = keyed('grade.curves.hueSat', [[0, start], [10, start.map(([x]): G.Point => [x, 0.9])]], { end: 12 });
  item = { ...item, ...P.setEase(item, item.at, { ease: 'in' }) };
  const time = item.at + 0.1; // the curve has moved by less than a millionth
  const shown = P.posed(item, time).grade;
  const next = P.editItem({ ...P.newProject(), items: [item] }, item.id, { grade: G.withCurve(shown, 'red', [[0, 0], [0.5, 0.8], [1, 1]]) }, time).items[0];
  assert.deepEqual(next.auto!['grade.curves.hueSat'].map((s) => s.at), [0, 10]);
});

test('keyframes: with the playhead beside the clip a slider sets one keyframe at its end, not one for every step', () => {
  const item = keyed('filterAmount', [[0, 0]]);
  let p = { ...P.newProject(), items: [item] };
  for (const v of [0.2, 0.4, 0.6]) p = P.editItem(p, item.id, { filterAmount: v }, P.endOf(item) + 3);
  assert.deepEqual(p.items[0].auto!.filterAmount.map((s) => [s.at, s.value]), [[0, 0], [P.lengthOf(item), 0.6]]);
});

test('keyframes: only a movement goes past its keyframes with an own curve, an amount and a choice do not', () => {
  const past: P.Curve = [0.3, -0.3, 0.6, 1.3];
  const at = (path: string, a: unknown, b: unknown, extra: Partial<P.Item> = {}) => {
    const plain = keyed(path, [[0, a], [2, b]], extra);
    const item = { ...plain, ...P.setEase(plain, plain.at, { ease: 'curve', curve: past }) };
    return Array.from({ length: 41 }, (_, i) => P.valueAt<any>(item, path, item.at + i / 20.01));
  };
  assert.ok(Math.min(...at('x', 0, 1)) < 0, 'a movement swings');
  for (const path of ['opacity', 'filterAmount', 'chroma.soft', 'person.soft', 'adjust.blur']) assert.ok(at(path, 0, 1, { chroma: { color: '#00FF00', amount: 30, soft: 0, spill: 0 }, person: { mode: 'blur', amount: 50, soft: 0 } }).every((v) => v >= 0 && v <= 1), path);
  assert.ok(at('person.mode', 'remove', 'blur', { person: { mode: 'remove', amount: 50, soft: 0 } }).slice(0, 40).every((v) => v === 'remove'), 'a choice stays until the next keyframe');
});

test('grade: for several clips, not for locked layers, and only the simple colors for texts', () => {
  let p = P.placeItem(P.newProject(), video());
  p = P.placeItem(p, P.newItem({ type: 'image', name: 'b', media: 'n', at: 6 }));
  const ids = p.items.map((i) => i.id);
  const g: G.FullGrade = { ...G.NO_GRADE, adjust: { ...P.NO_ADJUST, vibrance: 30 } };
  assert.deepEqual(G.gradeClips(p, ids, g).items.map((i) => i.adjust.vibrance), [30, 30]);
  const locked = P.updateTrack(p, p.items[0].track, { locked: true });
  assert.equal(G.gradeClips(locked, [ids[0]], g).items[0].adjust.vibrance, undefined);
  const text = P.placeItem(p, P.newItem({ type: 'text', name: 't', at: 0 }));
  const [mine] = G.gradeClips(text, text.items.map((i) => i.id), { ...g, grade: { lut: { id: 'x', amount: 1 } }, wheels: P.NO_WHEELS }).items.slice(-1);
  assert.deepEqual([mine.adjust.vibrance, mine.grade, mine.wheels], [30, undefined, undefined]);
});

/* ---------- LUT files ---------- */

const cube = (n: number, make = (r: number, g: number, b: number) => [r, g, b]) => {
  const out: string[] = [];
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) out.push(make(r / (n - 1), g / (n - 1), b / (n - 1)).join(' '));
  return out.join('\n');
};

test('.cube: 3D, 1D, names, comments, input range and line ends', () => {
  const l = parseCube(`\uFEFF# made by hand\r\nTITLE "My look"\r\nLUT_3D_SIZE 2\r\nDOMAIN_MIN 0 0 0\r\nDOMAIN_MAX 2 2 2\r\n${cube(2, (r, g, b) => [1 - r, g, b]).replaceAll('\n', '\r\n')}\r\n`, 'x.cube');
  assert.deepEqual([l.name, l.cube, l.size, l.high], ['My look', true, 2, [2, 2, 2]]);
  assert.deepEqual([...l.data.slice(0, 8)], [1, 0, 0, 1, 0, 0, 0, 1], 'red changes fastest');
  const one = parseCube('LUT_1D_SIZE 3\nLUT_1D_INPUT_RANGE 0 1\n0 0 0\n.25 .5 .75\n1 1 1', 'Film stock.cube');
  assert.deepEqual([one.name, one.cube, one.data[5]], ['Film stock', false, 0.5]);
  const long = parseCube(`LUT_1D_SIZE 4096\n${Array.from({ length: 4096 }, (_, i) => `${i / 4095} ${i / 4095} 1e-3`).join('\n')}`, 'long.cube');
  assert.equal(long.size, 1024);
  near(long.data[512 * 4], 512 / 1023, 1e-6);
  assert.equal(parseCube(`LUT_3D_SIZE 65\n${cube(65)}`, 'big.cube').data.length, 65 ** 3 * 4);
});

test('.cube: a bad file says what is wrong', () => {
  const bad = (text: string, says: RegExp) => assert.throws(() => parseCube(text, 'x.cube'), says);
  bad('hello world', /not a \.cube file/);
  bad('', /not a \.cube file/);
  bad(`LUT_3D_SIZE 2\n0 0 0`, /1 colors, but 8 are needed/);
  bad(`LUT_3D_SIZE 66\n0 0 0`, /2 to 65/);
  bad(`LUT_3D_SIZE 2\n0 0`, /Line 2/);
  bad(`LUT_1D_SIZE 2\n0 0 0\nnan 0 0`, /Line 3/);
  bad(`LUT_1D_SIZE 2\nLUT_3D_SIZE 2\n`, /two tables/);
  bad(`LUT_1D_SIZE 2\nDOMAIN_MIN 1 1 1\n0 0 0\n1 1 1`, /lowest input/);
});

test('ready looks: all can be made, stay in order from dark to light, and are different', () => {
  assert.equal(READY_LOOKS.length, 53);
  for (const g of LUT_GROUPS) assert.ok(READY_LOOKS.some((l) => l.group === g), `${g} has looks`);
  const seen = new Set<string>();
  for (const { id } of READY_LOOKS) {
    const l = readyLook(id, 17)!;
    assert.ok(isReady(id));
    const greys = Array.from({ length: 17 }, (_, i) => { const at = (i * 17 * 17 + i * 17 + i) * 4; return 0.2126 * l.data[at] + 0.7152 * l.data[at + 1] + 0.0722 * l.data[at + 2]; });
    for (let i = 1; i < 17; i++) assert.ok(greys[i] >= greys[i - 1] - 0.002, `${id} is darker for a lighter grey`);
    seen.add([...l.data.slice(4000, 4100)].join());
  }
  assert.equal(seen.size, READY_LOOKS.length);
  assert.equal(readyLook('look:none'), undefined);
});

test('own looks: the picture of a cube comes back as a table that changes nothing, and a .cube file of it reads the same', () => {
  const l = lutFromPicture(cubePicture(5), 'Mine', 5);
  assert.equal(l.size, 5);
  assert.ok(l.cube);
  for (let b = 0; b < 5; b++) for (let g = 0; g < 5; g++) for (let r = 0; r < 5; r++) {
    const at = ((b * 5 + g) * 5 + r) * 4;
    assert.deepEqual([...l.data.slice(at, at + 3)], [r, g, b].map((v) => v / 4));
  }
  const back = parseCube(cubeText(l), 'x.cube');
  assert.equal(back.name, 'Mine');
  assert.deepEqual([...back.data], [...l.data]);
  const ready = parseCube(cubeText(readyLook('look:blue', 9)!), 'b.cube');
  assert.equal(ready.size, 9);
});

/* ---------- Automatic ---------- */

const picture = (make: (i: number) => [number, number, number]) => { const d = new Uint8ClampedArray(400 * 4); for (let i = 0; i < 400; i++) d.set([...make(i), 255], i * 4); return d; };

test('match: the lines give the middle and the spread of the other picture', () => {
  const from = picture((i) => [40 + (i % 100), 60 + (i % 80), 90 + (i % 60)]);
  const want = G.statsOf(picture((i) => [100 + (i % 100) * 0.8, 70 + (i % 80), 30 + (i % 60) * 1.4]));
  let lines: G.Lines = [[1, 0], [1, 0], [1, 0]];
  const used = () => {
    const read = lines.map((l) => G.curveReader(G.linePoints(...l)));
    return G.statsOf(from.map((v, i) => (i % 4 === 3 ? 255 : Math.round(read[i % 4](v / 255) * 255))));
  };
  for (let i = 0; i < 5; i++) lines = G.nearer(lines, used(), want);
  const now = used();
  for (let c = 0; c < 3; c++) { near(now.mean[c], want.mean[c], 0.01); near(now.spread[c], want.spread[c], 0.01); }
});

test('auto color: a dark orange picture becomes lighter and neutral', () => {
  const base = picture((i) => { const v = 20 + (i % 100) * 0.6; return [v * 1.25, v, v * 0.7]; });
  const look = (b: G.Balance) => {
    const out = new Uint8ClampedArray(base.length).fill(255);
    for (let i = 0; i < base.length; i += 4) out.set(graded([base[i] / 255, base[i + 1] / 255, base[i + 2] / 255], b).map((v) => v * 255), i);
    return out;
  };
  const out = G.autoColor({ adjust: { ...P.NO_ADJUST, contrast: 5 } }, look);
  assert.ok(out.adjust.exposure > 30 && out.adjust.contrast === 5, `exposure ${out.adjust.exposure}`);
  const { mean } = G.statsOf(look(out));
  near(mean[0], mean[2], 0.01); near(mean[0], mean[1], 0.01);
  const log = G.autoColor({ adjust: P.NO_ADJUST, wheels: { ...P.NO_WHEELS, log: true } }, look);
  assert.deepEqual(log.wheels, { ...P.NO_WHEELS, log: true });
  assert.ok(log.adjust.temperature < -10, `temperature ${log.adjust.temperature}`);
  const { mean: even } = G.statsOf(look(log));
  near(even[0], even[2], 0.02, 'also with the sliders for white balance');
});

test('auto white balance: pale parts become grey, and a picture without light gives nothing', () => {
  const base = picture((i) => { const v = 60 + (i % 100); return i % 5 ? [v * 1.25, v, v * 0.7] : [30, 60, 160]; });
  const white = G.autoWhite(base)!;
  assert.ok(white.temperature < -10, `temperature ${white.temperature}`);
  const [r, , b] = graded([0.625, 0.5, 0.35], { adjust: white });
  near(r, b, 0.06);
  assert.equal(G.autoWhite(picture(() => [0, 0, 0])), null);
});

test('colors that are switched off keep their values, and other colors switch them on', () => {
  const off = video({ gradeOff: true, filter: 'mono' });
  assert.equal(G.ungraded(off).gradeOff, undefined);
  assert.equal({ ...off, ...G.gradeChange(off, G.NO_GRADE) }.gradeOff, undefined);
  assert.ok(!('gradeOff' in G.gradeOf(off, 0)), 'a copy or a preset does not carry it');
});

test('curves over brightness and strength start level, and their ready shapes are curves', () => {
  for (const key of G.LEVEL_CURVES) {
    assert.ok(G.isIdle(key, G.startCurve(key)));
    assert.equal(G.withCurve(undefined, key, G.startCurve(key)), undefined);
    assert.equal(G.removePoint(key, G.startCurve(key), 0).length, 3, 'the ends stay');
    assert.ok(G.curveShapes(key).length);
  }
  for (const key of G.ALL_CURVES) for (const [name, points] of G.curveShapes(key)) {
    assert.ok(!G.isIdle(key, points), name);
    points.forEach(([x, y], i) => assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1 && (!i || x > points[i - 1][0]), name));
  }
  const table = G.bakeTables({}, { lumSat: [[0, 0], [1, 1]] })!;
  near(table[(G.TABLE - 1) * 4 + 3], 1, 1e-6);
  near(table[G.TABLE * 4 + 3], 0.5, 1e-6, 'the others change nothing');
});

test('wheels as numbers: one number moves only its own channel, and there and back is the same', () => {
  for (const part of ['low', 'mid', 'high', 'all'] as const) for (const log of [false, true]) {
    const w = { x: 0.3, y: -0.2, light: 0.1 };
    const back = wheelOf(wheelNumbers(w, part, log), part, log);
    for (const k of ['x', 'y', 'light'] as const) near(back[k], w[k], 0.002, `${part} ${k}`);
    const one = wheelNumbers(wheelOf([30, 0, 0], part, log), part, log);
    [30, 0, 0].forEach((v, i) => near(one[i], v, 0.3, `${part} channel ${i}`));
  }
  const file: [number, number, number] = [0.4, 0.4, 0.4];
  const [r, g, b] = graded(file, { wheels: { ...P.NO_WHEELS, high: wheelOf([25, 0, 0], 'high') } });
  assert.ok(r > 0.45); near(g, 0.4, 1e-3); near(b, 0.4, 1e-3);
});

test('one color only: a color is added or taken away, and the first choice stays', () => {
  const has = (o: G.Only, rgb: number[]) => {
    const { grade } = { grade: { only: { ...o, toLight: -100, soft: 0 } } };
    const [r, g, b] = rgb.map((v) => v / 255);
    return graded([r, g, b], { grade }).some((v, i) => Math.abs(v - [r, g, b][i]) > 0.02);
  };
  const blue = [40, 80, 200]; const cyan = [60, 190, 200]; const pale = [150, 165, 190];
  const only = { ...G.onlyLike(blue[0], blue[1], blue[2]), soft: 0 };
  assert.ok(has(only, blue) && !has(only, cyan));
  const wide = G.onlyWith(only, cyan[0], cyan[1], cyan[2]);
  assert.ok(has(wide, blue) && has(wide, cyan) && !has(wide, [200, 60, 40]), JSON.stringify(wide));
  const more = G.onlyWith(wide, pale[0], pale[1], pale[2]);
  assert.ok(has(more, pale));
  const less = G.onlyWithout(more, cyan[0], cyan[1], cyan[2]);
  assert.ok(!has(less, cyan) && has(less, blue), JSON.stringify(less));
  assert.equal(G.onlyWithout(less, 200, 60, 40), less, 'it was not chosen');
});

test('split toning: dark and light get their own tint, as bright as before, and it can have keyframes', () => {
  const grade = { toning: { ...G.NO_TONING, dark: 60, light: 60 } };
  const y = (c: number[]) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  const [dark, light] = [graded([0.2, 0.2, 0.2], { grade }), graded([0.8, 0.8, 0.8], { grade })];
  assert.ok(dark[2] > dark[0] + 0.05 && light[0] > light[2] + 0.05, `${dark} and ${light}`);
  near(y(dark), 0.2, 0.002); near(y(light), 0.8, 0.002);
  assert.deepEqual(graded([0.5, 0.4, 0.3], { grade: { toning: { ...grade.toning, strength: 0 } } }).map((v) => Math.round(v * 1000)), [500, 400, 300]);
  const item = P.setStop(P.setStop(video(), 'grade.toning.darkHue', 1, 350), 'grade.toning.darkHue', 3, 10);
  const now = P.posed(item, 2).grade!.toning!;
  near(now.darkHue % 360, 0, 1e-6, 'the short way around');
  assert.equal(now.lightHue, G.NO_TONING.lightHue);
  assert.equal(P.valueAt(item, 'grade.toning.strength', 2), 100);
});

test('color spaces: middle grey of every camera is middle grey, white stays white, and grey has no color', () => {
  // What each maker says 18% grey is in the file.
  const GREY: Record<string, number> = { slog3cine: 420 / 1023, slog3: 420 / 1023, clog3: 0.3434, vlog: 0.4233, logc3: 0.391, apple: 0.4883, flog2: 0.391, nlog: 0.3637, dlog: 0.3988, hlg: 0.38, pq: 0.336 };
  for (const s of SPACES) {
    if (s.group === 'Log') near(s.read(GREY[s.id]), 0.18, 0.002, s.id);
    let last = -Infinity;
    for (let i = 0; i <= 100; i++) { const v = s.read(i / 100); assert.ok(v >= last - 1e-9, `${s.id} at ${i}`); last = v; }
    const m = toScreen(s);
    for (const row of m) near(row[0] + row[1] + row[2], 1, 1e-6, `${s.id} keeps grey`);
    const [r, g, b] = toDisplay(s, [0.5, 0.5, 0.5]);
    near(r, g, 1e-6); near(g, b, 1e-6);
  }
  near(spaceOf('pq')!.read(0.5807), 1, 0.01, '203 nits are paper white');
  near(spaceOf('hlg')!.read(0.75), 1, 0.01, 'and in HLG');
  assert.deepEqual(toScreen({ id: '', name: '', group: 'Screen', read: (v) => v, points: [0.64, 0.33, 0.3, 0.6, 0.15, 0.06] }).map((row) => row.map((v) => Math.round(v * 1e6) / 1e6 + 0)), [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
});

test('soft highlights: the most light becomes white, dark parts stay, and nothing turns back', () => {
  const knee = kneeOf(70);
  near(rolled(0.18, knee, 8), 0.18, 1e-9); near(rolled(8, knee, 8), 1, 1e-9);
  let last = 0;
  for (let v = 0; v <= 8; v += 0.05) { const now = rolled(v, knee, 8); assert.ok(now >= last && now <= 1.0001); last = now; }
  assert.equal(rolled(3, 1, 8), 3, 'switched off');
  assert.deepEqual(inGamut([0.2, 0.3, 0.4]), [0.2, 0.3, 0.4]);
  assert.ok(Math.min(...inGamut([-0.1, 0.5, 0.3])) >= -1e-9);
});
