// What a phone is used for in the record view.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canUse, cleanUse, usedAs } from '../src/features/record/phoneUse.ts';

const phone = { id: 'phone:1', picture: true, sound: true };
test('a phone gives its video, its audio, or both', () => {
  assert.deepEqual(usedAs(phone, 'both'), phone);
  assert.deepEqual(usedAs(phone, 'video'), { ...phone, sound: false });
  assert.deepEqual(usedAs(phone, 'audio'), { ...phone, picture: false });
});
test('a phone without a picture is only for sound', () => {
  assert.equal(canUse({ picture: false }, 'video'), false);
  assert.equal(canUse({ picture: false }, 'audio'), true);
  assert.equal(usedAs({ picture: false, sound: true }, 'both').picture, false);
});
test('a broken choice becomes both', () => { assert.equal(cleanUse('x'), 'both'); assert.equal(cleanUse('audio'), 'audio'); });
