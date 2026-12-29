// Makes the starter pack of sounds again: public/sounds/*.mp3 and src/data/soundPack.json. Run: node scripts/make-sound-pack.mjs
// Every file comes from Wikimedia Commons. The script stops when Commons does not say CC0 for one of them.
// Files that are there already are kept: delete one to make it again. Needs the internet and ffmpeg. The app itself never runs this.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** File on Commons, name in the app, group, and for long ones where the part begins and how long it is. */
const PACK = [
  ['Door knocker audio.ogg', 'Door knocker', 'Things'],
  ['Knock on door.wav', 'Knock on a door', 'Things'],
  ['Door open.wav', 'Door opens', 'Things'],
  ['Sound Effect - Door Bell.ogg', 'Doorbell', 'Things'],
  ['Bicycle-bell-1.wav', 'Bicycle bell', 'Things'],
  ['Bell-ring.flac', 'Bell rings', 'Things'],
  ['Typing - Model M 1986.ogg', 'Typing', 'Things'],
  ['1997AccordSE enginestart.ogg', 'Car starts', 'Things'],
  ['Tools Ratchet.ogg', 'Ratchet', 'Things', 0, 8],
  ['Heart Monitor Beep--freesound.org.oga', 'Heart monitor', 'Things', 0, 12],
  ['277021 sandermotions applause-2.wav', 'Short applause', 'People'],
  ['Sound Effects - Applause after a concert.ogg', 'Concert applause', 'People', 5, 20],
  ['211146 unfa another-crowd.flac', 'Crowd talks', 'People', 5, 30],
  ['Cartoon Laugh.ogg', 'Cartoon laugh', 'People', 0, 8],
  ['Ba dum bum stings.ogg', 'Ba dum tss', 'People'],
  ['Common blackbird singing denoised.flac', 'Blackbird', 'Nature'],
  ['Meow of a Siamese cat - freemaster2.wav', 'Cat meows', 'Nature'],
  ['Light Rain Distant Thunder July 5th 2016.wav', 'Rain and thunder', 'Nature', 10, 40],
  ['433589 jackthemurray stream-river-water-up-close.wav', 'River', 'Nature', 5, 30],
  ['Fire Crackle.wav', 'Fire', 'Nature'],
  ['Sonido ciudad fondo largo.wav', 'City', 'Nature', 5, 30],
  ['Monplaisir - 01 - Bird.ogg', 'Bird', 'Songs'],
  ['Monplaisir - 14 - Head explosion.ogg', 'Head explosion', 'Songs'],
  ['Loyalty Freak Music - Monster Parade.ogg', 'Monster Parade', 'Songs'],
  ['Loyalty Freak Music - 08 - Beach.ogg', 'Beach', 'Songs'],
  ['Loyalty Freak Music - 08 - Yippee .ogg', 'Yippee', 'Songs'],
  ['Loyalty Freak Music - 04 - Love Her.ogg', 'Love Her', 'Songs'],
];
const ROOT = join(import.meta.dirname, '..');
const OUT = join(ROOT, 'public', 'sounds');
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function get(url) {
  for (let go = 0; go < 6; go++) {
    const answer = await fetch(url, { headers: { 'User-Agent': 'sound-pack/1.0' } });
    if (answer.ok) return answer;
    if (answer.status !== 429 && answer.status < 500) throw new Error(`${answer.status} for ${url}`);
    const asked = Number(answer.headers.get('retry-after')) || 0;
    if (asked > 60) throw new Error(`Commons asks to wait. Run this again in ${Math.ceil(asked / 60)} minutes, it goes on where it stopped`);
    await wait(1000 * Math.max(asked, 5 * (go + 1)));
  }
  throw new Error(`Too busy: ${url}`);
}
/** Text of a field that can hold HTML. */
const plain = (html = '') => html.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, ' ').trim();
const run = (tool, args) => {
  const { status, stdout, stderr } = spawnSync(tool, args, { encoding: 'utf8' });
  if (status !== 0) throw new Error(`${tool}: ${stderr}`);
  return `${stdout}${stderr}`;
};

const params = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', prop: 'imageinfo', iiprop: 'url|user|extmetadata', iiextmetadatafilter: 'License|Artist', titles: PACK.map(([file]) => `File:${file}`).join('|') });
const { query } = await (await get(`https://commons.wikimedia.org/w/api.php?${params}`)).json();
const real = (title) => query.normalized?.find((n) => n.from === title)?.to ?? title;
const pages = new Map(query.pages.map((p) => [p.title, p]));

mkdirSync(OUT, { recursive: true });
const temp = mkdtempSync(join(tmpdir(), 'sound-pack-'));
const list = [];
try {
  for (const [file, name, group, from = 0, length] of PACK) {
    const info = pages.get(real(`File:${file}`))?.imageinfo?.[0];
    if (!info) throw new Error(`Not on Commons: ${file}`);
    const licence = info.extmetadata.License?.value;
    if (licence !== 'cc0') throw new Error(`"${file}" is not CC0 but ${licence}`);
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const out = join(OUT, `${id}.mp3`);
    const by = plain(info.extmetadata.Artist?.value).replace(/^https?:.*\/people\/([^/]+).*$/, '$1').slice(0, 60) || info.user;
    const lengthOf = (path) => Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path]));
    const note = () => list.push({ id, name, group, seconds: Math.round(lengthOf(out) * 10) / 10, by, page: info.descriptionurl });
    if (existsSync(out)) { note(); continue; }
    const raw = join(temp, id);
    writeFileSync(raw, new Uint8Array(await (await get(info.url)).arrayBuffer()));
    const full = lengthOf(raw);
    const seconds = Math.min(length ?? full, full - from);
    // Its loudest place ends at -3 dB, so all of them are about as loud and none is distorted.
    const top = Number(/max_volume: (-?[\d.]+) dB/.exec(run('ffmpeg', ['-hide_banner', '-ss', String(from), '-t', String(seconds), '-i', raw, '-map', '0:a:0', '-af', 'volumedetect', '-f', 'null', '-']))[1]);
    const cut = length ? `,afade=t=in:d=0.3,afade=t=out:st=${(seconds - 1).toFixed(2)}:d=1` : '';
    run('ffmpeg', ['-v', 'error', '-y', '-ss', String(from), '-t', String(seconds), '-i', raw, '-map', '0:a:0', '-map_metadata', '-1', '-af', `volume=${(-3 - top).toFixed(1)}dB${cut}`, '-ar', '44100', '-ac', '2', '-codec:a', 'libmp3lame', '-q:a', '5', out]);
    note();
    console.log(`${name}: ${seconds.toFixed(1)} s, ${Math.round(statSync(out).size / 1024)} KB, was ${top} dB, by ${by}`);
    await wait(5000);
  }
} finally {
  // Also when it stopped early: the list always names exactly the files that are there.
  writeFileSync(join(ROOT, 'src', 'data', 'soundPack.json'), `${JSON.stringify(list, null, 1)}\n`);
  rmSync(temp, { recursive: true, force: true });
}
