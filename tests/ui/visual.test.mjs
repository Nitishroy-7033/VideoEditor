// Everything that changes how a clip looks: does it show in the preview, is it the same after a new start, and is it the same in the exported file?
// Each look is a short clip of one project, so one export checks all of them.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, before, describe, test } from 'node:test';
import { launch, openApp, saved } from './app.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

const [COLS, ROWS] = [32, 18];
const LONG = 0.4; // seconds of each look
/** The picture that is compared, from the start of the look. Not the middle: there a transition may jump from one clip to the other. */
const LOOK_AT = 5 / 30;

const line = (from, to) => [{ at: 0, value: from, ease: 'linear' }, { at: LONG, value: to, ease: 'linear' }];
const mask = (more = {}) => ({ id: 'm', name: 'Mask 1', how: 'add', shape: 'circle', x: 0.5, y: 0.5, w: 0.6, h: 0.6, turn: 0, feather: 0, invert: false, ...more });
const other = (more) => mask({ id: 'n', name: 'Mask 2', shape: 'rect', x: 0.7, w: 0.4, h: 0.4, ...more });
const frame = (more = {}) => ({ round: 0, soft: 0, border: 0, borderColor: '#FFFFFF', shadow: 0, shadowColor: '#000000', shadowBlur: 30, shadowX: 0, shadowY: 15, ...more });
const chroma = (more = {}) => ({ chroma: { color: '#00B140', amount: 40, soft: 20, spill: 80, ...more } });

/** Changes of a picture that lies over another one. */
const CLIPS = {
  place: { x: 0.3, y: 0.6 }, size: { scale: 0.4 }, turn: { turn: 30 }, 'flip x': { flipX: true }, 'flip y': { flipY: true }, opacity: { opacity: 0.4 }, fill: { fit: 'fill' },
  'anchor point': { ax: 0, ay: 0, turn: 20 }, crop: { crop: { l: 0.3, t: 0.1, r: 0.1, b: 0.2 } },
  round: { frame: frame({ round: 100 }) }, 'soft frame': { frame: frame({ soft: 100 }) }, border: { frame: frame({ border: 60 }) }, shadow: { frame: frame({ shadow: 100, shadowX: 60, shadowY: 60 }) },
  'mask outside': { masks: [mask({ invert: true })] }, 'mask soft': { masks: [mask({ feather: 80 })] }, 'mask larger': { masks: [mask({ grow: 60 })] }, 'mask smaller': { masks: [mask({ grow: -60 })] }, 'mask turned': { masks: [mask({ shape: 'rect', w: 0.9, h: 0.3, turn: 45 })] },
  'mask drawn': { masks: [mask({ shape: 'path', points: [[-1, -1], [1, -1], [0, 1]] })] }, 'mask moves': { masks: [mask({ w: 0.3, h: 0.3 })], auto: { 'masks.m.x': line(0, 1) } },
  'mask curved': { masks: [mask({ shape: 'path', points: [[0, -1, 0.9, 0], [1, 0.8], [-1, 0.8]] })] }, 'mask see-through': { masks: [mask({ opacity: 40 })] },
  'masks added': { masks: [mask({ w: 0.3 }), other({ how: 'add' })] }, 'mask taken away': { masks: [mask(), other({ how: 'sub' })] }, 'masks both': { masks: [mask(), other({ how: 'both' })] }, 'mask only taken away': { masks: [mask({ how: 'sub' })] },
  'masks border': { masks: [mask(), other({ how: 'sub' })], frame: frame({ border: 60 }) }, 'masks border outside': { masks: [mask({ w: 0.3 }), other({ how: 'add' })], frame: frame({ border: 60, outside: true }) }, 'masks soft frame': { masks: [mask({ w: 0.3 }), other({ how: 'add' })], frame: frame({ soft: 100 }) },
  'own width': { scaleX: 0.4 }, 'own height': { scaleY: 0.4, turn: 30 }, 'slant sideways': { skewX: 30 }, 'slant up': { skewY: 20, flipX: true }, stretch: { fit: 'stretch' }, 'keyframes slant': { auto: { skewX: line(0, 60) } }, 'keyframes width': { auto: { scaleX: line(0, 1) } },
  'keyframes place': { auto: { x: line(0.1, 0.6) } }, 'keyframes size': { auto: { scale: line(0.1, 0.9) } }, 'keyframes opacity': { auto: { opacity: line(0, 1) } }, 'keyframes crop': { auto: { 'crop.l': line(0, 0.8) } },
  'motion blur': { smear: 100, auto: { x: line(0, 1) } }, repeat: { loop: { kind: 'swing', amount: 100, seconds: 0.8 } },
  blurred: { adjust: { temperature: 0, tint: 0, brightness: 0, contrast: 0, saturation: 0, exposure: 0, hue: 0, sharpness: 0, blur: 60 } },
};
const TEXTS = {
  gradient: { gradient: { shape: 'line', angle: 0, stops: [{ at: 0, color: '#FF0000' }, { at: 100, color: '#0000FF' }] } }, box: { back: '#FF0000' }, border: { border: '#FF0000', borderWidth: 12 },
  color: { color: '#FF0000' }, 'see-through': { colorAlpha: 30 }, spacing: { spacing: 30 }, size: { size: 60 }, 'side line': { bar: '#FF0000' }, 'letters appear': { reveal: { kind: 'letters', seconds: 0.4 } },
};
const STYLE = { content: 'WIDE TEXT\nTWO', font: 'Arial', size: 220, spacing: 0, height: 1.2, weight: 700, align: 'center', textCase: 'none', color: '#FFFFFF', colorAlpha: 100, back: null, border: null, borderWidth: 4, shadow: '#000000', shadowAlpha: 0 };

