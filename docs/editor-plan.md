# Working video editor: plan

Date: 2026-12-27. Goal: every control in the editor does real work on this computer. Reference: the studio in `E:\Camera\src\features\studio`.

## Scope

| Area | In this round |
|---|---|
| Import | Videos, images and sounds, by button, by dropping files on the window, or by dragging from the library to the timeline |
| Timeline | Any number of video, text, effect and audio layers. Move, trim, split, duplicate, copy, paste, delete, snap, zoom, markers |
| Layers | Add, delete, reorder, lock, hide, mute |
| Scene | Ratio changes the real canvas. Each clip can fit or fill. Background is a color or a blurred copy |
| Picture | Position, size, turn, flip, crop, blend, opacity, 14 color adjustments, filters with strength |
| Text | Content, font, size, spacing, line height, weight, align, case, color, box, border, shadow |
| Effects | Work on everything below them for as long as their clip lasts |
| Transitions | At the start and the end of a clip. Two clips that touch are blended |
| Sound | Volume up to 200%, fades, speed, sound taken out of a video, voice recording |
| Projects | Saved automatically on this device. New, open, rename, duplicate, delete |
| Export | MP4 (H.264, AAC): HD to 4K, 24, 30 or 60 frames a second, three qualities, cancel |
| Animate | Keyframes for place, size, turn and opacity, slow moves, repeating moves, text letter by letter |
| Color | Wheels, curves, one color only, LUTs (`.cube` or ready-made), presets, automatic color, match to another picture |
| Cutout | One color removed (green screen), masks with a soft edge |
| Clip tools | Several clips at once, freeze frame, reverse, replace, save the picture |
| Captions | From a text or an SRT / VTT file, one look for all, saved as SRT |
| Sound tools | Noise reduction, equalizer, music gets quieter while others are heard |
| Later | Share, AI text to video, captions from speech |

## Taken from the camera studio

- The project is plain data. Every change is a pure function that gives a new project.
- Undo keeps 50 steps. A slider drag counts as one step.
- `start` and `end` are the used part of the file; `at` is the place on the timeline. Length is `(end - start) / speed`.
- Nothing is lost when two clips would overlap: the moved clip goes to a free layer, or a new one.
- The first clip decides the ratio of an empty project.

Different: the camera studio joins its main clips without gaps. Here all layers are free, as in the desktop reference picture.

## Structure

| File | Job |
|---|---|
| `src/model/project.ts` | Project data, all edits, undo history |
| `src/model/media.ts` | Reads an imported file: length, size, film strip, waveform |
| `src/model/db.ts` | Projects and files in IndexedDB, also LUTs, saved grades and stills |
| `src/model/grade.ts`, `lut.ts` | Curves, tone, one color only, automatic color; reads `.cube` files and makes the ready looks |
| `src/data/catalog.ts` | Filters, effects, transitions, fonts, templates, shapes, sounds |
| `src/engine/draw.ts` | Draws one moment of the project on a canvas |
| `src/engine/Engine.ts` | Clock, media elements, sound mixing, playback |
| `src/engine/exporter.ts`, `files.ts` | Writes the MP4 frame by frame, reads files with `mediabunny` (WebCodecs) |
| `src/engine/reverse.ts`, `chroma.ts`, `sound.ts`, `stretch.ts`, `public/denoise.js` | Reversed file, green screen and all colors on the graphics card, sound chain, speed without another pitch, noise |
| `src/model/captions.ts` | SRT, cutting a text, caption look |
| `src/design/`, `DESIGN.md` | Design system: values, shared controls, rules |
| `src/editor/useEditor.ts` | Connects the model, the engine and the screen |
| `src/editor/Timeline.tsx`, `Preview.tsx`, `library.tsx`, `panels.tsx` | Screen parts shared by desktop and phone |

## How playback works

1. One clock gives the time. Each clip at that time has its own media element.
2. The engine keeps each element at the right place in its file: a small difference is corrected by speed, a large one by a jump.
3. The canvas is drawn from the lowest layer to the highest. An effect clip changes what is already drawn.
4. Sound goes through Web Audio, one volume control per clip.
5. If a video is not ready, the clock waits for it.

## How export works

1. The save window of the computer gives the place. The page only gets a number, never a path.
2. Each frame is drawn with the same `draw.ts` as the preview, so the result matches.
3. The sound is mixed in parts of a few seconds, with the same chain as in playback.
4. The data goes to `<name>.part`. Only a finished file gets the real name, so cancel or an error leaves an older file as it was.

## Rules for the newer tools

- **Keyframes** hold the whole pose of a clip. Their time counts from the start of the clip. Split, trim and speed move them along.
- **Reverse** writes a new file and keeps the first one in `forward`, so it can be undone at any time.
- **Noise reduction** learns the noise in the quietest moment of the last two to four seconds, so the first seconds are cleaned less.

## Steps

1. Model, storage and import.
2. Engine and canvas.
3. Timeline and tools.
4. Library, inspector and phone layout.
5. Desktop window serves the app from `app://`, so storage, microphone and canvas work as on a secure site.
6. Tests: model functions, then every control in the running app. The phone is not tested in this round.

## Layout of the desktop editor

