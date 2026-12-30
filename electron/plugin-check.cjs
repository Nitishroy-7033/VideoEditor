// Reads the plugin.json of a plugin and says in plain words what is wrong with it. These are the only checks: the page trusts what comes out of here.
const { readServer } = require('./rtmp.cjs');

/** The rules for plugins that this app knows. */
const API = 1;
const PLUGIN = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/; // it is also the name of a place in an address, where a part cannot be a number
const THING = /^[a-z0-9][a-z0-9-]{0,39}$/;
const KEY = /^[a-z][a-zA-Z0-9]{0,23}$/;
/** Names that a shader has already. A value with one of these would break it. */
const TAKEN = new Set(('id kind off amount image around a full pixel px time place bend fringe dark people person next k v color here raw at turned grey from to main toLight fromLight '
  + 'in out inout uniform const float int uint bool vec2 vec3 vec4 mat2 mat3 mat4 if else for while do return discard break continue switch case default struct precision highp mediump lowp sampler2D texture smooth flat sample '
  + 'sin cos tan abs sign floor ceil fract mod min max clamp mix step smoothstep length distance dot cross normalize pow exp log sqrt radians degrees true false void layout').split(' '));
/** These have a meaning of their own: a place, a size and an angle, as in the effects of the app. */
const PARTS = new Set(['x', 'y', 'size']);
const LISTS = { effects: 40, moves: 60, looks: 100, sounds: 40, sources: 20, platforms: 20, panels: 10, parts: 5 };
/** Parts of the app that are only there while a plugin with them is on. */
const PARTS_OF_APP = new Set(['formats']);

