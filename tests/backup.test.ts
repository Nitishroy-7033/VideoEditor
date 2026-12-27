import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packBackup, unpackBackup } from '../src/model/backup.ts';
import { newProject } from '../src/model/project.ts';
import { crc32, readZip, writeZip } from '../src/model/zip.ts';

const join = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

test('crc32 matches the known value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('a zip gives back the same files and names', () => {
  const files = [{ name: 'a.txt', data: new TextEncoder().encode('hello') }, { name: 'media/ü 1', data: new Uint8Array([0, 1, 2, 255]) }, { name: 'empty', data: new Uint8Array() }];
  const back = readZip(join(writeZip(files)));
  assert.deepEqual(back.map((f) => f.name), files.map((f) => f.name));
  back.forEach((f, i) => assert.deepEqual([...f.data], [...files[i].data]));
});

test('a backup keeps the project and its files, under a new id', () => {
  const project = newProject('Trip');
  const media = [{ id: 'm1', name: 'clip.mp4', kind: 'video' as const, duration: 2, width: 4, height: 4, frames: [], peaks: [] }, { id: 'm2', name: 'gone.mp3', kind: 'audio' as const, duration: 1, width: 0, height: 0, frames: [], peaks: [] }];
  const saved = { id: project.id, name: 'Trip', changed: 1, project, media };
  const { saved: back, files } = unpackBackup(join(packBackup(saved, new Map([['m1', new Uint8Array([9, 8, 7])]]))));
  assert.notEqual(back.id, project.id);
  assert.equal(back.project.id, back.id);
  assert.equal(back.name, 'Trip');
  assert.deepEqual(back.media.map((m) => m.id), ['m1', 'm2']);
  assert.deepEqual([...files.get('m1')!], [9, 8, 7]);
  assert.equal(files.has('m2'), false);
});

test('a file that is not a backup is refused', () => {
  assert.throws(() => unpackBackup(new TextEncoder().encode('just text')), /not a backup/);
  assert.throws(() => unpackBackup(join(writeZip([{ name: 'x', data: new Uint8Array(1) }]))), /not a project backup/);
});
