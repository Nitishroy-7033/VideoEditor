# Add a plugin to OneClick

A plugin adds effects, transitions, looks, sound effects, sources, platforms, panels or a program to the desktop app.
All plugins are a part of the app, one folder each in [electron/plugins](../../electron/plugins/). Nothing can be installed from outside.
People switch each one on or off in the plugin manager. The Android app has no plugins yet.

## Start in five minutes

1. Copy the folder [starter](starter/) to `electron/plugins/<name>/`. Change `id` and `name` in its `plugin.json`, and take out what you do not need.
2. Start the app again. The plugin is in the plugin manager (the button "Plugins" in the top bar).
3. A plugin that only some people need gets `"off": true`. It then begins switched off.
4. Run `npm test`. It checks every `plugin.json`, and it has the list of the plugins that begin on and off.

A mistake in a shader is shown in the plugin manager with the line of your file. The app goes on without that effect.
**Test the speed** there shows how long your effect needs for one Full HD picture. Stay below 8 ms.

## plugin.json

| Field | Meaning |
|---|---|
| `id` | Like `yourname.glow-pack`: small letters, numbers and `-`, at least one dot. Projects keep this name, so never change it |
| `name`, `version`, `api` | Needed. `version` is like `1.0.0`, `api` is `1` |
| `about`, `icon`, `by` | What it does, a picture (`.svg` or `.png`), who made it |
| `off` | `true`: it begins switched off |
| `effects` | `id`, `name`, `group`, `shader` (`.frag`, `.glsl`), `values`, `amount`, `both`, `people` |
| `moves` | Transitions of clips and scenes: `id`, `name`, `shader` |
| `looks` | `name`, `file` (`.cube`), `kind`: `creative`, `log` or `technical` |
| `sounds` | `id`, `name`, `worklet` (`.js`, `.mjs`), `values`, `amount` |
| `sources` | Pages over the picture: `id`, `name`, `page` (`.html`) |
| `panels` | Pages beside the picture: `id`, `name`, `page` (`.html`) |
| `platforms` | `id`, `name`, `server` (`rtmp://` or `rtmps://`), `maxMbit`, `tallest`, `help` |
| `parts` | `id`, `name`. Switches on a part of the app that has its code in `src/features/`. The app knows one: `formats` |
| `main` | The program (`.cjs`, `.js`) |

`values` become sliders with keyframes: `{ "key": "warm", "label": "Warm or cold", "min": -100, "max": 100, "normal": 40 }`.
Every effect also has a strength. `amount` is where it starts, 0 to 100. With `"both": true` it goes from -100 to 100.
The keys `x`, `y` and `size` are special: write them from 0 to 100, and the shader gets them as `place` and `size` from 0 to 1. `angle` is in degrees and arrives in radians.

## Effects

GLSL ES 3.00 with a `main` that sets `color`. The same file works on clips and on live sources. The colors of `color` are multiplied with its alpha.

| You have | Meaning |
|---|---|
| `here()` | The place of this pixel: 0, 0 is the left top corner, 1, 1 the right bottom |
| `raw(p)` | The pixel at a place |
| `at(p)` | The same, with its colors multiplied with its alpha |
| `a` | The strength, 0 to 1 |
| `time` | Seconds |
| `pixel` | The size of one pixel. `px` is 1 at Full HD and grows with the picture |
| `full` | Width and height, where the shorter side is 1 |
| `place`, `size`, `angle` | The special values |
| `person(p)` | With `"people": true`: 1 where a person is, 0 behind them |
| your keys | One `float` for each of your `values` |

```glsl
void main() {
  vec4 c = raw(here());
  vec3 made = mix(c.rgb, c.rgb * (1. + vec3(.3, 0., -.3) * warm / 100.), a);
  color = vec4(clamp(made, 0., 1.) * c.a, c.a);
}
```

## Transitions

Write `vec4 transition(vec2 p)` as on gl-transitions.com, with `progress`, `ratio`, `getFromColor(p)` and `getToColor(p)`. Most files from there work as they are. Look at the license of each file first.
Or write a `main` with `k` from 0 to 1, `from(p)` and `to(p)`.
On a computer without a usable graphics card a stream shows a fade in place of it.

## Sound effects

A normal `AudioWorkletProcessor`. Call `registerProcessor` once, with any name. `values` has `amount` from 0 to 1 and your values.
The app gives silence when no sound comes in, and lets the sound through when your code fails. Sound effects come before the compressor and the limiter.

## Sources and panels

Both are web pages in your plugin. A source is drawn with a clear background, in a window that is 1920 pixels wide for the page. It is seen in the stream, not in recordings.
A source has `oneclick` from the start. A panel first needs `<script src="/oneclick.js"></script>`.
Panels also get the colors of the app: `var(--panel)`, `var(--text)`, `var(--accent)` and more.

## The program

`main` runs beside the app in a process of its own, with Node.js. When it stops or hangs, only this process ends. The stream goes on.

```js
module.exports = (oneclick) => {
  oneclick.on('state', (now, before) => { /* a change in the studio */ });
};
```

`oneclick.folder` is the folder of your files. Write only into `oneclick.data`: it stays when the app is updated.
Use a program only when you need one. It has full access to the files of people. It runs only while the plugin is on.

## oneclick

| Call | Meaning |
|---|---|
| `on('state', cb)` | The studio now: scenes, inputs, `live`, `record`. `null` while Record is closed |
| `on('settings', cb)`, `save({ ... })` | Settings of your plugin, the same in its program, panels and sources |
| `on('message', cb)`, `send(anything)` | Messages between the parts of your plugin |
| `do(name, ...)` | Does something in the studio. It fails with a text for people |
| `say(text)` | A short message in the app |

| `do(...)` | |
|---|---|
| Scenes | `scene.show` scene, `scene.next` scene, `scene.switch`, `studio.mode` on, `move.set` `{ kind, ms }` |
| Sources | `source.show` source, on. `text.set` source, text |
| Sound | `sound.mute` source, on. `sound.volume` source, 0 to 2 |
| Stream | `live.start`, `live.end` |
| Recording | `record.start`, `record.stop`, `record.pause`, `record.resume`, `record.mark` |

Scenes and sources can be told by `id` or by name. Stream keys are never given to a plugin through `oneclick`.

## What people see

- The plugin manager shows every plugin with a switch. A plugin with effects, transitions, looks or sound effects also has a switch for recording and one for video editing.
- Sources, panels, platforms and the program work only while people record.
- A plugin that is used for video editing only is not offered in the menus of the recording workspace, and the other way round. A clip that has its effect keeps it.
- When a plugin is off, a project keeps its settings and shows "Plugin missing". Everything works again when it is switched on.
- When OneClick closes in the middle of a start, the next start is without plugins. People can also choose this in Settings > Plugins, or start the app with `--no-plugins`.
- Plugins cannot be switched while people record or stream.