Every area is a panel of [dockview](https://dockview.dev) (`dockview-react`, MIT). The code is in `src/editor/Dock.tsx`.

- **Panels:** Library, Preview, Properties, Timeline. Each page of the library can also be opened as its own panel (`page:<name>`).
- **Moving:** drag the edge between two panels to resize. A docked panel has no title bar, only a grab button at the far right of its own tool row: drag to move or stack, double-click to detach, right-click for more. A bar shows only when panels are stacked (names to switch), detached or filling the area (buttons).
- **Layout menu:** four ready-made layouts, own layouts, show or hide panels, lock.
- **Storage:** `video-editor:layout` (now), `video-editor:layouts` (own ones), `video-editor:layout-prefs` in localStorage. A damaged layout falls back to Standard.
- **Own windows:** they load `public/popout.html` and are drawn by the main window. So menus use the document of their button, and shortcuts are attached to every window through `src/editor/windows.ts`. `electron/main.cjs` allows only this page to open.
- The phone layout does not use panels.
- **Top bar:** the window has no frame. One slim bar holds the menu, saved time, project name, Layout, Shortcut, Settings, Share, Export and the window buttons. Its empty parts move the window.
- **Ratio change:** the preview goes from the old to the new shape in 450 ms. Every step draws the scene in its own size, so nothing is stretched.
- **One copy at a time:** a second copy could not save, because the storage is locked by the first. Starting the app again brings the open window to the front.

## Screens

The switch in the middle of the top bar (or `Alt + 1` to `Alt + 5`) changes the whole work area. The project, the time, the selection and the undo steps stay the same. Each screen has its own saved layout and its own saved layouts in the Layout menu. The last screen is remembered. There is no side menu; its pages are under "More" in the library.

| Screen | Special panels |
|---|---|
| Edit | Library, preview, properties, timeline |
| Audio | Mixer: volume, left/right, mute and solo for each layer, volume of everything, live meters |
| Color | Color wheels for shadows, midtones, highlights and everything (normal or log), curves, scopes (brightness, RGB, histogram, color circle), "Before", split view, false colors, stills |
| Effects | Effect library, animation, cutout and masks |
| Export | Ready-made choices, size, frames, quality, save one picture or the captions |

- `src/editor/screens.tsx` has the special panels, `OTHERS` in `Dock.tsx` their order.
- What a screen shows is chosen in three lists: `FIRST` (library tabs) and `TOOLS` (buttons over the timeline) in `DesktopEditor.tsx`, `TABS_OF` (properties) in `panels.tsx`.
- `J`, `K`, `L` play backwards, stop and play. Pressing `J` or `L` again plays twice and four times as fast (`shuttle` in `Engine.ts`).
- `npm run test:ui` tests the running app in Chrome (`tests/ui`). It needs Chrome and ffmpeg.
- `trackLevel` (volume, mute, solo) and `panner` are used by playback and export, so both sound the same.
- The wheels are drawn by the shader in `chroma.ts`, for preview and export. Pictures larger than 4096 pixels are made smaller when the shader is used.

### Colors

- `recolor` in `chroma.ts` works in this order: green screen, tone, wheels, curves, vibrance, curves by color, one color only, LUT. After it come the CSS filters and the white balance in `draw.ts`. A clip that uses only those never goes through the shader (`isGraded`).
- Tone and curves are baked into a table of 256 colors with three rows (`bakeTables`). LUTs lie on the graphics card as one flat picture. Both are kept there, so several clips with other colors can be on the screen.
- "One color only" chooses from the colors of the file, so other changes do not change the choice.
- `Item.grade` has the curves, the one color and the LUT. `gradeOf` and `gradeChange` take and give all colors of a clip: copy, presets, stills and "Use on all" use them.
- "Auto color" sets the exposure and the highlights wheel, because that wheel makes each channel stronger or weaker from black to white. With log wheels it uses temperature and tint. "Match to" writes straight lines into the red, green and blue curves. For a still it uses `look`, the numbers of the clip alone, so black bars do not count.
- `Engine.look` is for ways to look only: false colors, split view, the chosen color. They are drawn in `draw`, never in `still` or an export. The scopes and the picker read the picture without them.
- LUTs, presets and stills belong to the device, not to a project. A removed LUT stays in the storage while a project, a preset or a still uses it. `db.ts` adds missing stores with the next version and keeps all data.

## Icons and finish

- `src/components/Icon.tsx` maps our icon names to [Lucide](https://lucide.dev) (`lucide-react`, ISC). A new icon needs one import and one entry.
- The look follows `DESIGN.md`. `src/design/motion.css` has all movement. Icons move when the pointer is on their button. Settings > Look > Animations turns all movement off, and so does the setting of the system.

## Timeline controls

- **Edge scrolling:** while the playhead, a clip, a clip edge or a selection box is held at the side of the timeline, it keeps scrolling. The further out, the faster. A dragged clip makes the timeline longer.
- **Layer height:** `Track.height` in pixels, 24 to 200. Without it the normal height is used. Drag the lower edge of the layer buttons, or use the menus.
- **Linked clips:** clips with the same `Item.link` are moved, trimmed, cut, copied, deleted and get another speed together. Trimming stops where the first of them has to stop. "Put sound on its own layer" links both parts.

## Settings

- All settings are in `src/model/settings.ts`: type, normal values, allowed values and the shortcuts. They are stored on the device under `video-editor:settings`, not in the project.
- `cleanSettings` checks everything that is read or loaded from a file. A wrong value becomes the normal one.
- `src/editor/SettingsPage.tsx` is one list of rows. A new setting needs a field and a normal value in the model, and one row in this list. The search and the reset button of the row then work by themselves.
- `src/editor/look.ts` puts the colors on every window. The size of everything is the zoom of the Electron window.
- Shortcuts: `ACTIONS` has the normal keys, `Settings.keys` only the changed ones. `App.tsx` runs them.
