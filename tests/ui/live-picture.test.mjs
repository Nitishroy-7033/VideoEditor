// Proves the picture of the live stream: the graphics card draws the same as the canvas, and the effects and movements of plugins are in it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { launch, openApp } from './app.mjs';

let browser;
let app;
before(async () => { browser = await launch(); app = await openApp(browser); });
after(() => browser.close());

/** Draws scenes with both painters and gives how far they are apart: on average, and the part of the pixels that is clearly different. */
const compare = (cases) => app.page.evaluate(async (cases) => {
  const [{ onCardPainter }, { canvasPainter }] = await Promise.all([import('/src/features/live/paint.ts'), import('/src/features/live/canvas.ts')]);
  const [W, H] = [640, 360];
  const make = async (w, h, draw) => { const c = new OffscreenCanvas(w, h); draw(c.getContext('2d'), w, h); return createImageBitmap(c); };
  const film = await make(800, 600, (g, w, h) => {
    const s = g.createLinearGradient(0, 0, w, h);
    s.addColorStop(0, '#c33'); s.addColorStop(0.5, '#3a8'); s.addColorStop(1, '#24c');
    g.fillStyle = s; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff'; g.fillRect(80, 60, 200, 120);
    g.fillStyle = '#111'; g.fillRect(500, 400, 240, 90);
  });
  const clear = await make(300, 200, (g) => { g.fillStyle = 'rgb(255 200 0 / .5)'; g.fillRect(30, 30, 240, 140); });
  const pictures = { get: (id) => (id === 'film' ? film : id === 'clear' ? clear : null), mask: () => undefined };
  const card = onCardPainter(W, H, pictures);
  const flat = canvasPainter(W, H, pictures);
  if (!card) return null;
  const read = (c) => { const g = new OffscreenCanvas(W, H).getContext('2d'); g.drawImage(c, 0, 0); return g.getImageData(0, 0, W, H).data; };
  return Object.fromEntries(cases.map(([name, scene, leaving]) => {
    card.draw(scene, leaving ?? null, 0);
    const a = read(card.canvas);
    flat.draw(scene, leaving ?? null, 0);
    const b = read(flat.canvas);
    let sum = 0; let far = 0;
    for (let i = 0; i < a.length; i += 4) { const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])); sum += d; if (d > 24) far++; }
    return [name, { mean: sum / (a.length / 4), far: far / (a.length / 4) }];
  }));
}, cases);

const at = (x, y, scale, more) => ({ x, y, scale, ...more });
const film = (place, more) => ({ from: 'film', place, fit: 'fill', ...more });
const scene = (...layers) => ({ color: '#203040', layers });
const tone = { css: 'brightness(1.1) contrast(1.2) saturate(0.6)', tint: [255, 220, 190] };
const edge = (more) => ({ round: 0, soft: 0, border: 0, borderColor: '#FFFFFF', shadow: 0, shadowColor: '#000000', shadowBlur: 30, shadowX: 0, shadowY: 15, ...more });
const two = [scene(film(at(0.5, 0.5, 1))), scene(film(at(0.3, 0.4, 0.5)), { from: 'clear', place: at(0.7, 0.6, 1), fit: 'own' })];

test('the graphics card draws the same picture as the canvas', async () => {
  const found = await compare([
    ['whole', two[0]], ['small', two[1]],
    ['cut', scene(film(at(0.5, 0.5, 0.8), { crop: { l: 0.1, t: 0.2, r: 0.3, b: 0 } }))],
    ['turned', scene(film(at(0.5, 0.5, 0.6, { turn: 30, opacity: 0.6 })))],
    ['mirrored', scene(film(at(0.4, 0.5, 0.6, { flipX: true })), film(at(0.8, 0.5, 0.3, { flipY: true })))],
    ['colors', scene(film(at(0.5, 0.5, 1), { tone }))],
    ['grey', scene(film(at(0.5, 0.5, 1), { tone: { css: 'grayscale(1) contrast(1.4)' } }))],
    ['sepia', scene(film(at(0.5, 0.5, 1), { tone: { css: 'sepia(0.5) hue-rotate(20deg)' } }))],
    ['shaped', scene(film(at(0.5, 0.5, 0.7), { fit: 'whole', shape: 1.78 }))],
    ['round', scene(film(at(0.5, 0.5, 0.7, { frame: edge({ round: 40 }) })))],
    ['own corners', scene(film(at(0.5, 0.5, 0.7, { flipX: true, frame: edge({ corners: [100, 0, 50, 20] }) })))],
    ['soft', scene(film(at(0.5, 0.5, 0.7, { frame: edge({ round: 30, soft: 60 }) })))],
    ['border', scene(film(at(0.5, 0.5, 0.7, { turn: 20, opacity: 0.7, frame: edge({ round: 100, border: 60, borderColor: '#FFCC00' }) })))],
    ['shadow', scene(film(at(0.5, 0.45, 0.6, { turn: 40, flipX: true, frame: edge({ round: 30, shadow: 90, shadowX: 60, shadowY: 40 }) })))],
    ['shadow of a clear picture', scene({ from: 'clear', place: at(0.5, 0.5, 0.8, { frame: edge({ shadow: 80, shadowBlur: 50 }) }), fit: 'fill' })],
    ...['fade', 'push', 'slide', 'zoom', 'wipe'].map((kind) => [kind, two[1], { scene: two[0], move: { kind, ms: 500 }, t: 0.4 }]),
  ]);
  assert.ok(found, 'there is a graphics card');
  console.log(Object.entries(found).map(([n, v]) => `${n} ${v.mean.toFixed(2)} ${(v.far * 100).toFixed(2)}%`).join(', '));
  for (const [name, { mean, far }] of Object.entries(found)) assert.ok(mean < 2.5 && far < 0.02, `${name}: ${mean.toFixed(2)} apart, ${(far * 100).toFixed(2)}% clearly different`);
});

