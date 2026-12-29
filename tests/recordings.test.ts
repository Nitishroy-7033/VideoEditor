import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
const { createRecordings } = createRequire(import.meta.url)('../electron/recordings.cjs');

test('a recording is written in pieces, and found again after a crash', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'recordings-'));
  try {
    const store = createRecordings(folder);
    const id = await store.open('{"name":"A"}');
    // Without waiting: the order has to stay.
    await Promise.all(Array.from({ length: 50 }, (_, i) => store.add(id, new Uint8Array(1000).fill(i))));
    assert.equal(store.running(), 1);
    assert.deepEqual(await store.left(), [], 'a running one is not left over');
    const after = createRecordings(folder); // the app started again
    assert.deepEqual(await after.left(), [{ id, info: '{"name":"A"}', size: 50000 }]);
    assert.equal(await store.end(id), 50000);
    const part = await after.read(id, 30500, 1000);
    assert.deepEqual([part[0], part[499], part[500]], [30, 30, 31]);
    assert.ok((await after.free()) > 0);
    await assert.rejects(async () => store.add(id, new Uint8Array(1)), /Bad recording/);
    for (const bad of ['../x', '', 'a/b', 5]) await assert.rejects(async () => after.read(bad, 0, 1), /Bad recording/);
    await after.forget(id);
    assert.deepEqual(readdirSync(folder), []);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
