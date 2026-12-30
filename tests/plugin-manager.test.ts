// The plugin manager: which plugins it shows, how it writes them, and which plugins a workspace offers.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { countText, fits, iconOf, switched } from '../src/features/plugins/manager.ts';
import { allEffects, allMoves } from '../src/model/effects.ts';
import { plugLooks } from '../src/model/lut.ts';
import { isOffered, offered, plug, plugged, setPlace, setPlaces, type PluginEffect, type PluginLook, type PluginMove, type PluginPage } from '../src/model/plugins.ts';
import type { Place, PluginThings } from '../src/platform/desktop.ts';

const { placesOf } = createRequire(import.meta.url)('../electron/plugin-check.cjs');

test('the search looks at the name and the text, and the workspace at where a plugin can work', () => {
  const looks = { name: 'Look pack', about: 'Four looks for the colors', can: ['record', 'edit'] as Place[] };
  const deck = { name: 'Scene deck', about: 'Large buttons', can: ['record'] as Place[] };
  assert.equal(fits(looks, '', 'all'), true);
  assert.equal(fits(looks, '  COLORS ', 'edit'), true);
  assert.equal(fits(looks, 'deck', 'all'), false);
  assert.equal(fits(deck, '', 'edit'), false);
  assert.equal(fits(deck, 'buttons', 'record'), true);
});

test('a plugin is written for people: what it adds, its icon and its places', () => {
  const none = { effects: [], moves: [], looks: [], sounds: [], sources: [], panels: [], platforms: [], parts: [] };
  const things = (more: object) => ({ ...none, ...more }) as unknown as PluginThings;
  assert.equal(countText(things({ looks: [{}, {}, {}, {}] })), '4 looks');
  assert.equal(countText(things({ sources: [{}], panels: [{}] })), '1 source, 1 panel');
  assert.equal(countText(things({})), '');
  assert.equal(iconOf(things({ platforms: [{}] })), 'live');
  assert.equal(iconOf(things({})), 'plugin');
  assert.equal(iconOf(null), 'plugin');
  assert.deepEqual(switched(['edit'], 'record', true), ['record', 'edit']);
  assert.deepEqual(switched(['record', 'edit'], 'record', false), ['edit']);
  assert.deepEqual(switched(['edit'], 'edit', false), []);
});

test('where a plugin can work comes from what it has', () => {
  const none = { effects: [], moves: [], looks: [], sounds: [], sources: [], panels: [], platforms: [], parts: [], main: null };
  assert.deepEqual(placesOf({ ...none, effects: [{}] }), ['record', 'edit']);
  assert.deepEqual(placesOf({ ...none, sounds: [{}], sources: [{}] }), ['record', 'edit']);
  assert.deepEqual(placesOf({ ...none, panels: [{}], platforms: [{}] }), ['record']);
  assert.deepEqual(placesOf({ ...none, main: 'main.cjs' }), ['record']);
});

/* ---------- Which plugins a workspace offers ---------- */

test('a workspace offers the plugins that are used in it, and every clip still finds its plugin', () => {
  const added = (plugin: string, id: string) => ({ id: `${plugin}/${id}`, name: `${id} of ${plugin}`, plugin, pluginName: plugin, stamp: 1 });
  const effect = (plugin: string): PluginEffect => ({ ...added(plugin, 'fx'), group: 'Test', amount: 50, code: '' } as PluginEffect);
  const move = (plugin: string): PluginMove => ({ ...added(plugin, 'move'), code: '' });
  const look = (plugin: string): PluginLook => ({ ...added(plugin, 'look'), lut: { size: 2, data: new Float32Array(24) } as PluginLook['lut'], kind: 'creative' });
  const page = (plugin: string): PluginPage => ({ ...added(plugin, 'page'), url: `plugin://${plugin}/page.html` });
  for (const id of ['only.edit', 'only.record', 'in.both']) plug(id, { effects: [effect(id)], moves: [move(id)], looks: [look(id)], sources: [page(id)] });
  try {
    setPlaces(new Map([['only.edit', ['edit']], ['only.record', ['record']], ['in.both', ['record', 'edit']]]));
    const mine = (list: { id: string }[]) => list.map((x) => x.id.split('/')[0]).filter((id) => ['only.edit', 'only.record', 'in.both'].includes(id)).sort();

    setPlace('edit');
    assert.deepEqual(mine(offered('effects')), ['in.both', 'only.edit']);
    assert.deepEqual(mine(allEffects()), ['in.both', 'only.edit']);
    assert.deepEqual(mine(allMoves()), ['in.both', 'only.edit']);
    assert.deepEqual(mine(plugLooks()), ['in.both', 'only.edit']);
    assert.equal(isOffered('only.record'), false);
    // The transition that a clip has stays in its list with its own name, also when its plugin is for recording.
    assert.deepEqual(allMoves('only.record/move').at(-1), { id: 'only.record/move', name: 'move of only.record' });
    assert.equal(allMoves('gone.plugin/move').at(-1)!.name, 'Plugin missing: gone.plugin/move');

    setPlace('record');
    assert.deepEqual(mine(offered('effects')), ['in.both', 'only.record']);
    assert.deepEqual(mine(offered('sources')), ['in.both', 'only.record']);
    assert.deepEqual(mine(allEffects()), ['in.both', 'only.record']);

    // Drawing never asks for the workspace: everything that is loaded is found.
    assert.equal(plugged.effects.has('only.edit/fx'), true);
    assert.equal(plugged.looks.has('only.edit/look'), true);

    // A plugin that the list of places does not know is offered everywhere, as in the browser and in tests.
    setPlaces(new Map());
    assert.deepEqual(mine(offered('effects')), ['in.both', 'only.edit', 'only.record']);
  } finally {
    for (const id of ['only.edit', 'only.record', 'in.both']) plug(id);
    setPlaces(new Map());
    setPlace('edit');
  }
});

test('a change of the places tells the screens, and the same places do not', () => {
  let told = 0;
  const places = () => new Map<string, ('record' | 'edit')[]>([['a.b', ['edit']]]);
  setPlaces(places());
  // onPlugins is used by the screens; the version number is what they compare.
  return import('../src/model/plugins.ts').then(({ onPlugins }) => {
    const stop = onPlugins(() => { told++; });
    setPlaces(places());
    assert.equal(told, 0);
    setPlaces(new Map([['a.b', ['record', 'edit']]]));
    assert.equal(told, 1);
    setPlaces(new Map());
    assert.equal(told, 2);
    stop();
  });
});
