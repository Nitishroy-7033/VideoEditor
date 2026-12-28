import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIONS, actionFor, cleanSettings, comboOf, DEFAULTS, keyOf, setActionKey } from '../src/model/settings.ts';

const press = (key: string, mods: { ctrl?: boolean; shift?: boolean; alt?: boolean } = {}) =>
  comboOf({ key, ctrlKey: !!mods.ctrl, metaKey: false, altKey: !!mods.alt, shiftKey: !!mods.shift });

test('settings: good values stay, bad ones become normal', () => {
  assert.deepEqual(cleanSettings(null), DEFAULTS);
  const s = cleanSettings({ accent: '#112233', tone: 'pink', size: 999, volume: 7, snap: 'yes', snapPixels: 12, ratio: '1:1', font: '"><x', extra: 1, keys: { play: 'P', nothing: 'X', split: 4 } });
  assert.deepEqual(s, { ...DEFAULTS, accent: '#112233', volume: 1, snapPixels: 12, ratio: '1:1', keys: { play: 'P' } });
  assert.deepEqual(cleanSettings(JSON.parse(JSON.stringify(s))), s);
});

test('settings: the old normal color becomes the new one, a chosen one stays', () => {
  assert.equal(cleanSettings({ accent: '#FF7A3D' }).accent, DEFAULTS.accent);
  assert.equal(cleanSettings({ accent: '#4D9FFF' }).accent, '#4D9FFF');
  assert.equal(cleanSettings({ ...DEFAULTS, accent: '#FF7A3D' }).accent, '#FF7A3D');
});

test('settings: keys as text', () => {
  assert.equal(press('s'), 'S');
  assert.equal(press('Z', { ctrl: true, shift: true }), 'Ctrl+Shift+Z');
  assert.equal(press('+', { shift: true }), '+');
  assert.equal(press('ArrowLeft', { shift: true }), 'Shift+Left');
  assert.equal(press(' '), 'Space');
  assert.equal(press('Shift', { shift: true }), null);
});

test('settings: every normal key belongs to one action', () => {
  assert.equal(new Set(ACTIONS.map((a) => a.key)).size, ACTIONS.length);
  for (const a of ACTIONS) assert.equal(actionFor({}, a.key), a.id);
  assert.equal(actionFor({}, 'Backspace'), 'deleteGap');
  assert.equal(actionFor({}, 'Delete'), 'delete');
  assert.equal(actionFor({}, 'Shift+Delete'), 'deleteGap');
  assert.equal(actionFor({}, '='), 'zoomIn');
});

test('settings: a key can be given to another action', () => {
  const [keys, lost] = setActionKey({}, 'split', 'M');
  assert.equal(lost, 'Marker');
  assert.equal(actionFor(keys, 'M'), 'split');
  assert.equal(actionFor(keys, 'S'), undefined);
  assert.equal(keyOf(keys, 'marker'), '');
  const [back] = setActionKey(keys, 'split', 'S');
  assert.deepEqual(back, { marker: '' });
  assert.deepEqual(setActionKey(back, 'marker', 'M')[0], {});
  // A second key gives way to a chosen one.
  assert.equal(actionFor(setActionKey({}, 'marker', 'Backspace')[0], 'Backspace'), 'marker');
});
