// The AI that reads and sees, for "Make Shorts": Gemma 4 in llama.cpp, a program of its own that answers only this app.
// Its three files are downloaded when somebody asks for it, checked, and kept in the app data folder. Nothing of a video leaves the computer.
const { app, ipcMain, net: web } = require('electron');
const { execFile, spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const BUILD = 'b13893';
const ENGINE = `https://github.com/ggml-org/llama.cpp/releases/download/${BUILD}/llama-${BUILD}-bin-`;
const MODEL = 'https://huggingface.co/ggml-org/gemma-4-E2B-it-GGUF/resolve/2a8538c2e2d4687953a86c422c7c623cfd022880/';
/** Of each file exactly one version is taken. Anything else is thrown away, so a changed file is never run. */
const ENGINES = {
  win32: { name: 'engine.zip', url: `${ENGINE}win-vulkan-x64.zip`, bytes: 31272679, sha: '90d733d15737958f1b200f20464428cb27a81f02ca54c6caade8c75b407544c1' },
  linux: { name: 'engine.tar.gz', url: `${ENGINE}ubuntu-vulkan-x64.tar.gz`, bytes: 33e6, sha: '0ba17ab057d63f2b928c21187feef6230904ef82d754e447de207429a7ec3785' },
};
const WORDS = { name: 'gemma-4-E2B-it-Q4_0.gguf', url: `${MODEL}gemma-4-E2B-it-Q4_0.gguf`, bytes: 2841e6, sha: '8e30dff3ac4c8434c49a7036fa15564bdbb6044e42bf04550bf1a096ad7e6a52' };
const EYES = { name: 'mmproj-gemma-4-E2B-it-Q8_0.gguf', url: `${MODEL}mmproj-gemma-4-E2B-it-Q8_0.gguf`, bytes: 557e6, sha: '042cc2561806cd3b5cb5efb25cab76911e3100c43cc09d854904f921924b1429' };

const engine = process.arch === 'x64' ? ENGINES[process.platform] : undefined;
const files = engine ? [engine, EYES, WORDS] : [];
const folder = () => path.join(app.getPath('userData'), 'ai-models', 'gemma');
const at = (name) => path.join(folder(), name);
const PROGRAM = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
const there = (file) => fs.existsSync(file === engine ? at(`engine-${BUILD}`) : at(file.name));
const sizeOf = (file) => { try { return fs.statSync(file).size; } catch { return 0; } };

/** The program lies in the folder itself or one below it. */
function program() {
  const dir = at(`engine-${BUILD}`);
  const found = [dir, ...fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(dir, d.name))].map((d) => path.join(d, PROGRAM)).find((f) => fs.existsSync(f));
  if (!found) throw new Error('The program of the AI is missing. Remove the AI in Settings > Storage and download it again');
  return found;
}

const shaOf = (file) => new Promise((done, bad) => {
  const sum = crypto.createHash('sha256');
  fs.createReadStream(file, { highWaterMark: 4 << 20 }).on('data', (d) => sum.update(d)).on('error', bad).on('end', () => done(sum.digest('hex')));
});

const TRIES = 8; // in a row without a single new byte
const SILENT = 30e3; // milliseconds without a byte: the connection is dead
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Loads what is missing of a file. A server may close a long download at any time, so it goes on from there by itself. */
async function load(file, part, signal, told) {
  for (let bad = 0; ;) {
    const have = sizeOf(part);
    let got = have;
    const dead = new AbortController();
    let timer = setTimeout(() => dead.abort(), SILENT);
    try {
      // The network of Chromium: it also knows the proxy of the computer.
      const res = await web.fetch(file.url, { signal: AbortSignal.any([signal, dead.signal]), headers: have ? { range: `bytes=${have}-` } : {} });
      if (res.status === 416) return; // nothing is left to load, so what is there is looked at
      if (!res.ok || !res.body) throw new Error(`The AI did not download (${res.status})`);
      const on = res.status === 206;
      const out = await fs.promises.open(part, on ? 'a' : 'w');
      if (!on) got = 0;
      try { for await (const piece of res.body) { clearTimeout(timer); timer = setTimeout(() => dead.abort(), SILENT); await out.write(piece); told(got += piece.length); } } finally { await out.close(); }
      return;
    } catch (e) {
      signal.throwIfAborted();
      if (e?.code === 'ENOSPC') throw new Error('There is not enough space on this computer for the AI');
      bad = got > have ? 0 : bad + 1;
      if (bad >= TRIES) throw /^The AI/.test(e?.message) ? e : new Error('The AI did not download. Check the internet and try again. It goes on where it stopped');
      await wait(Math.min(15e3, 500 * 2 ** bad));
    } finally { clearTimeout(timer); }
  }
}

