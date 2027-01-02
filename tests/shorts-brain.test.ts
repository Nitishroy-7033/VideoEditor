// The download of the AI for Make Shorts: a server that breaks off, and a file that is not the right one.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const need = createRequire(import.meta.url);
const electronPlace = need.resolve('electron');
need.cache[electronPlace] = { id: electronPlace, filename: electronPlace, loaded: true, exports: { net: { fetch } } } as unknown as NodeJS.Module;
const { fetchFile, files } = need('../electron/brain.cjs') as {
  fetchFile(file: { name: string; url: string; bytes: number; sha: string }, dir: string, signal: AbortSignal, told: (got: number, whole?: boolean) => void): Promise<void>;
  files: { url: string; sha: string }[];
};

const data = randomBytes(300_000);
const sha = createHash('sha256').update(data).digest('hex');

/** Gives at most 100 000 bytes, then breaks the connection, like a server that closes long downloads. */
async function withServer(run: (url: string, asked: (string | undefined)[], dir: string) => Promise<void>) {
  const asked: (string | undefined)[] = [];
  const server = createServer((req, res) => {
    asked.push(req.headers.range);
    const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0);
    if (from >= data.length) return void res.writeHead(416).end();
    res.writeHead(from ? 206 : 200, { 'content-length': data.length - from });
    const piece = data.subarray(from, from + 100_000);
    if (from + piece.length === data.length) return void res.end(piece);
    res.write(piece, () => setTimeout(() => res.destroy(), 20));
  });
  await new Promise<void>((ok) => { server.listen(0, '127.0.0.1', ok); });
  const dir = mkdtempSync(join(tmpdir(), 'brain-'));
  try { await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, asked, dir); } finally { server.closeAllConnections(); server.close(); rmSync(dir, { recursive: true, force: true }); }
}

test('a download that breaks off goes on from there, and the whole file is right', () => withServer(async (url, asked, dir) => {
  let last = 0;
  await fetchFile({ name: 'words.gguf', url, bytes: data.length, sha }, dir, new AbortController().signal, (got) => { last = got; });
  assert.ok(asked.length >= 3 && asked[0] === undefined && asked.slice(1).every((r) => /^bytes=\d+-$/.test(r!)));
  assert.equal(last, data.length);
  assert.deepEqual(readFileSync(join(dir, 'words.gguf')), data);
  assert.equal(existsSync(join(dir, 'words.gguf.part')), false);
}));

test('a file that is not the right one is thrown away', () => withServer(async (url, _asked, dir) => {
  await assert.rejects(fetchFile({ name: 'words.gguf', url, bytes: data.length, sha: '0'.repeat(64) }, dir, new AbortController().signal, () => {}), /damaged/);
  assert.equal(existsSync(join(dir, 'words.gguf')), false);
  assert.equal(existsSync(join(dir, 'words.gguf.part')), false);
}));

test('a stopped download keeps what it has', () => withServer(async (url, _asked, dir) => {
  const stop = new AbortController();
  await assert.rejects(fetchFile({ name: 'words.gguf', url, bytes: data.length, sha }, dir, stop.signal, (got) => { if (got > 50_000) stop.abort(); }));
  assert.ok(statSync(join(dir, 'words.gguf.part')).size > 0);
}));

test('every file of the AI is one fixed version', () => {
  for (const f of files) {
    assert.match(f.url, /^https:\/\/(github\.com\/ggml-org\/llama\.cpp\/releases\/download\/b\d+|huggingface\.co\/ggml-org\/[^/]+\/resolve\/[0-9a-f]{40})\//);
    assert.match(f.sha, /^[0-9a-f]{64}$/);
  }
});
