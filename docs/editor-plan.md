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
| Effects | Work on everything below them for as long as their clip lasts, or only inside a shape. Lens flare, fisheye and more in `src/engine/warp.ts` |
| Transitions | At the start and the end of a clip. Two clips that touch are blended |
| Sound | Volume up to 200%, fades, speed, sound taken out of a video, voice recording |
| Projects | Saved automatically on this device. New, open, rename, duplicate, delete. A home page shows them all as tiles. A backup (`.vproj`, a zip with all media, `src/model/backup.ts`) saves and opens a project. The last 20 states, one every 2 minutes or more, can be brought back. A missing file can be picked again in the library |
| Export | MP4, MOV, MKV and WebM with H.264, H.265, VP9 or AV1, as far as the device can write them. Ready-made choices, own size, frames and bits, a range or single clips, a queue in the background, loudness goal, WebM without a background |
| Animate | Keyframes for almost every value of a clip, with an own speed curve, a way drawn in the picture, motion blur, slow moves, repeating moves, text letter by letter |
| Cutout | People without a green screen (MediaPipe on this device, `src/engine/vision.ts`), one color removed with its edge cut and shadows kept, masks as a ready or drawn shape |
| Follow | A clip or a mask moves with a thing or a face (`src/engine/track.ts`). The result are normal keyframes (`src/model/follow.ts`) |
| Color | Wheels, curves, one color only, LUTs (`.cube` or ready-made), presets, automatic color, match to another picture |
| Clip tools | Several clips at once, freeze frame, reverse, replace, save the picture |
| Captions | Written from the sound on this device (Whisper, `src/engine/speech.ts`), from a text or an SRT / VTT file. Ready looks, some show the said word. Saved as SRT |
| Structure | Merge clips and take them apart, layouts, anchor point, own ratio, cuts at scene changes, steady picture |
| Sound tools | Noise, hum, wind and sharp S taken away, compressor, limiter, equalizer, pitch, reverb, echo, chorus, distortion, music gets quieter while others are heard. Loudness in LUFS, cutting out silence, crossfade, repeat, two recordings put in step, sound saved as MP3, WAV or M4A |
| Later | Share, AI text to video |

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
| `src/engine/exporter.ts`, `files.ts` | Writes the video frame by frame, reads files with `mediabunny` (WebCodecs) |
| `src/model/output.ts`, `src/engine/queue.ts` | Choices of an export and its parts, the queue of exports |
| `src/engine/reverse.ts`, `chroma.ts`, `sound.ts`, `stretch.ts`, `public/denoise.js` | Reversed file, green screen and all colors on the graphics card, sound chain, speed without another pitch, noise |
| `src/model/arrange.ts`, `src/engine/merge.ts` | Merged clips, layouts, anchor point, cuts at scene changes |
| `src/model/repeat.ts` | How many rounds of a repeating movement are over, also while the seconds for one round change |
| `src/model/steady.ts`, `src/engine/analyze.ts` | Movement between two pictures, the calm way of the camera. `analyze.ts` looks through a file once |
| `src/editor/editTools.ts`, `editPanels.tsx` | These tools as jobs of the editor and as parts of the panels |
| `src/engine/effects.ts`, `public/effects.js` | Every sound effect as a stage of the chain, and those that need their own code on the audio thread |
| `src/engine/listen.ts`, `meter.ts` | Listens without playing (pauses, match, loudness, sound files), and the meters while playing |
| `src/model/audio.ts`, `loudness.ts`, `match.ts` | Sound edits, LUFS (BS.1770) and the limiter, finding the same sound in two recordings |
| `src/editor/audioPanels.tsx`, `audioTools.ts`, `VolumeLine.tsx`, `meters.tsx` | Sound properties, the work behind their buttons, the line on the clips, the Meters panel |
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
6. A clip whose file has something before its start already runs half a second before its cut, unseen and unheard.

**What keeps it smooth**

- Colors of the graphics card are made at the shown size, and motion blur takes 8 pictures while playing. An export gives neither to `drawScene`, so it stays exact (`Fast` in `draw.ts`).
- `src/engine/pace.ts` measures the time between pictures. When it is too long, the picture gets 75% and then 50% of the chosen quality. If that does not help, it goes back. A pause always shows the full quality. Settings: "Automatic quality", "Frame meter".
- Videos above Full HD play from a small copy. Those above 720p get one when they lie over another video (`stackedVideos` in `src/model/smooth.ts`).
- The button under the picture ("720p") has the quality, "Automatic quality" and "Render the preview" for the whole project (`QualityMenu` in `Preview.tsx`). A rendered part belongs to the quality it was made in: with another quality it waits, and is used again when that quality comes back.
- "More tools" > "Render for smooth playback" makes one file of the selected clips, the marked part or everything (`src/editor/useSmooth.ts`). A green line on the ruler shows it. It is used until something in that part changes (`sameLook`), again after undo, and is gone when the app is closed. The meters of single layers stay still there, because the sound is mixed already.
- The timeline only makes the clips near its visible part, and a clip is only drawn again when it changed. `spansOf` keeps the ends of the clips, so a list of clips must never be changed in place.