const isText = (v, most) => typeof v === 'string' && !!v.trim() && v.length <= most;
/** A path inside the folder, with / between its parts. Null when it leaves the folder or is a strange one. */
function insidePath(file) {
  if (typeof file !== 'string' || !file || file.length > 300) return null;
  const parts = file.replace(/^\.\//, '').split('/');
  return parts.every((p) => p && p !== '.' && p !== '..' && !/[\\:*?"<>|\x00-\x1f]/.test(p) && !/[. ]$/.test(p)) ? parts.join('/') : null;
}

/** `off` in plugin.json: it begins switched off. `hasFile` says whether a file is in the plugin. `errors` is empty when everything is good, and only then there is a `plugin`. */
function checkPlugin(raw, hasFile) {
  const errors = [];
  const bad = (text) => { errors.push(text); return null; };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { plugin: null, errors: ['plugin.json is not a list of fields in { }'] };
  if (raw.api !== API) bad(raw.api > API ? `It is made for a newer OneClick (rules ${raw.api}, this app knows ${API}). Update the app` : `"api" must be ${API}`);
  if (!PLUGIN.test(raw.id ?? '') || raw.id.length > 80) bad('"id" must be like "yourname.glow-pack": small letters, numbers and -, with a dot, and each part begins with a letter');
  if (!isText(raw.name, 60)) bad('"name" is missing or longer than 60 letters');
  if (!/^\d+\.\d+\.\d+$/.test(raw.version ?? '')) bad('"version" must be like "1.0.0"');

  const file = (where, name, endings) => {
    const p = insidePath(name);
    if (!p) return bad(`${where}: "${name}" is not a path inside the plugin`);
    if (endings && !endings.some((e) => p.toLowerCase().endsWith(e))) return bad(`${where}: "${p}" must end with ${endings.join(' or ')}`);
    return hasFile(p) ? p : bad(`${where}: the file "${p}" is not there`);
  };
  const values = (where, list) => {
    if (list === undefined) return [];
    if (!Array.isArray(list) || list.length > 24) { bad(`${where}: "values" must be a list of at most 24`); return []; }
    const seen = new Set();
    return list.flatMap((v) => {
      const at = `${where}, value "${v?.key}"`;
      if (!KEY.test(v?.key ?? '')) { bad(`${at}: "key" must be one word that begins with a small letter`); return []; }
      if (TAKEN.has(v.key)) { bad(`${at}: this name is used by OneClick or by the shader language. Choose another one`); return []; }
      if (seen.has(v.key)) { bad(`${at}: it is there twice`); return []; }
      seen.add(v.key);
      if (![v.min, v.max, v.normal].every(Number.isFinite) || v.min >= v.max || v.normal < v.min || v.normal > v.max) { bad(`${at}: "min", "max" and "normal" must be numbers, with "normal" between the other two`); return []; }
      const part = PARTS.has(v.key);
      if (part && (v.min < 0 || v.max > 100)) { bad(`${at}: x, y and size go from 0 to 100`); return []; }
      // Kept from 0 to 1 and shown from 0 to 100, as those of the app.
      return [{ key: v.key, label: isText(v.label, 40) ? v.label : v.key, min: v.min, max: v.max, normal: part ? v.normal / 100 : v.normal, ...(part && { part: true }) }];
    });
  };
  const amount = (where, v) => (v === undefined ? {} : Number.isFinite(v) && Math.abs(v) <= 100 ? { amount: v } : bad(`${where}: "amount" goes from 0 to 100`) ?? {});

  const known = {
    effects: (x, at) => ({ group: isText(x.group, 30) ? x.group : 'Plugins', file: file(at, x.shader, ['.frag', '.glsl']), values: values(at, x.values), ...amount(at, x.amount), ...(x.both === true && { both: true }), ...(x.people === true && { people: true }) }),
    moves: (x, at) => ({ file: file(at, x.shader, ['.frag', '.glsl']) }),
    looks: (x, at) => ({ file: file(at, x.file, ['.cube']), kind: ['log', 'technical'].includes(x.kind) ? x.kind : 'creative' }),
    sounds: (x, at) => ({ file: file(at, x.worklet, ['.js', '.mjs']), values: values(at, x.values), ...amount(at, x.amount) }),
    sources: (x, at) => ({ file: file(at, x.page, ['.html']) }),
    panels: (x, at) => ({ file: file(at, x.page, ['.html']) }),
    parts: (x, at) => { if (!PARTS_OF_APP.has(x.id)) bad(`${at}: the app has no part "${x.id}"`); return {}; },
    platforms: (x, at) => {
      if (!isText(x.server, 500) || !readServer(x.server)) bad(`${at}: "server" must begin with rtmp:// or rtmps://`);
      const mbit = x.maxMbit ?? 6;
      const tallest = x.tallest ?? 1080;
      if (!(mbit >= 0.5 && mbit <= 51)) bad(`${at}: "maxMbit" goes from 0.5 to 51`);
      if (![720, 1080, 1440, 2160].includes(tallest)) bad(`${at}: "tallest" is 720, 1080, 1440 or 2160`);
      return { server: x.server, mbit, tallest, help: isText(x.help, 300) ? x.help : '' };
    },
  };
  const things = {};
  for (const [list, most] of Object.entries(LISTS)) {
    const all = raw[list] ?? [];
    if (!Array.isArray(all) || all.length > most) { bad(`"${list}" must be a list of at most ${most}`); things[list] = []; continue; }
    const seen = new Set();
    things[list] = all.flatMap((x, i) => {
      // A look may go without an id: its name is good enough.
      const id = x?.id ?? (list === 'looks' && typeof x?.name === 'string' ? x.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) : undefined);
      const at = `${list} ${i + 1}${id ? ` (${id})` : ''}`;
      if (!THING.test(id ?? '')) { bad(`${at}: "id" must have small letters, numbers and - only`); return []; }
      if (seen.has(id)) { bad(`${at}: this id is there twice`); return []; }
      seen.add(id);
      if (!isText(x.name, 40)) { bad(`${at}: "name" is missing or longer than 40 letters`); return []; }
      return [{ id: `${raw.id}/${id}`, name: x.name.trim(), ...known[list](x, at) }];
    });
  }
  const main = raw.main === undefined ? null : file('main', raw.main, ['.cjs', '.js']);
  const icon = raw.icon === undefined ? null : file('icon', raw.icon, ['.svg', '.png']);
  if (!main && raw.main === undefined && !Object.values(things).some((l) => l.length) && !errors.length) bad('It adds nothing. Give it an effect, a move, a look, a sound, a source, a platform, a panel or a program');
  if (errors.length) return { plugin: null, errors };
  return { plugin: { id: raw.id, name: raw.name.trim(), version: raw.version, by: isText(raw.by, 60) ? raw.by : '', about: isText(raw.about, 300) ? raw.about : '', icon, main, off: raw.off === true, ...things }, errors };
}
/** Where a checked plugin can work. Everything works while recording. Only pictures and sound also work while editing. */
const placesOf = (plugin) => ['record', ...(['effects', 'moves', 'looks', 'sounds'].some((list) => plugin[list].length) ? ['edit'] : [])];

module.exports = { API, checkPlugin, insidePath, placesOf };
