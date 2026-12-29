import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { createFolders, keepIn, cleanFileName } = require('../electron/folders.cjs');

const place = () => mkdtempSync(join(tmpdir(), 'folders-'));

test('a chosen folder is kept, and a folder that went away is said', async () => {
  const dir = place();
  const out = join(dir, 'out');
  mkdirSync(out);
  const file = join(dir, 'folders.json');
  const f = createFolders(file);
  assert.equal(f.get('exports'), null);
  assert.equal(await f.choose('exports', async () => ({ canceled: true, filePaths: [] })), false);
  assert.equal(await f.choose('exports', async () => ({ canceled: false, filePaths: [out] })), true);
  assert.equal(createFolders(file).get('exports'), out); // read again after a restart
  rmSync(out, { recursive: true });
  assert.equal(f.get('exports'), null);
  assert.deepEqual(f.list().exports, { path: out, there: false });
  await f.forget('exports');
  assert.equal(f.list().exports, null);
  await assert.rejects(f.choose('anything', async () => ({ canceled: false, filePaths: [out] })));
});

test('a stored path that is not absolute is not used', () => {
  const dir = place();
  const file = join(dir, 'folders.json');
  writeFileSync(file, JSON.stringify({ recordings: '..\\somewhere', exports: 5 }));
  assert.deepEqual(createFolders(file).list(), { recordings: null, exports: null });
});

test('a recording goes into the folder under a clean name, and never replaces a file', async () => {
  const dir = place();
  for (const n of [1, 2]) {
    const from = join(dir, `${n}.part`);
    writeFileSync(from, `take ${n}`);
    const to = await keepIn(dir, from, 'Talk: one/two - Camera 2026-12-29 14.05.00.webm');
    assert.ok(!existsSync(from));
    assert.equal(readFileSync(to, 'utf8'), `take ${n}`);
    assert.ok(to.endsWith(n === 1 ? 'Talk one two - Camera 2026-12-29 14.05.00.webm' : 'Talk one two - Camera 2026-12-29 14.05.00 (2).webm'));
  }
  assert.equal(cleanFileName('  <>  '), 'Recording');
});
