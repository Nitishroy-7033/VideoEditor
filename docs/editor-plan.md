# Working video editor: plan

Date: 2026-12-27. Goal: every control in the editor does real work on this computer. Reference: the studio in `E:\Camera\src\features\studio`.

## Scope

| Area | In this round |
|---|---|
| Import | Videos, images and sounds, by button, by dropping files on the window, or by dragging from the library to the timeline |
| Timeline | Any number of video, text, effect and audio layers. Move, trim, split, duplicate, copy, paste, delete, snap, zoom, markers |
| Layers | Add, delete, reorder, lock, hide, mute |
| Scene | Ratio changes the real canvas. Each clip can fit or fill. Background is a color or a blurred copy |
| Picture | Position, size (also width and height on their own), turn, slant, flip, stretch, crop in percent or pixels, 13 blend modes, opacity, 14 color adjustments, filters with strength |
| Text | Content, font, size, spacing, line height, weight, align, case, color, box, border, shadow |
| Effects | A sorted list on each clip, or on an effect layer that works on everything below it, also with colors, opacity and blend mode, or only inside a mask (`src/model/effects.ts`, `src/engine/fx.ts`) |
| Shapes | Rectangle, star, arrow and more with fill, line and corners that can be changed and have keyframes (`src/model/shapes.ts`) |
| Perspective | The four corners of a picture can be pulled apart (`src/model/corners.ts`, `src/editor/cornerHandles.tsx`) |
| Transitions | At the start and the end of a clip. Two clips that touch are blended |
| Sound | Volume up to 200%, fades, speed, sound taken out of a video, voice recording |
| Projects | Saved automatically on this device. New, open, rename, duplicate, delete. A home page shows them all as tiles. A backup (`.vproj`, a zip with all media, `src/model/backup.ts`) saves and opens a project. The last 20 states, one every 2 minutes or more, can be brought back. A missing file can be picked again in the library |
| Export | MP4, MOV, MKV and WebM with H.264, H.265, VP9 or AV1, as far as the device can write them. Ready-made choices, own size, frames and bits, a range or single clips, a queue in the background, loudness goal, WebM without a background. Another shape than the project (`src/model/reframe.ts`), several places at once, own presets, subtitle files beside the video. Every finished file is opened and checked |
| Animate | Keyframes for almost every value of a clip, with an own speed curve, a way drawn in the picture, motion blur, slow moves, repeating moves, text letter by letter |
| Cutout | People without a green screen (MediaPipe on this device, `src/engine/vision.ts`), one color removed with its edge cut and shadows kept, several masks for each clip as a ready or drawn shape, with curves and handles in the picture (`src/model/masks.ts`, `src/editor/maskPanels.tsx`, `maskHandles.tsx`). Each one adds, takes away or keeps only what lies in both |
| Follow | A clip, a mask or the place of an effect moves with a thing or a face (`src/engine/track.ts`). The way is kept on the video (`src/model/trails.ts`), can be put right by hand and used again. The result are normal keyframes (`src/model/follow.ts`) |
| Color | Wheels, curves, one color only, split toning, LUTs (`.cube` or ready-made), presets, automatic color, match clips to another picture, colors for a part of the picture with masks, color spaces of cameras, film looks, scopes |
| Clip tools | Several clips at once, freeze frame, reverse, replace, save the picture |
| Captions | Written from the sound on this device (Whisper, `src/engine/speech.ts`), from a text or an SRT / VTT file. Ready looks, some show the said word. The Subtitles screen has everything: transcript, words and their times, looks, movement, translations made on this device, speakers. Opens and saves SRT, VTT, ASS and SSA |
| Make Shorts | Desktop only, on the home page (`src/features/shorts/`). An AI on this computer reads what is said in a long video, finds the strong moments, joins those about one topic, looks at pictures of them, and shows a list. Each chosen Short becomes a project of its own: upright, pauses cut out, face kept in the picture, captions. The AI is Gemma 4 E2B in llama.cpp (`electron/brain.cjs`), a program of its own that is downloaded on the first use (3.4 GB, checked by sha256). It only names numbers of lines; times and lengths are calculated in `pick.ts`. On a phone and in a browser the tile stays "Make a Short" (`src/features/quickstart`), which takes the whole video |
| Structure | Merge clips and take them apart, layouts, anchor point, own ratio, cuts at scene changes, steady picture |
| Sound tools | Noise, room echo, hum, wind and sharp S taken away, compressor, limiter, equalizer, pitch, reverb, echo, chorus, distortion, music gets quieter while others are heard. Loudness in LUFS, cutting out silence (of one clip, or "Cut by silence": all layers cut where one chosen clip is quiet, with some seconds kept at both sides, the silent parts removed or kept with a gold mark to delete by hand; src/features/silencecut), crossfade, repeat, two recordings put in step (it asks when it is not sure), sound saved as MP3, WAV, M4A or FLAC, or copied as it is in the file. The panel is Basic (Enhance voice, Remove noise, Even loudness, Sync recordings) or Advanced, with before and after to listen to |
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
| `src/model/sounds.ts`, `src/editor/soundLibrary.tsx`, `soundSearch.ts` | Sounds of other people: starter pack, online search with Openverse, credits |
| `src/engine/draw.ts` | Draws one moment of the project on a canvas |
| `src/engine/Engine.ts` | Clock, media elements, sound mixing, playback |
| `src/engine/exporter.ts`, `files.ts` | Writes the video frame by frame, reads files with `mediabunny` (WebCodecs) |
| `src/model/output.ts`, `src/engine/queue.ts` | Choices of an export and its parts, the queue of exports |
| `src/model/reframe.ts`, `src/engine/reframe.ts`, `src/editor/reframe.tsx` | A video in another shape: the math, drawing it and finding the people, the choices |
| `src/engine/check.ts` | Opens a finished file and compares it with what was chosen |
| `src/model/subtitles.ts`, `subtitleFiles.ts`, `voices.ts` | Every change of subtitles, their files, who speaks |
| `src/engine/translate.ts`, `translate.worker.ts` | Translation on this device |
| `src/editor/transcript.tsx`, `subtitlePanels.tsx`, `subtitleTools.ts` | The Subtitles screen |
| `src/engine/chroma.ts`, `shaders.ts`, `gpu.ts`, `src/model/light.ts` | Green screen and all colors of a clip on the graphics card, and their math |
| `src/engine/reverse.ts`, `sound.ts`, `stretch.ts`, `public/denoise.js` | Reversed file, sound chain, speed without another pitch, noise |
| `src/model/arrange.ts`, `src/engine/merge.ts` | Merged clips, layouts, anchor point, cuts at scene changes |
| `src/model/repeat.ts` | How many rounds of a repeating movement are over, also while the seconds for one round change |
| `src/model/steady.ts`, `src/engine/analyze.ts` | Movement between two pictures, the calm way of the camera. `analyze.ts` looks through a file once |
| `src/editor/editTools.ts`, `editPanels.tsx` | These tools as jobs of the editor and as parts of the panels |
| `src/engine/effects.ts`, `public/effects.js` | Every sound effect as a stage of the chain, and those that need their own code on the audio thread |
| `src/engine/listen.ts`, `meter.ts` | Listens without playing (pauses, match, loudness, sound files), and the meters while playing |
| `src/model/audio.ts`, `loudness.ts`, `match.ts` | Sound edits, LUFS (BS.1770) and the limiter, finding the same sound in two recordings |
| `src/editor/audioPanels.tsx`, `audioTools.ts`, `VolumeLine.tsx`, `meters.tsx` | Sound properties, the work behind their buttons, the line on the clips, the Meters panel |
| `src/features/record/`, `electron/record.cjs`, `electron/capture.cjs`, `electron/capture/` | Record view: sources, places, quality, pause, setups, and the helper for Windows for fast screens and the sound of one program. How it works: `docs/record-workspace-plan.md` |
| `src/features/live/`, `electron/live.cjs`, `electron/rtmp.cjs` | Live streaming to several platforms: one picture and one sound, platforms with encrypted keys, advice, the copy. How it works: `docs/live-stream-plan.md` |
| `src/features/plugins/`, `src/model/plugins.ts`, `src/engine/plugged.ts`, `electron/plugins.cjs` and the other `electron/plugin-*.cjs` | Plugins: checks, the plugin manager with a switch for each one, the lists they add to, their program in a process of its own, their pages. `electron/plugins/` has all plugins; nothing is installed from outside. How to add one: `docs/plugins/`. Test: `npm run test:plugins` |
| `store-server/` | Not in use: the plugin store that the app had for a short time. It is not in the installer |
| `src/features/remote/`, `electron/remote.cjs` | Remote control for tools that speak obs-websocket 5 |
| `src/features/update/`, `electron/update.cjs`, `.github/workflows/` | A new version: the card that asks, the download, and how versions get to GitHub. How it works: `docs/installer.md` |
| `src/features/setup/`, `build/setup/`, `build/installer.nsh` | The window that installs, updates and removes the app. How it works: `docs/installer.md` |
| `src/editor/LiveStudio.tsx`, `studioTools.ts`, `sources.ts`, `src/engine/recorder.ts` | Live studio: phones, cameras, microphones and screens recorded onto their layers. How it works: `docs/live-studio-plan.md` |
| `src/model/angles.ts`, `takes.ts` | The camera cut, and where the original of a phone lies |
| `src/model/speakers.ts`, `src/editor/speakerCut.tsx` | Cut by who speaks: finds the loudest microphone and fills the camera cut |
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
10. **Another shape** (`Output.ratio`): the scene is drawn in its own shape, then `painter` puts it into the new one, so nothing is stretched and the project stays as it is. Subtitles are drawn after that, so they are never cut off. "Follow the person" uses `Project.looks`, made once by `findLooks` (faces, else what moves).
11. **Several places at once**: `queue.addAll` takes files that each have their own choices.
12. An export counts as done only after `checkFile`: it opens the file and compares kind, codec, size, length and sound, and decodes a picture at the start and the end. A file that fails never gets its real name. On the desktop it is read through the open handle (`save-read`).
13. Before it starts, the free space on the disk is compared with the expected size.
14. What the encoder of the browser (WebCodecs) cannot do is not offered: two passes, a highest bitrate, HDR and 10 bit. The canvas has 8 bit, so an HDR label would be false.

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
- **Equalizer with points** is `Item.eq.bands`, up to 10. `src/model/eq.ts` has the formulas of the browser, so the drawn curve is what is heard. The stage `bands` always has 10 filters, and those without a use let everything through.
- **Own values** of the compressor, limiter, gate, sharp S and echo are plain numbers in `Item.fx`. Their normal values are in `REST` of `project.ts`. An effect that really changes the sound is listed in `SOUND_AMOUNTS`.
- **Give way** with `Item.duckBy` has its own times, level and layer. It is worked out from the peaks of the other clips (`giveWay` in `sound.ts`), so it is down before the first word. `wayAsKeys` turns it into keyframes of the volume.
- **Enhance voice** (`src/model/enhance.ts`) looks at the loud and the quiet moments of the clip and sets only what is needed. `Item.enhanced` keeps the sound from before, so it can be switched off.
- **Match by sound** compares the loudness first and the samples of the loudest seconds after that. Without a clear winner it asks before it moves anything.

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
- Android needs care in three places. A video says `seeked` before its picture can be drawn, so `jump` (`src/engine/jump.ts`) also waits for the picture. A large export is not sent as one text: it grows in the storage of the app and goes to Documents in pieces (`src/platform/android.ts`). The screen stays on while an export runs (`awake`).
- Phone and tablet layout, from the top: a bar with back, the name, undo, redo and Export; the scene, as high as its picture (at most 42% of the height, 46% on a tablet); time, play, ratio and full screen; the timeline with a row of tools; the five screens. A sheet opens over the timeline and the tools only, so the picture, play and the screens stay in reach. Its grip or a pull up makes it larger (it then covers the picture), a pull down makes it smaller or closes it. Turned sideways, the picture is at the left and the timeline, tools and sheets at the right. On a tablet the tools sit in the middle and forms in a sheet are at most 720 wide.
- **Top bar:** the window has no frame. One slim bar holds the menu, saved time, project name, Layout, Shortcut, Settings, Share, Export and the window buttons. Its empty parts move the window.
- **Ratio change:** the preview goes from the old to the new shape in 450 ms. Every step draws the scene in its own size, so nothing is stretched.
- **One copy at a time:** a second copy could not save, because the storage is locked by the first. Starting the app again brings the open window to the front.

