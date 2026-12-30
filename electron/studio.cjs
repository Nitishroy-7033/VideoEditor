// The studio (scenes, sources, sound, recording, stream) for things outside of the page: the remote control and the programs of plugins.
// The page tells its state after each change, and does what it is asked. The names of the actions are in src/features/remote/studio.ts.
const { ipcMain } = require('electron');

const LATE = 20000; // ms. Going live can take a while

function setUpStudio(getWin) {
  let state = null;
  const watchers = new Set();
  const asked = new Map();
  let next = 1;
  const page = () => { const win = getWin(); return win && !win.isDestroyed() ? win.webContents : null; };
  const set = (now) => { const before = state; state = now; for (const w of [...watchers]) w(now, before); };
  let watched = null;
  ipcMain.on('studio-state', (e, now) => {
    if (e.sender !== page()) return;
    if (watched !== e.sender) { watched = e.sender; e.sender.on('did-navigate', () => set(null)); e.sender.on('render-process-gone', () => set(null)); }
    set(now && typeof now === 'object' ? now : null);
  });
  ipcMain.on('studio-answer', (e, n, answer) => { if (e.sender === page()) asked.get(n)?.(answer); });
  return {
    get state() { return state; },
    /** Calls back with the state now and the one before. Null: the record view is closed. */
    watch(cb) { watchers.add(cb); return () => watchers.delete(cb); },
    /** Resolves with `{ value }` or `{ error }`, a text for people. It never fails. */
    do(what, ...args) {
      const to = page();
      if (!to || !state) return Promise.resolve({ error: 'Open Record or Go live in OneClick first' });
      return new Promise((resolve) => {
        const n = next++;
        const done = (answer) => { clearTimeout(late); asked.delete(n); resolve(answer && typeof answer === 'object' ? answer : { value: null }); };
        const late = setTimeout(() => done({ error: 'No answer' }), LATE);
        asked.set(n, done);
        to.send('studio-ask', n, String(what), args);
      });
    },
  };
}
module.exports = { setUpStudio };