## How export works

1. The save window of the computer gives the place. The page only gets a number, never a path.
2. Each frame is drawn with the same `draw.ts` as the preview, so the result matches.
3. The sound is mixed in parts of a few seconds, with the same chain as in playback.
4. The data goes to `<name>.part`. Only a finished file gets the real name, so cancel or an error leaves an older file as it was.
5. The Export screen and the window of `Ctrl + E` add jobs to the same queue (`queue.ts`). It asks for the place when a job is added. A job keeps the project and its files as they were, so editing goes on. One job runs at a time.
6. `Project.range` is the part between the in and the out point (`I` and `O`). `partsOf` in `output.ts` makes the list of files: everything, the range, or each chosen clip.
7. If a codec or an encoder does not work for a size, the next best one is used and the log of the job says so.
8. With a loudness goal the sound is made twice: first to measure it, then to write it through the limiter.
9. The queue lives only while the app is open. Closing the window asks first when an export is not finished.

## Rules for the newer tools

- **Keyframes** are in `auto` of a clip: one list for each value, named by its path, like `x`, `text.color` or `fx.hum`. Their time counts from the start of the clip. Split, trim and speed move them along. Numbers, colors, points and lists change little by little, choices and switches jump at the next keyframe.
- `posed(item, time)` gives the clip as it is at a moment. Everything that draws, plays or shows a clip has to use it. `editItem` turns a change of a value with keyframes into a keyframe at the playhead, so a panel makes its changes from the clip as shown. A reset has to add `noAuto(item, ...)`.
- The button "Keyframe" (Shift+K) sets place, size, turn and opacity together. The speed has no list in `auto`: its keyframes are the points of the speed curve (`ramp`). They have marks on the clip like the others. `retimeLinked` gives linked clips the same points, also when they start or end somewhere else.
- Projects from before had the pose in `keys`. `upgrade` converts them when they are opened.
- **Reverse** writes a new file and keeps the first one in `forward`, so it can be undone at any time. See-through parts stay see-through.
- **Noise reduction** learns the noise in the quietest moment of the last two to four seconds, so the first seconds are cleaned less.
- **Merge** draws the chosen clips into a new file (VP9 with see-through parts, else MP4) and keeps them in `merged`, so "Take apart" brings them back. Effects and blend modes need the scene behind them: it is kept in the file when nothing lies below, else they only change the merged clips. `filesOf` names every file a project needs, also those inside merged clips. Changes made to the merged clip itself are gone after taking it apart.
- **Anchor point** (`ax`, `ay`, normally the middle): `x` and `y` of a clip are the place of this point. `toMiddle` gives the way from it to the middle of the picture. `setAnchor` moves the place and all keyframes too, so the picture stays where it is.
- **Layouts** only set the crop, size and place of the clips, for the ratio the scene has at that moment.
- **Scene changes** compare small pictures. A change counts when it is much larger than those around it, and when the picture does not come back, so a flash is no cut.
- **Steady picture** keeps one correction for each picture of the file in `steady`, in times of the file, so cutting and speed do not matter. Each correction is drawn for the picture that is really shown, else it shakes more while playing. The picture is made up to 1.25 times as large to hide its edges. Bending from fast shaking (rolling shutter) stays.

- **Sound effects** live in `Item.fx`, 0 to 100 each. A stage has nodes only while its effect is on. Echo and reverb come after the volume and go on after the clip (`tailOf`): playback keeps the clip open that long, and an export starts each part early enough to have the whole tail.
- **Pitch** is made for the whole clip at once in an export. Else the wave would break between two parts.
- **Fades** have the shape of a sine, so two of them over each other keep the same loudness.
- **Match by sound** compares the loudness first and the samples of the loudest seconds after that. Without a clear winner it moves nothing.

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
- **Home page** (`src/editor/HomePage.tsx`): the app starts here (setting "When the app starts"). Tiles start a new project in the ratio of the settings or in 16:9, 9:16, 1:1 or 4:5. Every saved project is a tile with its first picture, ratio, length, clips and last change, and can be opened, renamed, duplicated or deleted; search and sort are above them. The last project is loaded behind the page, so "Last open" opens at once. The home button of the bar and the back button of the phone come back here.
- The phone has the same screens as a bar at the bottom. `TOOLS` in `MobileEditor.tsx` says what each one offers, and a tool opens the same panel in a sheet.
- Phone and tablet layout, from the top: a bar with back, the name, undo, redo and Export; the scene, as high as its picture (at most 42% of the height, 46% on a tablet); time, play, ratio and full screen; the timeline with a row of tools; the five screens. A sheet opens over the timeline and the tools only, so the picture, play and the screens stay in reach. Its grip or a pull up makes it larger (it then covers the picture), a pull down makes it smaller or closes it. Turned sideways, the picture is at the left and the timeline, tools and sheets at the right. On a tablet the tools sit in the middle and forms in a sheet are at most 720 wide.
- **Top bar:** the window has no frame. One slim bar holds the menu, saved time, project name, Layout, Shortcut, Settings, Share, Export and the window buttons. Its empty parts move the window.
- **Ratio change:** the preview goes from the old to the new shape in 450 ms. Every step draws the scene in its own size, so nothing is stretched.
- **One copy at a time:** a second copy could not save, because the storage is locked by the first. Starting the app again brings the open window to the front.