## Screens

The switch in the middle of the top bar (or `Alt + 1` to `Alt + 6`) changes the whole work area. The project, the time, the selection and the undo steps stay the same. Each screen has its own saved layout and its own saved layouts in the Layout menu. The last screen is remembered. There is no side menu; its pages are under "More" in the library.

| Screen | Special panels |
|---|---|
| Edit | Library, preview, properties, timeline |
| Audio | Mixer: volume, left/right, mute and solo for each layer, volume of everything, live meters, loudness. Meters: frequencies, left against right. Volume line and fade grips on the clips |
| Color | A rail with Basic, Wheels, Curves, HSL, Toning, LUTs, Film, Masks and Scopes. A bar over the preview with "Before", split view, side by side, false colors, stills, Bypass, Whole project, Reset colors and Save preset |
| Effects | Effect library, animation, cutout and masks |
| Subtitles | Transcript with its times, words and speakers at the left. Write, style, animate, translate and files at the right |
| Export | Ready-made choices, own presets, what to export, shape, several places at once, estimate, kind of file, size, frames, quality, Advanced, queue with progress and history, the range on the ruler, save one picture or the captions |

- `src/editor/screens.tsx` and `exportPanels.tsx` have the special panels, `OTHERS` in `Dock.tsx` their order.
- What a screen shows is chosen in three lists: `FIRST` (library tabs) and `TOOLS` (buttons over the timeline) in `DesktopEditor.tsx`, `TABS_OF` (properties) in `panels.tsx`.
- `J`, `K`, `L` play backwards, stop and play. Pressing `J` or `L` again plays twice and four times as fast (`shuttle` in `Engine.ts`).
- `npm run test:ui` tests the running app in Chrome (`tests/ui`). It needs Chrome and ffmpeg.
- `npm run test:desktop` builds the app and tests it in Electron: people, sound effects, export and captions behind the address `app://`.
- `trackLevel` (volume, mute, solo) and `panner` are used by playback and export, so both sound the same.
- The wheels are drawn by the shader in `chroma.ts`, for preview and export. Pictures larger than 8192 pixels, or than the card can take, are made smaller when the shader is used.

