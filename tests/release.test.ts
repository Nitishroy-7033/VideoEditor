import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error a script without types
import { nextVersion } from '../scripts/next-version.mjs';

test('release: one patch above the newest tag, sorted as numbers', () => {
  assert.equal(nextVersion({ own: '1.0.0', all: ['v1.0.0'] }), '1.0.1');
  assert.equal(nextVersion({ own: '1.0.0', all: ['v1.0.9', 'v1.0.10', 'v1.0.2'] }), '1.0.11');
});
test('release: a higher version in package.json wins', () => {
  assert.equal(nextVersion({ own: '1.1.0', all: ['v1.0.7'] }), '1.1.0');
  assert.equal(nextVersion({ own: '1.1.0', all: ['v1.0.7', 'v1.1.0'] }), '1.1.1');
});
test('release: the first one takes package.json, and other tags do not count', () => {
  assert.equal(nextVersion({ own: '0.3.0', all: ['', 'before-move', 'v2-old'] }), '0.3.0');
});
test('release: a commit keeps the version it has', () => {
  assert.equal(nextVersion({ own: '1.0.0', here: ['v1.0.4'], all: ['v1.0.4', 'v1.0.5'] }), '1.0.4');
});
test('release: a pushed tag is the version, and has to be one', () => {
  assert.equal(nextVersion({ own: '1.0.0', tag: 'v1.2.0', all: ['v1.2.0'] }), '1.2.0');
  assert.throws(() => nextVersion({ own: '1.0.0', tag: 'vnext' }));
});
