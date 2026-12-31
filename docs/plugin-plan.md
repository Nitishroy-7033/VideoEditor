# Plugins: add-ons for recording and for editing

Date: 2026-12-30. State: **all 7 steps are built** for the desktop app. See "What was built" at the end for the numbers and for what is not proven yet.
It builds on `docs/record-workspace-plan.md`, `docs/live-stream-plan.md` and `docs/editor-plan.md`.

**Changed on 2026-12-30.** The owner chose: all plugins are a part of the app, in `electron/plugins/`. Outside developers cannot add plugins, there is no install from a file or a folder, and no store server.
People switch each plugin on or off in the plugin manager. Where this plan speaks of installing, of outside developers or of the install warning, it is history. What is true now is under "What was built".

## The goal

Other people can add things to OneClick without a new version of the app: effects, transitions, looks, sound effects, sources, platforms, panels and remote control. One plugin can serve both parts of the app, recording and editing.

## What was decided

| Question | Answer |
|---|---|
| Who makes plugins | Outside developers. People install from a file or a folder. No store in this plan: it came later, see `docs/plugin-store-plan.md` |
| How much power | Full power, like OBS. A plugin may run its own program code |
| Recording side, first version | Picture and sound filters, sources and overlays, remote control, platforms, scene moves, panels |
| Editing side, first version | Effects, transitions and looks, sound effects |
| Not in this plan | A store, titles and template packs, plugins that change the timeline, loading plugins of OBS |

Plugins of OBS cannot be loaded. They are native programs made for the inside of OBS. What we can do is speak the remote control language of OBS, so tools made for OBS work with OneClick (step 6).

## Honest view of the score

A plugin system raises flexibility. It does not by itself make OneClick better than OBS.

| Live studio | Today | After this plan | OBS |
|---|---|---|---|
| Features | 4 | 6 | 10 |
| Usability | 7 | 8 | 5 |
| Flexibility | 3 | 8 | 10 |
| Proof on real platforms | 2 | 2 (this plan does not test platforms) | 9 |
| Speed | 4 | 8, if step 3 reaches its number | 9 |
| Average | 4.0 | 6.4 | 8.6 |

- OBS has 10 years of plugins. On day one we have the few we write ourselves.
- With the real platform test (a separate job) the average is about 7.6. Still under OBS.
- Where OneClick can be **better than OBS** when this plan is done:
  1. One plugin works while recording, while editing, and its safe parts on the phone. OBS has no editor and no phone.
  2. A plugin that crashes does not stop the stream or the recording. In OBS it closes the whole program.
  3. A plugin is made with JavaScript and shader files, not C++. Far more people can make one.
  4. Install is one file, with no installer. It can be switched off with one click.
  5. Tools made for OBS (Stream Deck, Companion, Touch Portal) work on day one through step 6.

So the honest aim: better than OBS in usability and in how plugins are made and kept safe, close to OBS in flexibility and speed, behind OBS in the number of features for some years.

## Safety, said plainly

"Full power" means a plugin can read files, use the network and run any code as the user. A bad plugin could steal stream keys or files. This is the same risk as every plugin of OBS. The app cannot remove this risk, only make it visible and small:

- A plugin has parts. Parts without program code (shaders, looks, platform data) are only data. They cannot harm anything and need no warning.
- The program part (`main.cjs`) runs in its own process, not inside the app. If it crashes or hangs, the app closes that process and the stream goes on.
- Before a plugin with a program part is installed, the app says in clear words: "This plugin can read your files and use the internet. Install it only if you trust who made it." The main button is "Do not install".
- Settings > Plugins shows every plugin with a switch, and marks those with full access.
- Safe start: one switch in the settings, or the start with `--no-plugins`, and no plugin is loaded. It also happens by itself after OneClick closed in the middle of a start. Holding Shift is not there: Electron cannot see a key before its window is open.
- Stream keys stay in the main process and are never given to a plugin through the API. A plugin with full access could still find the stored file, so the warning above stays true.
- Nothing is loaded or reloaded while a recording or a stream runs.

## What a plugin is

A folder, or the same folder as one file with the ending `.ocplugin` (a zip). It is copied to `plugins/<id>/` in the data folder of the app.

```
glow-pack/
  plugin.json          what it is and what it adds
  effects/softglow.frag
  moves/swirl.frag
  looks/teal.cube
  sound/robot.js
  sources/clock.html
  panel/index.html
  main.cjs             program part, desktop only, optional
  icon.svg
```

