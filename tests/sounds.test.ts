import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Media } from '../src/model/media.ts';
import * as P from '../src/model/project.ts';
import { type Credit, creditsOf, creditsText, fileName, isSoundPage, packSound, type PackLine, readFound, searchUrl, withCredits } from '../src/model/sounds.ts';

const PACK = JSON.parse(readFileSync(new URL('../src/data/soundPack.json', import.meta.url), 'utf8')) as PackLine[];
const raw = { id: 'abc', title: 'Rain, Moderate.wav', url: 'https://cdn.freesound.org/previews/1/1.mp3', foreign_landing_url: 'https://freesound.org/people/x/sounds/1', creator: 'Ines', license: 'by', license_version: '4.0', source: 'freesound', duration: 12500 };
const credit = (more: Partial<Credit> = {}): Credit => ({ title: 'Rain', by: 'Ines', licence: 'CC BY', version: '4.0', page: 'https://freesound.org/1', from: 'Freesound', ...more });
const file = (id: string, credits?: Credit[]) => ({ id, name: id, kind: 'audio', duration: 5, credits }) as unknown as Media;

test('starter pack: every line has its file, its maker and its page, and there is no file without a line', () => {
  assert.ok(PACK.length >= 20);
  const files = PACK.map((s) => `${s.id}.mp3`);
  assert.equal(new Set(files).size, files.length);
  assert.deepEqual(readdirSync(new URL('../public/sounds/', import.meta.url)).sort(), [...files].sort());
  for (const s of PACK) {
    assert.ok(s.by && s.seconds > 0.2 && isSoundPage(s.page), s.name);
    assert.ok(existsSync(new URL(`../public/${packSound(s).url}`, import.meta.url)));
  }
});

test('results: read, and refused with another licence, site or length', () => {
  const s = readFound(raw)!;
  assert.equal(s.name, 'Rain, Moderate');
  assert.equal(s.seconds, 12.5);
  assert.deepEqual(s.credit, credit({ title: 'Rain, Moderate.wav', page: raw.foreign_landing_url }));
  for (const bad of [{ license: 'by-nc' }, { license: 'by-sa' }, { source: 'other' }, { source: 'constructor' }, { url: 'http://cdn.freesound.org/1.mp3' }, { url: 'https://freesound.org.evil.com/1.mp3' }, { foreign_landing_url: 'javascript:alert(1)' }, { duration: 0 }, { id: undefined }]) assert.equal(readFound({ ...raw, ...bad }), null, JSON.stringify(bad));
  for (const bad of [null, 'x', 5, []]) assert.equal(readFound(bad), null);
});

test('search: asks only for licences that allow every use', () => {
  const all = new URL(searchUrl(' happy day ', 'all', false, 2)).searchParams;
  assert.deepEqual([all.get('q'), all.get('license'), all.get('page')], ['happy day', 'cc0,by', '2']);
  const free = new URL(searchUrl('x', 'music', true, 1)).searchParams;
  assert.deepEqual([free.get('license'), free.get('source')], ['cc0', 'jamendo']);
});

test('file names: safe, with the ending of the type', () => {
  const s = readFound({ ...raw, title: 'a/b: "c"?.wav' })!;
  assert.equal(fileName(s, 'audio/mpeg'), 'a b c.mp3');
  assert.equal(fileName(s, 'application/ogg'), 'a b c.ogg');
});

test('credits: only what is on the timeline, each once, the needed ones first', () => {
  const free = credit({ title: 'Bell', licence: 'CC0', version: '1.0', page: 'https://freesound.org/2' });
  const media = [file('a', [credit()]), file('b', [free]), file('c', [credit({ title: 'Unused', page: 'https://freesound.org/3' })]), file('own')];
  let p = P.newProject();
  for (const id of ['b', 'a', 'a', 'own']) p = P.placeItem(p, P.newItem({ type: 'audio', media: id, end: 2, source: 5 }));
  assert.deepEqual(creditsOf(p, media).map((c) => c.title), ['Rain', 'Bell']);
  const text = creditsText(creditsOf(p, media));
  assert.match(text, /"Rain" by Ines \(Freesound\), CC BY 4\.0\nhttps:\/\/freesound\.org\/1\nhttps:\/\/creativecommons\.org\/licenses\/by\/4\.0\//);
  assert.match(text, /publicdomain\/zero\/1\.0/);
  assert.match(text, /changed/);
  assert.equal(creditsText([]), '');
  // A clip made from others keeps all of them.
  assert.deepEqual(withCredits(media, 'own', ['a', 'b', undefined]).find((m) => m.id === 'own')!.credits, [credit(), free]);
  assert.equal(withCredits(media, 'a', ['own']), media);
});