### Color workspace

- Every tool is a panel of its own (`COLOR_TOOLS` in `colorPanels.tsx`): on the right, below the preview, as a tab, floating or in its own window. The rail opens a tool where it is, and marks all tools that can be seen.
- The content follows the size of its panel, not of the window (container queries): sections stand in columns in a wide panel, wheels are four, two or one in a row, and the rail is a column or a row.
- HSL has "One color only". LUTs has the LUTs, the filters and the presets. Detail is in Basic. Toning has the tints for dark, middle and light parts. Film is the finish, apart from the corrections. Masks has the parts of the picture.
- Basic shows seven sliders first: Temperature, Tint, Exposure, Contrast, Highlights, Shadows and Saturation. The others are in "Advanced", which opens by itself when something in it is changed.
- Lift, Gamma and Gain are the light of the wheels for shadows, midtones and highlights: the same values, so both places always show the same. "Reset Advanced" takes only their light away and keeps the color of the wheels.
- Temperature is shown in kelvin (6500 is no change) and Exposure in stops. The project still keeps -100 to 100 (`KELVIN` and `STOP` in `colorPanels.tsx`).
- **Bypass** is `Item.gradeOff`. It is saved, can be undone, and counts in an export too. `drawItem` leaves the colors out; the values and keyframes stay. "Before" is only a look and changes nothing.
- **Parts** (`src/model/parts.ts`): `Item.parts` are more grades, one after the other, each with its own colors, strength and masks. While one is open (`openPart` in `useEditor.ts`), every color panel sees the clip through a lens: `projectIn` puts the values and keyframes of the part where those of the clip are, and `projectOut` writes every change back. So no panel has to know about parts. The project and the history never have an open lens. Keyframes are kept as `parts.<id>.adjust.exposure`. The place, size and time of the clip are not part of a part.
- A part starts as a circle, rectangle, straight line, person, sky, brush or everywhere. "Sky" is a straight mask with "One color only" on blue, not a model: it does not find a grey sky. "Person" uses the same model as the cutout.
- "Whole project" makes one layer (`gradeAll`) above all videos and below the titles. Its colors change everything under it.
- With several clips selected, "Match to" changes all of them in one step. It reads one picture of each clip, so it works best when the clips show the same things.
- "Side by side" shows both pictures whole, next to each other. The line of the split view cuts one picture.
- `src/model/scopes.ts` measures and `src/editor/scopes.tsx` draws, 15 times a second. The measured picture is made small first, so a single lost pixel may not count.
- A copy, a preset or a reset switches the colors on again.
- On a phone the tools are the row under the timeline, and each opens in a sheet under the picture.

