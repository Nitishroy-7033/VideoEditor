// Reads the chat of a stream for the phone desk, only to show it. Twitch through its open chat connection without a login, YouTube from its own chat page in a hidden window.
// Nothing is read while no phone shows the chat.
const tls = require('node:tls');

const KEPT = 40; // lines
const LOOK = 1500; // ms between two looks at the page of YouTube
const AGAIN = 5000; // ms until it connects again
const LONGEST = 500; // letters
const tidy = (text, most) => String(text ?? '').replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim().slice(0, most);

/** One line of Twitch: a message, one that was deleted, or nothing for us. */
function readTwitch(line) {
  const m = /^(?:@(\S+) )?(?::(\S+) )?([A-Z]+|\d{3})(?: (?!:)(\S+))?(?: :?(.*))?$/.exec(line);
  if (!m) return null;
  const [, raw = '', from = '', what, , text = ''] = m;
  const tags = Object.fromEntries(raw.split(';').map((t) => { const at = t.indexOf('='); return [t.slice(0, at), t.slice(at + 1)]; }));
  if (what === 'PING') return { ping: text };
  if (what === 'CLEARMSG') return { gone: tags['target-msg-id'] };
  if (what === 'CLEARCHAT') return text ? { goneFrom: text } : { goneAll: true };
  if (what !== 'PRIVMSG') return null;
  const login = from.split('!')[0];
  const said = /^\x01ACTION (.*)\x01$/.exec(text)?.[1] ?? text;
  const name = tidy((tags['display-name'] ?? '').replace(/\\s/g, ' '), 40) || login;
  return { line: { id: tags.id || `${login}${Date.now()}`, from: 'twitch', login, name, text: tidy(said, LONGEST) } };
}

const connectTwitch = () => tls.connect({ host: 'irc.chat.twitch.tv', port: 6697, servername: 'irc.chat.twitch.tv' });

/** Runs in the page of YouTube, away from its own code. The picture of an emoji has its name. */
// YouTube shows "Top chat" first, which hides many lines. "Live chat", the second entry of its menu, shows all of them.
const ALL_LINES = `(() => { const a = document.querySelectorAll('yt-sort-filter-sub-menu-renderer a'); if (a[1] && a[1].getAttribute('aria-selected') !== 'true') a[1].click(); })()`;
// Kick: each line has the name on a button with a title, then ": ", then the words and emotes.
const LOOK_AT_KICK = `[...document.querySelectorAll('[data-index]')].slice(-${KEPT}).map((e) => {
  const who = e.querySelector('button[title]'); const words = who?.parentElement?.parentElement?.nextElementSibling;
  return who && words && { id: e.dataset.index + ':' + who.title, name: who.title, text: (function all(n) { return n.nodeType === 3 ? n.textContent : n.alt ?? [...n.childNodes].map(all).join(''); })(words) };
}).filter(Boolean)`;
const LOOK_AT_PAGE = `[...document.querySelectorAll('yt-live-chat-text-message-renderer, yt-live-chat-paid-message-renderer')].slice(-${KEPT}).map((e) => ({
  id: e.id, name: e.querySelector('#author-name')?.textContent, text: [...(e.querySelector('#message')?.childNodes ?? [])].map((n) => n.alt ?? n.textContent).join(''),
  gone: e.hasAttribute('is-deleted') }))`;

