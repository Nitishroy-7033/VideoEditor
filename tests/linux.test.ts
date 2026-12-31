import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const { asksItself } = createRequire(import.meta.url)('../electron/linux.cjs');

test('only Linux with Wayland asks by itself which screen it gives', () => {
  assert.equal(asksItself('linux', { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0' }), true);
  assert.equal(asksItself('linux', { WAYLAND_DISPLAY: 'wayland-0' }), true);
  assert.equal(asksItself('linux', { XDG_SESSION_TYPE: 'x11', WAYLAND_DISPLAY: 'wayland-0' }), false);
  assert.equal(asksItself('linux', {}), false);
  assert.equal(asksItself('win32', { XDG_SESSION_TYPE: 'wayland' }), false);
});