### Colors

- Everything that changes a color is in one place, `recolor` in `chroma.ts`, for the preview, the export and the small pictures of the panels. `shaders.ts` has the steps, `gpu.ts` the graphics card (WebGL2), `light.ts` the math that both the card and the tests use.
- The order: green screen, color space of the file, blur and sharpness, light of the film (halation, bloom, soft lens), white balance, exposure and soft highlights in linear light, then brightness, contrast around the pivot, tone, wheels, curves, saturation, vibrance, hue, curves by color and by brightness, one color only, toning, the ready filter, LUT, film. Then every part does the same steps on that picture, and its masks and strength say how much of it is seen.
- **Color spaces** (`src/model/spaces.ts`): "Camera color" says what the file has (S-Log3, C-Log3, V-Log, LogC3, Apple Log and others). It is turned into Rec.709 before all other steps, and "Soft highlights" brings the light above white down. The project works in Rec.709, and files are written with 8 bits in Rec.709. There is no HDR export. HDR files that say what they are, are already converted by the browser.
- Film (`src/model/film.ts`): the grain is another one in every picture, and the same in the preview and the export.
- Between the steps nothing is rounded or cut off, so a later step can bring back what was above white. Only the end is rounded to 8 bits, with a little noise so that no bands show. The noise never changes a color that already is an exact value.
- Still 8 bits: the pictures that the browser gives us from a video, and the canvas on which the layers are put together.
- 100 of exposure is three stops. The white balance moves along the colors of daylight and lamps (`whiteMatrix`), and grey stays as bright as it is. `whiteFor` finds the sliders that make a picked color grey.
- White balance has three ways: "Grey" takes the cast of the clicked place away, "White" also sets the exposure so that the place is 95% bright (`whitePoint`), and "Auto" looks for pale parts by itself (`autoWhite`). While one of the pickers waits, the clip is shown without its colors, so the color of the file is measured, as the middle of 5 by 5 pixels. Places that are too bright or too dark are refused, and a color that cannot become grey gets a notice.
- Tone and curves are baked into a table of 4096 values with three rows (`bakeTables`). LUTs are 3D pictures on the card with the exact numbers of the file.
- `recolorTable` gives the exact numbers without noise. "Save as LUT" uses it. Blur and sharpness cannot be in a LUT.
- A device without float pictures on its graphics card gets a notice, and an export with colors stops with an error. There is no second, less exact way.
- `tests/grade-math.ts` is the same math written a second time for the processor. `tests/ui/pipeline.test.mjs` compares the card with it. A new step has to be added to both.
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
- **Zoom of the preview:** menu under the preview, or Ctrl and the wheel. The wheel alone, Space and drag, or the middle button move it. Key 0 shows all of it. Not saved with the project.
- **Overview:** `Overview.tsx` draws the whole project as a strip under the layers. Drag the frame to scroll, a side of it to zoom, double-click for the playhead. Setting "Overview".
- **Layer height:** `Track.height` in pixels, 24 to 200. Without it the normal height is used. Drag the lower edge of the layer buttons, or use the menus.
- **Linked clips:** clips with the same `Item.link` are moved, trimmed, cut, copied, deleted and get another speed together. Trimming stops where the first of them has to stop. "Put sound on its own layer" links both parts.

## Finder, history, keyframes, guide lines, gradients

- **Find an action** (`Ctrl+K`, `finder.tsx`): searches `ACTIONS` and a few tools without a key. `runsOf` is the one list of what each action does, for the keys and for the finder. Extra words to find an action by are in `OTHER_WORDS` in `settings.ts`.
- **History** (`stepsPanel.tsx`, `src/model/steps.ts`): the undo steps as a list. Names are made by comparing two steps, so an edit does not have to give a name. It lasts until the project is closed.
- **Keyframes** (`keysPanel.tsx`, `src/model/keys.ts`): one row for each value with keyframes. Moving always starts from the clip as it was when the drag began, so keyframes that pass others are not lost. The graph (`KeyGraph`) shows one value or its speed over time.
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
