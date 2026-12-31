import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSettings } from '../src/model/settings.ts';

test('the old soft preview default becomes 1080p once, a later choice of 720p stays', () => {
  assert.equal(cleanSettings({ version: 2, previewShort: 720 }).previewShort, 1080);
  assert.equal(cleanSettings({ version: 2, previewShort: 480 }).previewShort, 480);
  assert.equal(cleanSettings({ version: 3, previewShort: 720 }).previewShort, 720);
});
