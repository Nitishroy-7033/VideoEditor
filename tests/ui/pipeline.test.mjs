// Proves the colors of the graphics card: against the same math on the processor, against an export, and that nothing is lost between two steps.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { FILTERS } from '../../src/data/catalog.ts';
import { readyLook } from '../../src/model/lut.ts';
import { SPACES } from '../../src/model/spaces.ts';
import { graded } from '../grade-math.ts';
import { FILES, launch, openApp, saved } from './app.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

const wheel = (x, y, light) => ({ x, y, light });
const NONE = wheel(0, 0, 0);
const hues = (at, y) => [0, 1, 2, 3, 4, 5].map((i) => [i / 6, i === at ? y : 0.5]);
/** Every slider alone at both ends, every filter, and mixes of everything. */
const CASES = {
  nothing: {},
  ...Object.fromEntries(['exposure', 'brightness', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'saturation', 'vibrance', 'temperature', 'tint'].flatMap((k) => [-100, -35, 60, 100].map((v) => [`${k} ${v}`, { adjust: { [k]: v } }]))),
  ...Object.fromEntries([40, 180, 300].map((v) => [`hue ${v}`, { adjust: { hue: v } }])),
  ...Object.fromEntries(FILTERS.flatMap((f) => [0.4, 1].map((k) => [`filter ${f.id} ${k}`, { filter: f.id, filterAmount: k }]))),
  wheels: { wheels: { low: wheel(0.4, -0.2, 0.1), mid: wheel(-0.3, 0.3, -0.2), high: wheel(0.2, 0.5, 0.15), all: wheel(0, 0.1, -0.05) } },
  log: { wheels: { low: wheel(0.4, -0.2, 0.1), mid: wheel(-0.3, 0.3, -0.2), high: wheel(0.2, 0.5, 0.15), log: true } },
  curves: { grade: { curves: { all: [[0, 0.05], [0.3, 0.2], [0.7, 0.85], [1, 0.95]], red: [[0, 0], [0.5, 0.6], [1, 1]], blue: [[0.1, 0], [0.9, 1]] } } },
  'curves by color': { grade: { curves: { hueHue: hues(2, 0.8), hueSat: hues(0, 0.1), hueLight: hues(4, 0.9) } } },
  ...Object.fromEntries([-100, 60].map((v) => [`pivot ${v}`, { adjust: { pivot: v, contrast: 50 } }])),
  'curves by brightness and strength': { grade: { curves: { lumSat: [[0, 0.1], [0.4, 0.7], [1, 0.2]], satSat: [[0, 0.8], [0.5, 0.5], [1, 0.2]], lumHue: [[0, 0.2], [0.5, 0.5], [1, 0.9]] } } },
  toning: { grade: { toning: { darkHue: 200, dark: 80, midHue: 100, mid: 30, lightHue: 35, light: 90, allHue: 300, all: 20, balance: 40, blend: 30, strength: 80 } } },
  'all but one color': { grade: { only: { hue: 220, width: 40, sat: [20, 90], light: [15, 90], soft: 30, toHue: 30, toSat: -40, toLight: 20, invert: true } } },
  only: { grade: { only: { hue: 220, width: 40, sat: [20, 90], light: [15, 90], soft: 30, toHue: -100, toSat: 40, toLight: -30 } } },
  lut: { grade: { lut: { id: 'look:teal', amount: 0.7 } } },
  'lut switched off': { grade: { lut: { id: 'look:teal', amount: 0.7, off: true } } },
  ...Object.fromEntries(SPACES.map((s) => [`from ${s.id}`, { adjust: { exposure: -30, contrast: 20 }, grade: { input: s.id, knee: 70 } }])),
  'log without a soft end': { grade: { input: 'slog3cine' } },
  'highlights come back': { adjust: { exposure: 60 }, grade: { knee: 100 } },
  film: { grade: { film: { halation: 0, bloom: 0, mist: 0, contrast: 50, bleach: 60, fade: 40, vignette: 0, grain: 0, grainSize: 30 } } },
  all: {
    adjust: { exposure: 25, brightness: -10, contrast: 20, highlights: -50, shadows: 30, whites: 10, blacks: -10, saturation: 15, vibrance: 25, temperature: -20, tint: 10, hue: 8 },
    wheels: { low: wheel(-0.2, 0.2, 0.02), mid: NONE, high: wheel(0.2, 0, 0), all: NONE },
    grade: { curves: { all: [[0, 0], [0.4, 0.45], [1, 1]], hueSat: hues(1, 0.7), lumSat: [[0, 0.3], [0.5, 0.5], [1, 0.4]] }, toning: { darkHue: 200, dark: 20, midHue: 35, mid: 0, lightHue: 40, light: 20, allHue: 35, all: 0, balance: 0, blend: 50, strength: 100 }, only: { hue: 20, width: 25, sat: [10, 95], light: [10, 95], soft: 30, toHue: 5, toSat: 10, toLight: 5 }, lut: { id: 'look:portrait', amount: 0.8 } },
    filter: 'food', filterAmount: 0.5,
  },
  'far above white and back': { adjust: { exposure: 100, brightness: -100 }, wheels: { low: NONE, mid: NONE, high: wheel(0, 0, -0.6) } },
};
/** 512 colors, spread evenly, and 128 greys. */
const COLORS = [...Array.from({ length: 512 }, (_, i) => [i & 7, (i >> 3) & 7, i >> 6].map((v) => Math.round((v / 7) * 255))), ...Array.from({ length: 128 }, (_, i) => [i * 2, i * 2, i * 2])];