```json
{
  "id": "nitish.glow-pack",
  "name": "Glow pack",
  "version": "1.0.0",
  "api": 1,
  "effects": [{ "id": "softglow", "name": "Soft glow", "group": "Light", "shader": "effects/softglow.frag",
    "values": [{ "key": "size", "label": "Size", "min": 5, "max": 100, "normal": 40 }] }],
  "moves": [{ "id": "swirl", "name": "Swirl", "shader": "moves/swirl.frag" }],
  "looks": [{ "name": "Teal night", "file": "looks/teal.cube", "kind": "creative" }],
  "sounds": [{ "id": "robot", "name": "Robot", "worklet": "sound/robot.js", "values": [] }],
  "sources": [{ "id": "clock", "name": "Clock", "page": "sources/clock.html" }],
  "platforms": [{ "id": "kick", "name": "Kick", "server": "rtmps://...", "maxMbit": 8, "tallest": 1080 }],
  "panels": [{ "id": "deck", "name": "Deck", "page": "panel/index.html" }],
  "main": "main.cjs"
}
```

Rules:

- A thing of a plugin has the full name `plugin id/thing id`, as `nitish.glow-pack/softglow`. This name is what a project file stores.
- `api` is the version of our plugin rules. The app loads a plugin when it knows that version. A change that breaks plugins makes a new number, and the old one keeps working.
- **A project that uses a missing plugin still opens.** The clip keeps its settings, shows "Plugin missing: Glow pack", and is drawn without that effect. Nothing is thrown away. Projects without plugins do not change at all.

## The plugin kinds, and where each one works

| Kind | Made of | Editing | Recording and live | Phone |
|---|---|---|---|---|
| Effect (picture filter) | One shader file and its values | yes | yes, on a source | yes |
| Move (transition) | One shader file with two pictures and a time from 0 to 1 | yes | yes, between scenes | yes |
| Look | A `.cube` file | yes | yes | yes |
| Sound effect | One audio worklet file and its values | yes, preview and export | yes, on a source | yes |
| Source or overlay | A web page drawn without a window, or frames from the program part | no | yes | no |
| Platform | Data: name, server, limits, chat page. Sign-in needs the program part | no | yes | no |
| Panel | A web page in a dock panel | no | yes | no |
| Program part | `main.cjs` in its own process, may load native modules | no | yes | no |

The key idea: **an effect is the same thing on both sides.** The editor already keeps an effect as data (`EffectInfo` in `src/data/catalog.ts`) plus a shader (`FX` in `src/engine/shaders.ts`). A filter on a recorded source is already stored as settings of the clip. So one shader file gives a new effect in the editor and a new filter on a camera.

The rules for a shader are the ones the built-in effects use today, frozen as version 1: the picture `image`, the strength `a`, `full`, `pixel`, `time`, `place`, `size`, `angle`, and the helpers `here()`, `at()`, `raw()`, `turned()`, `grey()`. Each value of the plugin becomes a number with its `key` as the name.

## Where the code goes

Following `AGENTS.md`:

| Place | Job |
|---|---|
| `src/features/plugins/` | The list of all plugin things, loading, checks, the page Settings > Plugins. `index.ts` is its only door |
| `electron/plugins.cjs` | The folder, install from a file, the process of each program part |
| `src/features/remote/`, `electron/remote.cjs` | Remote control (step 6) |
| `tests/plugins*.test.ts`, `tests/remote*.test.ts`, `scripts/test-plugins.mjs` | Tests |
| `docs/plugins/` | The guide for people who make plugins, with a starter folder |

Existing files get only the lines that connect them. Built-in lists stay as they are. Each lookup that reads a list today asks the plugin list too:

- `infoOf` in `src/model/effects.ts` and `FX` in `src/engine/shaders.ts`: effects
- `TRANSITIONS` in `src/data/catalog.ts` and `MOVES` in `src/features/record/scenes.ts`: moves
- `src/model/lut.ts`: looks
- `STAGES` in `src/engine/effects.ts`: sound effects
- `KINDS` in `src/features/live/platforms.ts`: platforms
- The menu of `src/features/record/SourcesPanel.tsx`: sources
- The docks of `src/features/record/RecordView.tsx`: panels

Screens follow `DESIGN.md`: the page and the install dialog use the controls of `src/editor/ui.tsx`. The settings of a plugin effect are drawn by the app from its values, with `<SliderRow>`, so every plugin effect looks like a built-in one and has the keyframe diamond. A panel of a plugin gets our `tokens.css`, so it can use the same colors.

## The steps

Each step can be used alone. Sizes: S about a day, M a few days, L a week or more.

