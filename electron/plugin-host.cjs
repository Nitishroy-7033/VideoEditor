// Runs the program of one plugin in a process of its own. When it crashes or hangs, only this process ends.
const [, , file, id, folder, data] = process.argv;
const port = process.parentPort;
const watchers = { state: new Set(), message: new Set(), settings: new Set() };
const asked = new Map();
let next = 1;
let state = null;
let settings = {};
const tell = (kind, ...all) => { for (const cb of [...watchers[kind]]) Promise.resolve().then(() => cb(...all)).catch(fail); };
const fail = (e) => port.postMessage({ is: 'error', text: String(e?.stack ?? e).slice(0, 2000) });
const ask = (is, body) => new Promise((resolve, reject) => { const n = next++; asked.set(n, (a) => (a.error ? reject(new Error(a.error)) : resolve(a.value))); port.postMessage({ is, n, ...body }); });

/** What a plugin gets. These are the rules of version 1: see docs/plugins/. */
const oneclick = {
  api: 1, id, /** The files of the plugin. */ folder, /** Its own folder to write in. It stays when the plugin gets a new version. */ data,
  /** What the studio looks like now. Null while the record view is closed. */
  get state() { return state; },
  get settings() { return structuredClone(settings); },
  /** Does something in the studio, as `do('scene.show', 'Break')`. */
  do: (what, ...args) => ask('do', { what: String(what), args }),
  save: (patch) => ask('save', { patch }),
  /** A short message on the screen. */
  say: (text) => { port.postMessage({ is: 'say', text: String(text).slice(0, 200) }); },
  /** To the panels and sources of this plugin. */
  send: (message) => { port.postMessage({ is: 'send', message }); },
  /** `state` (now, before), `message` (from a panel or a source of this plugin), `settings`. Gives a function that ends it. */
  on(kind, cb) { if (!watchers[kind]) throw new Error(`There is no "${kind}" to listen to`); watchers[kind].add(cb); return () => watchers[kind].delete(cb); },
};

port.on('message', ({ data: m }) => {
  if (m.is === 'ping') port.postMessage({ is: 'pong' });
  else if (m.is === 'state') { const before = state; state = m.state; tell('state', state, before); }
  else if (m.is === 'settings') { settings = m.settings; tell('settings', oneclick.settings); }
  else if (m.is === 'message') tell('message', m.message);
  else if (m.is === 'answer') { asked.get(m.n)?.(m.answer); asked.delete(m.n); }
  else if (m.is === 'start') {
    ({ state, settings } = m);
    try {
      const made = require(file);
      if (typeof made !== 'function') throw new Error('main must be written as module.exports = (oneclick) => { }');
      Promise.resolve(made(oneclick)).then(() => port.postMessage({ is: 'ready' }), fail);
    } catch (e) { fail(e); }
  }
});
process.on('unhandledRejection', fail);
process.on('uncaughtException', (e) => { fail(e); setTimeout(() => process.exit(1), 50); }); // the text goes out first