describe('color pipeline', { concurrency: 2 }, () => {
  test('every slider, wheel, curve, filter and LUT gives what the math says', async () => {
    const app = await openApp(browser);
    const made = await app.page.evaluate(async ([cases, colors]) => {
      const { recolor, recolorTable } = await import('/src/engine/chroma.ts');
      const n = colors.length;
      const c = document.createElement('canvas'); [c.width, c.height] = [n, 1];
      const g = c.getContext('2d'); const d = g.createImageData(n, 1);
      const table = new Float32Array(n * 4);
      colors.forEach((rgb, i) => { d.data.set([...rgb, 255], i * 4); table.set([...rgb.map((v) => v / 255), 1], i * 4); });
      g.putImageData(d, 0, 0);
      const back = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); [back.canvas.width, back.canvas.height] = [n, 1];
      return Object.fromEntries(Object.entries(cases).map(([name, { wheels, ...extra }]) => {
        const exact = Array.from(recolorTable(table, n, 1, wheels, extra));
        back.clearRect(0, 0, n, 1);
        back.drawImage(recolor(c, n, 1, undefined, wheels, { ...extra, filterAmount: extra.filterAmount }), 0, 0);
        return [name, { exact, shown: Array.from(back.getImageData(0, 0, n, 1).data) }];
      }));
    }, [CASES, COLORS]);
    let worst = 0;
    const luts = new Map();
    const lutOf = (id) => { if (!luts.has(id)) luts.set(id, readyLook(id)); return luts.get(id); };
    for (const [name, { filter, filterAmount, ...change }] of Object.entries(CASES)) {
      const steps = FILTERS.find((f) => f.id === filter)?.steps;
      const soft = steps?.some(([kind]) => kind === 'blur'); // it mixes the colors beside each other here
      COLORS.forEach((rgb, i) => {
        const want = graded(rgb.map((v) => v / 255), { ...change, steps, filterAmount }, lutOf);
        const { exact, shown } = made[name];
        for (let k = 0; k < 3; k++) {
          const off = Math.abs(exact[i * 4 + k] - want[k]) * 255;
          worst = Math.max(worst, off);
          assert.ok(off < 0.6, `${name}, ${rgb}: ${exact.slice(i * 4, i * 4 + 3)} is not ${want}`);
          if (!soft) assert.ok(Math.abs(shown[i * 4 + k] - want[k] * 255) <= 1.3, `${name} as shown, ${rgb}: ${shown.slice(i * 4, i * 4 + 3)} is not ${want.map((v) => v * 255)}`);
        }
      });
    }
    console.log(`  ${Object.keys(CASES).length} changes of ${COLORS.length} colors: at most ${worst.toFixed(3)} of 255 away from the math`);
    await app.healthy();
  });

  test('parts of a grade: each works on the result of the one before, as strong as its mask, exact to the math', async () => {
    const app = await openApp(browser);
    const first = { adjust: { exposure: 20, contrast: 15 } };
    const parts = [{ adjust: { temperature: 40, saturation: 30 }, much: 0.6 }, { adjust: { exposure: -30 }, wheels: { low: { x: 0, y: 0, light: 0.2 }, mid: { x: 0.3, y: 0, light: 0 }, high: { x: 0, y: 0, light: 0 } }, much: 1 }];
    const made = await app.page.evaluate(async ([colors, whole, all]) => {
      const { recolor } = await import('/src/engine/chroma.ts');
      const n = colors.length;
      const c = document.createElement('canvas'); [c.width, c.height] = [n * 8, 90];
      const g = c.getContext('2d');
      colors.forEach((rgb, i) => { g.fillStyle = `rgb(${rgb})`; g.fillRect(i * 8, 0, 8, 90); });
      // The upper third is in the mask, the middle one half, the lower one not.
      const cut = document.createElement('canvas'); [cut.width, cut.height] = [n * 8, 90];
      const m = cut.getContext('2d'); m.fillRect(0, 0, n * 8, 30); m.globalAlpha = 0.5; m.fillRect(0, 30, n * 8, 30);
      const back = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); [back.canvas.width, back.canvas.height] = [n * 8, 90];
      back.drawImage(recolor(c, n * 8, 90, undefined, undefined, { ...whole, parts: all.map(({ much, wheels, ...extra }, i) => ({ wheels, extra, much, cut: i ? undefined : () => cut })) }), 0, 0);
      const d = back.getImageData(0, 0, n * 8, 90).data;
      return [15, 45, 75].map((y) => colors.map((_, i) => [0, 1, 2].map((k) => d[(y * n * 8 + i * 8 + 4) * 4 + k])));
    }, [COLORS, first, parts]);
    [1, 128 / 255, 0].forEach((mask, row) => COLORS.forEach((rgb, i) => {
      let want = graded(rgb.map((v) => v / 255), first, () => undefined);
      parts.forEach(({ much, ...own }, j) => { const to = graded(want, own, () => undefined); const k = much * (j ? 1 : mask); want = want.map((v, c) => v + (to[c] - v) * k); });
      want.forEach((v, k) => assert.ok(Math.abs(made[row][i][k] - v * 255) <= 1.6, `mask ${mask}, ${rgb}: ${made[row][i]} is not ${want.map((x) => x * 255)}`));
    }));
    await app.healthy();
  });

  test('nothing is lost between two steps, and there are no bands', async () => {
    const app = await openApp(browser);
    const now = await app.page.evaluate(async () => {
      const { recolor } = await import('/src/engine/chroma.ts');
      const back = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const run = (c, wheels, extra) => { [back.canvas.width, back.canvas.height] = [c.width, c.height]; back.drawImage(recolor(c, c.width, c.height, undefined, wheels, extra), 0, 0); return back.getImageData(0, 0, c.width, c.height).data; };
      const ramp = document.createElement('canvas'); [ramp.width, ramp.height] = [256 * 16, 16];
      const g = ramp.getContext('2d'); for (let i = 0; i < 256; i++) { g.fillStyle = `rgb(${i},${i},${i})`; g.fillRect(i * 16, 0, 16, 16); }
      const zero = { x: 0, y: 0, light: 0 };
      /** The middle of each of the 256 fields. */
      const fields = (d) => Array.from({ length: 256 }, (_, i) => { let s = 0; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) s += d[(y * 4096 + i * 16 + x) * 4]; return s / 256; });
      return {
        same: fields(run(ramp, undefined, {})),
        darkAndBack: fields(run(ramp, { low: zero, mid: zero, high: { ...zero, light: 0.9 } }, { adjust: { exposure: -100, brightness: 60 } })),
        // So flat that many fields have the same rounded value. The noise has to keep them apart.
        flat: fields(run(ramp, undefined, { grade: { curves: { all: [[0, 0.4], [1, 0.6]] } } })),
      };
    });
    assert.deepEqual(now.same.flatMap((v, i) => (v === i ? [] : [[i, v]])), [], 'without a change every value stays exactly');
    const levels = new Set(now.darkAndBack.map((v) => v.toFixed(1))).size;
    assert.ok(levels > 235, `three stops darker and back leaves ${levels} of 256 greys`);
    now.flat.forEach((v, i) => assert.ok(Math.abs(v - (0.4 + (0.2 * i) / 255) * 255) < 0.2, `field ${i} is ${v}`));
    await app.healthy();
  });

  test('soft and sharp: as wide as asked for, in every size, and without dark edges', async () => {
    const app = await openApp(browser);
    const now = await app.page.evaluate(async () => {
      const { recolor } = await import('/src/engine/chroma.ts');
      const { toLight } = await import('/src/model/light.ts');
      const back = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const edge = (w, h, left, right, extra) => {
        const c = document.createElement('canvas'); [c.width, c.height] = [w, h];
        const g = c.getContext('2d'); g.fillStyle = left; g.fillRect(0, 0, w / 2, h); g.fillStyle = right; g.fillRect(w / 2, 0, w / 2, h);
        [back.canvas.width, back.canvas.height] = [w, h];
        back.drawImage(recolor(c, w, h, undefined, undefined, extra), 0, 0);
        const d = back.getImageData(0, h / 2, w, 1).data;
        return Array.from({ length: w }, (_, x) => [d[x * 4], d[x * 4 + 1], d[x * 4 + 2], d[x * 4 + 3]]);
      };
      /** How wide the blur is: from 16% to 84% of the light is two of it. */
      const wide = (row) => { const at = (k) => { const i = row.findIndex(([r]) => toLight(r / 255) >= k); const [a, b] = [row[i - 1], row[i]].map(([r]) => toLight(r / 255)); return i - 1 + (k - a) / (b - a); }; return (at(0.8413) - at(0.1587)) / 2; };
      const out = { wide: [] };
      for (const [w, h] of [[1920, 1080], [960, 540]]) for (const blur of [5, 20, 50, 100]) out.wide.push({ h, blur, now: wide(edge(w, h, '#000', '#fff', { adjust: { blur } })), want: (blur * 0.4 * h) / 1080 });
      out.redGreen = edge(960, 540, '#f00', '#0f0', { adjust: { blur: 30 } })[480];
      out.sharp = edge(1920, 1080, '#404040', '#a0a0a0', { adjust: { sharpness: 100 } }).slice(950, 970).map((p) => p[0]);
      out.flat = edge(640, 360, '#5a7896', '#5a7896', { adjust: { sharpness: 100, blur: 40 } })[320];
      return out;
    });
    for (const { h, blur, now: n, want } of now.wide) assert.ok(Math.abs(n - want) < Math.max(0.35, want * 0.06), `blur ${blur} at ${h}: ${n.toFixed(2)} and not ${want.toFixed(2)} wide`);
    // Half of the light of each: that is 188, not 128 as with rounded values.
    assert.ok(now.redGreen[0] > 175 && now.redGreen[1] > 175, `between red and green: ${now.redGreen}`);
    assert.ok(Math.min(...now.sharp) < 0x40 - 8 && Math.max(...now.sharp) > 0xa0 + 8, `an edge: ${now.sharp}`);
    assert.ok(now.sharp[0] === 0x40 && now.sharp.at(-1) === 0xa0, 'only the edge');
    assert.ok(now.flat.slice(0, 3).every((v, i) => Math.abs(v - [0x5a, 0x78, 0x96][i]) <= 1) && now.flat[3] === 255, `a flat color stays: ${now.flat}`);
    await app.healthy();
  });

  test('one color only: the chosen area is cleaned, made soft and shown', async () => {
    const app = await openApp(browser);
    const now = await app.page.evaluate(async () => {
      const { recolor } = await import('/src/engine/chroma.ts');
      // Blue at the right with one grey dot in it, grey at the left with one blue dot in it.
      const c = document.createElement('canvas'); [c.width, c.height] = [960, 540];
      const g = c.getContext('2d'); g.fillStyle = '#808080'; g.fillRect(0, 0, 480, 540); g.fillStyle = '#3060c0'; g.fillRect(480, 0, 480, 540);
      g.fillRect(100, 100, 2, 2); g.fillStyle = '#808080'; g.fillRect(800, 300, 2, 2);
      const back = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); [back.canvas.width, back.canvas.height] = [960, 540];
      const only = { hue: 220, width: 20, sat: [30, 100], light: [10, 90], soft: 10, toHue: 0, toSat: 0, toLight: 0 };
      const at = (more, show) => { back.drawImage(recolor(c, 960, 540, undefined, undefined, { show, grade: { only: { ...only, ...more } } }), 0, 0); return [[101, 101], [801, 301], [200, 200], [700, 200], [470, 200], [490, 200]].map(([x, y]) => back.getImageData(x, y, 1, 1).data[0]); };
      return { plain: at({}, 'matte'), clean: at({ clean: 60 }, 'matte'), soft: at({ blur: 50 }, 'matte'), around: at({ invert: true, clean: 60 }, 'matte'), used: at({ clean: 60, toLight: -100 }) };
    });
    assert.deepEqual(now.plain, [255, 0, 0, 255, 0, 255]);
    assert.deepEqual(now.clean.slice(0, 4), [0, 255, 0, 255], 'the dots are gone');
    assert.ok(now.soft[4] > 60 && now.soft[5] < 195 && now.soft[4] < now.soft[5], `a soft border: ${now.soft}`);
    assert.deepEqual(now.around.slice(0, 4), [255, 0, 255, 0]);
    assert.ok(now.used[2] === 128 && now.used[3] < 30, `only the blue gets darker: ${now.used}`);
    await app.healthy();
  });

  test('see-through parts stay, and texts take colors too', async () => {
    const app = await openApp(browser);
    const alpha = await app.page.evaluate(async () => {
      const { recolor } = await import('/src/engine/chroma.ts');
      const c = document.createElement('canvas'); [c.width, c.height] = [300, 100];
      const g = c.getContext('2d'); g.fillStyle = '#c04020'; g.fillRect(0, 0, 100, 100); g.globalAlpha = 0.5; g.fillRect(100, 0, 100, 100);
      const back = document.createElement('canvas').getContext('2d'); [back.canvas.width, back.canvas.height] = [300, 100];
      return [{ adjust: { temperature: 40, brightness: 30 } }, { adjust: { sharpness: 40, brightness: 30 } }].map((extra) => {
        back.clearRect(0, 0, 300, 100); back.drawImage(recolor(c, 300, 100, undefined, undefined, extra), 0, 0);
        return [50, 150, 250].map((x) => [...back.getImageData(x, 50, 1, 1).data]);
      });
    });
    for (const [full, half, none] of alpha) {
      assert.deepEqual([full[3], none[3]], [255, 0]);
      assert.ok(Math.abs(half[3] - 128) <= 1);
      for (let i = 0; i < 3; i++) assert.ok(Math.abs(full[i] - half[i]) <= 4, `${full} and ${half}`);
    }
    await app.ed((e) => { e.addText({ content: 'MMMM', color: '#ff0000', size: 400 }); });
    await app.page.waitForFunction(() => window.editor.project.items.length === 1);
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await app.seek(1);
    const most = () => app.page.evaluate(() => {
      const c = document.querySelector('.scene canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let [red, blue, n] = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 200) { n++; red += d[i]; blue += d[i + 2]; } return [red / n, blue / n, n];
    });
    const [red, , count] = await most();
    assert.ok(red > 230 && count > 1000);
    await app.ed((e) => e.edit({ adjust: { ...e.item.adjust, hue: 240 } }));
    await app.page.waitForTimeout(300);
    const [r, b, n] = await most();
    assert.ok(b > r + 60, `the red words became ${[r, b, n]}`);
    await app.healthy();
  });

  test('the card can be taken away: the colors come back', async () => {
    const app = await openApp(browser);
    const now = await app.page.evaluate(async () => {
      const { recolor } = await import('/src/engine/chroma.ts');
      const c = document.createElement('canvas'); [c.width, c.height] = [64, 64];
      const g = c.getContext('2d'); g.fillStyle = '#806040'; g.fillRect(0, 0, 64, 64);
      const back = document.createElement('canvas').getContext('2d'); [back.canvas.width, back.canvas.height] = [64, 64];
      const run = () => { const made = recolor(c, 64, 64, undefined, undefined, { adjust: { shadows: 40, blur: 10 }, grade: { lut: { id: 'look:teal', amount: 1 } } }); back.drawImage(made, 0, 0); return [made, [...back.getImageData(32, 32, 1, 1).data]]; };
      const [first, before] = run();
      first.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext();
      back.clearRect(0, 0, 64, 64);
      const [second, then] = run();
      return { before, then, other: first !== second };
    });
    assert.ok(now.other);
    assert.deepEqual(now.then, now.before);
    await app.healthy();
  });

  test('a saved picture and an exported video have the colors, the softness and the sharpness of the preview', { timeout: 300000 }, async () => {
    const make = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'smptehdbars=s=1920x1080:r=30:d=1', '-vf', 'format=yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:v', 'libx264', '-crf', '4', join(FILES, 'bars.mp4')], { stdio: 'inherit' });
    assert.equal(make.status, 0);
    const app = await openApp(browser, { files: ['bars.mp4'] });
    await app.ed((e) => e.setSelected(e.project.items[0].id));
    await app.ed((e, c) => e.edit({ ...c, adjust: { ...e.item.adjust, ...c.adjust } }), { ...CASES.all, adjust: { ...CASES.all.adjust, sharpness: 40, blur: 8 } });
    await app.seek(0.5);
    const places = [];
    for (let y = 0; y < 9; y++) for (let x = 0; x < 16; x++) places.push([(x + 0.5) / 16, (y + 0.5) / 9]);
    const read = () => app.page.evaluate((all) => { const c = document.querySelector('.scene canvas'); const g = c.getContext('2d'); return all.map(([x, y]) => [...g.getImageData(Math.floor(x * c.width), Math.floor(y * c.height), 1, 1).data].slice(0, 3)); }, places);
    await app.page.waitForTimeout(300);
    const preview = await read();
    const frame = (path, at) => { const { stdout } = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(at), '-i', path, '-frames:v', '1', '-vf', 'scale=in_color_matrix=bt709,format=rgb24', '-f', 'rawvideo', '-'], { maxBuffer: 1e8 }); return stdout; };
    const compare = (data, by, name) => {
      const w = Math.round(Math.sqrt((data.length / 3) * (16 / 9))); const h = data.length / 3 / w;
      const off = places.map(([x, y], i) => { const at = (Math.floor(y * h) * w + Math.floor(x * w)) * 3; return Math.max(...[0, 1, 2].map((k) => Math.abs(data[at + k] - preview[i][k]))); }).sort((a, b) => a - b);
      // Some places lie on an edge, where the size of the picture counts.
      assert.ok(off[Math.floor(off.length * 0.9)] <= by, `${name}: 9 of 10 places are within ${off[Math.floor(off.length * 0.9)]}`);
    };
    const still = await saved(app, () => app.ed((e) => { void e.snapshot(); }));
    compare(frame(still, 0), 2, 'saved picture');
    await app.view('Export');
    const path = await saved(app, () => app.page.getByRole('button', { name: 'Export now' }).click(), 240000);
    compare(frame(path, 0.5), 5, 'exported video');
    await app.healthy();
  });

  test('fast enough to play: Full HD with every step at once', async () => {
    const app = await openApp(browser);
    const ms = await app.page.evaluate(async (all) => {
      const { recolor } = await import('/src/engine/chroma.ts');
      const c = document.createElement('canvas'); [c.width, c.height] = [1920, 1080];
      const g = c.getContext('2d'); g.fillStyle = '#806040'; g.fillRect(0, 0, 1920, 1080);
      const back = document.createElement('canvas').getContext('2d'); [back.canvas.width, back.canvas.height] = [1, 1];
      const { wheels, ...extra } = all;
      const run = (more) => {
        const times = [];
        for (let i = 0; i < 15; i++) {
          g.fillRect(i, 0, 1, 1); // another picture each time
          const from = performance.now();
          back.drawImage(recolor(c, 1920, 1080, undefined, wheels, more), 0, 0);
          back.getImageData(0, 0, 1, 1); // waits for the card
          times.push(performance.now() - from);
        }
        return times.slice(5).sort((a, b) => a - b)[5];
      };
      return { colors: run(extra), blurToo: run({ ...extra, adjust: { ...extra.adjust, blur: 50, sharpness: 100 } }) };
    }, CASES.all);
    console.log(`  Full HD: all colors ${ms.colors.toFixed(1)} ms, with blur and sharpness ${ms.blurToo.toFixed(1)} ms`);
    // Far from what it takes, because other tests run beside it. The old way took 1500 ms with blur and sharpness.
    assert.ok(ms.blurToo < 400, `${ms.blurToo} ms`);
    await app.healthy();
  });
});