/** Downloads a file and checks it. It gets its name only when it is the right one. */
async function fetchFile(file, dir, signal, told) {
  const part = path.join(dir, `${file.name}.part`);
  await load(file, part, signal, told);
  told(file.bytes, true);
  if (await shaOf(part) !== file.sha) {
    await fs.promises.rm(part, { force: true });
    throw new Error('A downloaded file was damaged. Try again');
  }
  if (file !== engine) return fs.promises.rename(part, path.join(dir, file.name));
  const fresh = path.join(dir, 'engine.new');
  await fs.promises.rm(fresh, { recursive: true, force: true });
  await fs.promises.mkdir(fresh, { recursive: true });
  // Windows has a tar that also opens zip files. Its full path, so that no other tar is taken.
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  await new Promise((done, bad) => execFile(tar, ['-xf', part, '-C', fresh], { windowsHide: true }, (e) => (e ? bad(new Error('The program of the AI could not be unpacked')) : done())));
  const place = path.join(dir, `engine-${BUILD}`);
  await fs.promises.rm(place, { recursive: true, force: true });
  // A virus scanner can hold new programs for a moment. Windows then refuses to rename their folder.
  for (let n = 1; ; n++) {
    try { await fs.promises.rename(fresh, place); break; } catch (e) { if (n === 10) throw e; await wait(500); }
  }
  await fs.promises.rm(part, { force: true });
}

const freePort = () => new Promise((done, bad) => {
  const s = net.createServer().on('error', bad).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); });
});

function setUpBrain() {
  let loading = null; // the download that runs
  let server = null; // { child, port, key }
  let asking = null; // the question that is worked on

  const stop = () => { asking?.abort(); server?.child.kill(); server = null; };

  async function start() {
    if (server) return;
    const port = await freePort();
    const key = crypto.randomBytes(24).toString('hex'); // no other program or web page can ask it
    const args = ['-m', at(WORDS.name), '--mmproj', at(EYES.name), '--host', '127.0.0.1', '--port', String(port), '-c', '8192', '-np', '1', '-t', String(Math.max(2, Math.min(8, Math.floor(require('node:os').cpus().length / 2)))), '-ngl', '0', '--no-mmproj-offload', '--reasoning-budget', '0', '--no-ui'];
    const child = spawn(program(), args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, LLAMA_API_KEY: key } });
    const own = (server = { child, port, key });
    let last = '';
    child.stderr.on('data', (d) => { last = (last + d).slice(-2000); });
    let over = false;
    const gone = () => { over = true; if (server === own) server = null; };
    child.on('error', gone);
    child.on('exit', gone);
    for (const end = Date.now() + 180e3; Date.now() < end; await new Promise((r) => setTimeout(r, 250))) {
      if (over) { console.error('The AI ended:', last); throw new Error('The AI could not start. It needs about 5 GB of free memory'); }
      if (await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.ok, () => false)) return;
    }
    stop();
    throw new Error('The AI takes too long to start');
  }

  /** `messages` as in the chat of OpenAI, `schema`: what the answer has to look like. Gives the answer as text. */
  async function ask({ messages, schema, most }) {
    if (!server) throw new Error('The AI is not running');
    const job = (asking = new AbortController());
    const { port, key } = server;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
        method: 'POST', signal: job.signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({ messages, max_tokens: Math.min(2048, Number(most) || 1024), temperature: 0.2, seed: 7, cache_prompt: true, chat_template_kwargs: { enable_thinking: false }, response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } } }),
      });
      if (!res.ok) throw new Error(`The AI gave no answer (${res.status}): ${(await res.text()).slice(0, 200)}`);
      return (await res.json()).choices[0].message.content;
    } finally { if (asking === job) asking = null; }
  }

  ipcMain.handle('brain-state', () => ({
    can: !!engine, ready: !!engine && files.every(there),
    left: files.filter((f) => !there(f)).reduce((n, f) => n + f.bytes - Math.min(f.bytes, sizeOf(at(`${f.name}.part`))), 0),
    size: files.reduce((n, f) => n + (there(f) ? f.bytes : sizeOf(at(`${f.name}.part`))), 0),
  }));
  ipcMain.handle('brain-get', async (e) => {
    if (!engine) throw new Error('The AI runs only on Windows and Linux computers');
    if (loading) throw new Error('The AI is being downloaded already');
    const job = (loading = new AbortController());
    const gone = () => job.abort();
    e.sender.once('destroyed', gone);
    try {
      await fs.promises.mkdir(folder(), { recursive: true });
      const all = files.reduce((n, f) => n + f.bytes, 0);
      let before = 0;
      let shown = 0;
      for (const f of files) {
        if (!there(f)) await fetchFile(f, folder(), job.signal, (got, whole) => {
          if (!whole && Date.now() - shown < 200) return;
          shown = Date.now();
          if (!e.sender.isDestroyed()) e.sender.send('brain', { done: (before + Math.min(f.bytes, got)) / all, checking: !!whole });
        });
        before += f.bytes;
      }
    } finally { loading = null; if (!e.sender.isDestroyed()) e.sender.off('destroyed', gone); }
  });
  ipcMain.handle('brain-start', async (e) => { e.sender.off('destroyed', stop); e.sender.once('destroyed', stop); await start(); });
  ipcMain.handle('brain-ask', (_e, what) => ask(what));
  ipcMain.handle('brain-delete', async () => {
    if (loading || asking) throw new Error('The AI is working. Stop it first');
    const child = server?.child;
    stop();
    // Windows keeps the files of a program until it has ended.
    if (child && child.exitCode === null) await new Promise((done) => { child.once('exit', done); setTimeout(done, 5000); });
    await fs.promises.rm(folder(), { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  });
  /** Stops a download, a question and the program. What was downloaded stays. */
  ipcMain.on('brain-stop', () => { loading?.abort(); stop(); });
  app.on('will-quit', stop);
}

module.exports = { setUpBrain, fetchFile, load, files };