## Screens

The switch in the middle of the top bar (or `Alt + 1` to `Alt + 5`) changes the whole work area. The project, the time, the selection and the undo steps stay the same. Each screen has its own saved layout and its own saved layouts in the Layout menu. The last screen is remembered. There is no side menu; its pages are under "More" in the library.

| Screen | Special panels |
|---|---|
| Edit | Library, preview, properties, timeline |
| Audio | Mixer: volume, left/right, mute and solo for each layer, volume of everything, live meters, loudness. Meters: frequencies, left against right. Volume line and fade grips on the clips |
| Color | Color wheels for shadows, midtones, highlights and everything (normal or log), curves, scopes (brightness, RGB, histogram, color circle), "Before", split view, false colors, stills |
| Effects | Effect library, animation, cutout and masks |
| Export | Ready-made choices, what to export, kind of file, size, frames, quality, Advanced, queue with progress and history, the range on the ruler, save one picture or the captions |

- `src/editor/screens.tsx` and `exportPanels.tsx` have the special panels, `OTHERS` in `Dock.tsx` their order.
- What a screen shows is chosen in three lists: `FIRST` (library tabs) and `TOOLS` (buttons over the timeline) in `DesktopEditor.tsx`, `TABS_OF` (properties) in `panels.tsx`.
- `J`, `K`, `L` play backwards, stop and play. Pressing `J` or `L` again plays twice and four times as fast (`shuttle` in `Engine.ts`).
- `npm run test:ui` tests the running app in Chrome (`tests/ui`). It needs Chrome and ffmpeg.
- `npm run test:desktop` builds the app and tests it in Electron: people, sound effects, export and captions behind the address `app://`.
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
- **Overview:** `Overview.tsx` draws the whole project as a strip under the layers. Drag the frame to scroll, a side of it to zoom, double-click for the playhead. Setting "Overview".
- **Layer height:** `Track.height` in pixels, 24 to 200. Without it the normal height is used. Drag the lower edge of the layer buttons, or use the menus.
- **Linked clips:** clips with the same `Item.link` are moved, trimmed, cut, copied, deleted and get another speed together. Trimming stops where the first of them has to stop. "Put sound on its own layer" links both parts.

## Finder, history, keyframes, guide lines, gradients

- **Find an action** (`Ctrl+K`, `finder.tsx`): searches `ACTIONS` and a few tools without a key. `runsOf` is the one list of what each action does, for the keys and for the finder. Extra words to find an action by are in `OTHER_WORDS` in `settings.ts`.
- **History** (`stepsPanel.tsx`, `src/model/steps.ts`): the undo steps as a list. Names are made by comparing two steps, so an edit does not have to give a name. It lasts until the project is closed.
- **Keyframes** (`keysPanel.tsx`, `src/model/keys.ts`): one row for each value with keyframes. Moving always starts from the clip as it was when the drag began, so keyframes that pass others are not lost.
- **Rulers and guide lines** (`rulers.tsx`, `src/model/guides.ts`): `Project.guides` are parts of the picture from 0 to 1, so they fit after another ratio. Clips snap with their middle and sides. They are parts of the page, not of the canvas, so they are never in an export. Not on the phone.
- **Gradients** (`src/model/gradient.ts`): `background.gradient` and `text.gradient`. `paint` is used by the preview and the export. A project without them looks as before.
- **Right-click in the preview:** `PictureMenu` on a clip, `SceneMenu` beside it, both in `Preview.tsx`.
- **Storage:** `fileSizes` in `db.ts` counts the files by kind for the bar in Settings > Storage.

## Settings

- All settings are in `src/model/settings.ts`: type, normal values, allowed values and the shortcuts. They are stored on the device under `video-editor:settings`, not in the project.
- `cleanSettings` checks everything that is read or loaded from a file. A wrong value becomes the normal one.
- `src/editor/SettingsPage.tsx` is one list of rows. A new setting needs a field and a normal value in the model, and one row in this list. The search and the reset button of the row then work by themselves.
- `src/editor/look.ts` puts the colors on every window. The size of everything is the zoom of the Electron window.
- Shortcuts: `ACTIONS` has the normal keys, `Settings.keys` only the changed ones. `App.tsx` runs them.
