// The same `oneclick` for the pages of a plugin. A panel is a frame in the window of the app and talks with it by messages. A source gets it from plugin-page.cjs.
(() => {
  if (window.oneclick) return;
  const watchers = { state: new Set(), message: new Set(), settings: new Set() };
  const asked = new Map();
  let next = 1;
  let state = null;
  let settings = {};
  const post = (m) => window.parent.postMessage({ oneclick: 1, ...m }, '*');
  const ask = (is, body) => new Promise((resolve, reject) => { const n = next++; asked.set(n, (a) => (a.error ? reject(new Error(a.error)) : resolve(a.value))); post({ is, n, ...body }); });
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || e.data?.oneclick !== 1) return;
    const m = e.data;
    if (m.is === 'answer') { asked.get(m.n)?.(m.answer); asked.delete(m.n); }
    else if (m.is === 'state') { const before = state; state = m.state; watchers.state.forEach((cb) => cb(state, before)); }
    else if (m.is === 'settings') { settings = m.settings; watchers.settings.forEach((cb) => cb(settings)); }
    else if (m.is === 'message') watchers.message.forEach((cb) => cb(m.message));
    else if (m.is === 'look') for (const [name, value] of Object.entries(m.tokens)) document.documentElement.style.setProperty(name, value);
  });
  window.oneclick = {
    api: 1,
    get state() { return state; },
    get settings() { return settings; },
    do: (what, ...args) => ask('do', { what, args }),
    save: (patch) => ask('save', { patch }),
    say: (text) => { void ask('say', { text }); },
    send: (message) => { void ask('send', { message }); },
    on(kind, cb) { watchers[kind].add(cb); if (kind !== 'message') queueMicrotask(() => cb(kind === 'state' ? state : settings)); return () => watchers[kind].delete(cb); },
  };
  post({ is: 'hello' });
})();