const code = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('effects and movements of plugins are in the live picture, and a broken one is left out', async () => {
  const found = await app.page.evaluate(async ({ key, blinds, tint, blur }) => {
    const [{ onCardPainter }, P] = await Promise.all([import('/src/features/live/paint.ts'), import('/src/model/plugins.ts')]);
    const base = (id) => ({ id: `t.t/${id}`, name: id, group: 'T', amount: 100, plugin: 't.t', pluginName: 'T', stamp: 1 });
    const value = (key, normal) => ({ key, label: key, min: -100, max: 360, normal });
    P.plug('t.t', {
      effects: [
        { ...base('key'), code: key, values: [value('hue', 135), value('reach', 60), value('edge', 25), value('spill', 70)] },
        { ...base('tint'), code: tint, values: [value('warm', 100)] },
        { ...base('blur'), code: blur, values: [value('darker', 100)], people: true },
        { ...base('bad'), code: 'void main() {\n  color = nothing;\n}', values: [] },
      ],
      moves: [{ ...base('blinds'), code: blinds }],
    });
    const [W, H] = [320, 180];
    const make = async (draw) => { const c = new OffscreenCanvas(W, H); const g = c.getContext('2d'); draw(g); return createImageBitmap(c); };
    const green = await make((g) => { g.fillStyle = 'rgb(0 177 64)'; g.fillRect(0, 0, W, H); g.fillStyle = 'rgb(220 40 40)'; g.fillRect(100, 40, 120, 100); });
    const grey = await make((g) => { g.fillStyle = 'rgb(128 128 128)'; g.fillRect(0, 0, W, H); });
    // People are at the top. The mixer sends a mask that lies the other way around.
    const mask = await createImageBitmap(await make((g) => { g.fillStyle = '#000'; g.fillRect(0, 0, W, H / 2); }), { imageOrientation: 'flipY' });
    const card = onCardPainter(W, H, { get: (id) => ({ green, grey })[id], mask: (id) => (id === 'grey' ? mask : undefined) });
    const pixel = (x, y) => { const g = new OffscreenCanvas(W, H).getContext('2d'); g.drawImage(card.canvas, 0, 0); return [...g.getImageData(x, y, 1, 1).data].slice(0, 3); };
    const layer = (from, ...kinds) => ({ from, place: { x: 0.5, y: 0.5, scale: 1 }, fit: 'fill', effects: kinds.map((k, i) => ({ id: `e${i}`, kind: k.includes('/') || k === 'mono' ? k : `t.t/${k}`, amount: 100 })) });
    const draw = (color, ...layers) => card.draw({ color, layers }, null, 0);
    const out = {};
    draw('rgb(0 0 200)', layer('green', 'key'));
    out.wall = pixel(20, 20); out.person = pixel(160, 90);
    draw('black', layer('grey', 'tint'));
    out.tint = pixel(50, 50);
    draw('black', layer('grey', 'blur'));
    out.people = pixel(160, 30); out.behind = pixel(160, 150);
    draw('black', layer('grey', 'bad', 'tint'));
    out.bad = pixel(50, 50); out.why = P.troubleOf('t.t/bad');
    draw('black', layer('grey', 'gone.plugin/x'));
    out.missing = pixel(50, 50);
    const [red, white] = [{ color: 'rgb(200 0 0)', layers: [] }, { color: 'rgb(255 255 255)', layers: [] }];
    card.draw(white, { scene: red, move: { kind: 't.t/blinds', ms: 500 }, t: 0.5 }, 0);
    out.rows = Array.from({ length: H }, (_, y) => pixel(10, y)[1] > 128);
    P.plug('t.t');
    return out;
  }, { key: code('electron/plugins/green-screen/key.frag'), blinds: code('docs/plugins/starter/moves/blinds.glsl'), tint: code('docs/plugins/starter/effects/tint.frag'), blur: code('electron/plugins/background-blur/blur.frag') });
  const near = (a, b, what) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= 12), `${what}: ${a} is not ${b}`);
  near(found.wall, [0, 0, 200], 'the green wall is gone');
  near(found.person, [220, 40, 40], 'what is in front of it stays');
  near(found.tint, [166, 128, 90], 'the value of the plugin counts');
  near(found.people, [128, 128, 128], 'people stay as they are');
  assert.ok(found.behind[0] < 60, `what is behind them is dark: ${found.behind}`);
  near(found.bad, found.tint, 'a broken effect is left out');
  assert.match(found.why, /nothing/);
  near(found.missing, [128, 128, 128], 'a missing plugin changes nothing');
  const changes = found.rows.filter((r, i) => i && r !== found.rows[i - 1]).length;
  assert.ok(changes >= 14, `8 bars: ${changes} changes`);
});