/** The mean color of each field of a grid. */
const gridOf = (data, w, h) => {
  const sum = new Float64Array(COLS * ROWS * 3), many = new Float64Array(COLS * ROWS);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const f = Math.floor((y * ROWS) / h) * COLS + Math.floor((x * COLS) / w);
    many[f]++;
    for (let c = 0; c < 3; c++) sum[f * 3 + c] += data[(y * w + x) * 4 + c];
  }
  return [...sum].map((v, i) => v / many[Math.floor(i / 3)]);
};
const far = (a, b) => ({ mean: a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length, most: Math.max(...a.map((v, i) => Math.abs(v - b[i]))) });

/** The preview at each time, as grids. */
async function previews(app, times) {
  const out = [];
  for (const t of times) {
    await app.page.evaluate(async (s) => {
      const { engine } = window.editor;
      const n = engine.drawn;
      engine.seek(s);
      const end = performance.now() + 10000;
      while (engine.drawn <= n && performance.now() < end) await new Promise((r) => setTimeout(r, 10));
      for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
    }, t);
    out.push(await app.page.evaluate(`(() => { const [COLS, ROWS] = [${COLS}, ${ROWS}]; const c = document.querySelector('.scene canvas'); return (${gridOf})(c.getContext('2d').getImageData(0, 0, c.width, c.height).data, c.width, c.height); })()`));
  }
  return out;
}

