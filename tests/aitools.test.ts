import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fits, TOOLS, toolOf } from '../src/features/aitools/tools.ts';

test('the home page has five AI tools', () => {
  assert.deepEqual(TOOLS.map((t) => t.id), ['voice', 'captions', 'cutout', 'clean', 'dub']);
});

test('a video tool takes only videos', () => {
  assert.equal(fits(toolOf('cutout'), { name: 'a.mp4', type: '' }), true);
  assert.equal(fits(toolOf('cutout'), { name: 'a.mp3', type: 'audio/mpeg' }), false);
});

test('captions and clean voice take sound too', () => {
  assert.equal(fits(toolOf('captions'), { name: 'talk.wav', type: '' }), true);
  assert.equal(fits(toolOf('clean'), { name: 'notes.txt', type: 'text/plain' }), false);
});
