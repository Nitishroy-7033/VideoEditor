// The connection of the phone to the computer: pairing with the code, coming back with its own key, and staying connected.
import type { DeskLayouts, DeskLine, DeskView } from '../../platform/desktop';
import { entering, fromHex, pairing, toHex } from './proof';

/** `new`: it needs a code. `asking`: the owner has to say yes on the computer. `away`: it tries again by itself. */
export type Stage = 'connecting' | 'asking' | 'in' | 'away' | 'new';
export interface DeskLink {
  stage: Stage; number: string; why: string; view: DeskView | null; layouts: DeskLayouts | null; chat: DeskLine[]; picture?: string;
  /** What to add to the clock of the phone to get the one of the computer. */
  clock: number;
  /** The last thing that did not work. `n` is new each time. */
  said: { text: string; n: number };
}
const KEPT = 'oneclick-desk';
const WHY: Record<string, string> = {
  old: 'This code does not work any more. Make a new one on the computer.', wrong: 'This is not the right code. Make a new one on the computer.', denied: 'The computer did not allow this phone.',
  unknown: 'This phone is not allowed any more. Scan a new code.', full: 'There are 12 phones already. Remove one on the computer.',
};
const QUIET = 12000; // ms without a word from the computer
const ASK = 4000;

const nameOfPhone = () => {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  const model = /Android [\d.]+; ([^;)]+)/.exec(ua)?.[1].replace(/ Build.*/, '').trim();
  return model && model !== 'K' ? model : /Android/.test(ua) ? 'Android phone' : 'Browser';
};
/** The secret of a code, from its link or from the address of this page. */
export const secretIn = (text: string) => /#([0-9a-f]{64})$/.exec(text.trim())?.[1] ?? null;

type Kept = { id: string; key: string };
const read = (): Kept | null => { try { const k = JSON.parse(localStorage.getItem(KEPT) ?? 'null'); return typeof k?.id === 'string' && /^[0-9a-f]{64}$/.test(k?.key) ? k : null; } catch { return null; } };

let now: DeskLink = { stage: 'connecting', number: '', why: '', view: null, layouts: null, chat: [], clock: 0, said: { text: '', n: 0 } };
const watchers = new Set<() => void>();
const put = (next: Partial<DeskLink>) => { now = { ...now, ...next }; for (const w of watchers) w(); };
export const watchLink = (cb: () => void) => { watchers.add(cb); return () => { watchers.delete(cb); }; };
export const linkNow = () => now;
export const say = (text: string) => put({ said: { text, n: now.said.n + 1 } });

let ws: WebSocket | null = null;
let heard = 0;
let again: ReturnType<typeof setTimeout> | undefined;
let tries = 0;
let shows: string[] = [];
let acts = 0;
const send = (value: object) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(value)); };

export function connect(secret: string | null = null) {
  clearTimeout(again);
  const old = ws;
  ws = null;
  old?.close();
  const kept = read();
  if (!secret && !kept) return put({ stage: 'new' });
  put({ stage: 'connecting', why: '' });
  const own = new WebSocket(`ws://${location.host}/desk`);
  own.binaryType = 'arraybuffer';
  ws = own;
  heard = Date.now();
  let key = '';
  let over = false; // the computer said no, so trying again is no use
  own.onmessage = ({ data }) => {
    if (ws !== own) return;
    heard = Date.now();
    if (typeof data !== 'string') {
      if (now.picture) URL.revokeObjectURL(now.picture);
      return put({ picture: URL.createObjectURL(new Blob([data as ArrayBuffer], { type: 'image/jpeg' })) });
    }
    const m = JSON.parse(data);
    if (m.is === 'hello') {
      if (!secret) return send({ do: 'enter', id: kept!.id, proof: entering(kept!.key, m.challenge, kept!.id) });
      const nonce = toHex(crypto.getRandomValues(new Uint8Array(16)));
      const name = nameOfPhone();
      const mine = pairing(fromHex(secret), m.challenge, nonce, name);
      key = mine.key;
      put({ number: mine.number });
      send({ do: 'pair', nonce, name, proof: mine.proof });
    } else if (m.is === 'asking') put({ stage: 'asking' });
    else if (m.is === 'paired') localStorage.setItem(KEPT, JSON.stringify({ id: m.id, key }));
    else if (m.is === 'in') {
      tries = 0;
      put({ stage: 'in', view: m.state, layouts: m.layouts, clock: m.now - Date.now() });
      send({ do: 'show', parts: shows });
    } else if (m.is === 'state') put({ view: m.state, clock: m.now - Date.now() });
    else if (m.is === 'layouts') put({ layouts: m.layouts });
    else if (m.is === 'chat') put({ chat: m.lines });
    else if (m.is === 'done') { if (m.error) say(m.error); }
    else if (m.is === 'no') {
      if (m.why === 'wait') { tries = 9; return put({ why: 'Too many wrong tries. It goes on in half a minute.' }); }
      over = true;
      if (m.why === 'unknown') localStorage.removeItem(KEPT);
      put({ stage: 'new', why: WHY[m.why] ?? '' });
    }
  };
  own.onclose = () => {
    if (ws !== own) return;
    ws = null;
    if (now.picture) URL.revokeObjectURL(now.picture);
    put({ picture: undefined, ...(!over && { stage: 'away' as const }) });
    if (over) return;
    // A code that was not used yet is tried again. One that was used has given a key, or is refused.
    again = setTimeout(() => connect(secret && !key ? secret : null), Math.min(10000, 500 * 2 ** tries++));
  };
}

/** Does something in the studio. What does not work is told as a message. */
export function act(what: string, ...args: unknown[]) {
  if (now.stage !== 'in') return;
  navigator.vibrate?.(15);
  send({ do: 'act', n: ++acts, what, args });
}
/** Which parts are seen now. Pictures and chat come only for these. */
export function showing(parts: string[]) {
  if (parts.join() === shows.join()) return;
  shows = parts;
  send({ do: 'show', parts });
}
export function keepLayouts(layouts: DeskLayouts) { put({ layouts }); send({ do: 'layouts', layouts }); }

/** Begins with the code in the address when there is one. The address is cleaned, so the code does not stay in the list of visited pages. */
export function begin() {
  const start = () => { const secret = secretIn(location.hash); if (location.hash) history.replaceState(null, '', location.pathname); connect(secret); };
  start();
  addEventListener('hashchange', () => { if (secretIn(location.hash)) start(); });
  // A Wi-Fi that goes away says nothing. A desk that shows an old state is worse than one that says it is not connected.
  setInterval(() => { if (!ws) return; if (Date.now() - heard > QUIET && now.stage !== 'asking') { const own = ws; ws = null; own.close(); put({ stage: 'away' }); connect(); } else send({ do: 'still' }); }, ASK);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && now.stage === 'away') connect(); });
}