/** `tell(lines)`: the newest lines of all chats, the last one is the newest. `connect` is for the tests. */
function createChat(tell, connect = connectTwitch) {
  let chats = {}; // { twitch: channel, youtube: id of the video }
  let on = false;
  let lines = [];
  let ends = [];
  let running = '';
  let waits = null;
  const say = () => { waits ??= setTimeout(() => { waits = null; tell(lines.map(({ id, from, name, text }) => ({ id, from, name, text }))); }, 200); };
  const put = (next) => { lines = next.slice(-KEPT); say(); };

  function twitch(channel) {
    let over = false;
    let socket;
    let again;
    const open = () => {
      let left = '';
      socket = connect();
      socket.setEncoding('utf8');
      socket.on('error', () => {});
      // Twitch lets everybody read with a name like this one.
      socket.write(`CAP REQ :twitch.tv/tags twitch.tv/commands\r\nNICK justinfan${10000 + Math.floor(Math.random() * 80000)}\r\nJOIN #${channel}\r\n`);
      socket.on('data', (d) => {
        const all = (left + d).split('\r\n');
        left = all.pop().slice(-20000);
        for (const one of all) {
          const m = readTwitch(one);
          if (!m) continue;
          if (m.ping !== undefined) socket.write(`PONG :${m.ping}\r\n`);
          else if (m.line) put([...lines, m.line]);
          else put(lines.filter((l) => l.from !== 'twitch' || !(m.goneAll || l.id === m.gone || l.login === m.goneFrom)));
        }
      });
      socket.on('close', () => { if (!over) again = setTimeout(open, AGAIN); });
    };
    open();
    return () => { over = true; clearTimeout(again); socket.destroy(); };
  }

  /** Reads the chat from its own page in a hidden window. `before` runs first, `look` gives the lines. */
  function page(from, url, sites, look, before) {
    const { BrowserWindow } = require('electron');
    const window = new BrowserWindow({ show: false, width: 420, height: 720, webPreferences: { partition: 'desk-chat', sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    const web = window.webContents;
    web.setAudioMuted(true);
    web.session.setPermissionRequestHandler((_w, _p, answer) => answer(false));
    web.setWindowOpenHandler(() => ({ action: 'deny' }));
    web.on('will-navigate', (e, to) => { if (!sites.test(to)) e.preventDefault(); });
    void web.loadURL(url).catch(() => {});
    const timer = setInterval(async () => {
      if (before) await web.executeJavaScriptInIsolatedWorld(900, [{ code: before }]).catch(() => null);
      const found = await web.executeJavaScriptInIsolatedWorld(900, [{ code: look }]).catch(() => null);
      if (window.isDestroyed() || !Array.isArray(found)) return;
      const have = new Set(lines.map((l) => l.id));
      const gone = new Set(found.filter((f) => f.gone).map((f) => `${from}:${f.id}`));
      const fresh = found.filter((f) => f && !f.gone && f.id && !have.has(`${from}:${f.id}`)).map((f) => ({ id: `${from}:${String(f.id).slice(0, 200)}`, from, name: tidy(f.name, 40), text: tidy(f.text, LONGEST) }));
      if (fresh.length || lines.some((l) => gone.has(l.id))) put([...lines.filter((l) => !gone.has(l.id)), ...fresh]);
    }, LOOK);
    return () => { clearInterval(timer); if (!window.isDestroyed()) window.destroy(); };
  }

  const youtube = (id) => page('youtube', `https://www.youtube.com/live_chat?v=${id}&is_popout=1`, /^https:\/\/([\w-]+\.)*(youtube|google)\.com\//, LOOK_AT_PAGE, ALL_LINES);
  const kick = (channel) => page('kick', `https://kick.com/popout/${channel}/chat`, /^https:\/\/([\w-]+\.)*kick\.com\//, LOOK_AT_KICK);

  const look = () => {
    const want = on ? JSON.stringify(chats) : '';
    if (want === running) return;
    running = want;
    for (const end of ends) end();
    ends = [];
    if (!on) return;
    put([]);
    if (chats.twitch) ends.push(twitch(chats.twitch));
    if (chats.youtube) ends.push(youtube(chats.youtube));
    if (chats.kick) ends.push(kick(chats.kick));
  };
  return {
    on(now) { on = now; look(); },
    /** Which chats. What is not a name of a channel or an id of a video is left out. */
    read({ twitch: channel, youtube: id, kick: room }) {
      chats = { ...(/^[a-z0-9_]{3,25}$/.test(channel) && { twitch: channel }), ...(/^[\w-]{11}$/.test(id) && { youtube: id }), ...(/^[a-z0-9_-]{3,25}$/.test(room) && { kick: room }) };
      look();
    },
    close() { on = false; look(); clearTimeout(waits); },
  };
}
module.exports = { createChat, readTwitch };