| Step | What | Size | Done when |
|---|---|---|---|
| 1 | **The base and editor effects.** `plugin.json`, checks, install from a file, Settings > Plugins with switch and remove, safe start. Effects, moves and looks in the editor: preview, export, keyframes, presets, missing plugin | L | A plugin with one effect, one move and one look installs from a file, works in preview and export, and a project opens without it |
| 2 | **Sound effects.** A worklet of a plugin in preview and in export | M | The same sound comes out of preview and of the exported file |
| 3 | **Live mixer on the graphics card.** `mixer.worker.ts` draws with WebGL in place of Canvas2D, with the code of `src/engine/gpu.ts`. Then plugin effects and moves work on sources and between scenes. Old computers keep the Canvas2D way, without plugin filters | L | 1080p60 is encoded at 60 a second or more on the test computer (today 49), and a plugin effect shows on a camera in the stream |
| 4 | **Sources, overlays, platforms.** A page of a plugin as a source with settings. Platforms from data | M | A clock source and a new platform come from a plugin with no change of the app |
| 5 | **Program part and panels.** `main.cjs` in its own process, the API (scenes, sources, live, record, messages, own settings), native modules, the install warning, dock panels | L | A program part is stopped by force during a stream and the stream goes on. A panel switches scenes |
| 6 | **Remote control.** A WebSocket server that speaks the language of obs-websocket 5. Off by default, with a password, this computer only by default | M | Scenes, record, stream, pause, mute and volume work from a real Stream Deck or Companion |
| 7 | **Kit for makers.** The guide, a starter folder, "Load from a folder" with reload on change, clear errors with the line of the shader. Six plugins of our own, made only with the public rules: green screen, background blur, a look pack, a clock, one platform, a scene deck panel | M | A person who never saw our code makes an effect in under 30 minutes from the guide |

The order has a reason: step 1 is the cheapest and shows the most. Step 3 is the largest and also repairs the speed problem. Steps 5 and 6 need nothing from 2 to 4 and could be done earlier if remote control matters more.

Green screen and background blur as our own plugins (step 7) also close two gaps from the comparison with OBS, and prove the rules are strong enough.

## Tests

- `plugin.json`: wrong fields, two plugins with the same id, an unknown `api`, a path that leaves the folder of the plugin.
- A project with a missing plugin keeps every setting after open and save.
- A shader that does not compile: the plugin is listed with the error and the app works.
- The program part: stopped by force, hanging, sending wrong messages. The app and the stream stay alive.
- Remote control: wrong password is refused, each request answers in the form of obs-websocket.
- `scripts/test-plugins.mjs`: install a test plugin in the real app, use its effect, export, compare one picture.
- Speed: frames a second of the mixer with 0, 1 and 3 plugin effects, written into this file.

## Risks

- **Safety.** See above. Full power cannot be made safe, only visible.
- **Speed of a foreign shader.** A slow shader makes the stream slow. The app measures each effect and marks it "slow", and says which plugin it was when frames are left out.
- **WebGL in the worker** may be missing on old graphics cards. Then the Canvas2D way stays, without plugin filters.
- **Frozen rules.** Once others make plugins, the shader rules and the API cannot change freely. Version 1 must be small.
- **obs-websocket is large.** We do a part of it. Each tool must be tried for real, and what is not there must be said in the guide.
- **Phone.** Only the parts without program code work there. The page of a plugin must say so.
- **No real platform was tried yet.** That is still the largest gap of the live side and is not part of this plan.

## What was built

### The plugins of the app

Nine plugins are a part of the app. They live in `electron/plugins/`. People can switch every one on and off, and the choice is kept in `plugins.json` in the user data.

| Plugin | Begins | Why |
|---|---|---|
| Background blur | on | The button "Blur background" of a camera needs it. The button is hidden while the plugin is off |
| Clock | on | A source that most streams use |
| Countdown | on | A break timer. The app itself has only the one before a stream begins |
| Moving text | on | A line of news. The text of the app stands still |
| Look pack | on | Four looks for the colors, for video editing and recording |
| Green screen | off | The app has "Chroma key" already |
| Scene deck | off | It has a program that runs beside the app |
| Own server | off | Only for people with a server |
| Output formats | on | Every platform shows the choice of its size. Two formats are only encoded when platforms use both |

A plugin begins switched off with `"off": true` in its `plugin.json`. A safe start loads no plugin.

The guide to add a plugin is `docs/plugins/`, with the starter folder. Tests: `npm run test:plugins`, `tests/plugin*.test.ts`, `tests/remote.test.ts`, `tests/ui/plugins.test.mjs`, `tests/ui/plugin-manager.test.mjs`, `tests/ui/live-picture.test.mjs`.

Speed of the live mixer, 1080p, a screen with a small camera on it, drawn and encoded, on the test computer while other programs also worked (`node scripts/test-mixer-speed.mjs`, middle of 3 runs):

| Effects of plugins | Pictures a second |
|---|---|
| 0 | 88 (before, with Canvas2D: 49) |
| 1 | 68 |
| 3 | 67 |

Not proven yet, or different from the plan:

- Remote control was tested with a client of our own that speaks obs-websocket 5. No real Stream Deck, Companion or Touch Portal was tried.
- No real platform was tried. The stream of the test goes to a server on the same computer.
- The platform plugin is "Server on this computer". No address of another platform was confirmed from its own pages, so none is shipped.
- Background blur is heavy: 9 to 17 ms for one Full HD picture on the test computer. The app marks it as slow.
- Plugins work on the desktop only. The phone keeps the settings in a project, but does not draw or play them.
- Sources of plugins are seen in the stream, not in recordings, like other pages of the web.
- The installer itself was not built with this change. The packed app files (asar) were started, and the program of Scene deck ran from them.
