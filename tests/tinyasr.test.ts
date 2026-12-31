import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { TINY_LANGUAGES, tinyLanguage } from '../src/features/tinyasr/packs.ts';
import { toHeard } from '../src/features/tinyasr/words.ts';
import { cuesOf } from '../src/model/captions.ts';

test('four languages, each with its own pack', () => {
  assert.deepEqual(TINY_LANGUAGES.map((l) => l.code), ['en', 'es', 'hi', 'fr']);
  assert.equal(tinyLanguage('hi').pack.file, 'hi-mr-ur.tzf');
  assert.equal(tinyLanguage('').code, 'en', 'an unknown language falls back to English');
  assert.equal(tinyLanguage('de').code, 'en');
});

test('words move to the time of the project and become subtitles', () => {
  const heard = toHeard([{ text: 'Hello', start: 0.12, end: 0.48 }, { text: ' ', start: 0.5, end: 0.5 }, { text: 'world.', start: 0.6, end: 0.6 }, { text: 'Next', start: 3, end: 3.2 }], 10);
  assert.deepEqual(heard.map((h) => h.text.trim()), ['Hello', 'world.', 'Next']);
  assert.equal(heard[0].at, 10.12);
  assert.ok(heard[1].end > heard[1].at, 'a word without length still lasts a little');
  const cues = cuesOf(heard, 42);
  assert.deepEqual(cues.map((c) => c.text), ['Hello world.', 'Next']);
});

test('the WebAssembly engine has the calls it needs', async () => {
  const bytes = readFileSync(new URL('../src/features/tinyasr/tinyasr.wasm', import.meta.url));
  const { instance } = await WebAssembly.instantiate(bytes, { env: { now: () => 0 } });
  for (const name of ['tinyasr_alloc', 'tinyasr_dealloc', 'tinyasr_load', 'tinyasr_file_new', 'tinyasr_file_push', 'tinyasr_file_finish', 'tinyasr_file_next', 'tinyasr_file_free'])
    assert.equal(typeof instance.exports[name], 'function', name);
});
