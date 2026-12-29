// Helpers for the tests of sound: files made of numbers, what is heard in a saved file, and the buttons of the sound panel.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FILES, rms, saved } from './app.mjs';

export const RATE = 48000;
/** Writes a sound file from numbers: one function for each channel. */
export function wav(name, seconds, ...channels) {
  const count = Math.round(seconds * RATE);
  const data = Buffer.alloc(44 + count * channels.length * 2);
  data.write('RIFF', 0); data.writeUInt32LE(data.length - 8, 4); data.write('WAVEfmt ', 8); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20);
  data.writeUInt16LE(channels.length, 22); data.writeUInt32LE(RATE, 24); data.writeUInt32LE(RATE * channels.length * 2, 28); data.writeUInt16LE(channels.length * 2, 32); data.writeUInt16LE(16, 34);
  data.write('data', 36); data.writeUInt32LE(data.length - 44, 40);
  for (let i = 0; i < count; i++) channels.forEach((f, c) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, f(i / RATE, i))) * 32767), 44 + (i * channels.length + c) * 2));
  writeFileSync(join(FILES, name), data);
}
export const tone = (hz, level) => (t) => level * Math.sin(2 * Math.PI * hz * t);

export const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not ${b}`);
/** The pitch between two times: how often the wave goes up through zero. */
export function hertz(data, from, to, rate = 8000) {
  let [count, first, last] = [0, 0, 0];
  for (let i = Math.round(from * rate) + 1; i < to * rate; i++) {
    if (data[i - 1] < 0 && data[i] >= 0) { const at = i - data[i] / (data[i] - data[i - 1]); if (count++) last = at; else first = at; }
  }
  return ((count - 1) * rate) / (last - first);
}
/** How loud one tone is. */
export function level(data, hz, from, to, rate) {
  let [re, im] = [0, 0];
  const [a, b] = [Math.round(from * rate), Math.round(to * rate)];
  for (let i = a; i < b; i++) { re += data[i] * Math.cos((2 * Math.PI * hz * i) / rate); im += data[i] * Math.sin((2 * Math.PI * hz * i) / rate); }
  return (2 * Math.hypot(re, im)) / (b - a);
}
/** The middle of both sides. The normal way of ffmpeg makes the same sound on both sides 3 dB louder. */
export function samples(path, rate = 8000) {
  const { stdout } = spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-af', 'aformat=channel_layouts=stereo,pan=mono|c0=0.5*c0+0.5*c1', '-ar', String(rate), '-f', 'f32le', '-'], { maxBuffer: 1e9 });
  return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length));
}
export const db = (v) => 20 * Math.log10(Math.max(v, 1e-9));
export const part = (data, rate, from, to) => rms(data, Math.round(from * rate), Math.round(to * rate));

export const section = async (app, name) => {
  await app.page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); // the panel of the clip that was just selected
  const closed = app.page.getByRole('button', { name: `Open ${name}`, exact: true });
  if (await closed.count()) await closed.click();
};
/** Selects a clip, with every control of the sound panel. The panel starts with the basic ones. */
export const choose = (app, id = 0) => app.ed((e, n) => { e.setSettings({ soundMode: 'advanced' }); const i = typeof n === 'string' ? n : e.project.items[n].id; e.setSelected(i); }, id);
/** Saves the sound of the selected clip with the button of the panel. */
export async function save(app, kind = 'wav') {
  await section(app, 'Save sound');
  await app.pick('Kind of sound file', kind);
  const file = await saved(app, () => app.page.getByRole('button', { name: 'Save sound', exact: true }).click());
  await app.page.waitForFunction(() => !window.editor.working);
  return file;
}
export const edit = (app, patch) => app.ed((e, p) => e.edit(p), patch);
