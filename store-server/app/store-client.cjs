// Talks to the plugin store (store-server/). It has no part of Electron in it, so it can be tested alone.
// Nothing from the store is believed: every field of the list is checked, and a file must have the size and the SHA-256 sum that the list gave.
const crypto = require('node:crypto');
const { MOST_BYTES } = require('./plugin-zip.cjs');

/** The store on this computer, until there is one on the internet. */
const NORMAL = 'http://127.0.0.1:4610';
const WAIT = 15000; // ms for a list
const WAIT_FILE = 180000; // ms for a file
const MOST_LIST = 2e6; // bytes of a list
const ID = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;
const VERSION = /^\d+\.\d+\.\d+$/;
const SUM = /^[0-9a-f]{64}$/;
const KINDS = ['effects', 'moves', 'looks', 'sounds', 'sources', 'panels', 'platforms'];
const PLACES = ['record', 'edit'];
const HERE = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** The address of a store, as people typed it. Without https a stranger in the network could change a plugin, so http is for this computer only. */
function readAddress(text) {
  let url;
  try { url = new URL(String(text ?? '').trim()); } catch { return { error: 'This is not an address. It looks like https://store.example.com' }; }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && HERE.has(url.hostname))) return { error: 'The address must begin with https://. Only a store on this computer may use http://' };
  if (url.username || url.password || url.search || url.hash) return { error: 'The address may have a name and a path only, as https://store.example.com' };
  return { value: `${url.origin}${url.pathname.replace(/\/+$/, '')}` };
}

const text = (v, most) => (typeof v === 'string' ? v.slice(0, most) : '');
const whole = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
/** One plugin of a list, with only the fields that the app knows. Null when it cannot be used. */
function cleanPlugin(raw) {
  if (!raw || typeof raw !== 'object' || !ID.test(raw.id ?? '') || raw.id.length > 80 || !VERSION.test(raw.version ?? '') || !SUM.test(raw.sha256 ?? '') || !text(raw.name, 60).trim()) return null;
  const places = Array.isArray(raw.places) ? PLACES.filter((p) => raw.places.includes(p)) : [];
  if (!places.length) return null;
  return {
    id: raw.id, name: text(raw.name, 60), by: text(raw.by, 60), about: text(raw.about, 300), version: raw.version, api: whole(raw.api), places, full: raw.full === true,
    count: Object.fromEntries(KINDS.map((k) => [k, whole(raw.count?.[k])])), size: whole(raw.size), sha256: raw.sha256, downloads: whole(raw.downloads), updatedAt: text(raw.updatedAt, 40),
  };
}

/** Reads at most `most` bytes of an answer. Null when there are more. */
async function bytesOf(answer, most) {
  const parts = [];
  let size = 0;
  for await (const part of answer.body ?? []) {
    size += part.length;
    if (size > most) { await answer.body.cancel().catch(() => {}); return null; }
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** `fetch` is the one of Electron in the app, and one of the test in a test. Every function answers { value } or { error } with a text for people. */
function storeClient(fetch) {
  const ask = async (address, path, wait) => {
    let answer;
    try { answer = await fetch(`${address}${path}`, { redirect: 'error', signal: AbortSignal.timeout(wait), headers: { accept: 'application/json, application/zip' } }); } catch {
      return { error: 'The plugin store does not answer. Check your internet, or the address of the store in the settings' };
    }
    if (answer.ok) return { value: answer };
    const said = await bytesOf(answer, 10000).then((b) => JSON.parse(b.toString('utf8')), () => null).catch(() => null);
    if (answer.status === 404) return { error: 'This plugin is not in the store any more' };
    return { error: typeof said?.error === 'string' ? `The plugin store says: ${said.error.slice(0, 300)}` : `The plugin store answered with the error ${answer.status}` };
  };
  const json = async (address, path) => {
    const answer = await ask(address, path, WAIT);
    if (answer.error) return answer;
    try {
      const bytes = await bytesOf(answer.value, MOST_LIST);
      if (!bytes) throw new Error('too long');
      return { value: JSON.parse(bytes.toString('utf8')) };
    } catch { return { error: 'The answer of the plugin store cannot be read. Is the address of the store right?' }; }
  };

  return {
    /** `query`: search, place, ids, page, limit. */
    async list(address, query = {}) {
      const params = new URLSearchParams();
      if (typeof query.search === 'string' && query.search.trim()) params.set('search', query.search.trim().slice(0, 60));
      if (PLACES.includes(query.place)) params.set('place', query.place);
      if (Array.isArray(query.ids)) params.set('ids', query.ids.filter((id) => ID.test(id)).slice(0, 100).join(','));
      params.set('page', String(Math.min(10000, Math.max(1, Math.round(query.page) || 1))));
      params.set('limit', String(Math.min(50, Math.max(1, Math.round(query.limit) || 24))));
      const got = await json(address, `/v1/plugins?${params}`);
      if (got.error) return got;
      if (!Array.isArray(got.value?.items)) return { error: 'The answer of the plugin store cannot be read. Is the address of the store right?' };
      const items = got.value.items.map(cleanPlugin).filter(Boolean);
      return { value: { items, total: Math.max(whole(got.value.total), items.length), page: whole(got.value.page) || 1, limit: whole(got.value.limit) || items.length } };
    },

    /** The bytes of one version, after its size and its sum were found right. */
    async file(address, id, version) {
      if (!ID.test(id ?? '') || !VERSION.test(version ?? '')) return { error: 'This is not a plugin of the store' };
      const got = await json(address, `/v1/plugins/${id}`);
      if (got.error) return got;
      const listed = Array.isArray(got.value?.versions) ? got.value.versions.find((v) => v?.version === version) : null;
      if (!listed || !SUM.test(listed.sha256 ?? '') || !Number.isSafeInteger(listed.size) || listed.size <= 0) return { error: `Version ${version} is not in the store any more` };
      if (listed.size > MOST_BYTES) return { error: 'The plugin is too large' };
      const answer = await ask(address, `/v1/plugins/${id}/versions/${version}/file`, WAIT_FILE);
      if (answer.error) return answer;
      let bytes;
      try { bytes = await bytesOf(answer.value, listed.size); } catch { return { error: 'The download stopped in the middle. Try again' }; }
      if (!bytes || bytes.length !== listed.size || crypto.createHash('sha256').update(bytes).digest('hex') !== listed.sha256) return { error: 'The file is not the one that the store listed, so it was not installed. Try again' };
      return { value: bytes };
    },
  };
}

module.exports = { NORMAL, readAddress, cleanPlugin, storeClient };
