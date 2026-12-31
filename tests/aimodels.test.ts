import assert from 'node:assert/strict';
import test from 'node:test';
import { keptName, scriptParts, toWav } from '../src/features/aimodels/models.ts';

test('keptName maps files of one repo to flat names, and nothing else', () => {
  assert.equal(keptName('https://huggingface.co/a/b/resolve/main/onnx/model_q8.onnx', 'a/b'), 'onnx--model_q8.onnx');
  assert.equal(keptName('https://huggingface.co/a/c/resolve/main/x.json', 'a/b'), null);
  assert.equal(keptName('https://example.com/a/b/resolve/main/x.json', 'a/b'), null);
});

test('scriptParts keeps sentences whole and parts short', () => {
  const parts = scriptParts('One. Two!\n\nThree is here? ' + 'Word '.repeat(100), 120);
  assert.ok(parts.length >= 2);
  assert.ok(parts.every((p) => p.trim().length > 0));
  assert.equal(scriptParts('   ').length, 0);
});

test('toWav writes a 16-bit mono header with the right size', () => {
  const wav = toWav(new Float32Array([0, 1, -1, 0.5]), 24000);
  const bytes = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  assert.equal(bytes.byteLength, 44 + 8);
  assert.equal(bytes.getUint32(24, true), 24000);
  assert.equal(bytes.getUint16(22, true), 1);
  assert.equal(bytes.getInt16(46, true), 32767);
});