describe('every look', { concurrency: 3 }, () => {
  // Two halves, so they can run at the same time.
  for (const half of ['clips', 'transitions, texts and effects']) test(`${half}: it shows, it is the same after a new start, and it is the same in the file`, { timeout: 300000 }, async () => {
    const app = await openApp(browser, { files: ['photo.png', 'shadow.png'] });
    await app.ed((e) => e.setSettings({ exportShort: 360, exportFps: 30, previewShort: 360, autoQuality: false }));
    const names = await app.page.evaluate(async ([clips, texts, style, green, long, first]) => {
      const P = await import('/src/model/project.ts');
      const { BLENDS, EFFECTS, LOOPS, MASKS, TRANSITIONS } = await import('/src/data/catalog.ts');
      const { newEffect } = await import('/src/model/effects.ts');
      const effectOf = (kind) => ({ ...newEffect(kind, { amount: 80, ...(kind === 'lensfix' && { bend: 90, fringe: 100, dark: 100 }), ...(kind === 'key' && { angle: 38 }) }), id: kind }); // the color of the letters
      const e = window.editor;
      const [photo, screen] = ['photo.png', 'shadow.png'].map((n) => e.library.find((m) => m.name === n).id);
      const videos = e.project.tracks.filter((t) => t.kind === 'video');
      const [top, low] = [videos[0].id, videos.at(-1).id];
      const [text, effect] = ['text', 'effect'].map((k) => e.project.tracks.find((t) => t.kind === k).id);
      const items = [];
      const names = []; // name, and the look without the change
      const add = (name, plain, item) => { if (item) items.push(P.newItem({ name, at: names.length * long, end: long, ...item })); names.push([name, plain]); };
      const clip = (more) => ({ type: 'image', media: photo, track: top, scale: 0.7, ...more });
      add('nothing', null);
      add('clip', 'nothing', clip({}));
      if (first) {
      for (const [n, more] of Object.entries(clips)) add(n, 'clip', clip(more));
      for (const [id] of MASKS) add(`mask ${id}`, 'clip', clip({ masks: [{ id: 'm', name: 'Mask 1', how: 'add', shape: id, x: 0.5, y: 0.5, w: 0.6, h: 0.6, turn: 0, feather: 0, invert: false }] }));
      for (const [id] of BLENDS) if (id !== 'source-over') add(`blend ${id}`, 'clip', clip({ blend: id }));
      for (const { id } of LOOPS) add(`loop ${id}`, 'clip', clip({ loop: { kind: id, amount: 100, seconds: 0.7 } }));
      add('green', 'nothing', clip({ media: screen }));
      for (const [n, more] of Object.entries(green)) add(n, 'green', clip({ media: screen, ...more }));
      const form = (more) => ({ type: 'image', source: P.MAX_STILL, track: top, shape: { kind: 'rect', w: 900, h: 500, fill: true, color: '#FF0000', lineColor: '#FFFFFF', line: 0, round: 0, sides: 5, inner: 42, ...more } });
      add('shape', 'nothing', form({}));
      for (const kind of ['circle', 'polygon', 'star', 'heart', 'arrow', 'bubble']) add(`shape ${kind}`, 'shape', form({ kind }));
      const two = { shape: 'line', angle: 90, stops: [{ at: 0, color: '#FF0000' }, { at: 100, color: '#0000FF' }] };
      for (const [n, more] of Object.entries({ color: { color: '#00FF00' }, gradient: { gradient: two }, line: { line: 60 }, 'only line': { line: 60, fill: false }, round: { round: 100 }, wide: { w: 1400 } })) add(`shape ${n}`, 'shape', form(more));
      add('shape keyframes', 'shape', { ...form({}), auto: { 'shape.w': [{ at: 0, value: 100, ease: 'linear' }, { at: long, value: 1200, ease: 'linear' }] } });
      const wall = [0.15, 0.2, -0.1, 0, 0, 0, 0.1, -0.15];
      add('corners', 'clip', clip({ corners: wall }));
      add('corners turned', 'corners', clip({ corners: wall, flipX: true, turn: 20 }));
      add('corners with border', 'corners', clip({ corners: wall, frame: { ...P.NO_FRAME, border: 40, outside: true, shadow: 80 } }));
      add('corners with mask', 'corners', clip({ corners: wall, masks: [{ id: 'm', name: 'Mask 1', how: 'add', shape: 'circle', x: 0.5, y: 0.5, w: 0.6, h: 0.6, turn: 0, feather: 20, invert: false }], effects: [{ id: 'e', kind: 'invert', amount: 100 }] }));
      add('corners keyframes', 'clip', { ...clip({}), auto: { corners: [{ at: 0, value: [0, 0, 0, 0, 0, 0, 0, 0], ease: 'linear' }, { at: long / 2, value: wall, ease: 'linear' }] } });
      add('corners of a shape', 'shape', { ...form({}), corners: wall });
      add('shape turned', 'shape', { ...form({}), turn: 30, scale: 0.6 });
      // The clip that cuts out lies on the layer of the texts, above.
      const cut = (name, matte, more) => { items.push(P.newItem({ name: 'cuts', type: 'text', track: text, at: names.length * long, end: long, text: { ...style, gradient: two } })); add(name, 'clip', clip({ matte, ...more })); };
      cut('matte shape', { from: 'above', by: 'alpha' });
      cut('matte turned round', { from: 'above', by: 'alpha', invert: true });
      cut('matte brightness', { from: 'above', by: 'light' });
      cut('matte with blend', { from: 'above', by: 'alpha' }, { blend: 'screen', opacity: 0.8 });
      } else {
      // They cover the scene, so a shape that opens or closes can be seen in the corners too.
      const wide = (more) => clip({ scale: 1, fit: 'fill', ...more });
      add('wide', 'nothing', wide({}));
      add('wide turned over', 'wide', wide({ flipX: true }));
      add('between', null, wide({}));
      // Every second one is turned over, so a clip never looks like the one before it.
      const other = (i) => (i % 2 ? [wide({}), 'wide'] : [wide({ flipX: true }), 'wide turned over']);
      TRANSITIONS.forEach(({ id }, i) => { const [c, plain] = other(i); add(`in ${id}`, plain, { ...c, tIn: { kind: id, seconds: long } }); });
      TRANSITIONS.forEach(({ id }, i) => { const [c, plain] = other(i); add(`out ${id}`, plain, { ...c, tOut: { kind: id, seconds: long } }); });
      const words = (more, rest) => ({ type: 'text', track: text, text: { ...style, ...more }, ...rest });
      add('text', 'nothing', words({}));
      for (const [n, more] of Object.entries(texts)) add(`text ${n}`, 'text', words(more));
      add('text turned', 'text', words({}, { turn: 40 }));
      add('text blend', 'text', words({}, { blend: 'difference' }));
      // Large and in color, so also an effect that only takes colors away or moves a few stripes shows.
      const gold = { color: '#E0A030', size: 190, content: 'WWWW\nWWWW\nWWWW\nWWWW' };
      add('text colored', 'text', words(gold));
      for (const { id } of EFFECTS) add(`effect ${id}`, 'nothing', { type: 'effect', track: effect, effects: [effectOf(id)] });
      for (const { id } of EFFECTS) add(`clip effect ${id}`, 'text colored', words(gold, { effects: [effectOf(id)] }));
      const colors = { ...P.NO_ADJUST, saturation: -100, exposure: 30 };
      const half = [{ id: 'm', name: 'Mask 1', how: 'add', shape: 'half', x: 0.5, y: 0.5, w: 1, h: 1, turn: 90, feather: 0, invert: false }];
      const layer = (more) => ({ type: 'effect', track: effect, ...more });
      add('layer colors', 'nothing', layer({ adjust: colors }));
      add('layer colors weak', 'layer colors', layer({ adjust: colors, opacity: 0.4 }));
      add('layer blend', 'layer colors', layer({ adjust: colors, blend: 'multiply' }));
      add('layer in a shape', 'layer colors', layer({ adjust: colors, masks: half }));
      add('layer weak', 'effect invert', layer({ effects: [effectOf('invert')], opacity: 0.3 }));
      add('layer two', 'effect invert', layer({ effects: [effectOf('invert'), effectOf('posterize')] }));
      add('layer off', 'effect invert', layer({ effects: [effectOf('invert')], effectsOff: true }));
      add('layer one off', 'layer two', layer({ effects: [{ ...effectOf('invert'), off: true }, effectOf('posterize')] }));
      add('effect in a shape', 'effect invert', { type: 'effect', track: effect, effects: [effectOf('invert')], masks: [{ id: 'm', name: 'Mask 1', how: 'add', shape: 'circle', x: 0.5, y: 0.5, w: 0.5, h: 0.5, turn: 0, feather: 0, invert: false }] });
      add('effect keyframes', 'effect invert', { type: 'effect', track: effect, effects: [effectOf('invert')], auto: { 'effects.invert.amount': [{ at: 0, value: 0, ease: 'linear' }, { at: long, value: 80, ease: 'linear' }] } });
      }
      items.push(P.newItem({ type: 'image', name: 'below', media: photo, track: low, at: 0, end: names.length * long, fit: 'fill', flipX: true, adjust: { ...P.NO_ADJUST, brightness: -25 } }));
      e.change((p) => ({ ...p, items }));
      return names;
    }, [CLIPS, TEXTS, STYLE, { 'green out': chroma(), 'green shadows': chroma({ shadow: 100 }), 'green trim': chroma({ trim: 100 }), 'green soft edge': chroma({ blur: 100 }), 'green levels': chroma({ low: 60, high: 61, soft: 100 }), 'green holes': chroma({ fill: 100 }) }, LONG, half === 'clips']);
    const times = names.map((_, i) => i * LONG + LOOK_AT);
    const plan = await app.ed((e) => e.project.items);

    const first = await previews(app, times);
    const wrong = [];
    names.forEach(([name, plain], i) => {
      if (!plain) return;
      const d = far(first[i], first[names.findIndex((n) => n[0] === plain)]);
      if (d.most < 2) wrong.push(`${name}: does not show (${d.most.toFixed(1)})`);
    });

    await app.ed((e) => e.save());
    await app.page.reload();
    await app.page.waitForFunction(() => window.editor?.loaded);
    await app.continue();
    await app.page.waitForTimeout(500);
    assert.deepEqual(await app.ed((e) => e.project.items), JSON.parse(JSON.stringify(plan)), 'the project is the same after a new start');
    const again = await previews(app, times);
    names.forEach(([name], i) => { const d = far(first[i], again[i]); if (d.most > 3) wrong.push(`${name}: different after a new start (${d.most.toFixed(1)})`); });

    await app.view('Export');
    const file = await saved(app, () => app.page.getByRole('button', { name: 'Export now' }).click(), 200000);
    const [w, h] = [640, 360];
    const { stdout } = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=in_color_matrix=bt709,select=eq(mod(n\\,${LONG * 30})\\,${LOOK_AT * 30})`, '-fps_mode', 'passthrough', '-pix_fmt', 'rgba', '-f', 'rawvideo', '-'], { maxBuffer: 1e9 });
    assert.equal(stdout.length, w * h * 4 * names.length, 'one picture for each look');
    names.forEach(([name], i) => {
      const d = far(first[i], gridOf(stdout.subarray(i * w * h * 4, (i + 1) * w * h * 4), w, h));
      if (d.mean > 4 || d.most > (/effect edges/.test(name) ? 40 : 25)) // thin lines lose much of their color in every video file
        wrong.push(`${name}: different in the file (mean ${d.mean.toFixed(1)}, most ${d.most.toFixed(1)})`);
    });
    console.log(`${names.length} looks`);
    assert.deepEqual(wrong, []);
    await app.healthy();
  });

  const kinds = {
    shape: (e) => { e.addShape('Star', '#FF0000'); setTimeout(() => e.change((p) => ({ ...p, items: p.items.map((i) => (i.shape ? { ...i, shape: { ...i.shape, line: 10 } } : i)) }))); },
    image: (e) => { e.edit({ masks: [{ id: 'm', name: 'Mask 1', how: 'add', shape: 'polygon', x: 0.5, y: 0.5, w: 0.6, h: 0.6, turn: 0, feather: 0, invert: false }], chroma: { color: '#00B140', amount: 40, soft: 20, spill: 80 }, ax: 0.4, ay: 0.4, scale: 0.6, loop: { kind: 'swing', amount: 50, seconds: 1 }, frame: { round: 10, soft: 5, border: 10, borderColor: '#FFFFFF', shadow: 40, shadowColor: '#000000', shadowBlur: 30, shadowX: 0, shadowY: 15 } }); },
    text: (e) => e.addText({ content: 'Some words', border: '#FF0000', shadowAlpha: 40, bar: '#00FF00' }),
    effect: (e) => { e.addEffect('flare'); },
  };
  for (const [kind, make] of Object.entries(kinds)) test(`${kind}: every number of the panels changes it and can be undone`, { timeout: 200000 }, async () => {
    const app = await openApp(browser, { files: ['photo.png'] });
    const wrong = [];
    let count = 0;
      await app.view('Edit');
      await app.ed((e, k) => e.setSelected(k === 'image' ? e.project.items[0].id : null), kind);
      await app.page.waitForTimeout(150);
      await app.ed(make);
      await app.page.waitForTimeout(150);
      if (kind === 'effect') await app.ed((e) => e.edit({ masks: [{ id: 'm', name: 'Mask 1', how: 'add', shape: 'circle', x: 0.5, y: 0.5, w: 0.6, h: 0.6, turn: 0, feather: 0, invert: false }] }));
      for (const view of ['Edit', 'Effects']) {
        await app.view(view);
        const tabs = await app.page.getByRole('tab').evaluateAll((all) => all.map((t) => t.textContent.trim()).filter((n) => ['Image', 'Shape', 'Clip', 'Typography', 'Effects', 'Animate', 'Cutout'].includes(n)));
        for (const tab of new Set(tabs)) {
          await app.page.getByRole('tabpanel', { name: 'Properties' }).getByRole('tab', { name: tab, exact: true }).click(); // the library has a tab "Effects" too
          for (const b of await app.page.locator('.sect__fold[aria-expanded=false]').all()) await b.click().catch(() => {});
          const boxes = app.page.locator('.srow__num input, input.srow__num');
          const many = await boxes.count();
          for (let i = 0; i < many; i++) {
            const box = boxes.nth(i);
            const label = await box.getAttribute('aria-label');
            const old = await app.ed((e) => JSON.stringify([e.project.items, e.project.ratio]));
            const value = Number(await box.inputValue());
            await box.fill(String(value === 20 ? 30 : 20));
            await box.press('Enter');
            await app.page.waitForTimeout(30);
            const now = await app.ed((e) => JSON.stringify([e.project.items, e.project.ratio]));
            count++;
            if (now === old) { wrong.push(`${kind} ${view} ${tab}: ${label} changes nothing (was ${value})`); continue; }
            await app.ed((e) => e.undo());
            await app.page.waitForTimeout(30);
            if (await app.ed((e) => JSON.stringify([e.project.items, e.project.ratio])) !== old) wrong.push(`${kind} ${view} ${tab}: ${label} is not undone`);
          }
        }
      }
    console.log(`${kind}: ${count} numbers`);
    assert.ok(count > 5, `only ${count} numbers were found`);
    assert.deepEqual(wrong, []);
    await app.healthy();
  });
});
