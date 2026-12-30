// The parts of the store that need no database: settings, versions, and the zip that the tools make.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newer, placesOf, readPlugin, type Manifest } from '../src/check.ts';
import { readConfig } from '../src/config.ts';
import { zipFiles } from '../tools/zip.ts';

test('versions are compared as numbers', () => {
  assert.equal(newer('1.10.0', '1.9.9'), true);
  assert.equal(newer('2.0.0', '1.99.99'), true);
  assert.equal(newer('1.0.1', '1.0.1'), false);
  assert.equal(newer('1.0.0', '1.0.1'), false);
});

test('a zip of the tools is read by the code of the app, and the same files give the same bytes', () => {
  const json = { id: 'test.zip', name: 'Zip', version: '1.0.0', api: 1, effects: [{ id: 'glow', name: 'Glow', shader: 'effects/glow.frag' }], sources: [{ id: 'page', name: 'Page', page: 'pages/ünï.html' }] };
  const files = new Map([['plugin.json', Buffer.from(JSON.stringify(json))], ['effects/glow.frag', Buffer.from('void main() {}\n'.repeat(200))], ['pages/ünï.html', Buffer.from('')]]);
  const bytes = zipFiles(files);
  const { plugin, errors } = readPlugin(bytes);
  assert.deepEqual(errors, []);
  assert.equal(plugin!.effects[0].id, 'test.zip/glow');
  assert.ok(bytes.length < 600, 'the shader is packed');
  assert.ok(zipFiles(new Map([...files].reverse())).equals(bytes));
});

test('where a plugin can work comes from what it has', () => {
  const things = { effects: [], moves: [], looks: [], sounds: [], sources: [], panels: [], platforms: [] };
  const one = { id: 'x' } as { id: string; name: string };
  assert.deepEqual(placesOf({ ...things, looks: [one] } as unknown as Manifest), ['record', 'edit']);
  assert.deepEqual(placesOf({ ...things, sounds: [one], panels: [one] } as unknown as Manifest), ['record', 'edit']);
  assert.deepEqual(placesOf({ ...things, sources: [one], platforms: [one] } as unknown as Manifest), ['record']);
  assert.deepEqual(placesOf({ ...things, main: 'main.cjs' } as unknown as Manifest), ['record']);
});

test('settings that cannot be used are refused in plain words', () => {
  assert.equal(readConfig({}).port, 4610);
  assert.equal(readConfig({}).host, '127.0.0.1');
  assert.equal(readConfig({}).adminKey, '');
  assert.throws(() => readConfig({ STORE_ADMIN_KEY: 'short' }), /24 letters or more/);
  assert.throws(() => readConfig({ PORT: '0' }), /PORT must be a whole number/);
  assert.throws(() => readConfig({ STORE_MAX_BYTES: '9999999999' }), /STORE_MAX_BYTES/);
  assert.throws(() => readConfig({ MONGODB_DB: 'has space' }), /MONGODB_DB/);
});
