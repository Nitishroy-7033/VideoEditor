# Record workspace: screen, cameras and microphones, as in OBS

Date: 2026-12-29. State: built, see "What is built". The rest of this file is the plan as it was. It builds on `docs/live-studio-plan.md`.

## What is built

The code is in `src/features/record/`, `electron/record.cjs`, `electron/capture.cjs` and `electron/capture/`. Tests: `tests/record.test.ts`, `npm run test:record`.

| Source in OBS | Here |
|---|---|
| Display, Window and Game Capture | Add > Screen, with small pictures. Any number. A game that takes the whole screen for itself may only work as a whole screen |
| Browser | Add > Screen > Page of the web. The page opens in a window of its own, without rights and without memory |
| Video Capture Device | Add > Camera. Phones are there too |
| Audio Input Capture | Always in the list under Sound. Any number |
| Audio Output Capture | "Sound of the computer": all that plays on the standard speakers. Not another output |
| Image, Image Slide Show, Text, Media and VLC | Add > Media. They become normal clips when the recording stops |
| Color | Add > Media > Behind everything |
| Scene | Setups: a set of sources with their places under one name |
| Application Audio Capture | Add > Sound > One program. Only on Windows. A program is in the list when it has opened its sound |
| Group | Not there |

- One clock (`clock.ts`) for all sources. A pause is cut out of every file at the same moment, and leaves a marker on the timeline.
- H.264 of the graphics card comes first, then software. The files are MP4, sound is Opus with 256 kbit/s.
- Keys in every program: Ctrl+Shift+F9 records and stops, Ctrl+Shift+F10 pauses. A small window with the time shows while another program is in front.
- Measured on a Ryzen 7 5800U that was busy with other programs: Chromium records a whole screen with about 18 to 29 pictures a second, although 60 are asked for. The helper reached about 51 for a screen, and between 48 and 60 for a window, depending on how busy the computer was.

### The helper for Windows

`electron/bin/capture.exe`, written in C# in `electron/capture/`. `npm run build:capture` builds it with the .NET SDK, only needed after a change there. The installer puts it beside the app.

- **Screen or window:** Windows Graphics Capture gives the pictures, the graphics card encodes them as H.264, and `capture.ts` writes them into the MP4 file. The live picture in the app still comes from Chromium.
- **Sound of one program:** process loopback of Windows (Windows 10 from version 2004), with all processes of the program. In the app it is a normal sound track, so the level, the pause and the layers work as for a microphone. When the program is closed and opened again, its sound comes back within about 2 seconds.
- **The clock begins 0.4 seconds after the button,** when all recorders already listen. Else the first sound is lost.
- **When the screen part cannot start,** Chromium records the screen as before.
- Sound effects of the speaker driver are in the recorded sound too. On the test computer quiet parts became louder.
- On battery, with nobody at the computer, Windows drew the screen only 13 times a second. No recorder gets more pictures than that.
- **Settings of a recording** (`RecordSettings.tsx`): output resolution, frames, quality, encoder, camera, mouse pointer, sound, count down, and one line for each track. They are kept in `quality.ts`. A source is opened again when a setting of it changes.
- **Recommended settings:** `system.ts` looks at the computer (`electron/system.cjs`), and the helper measures how many pixels a second the graphics card writes (`capture.exe speed`). `recommend.ts` has the rules: the encoder must be 1.5 times faster than the chosen sources need, and the files must fit on the disk. One button uses all of them.
- While the computer is locked with its monitors off, Windows hides the encoder of the graphics card. Then the processor is measured.
- The tests of the desktop app open their windows on the built-in screen (`scripts/builtin-screen.cjs`), so a connected monitor stays free.

## The goal

The home page offers two ways to start: "Record" and "Edit a video". Record opens its own view for recording only. Add any sources, choose the quality, press Record. Every source grows as a clip on its own layer. Pause stops all of them together, Resume goes on with all of them together, Stop leaves clips that can be edited at once.

**The difference to OBS:** OBS normally mixes everything into one finished picture. Here every source is its own file on its own layer. The camera can be moved, made smaller or removed after the recording, and each microphone has its own volume.

## What is there, and what is missing

| Part | Today | Missing |
|---|---|---|
| Sources | Screens, windows, cameras, microphones, computer sound, phones (`sources.ts`) | Part of a screen, pictures of the screens to choose from |
| Record together | Yes, one file and one layer for each source (`studioTools.ts`) | |
| Safe on the disk | Yes, written while it runs, found again after a crash (`recordings.cjs`) | |
| Pause | No | All |
| Quality | Fixed: VP9 or VP8 at 8 Mbit/s, 30 frames asked for (`takes.ts`, `sources.ts`) | Choice of quality, 60 frames, own settings for each source |
| Place in the picture | Cameras are shown as a grid | Screen with the camera in a corner, moved by hand |
| Screen of the app | A panel over the preview (`LiveStudio.tsx`) | Its own view, opened from the home page |
| While another app is in front | Nothing | Keys that work everywhere, a small control window |

## From the home page to the editor

```text
Home:    [ Record ]              [ Edit a video ]
         Screen, camera, voice    Start with your files

Record:  add sources > Record > Pause / Resume > Stop > [ Edit this recording ]

Editor:  the same project, every source on its own layer
```

- **A recording is a normal project from the start.** "Edit this recording" changes only the view. Nothing is exported, copied or imported, so it opens at once and in the same quality. Layers, names of the sources, places in the picture and pause marks are already there.
- **Before the first recording** there is no button to the editor. While recording it is hidden too. After Stop it is the main button, and "Record more" is beside it. More recordings go behind the first one on the timeline.
- **After Stop** the view plays the recording, so it can be checked before it is edited.
- **Back from the editor:** a "Record" button opens the same view for the open project, with the same sources. The new recording starts at the playhead or at the end, as today.
- **Leaving without a recording** leaves no empty project on the home page.
- The shapes for a new project (16:9, 9:16 and others) move under "Edit a video". A recording takes the shape of its first screen or camera.
- On the phone the home page stays as it is. Recording the screen on Android is not in this plan.

## The screen

```text
+--------------------------------------------------------------------------+
| < Home     Recording 29 Dec                       [ Edit this recording ] |
+----------------------+---------------------------------------------------+
| SOURCES         [+]  |                                                   |
|                      |                                                   |
| [] Screen 1       o  |              Your screen, live                    |
| [] Webcam         o  |                                                   |
| [] USB mic   ####-   |                                    +-----------+  |
| [] Headset   ##---   |                                    |  Webcam   |  |
| [] Computer  ###--   |                                    +-----------+  |
|----------------------|                                                   |
| WEBCAM               +---------------------------------------------------+
| Size      1080p    v |  (o) Record    00:00:00      High, 60 fps v       |
| Frames    30       v |                              2 h 10 min left      |
+----------------------+---------------------------------------------------+
| Screen 1   | [=================================>                         |
| Webcam     | [=================================>                         |
| USB mic    | [~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~>                         |
| Computer   | [~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~>                         |
+--------------------------------------------------------------------------+
```

How it stays calm:

- **Three areas:** sources, picture, timeline. No library, no effects, no properties panel here.
- **One "+" button** for all kinds of sources. For screens and windows it shows small pictures to choose from.
- **A source is one row:** icon, name, sound level, on or off. Anything more is in its menu.
- **Settings only for the chosen source,** under the list. Nothing chosen, nothing shown.
- **One quality choice** beside the Record button. Details are under "Custom".
- **While recording** the bar shows only Pause, Stop, the time and the space that is left. Sources cannot be removed by mistake.
- **An empty start** offers three buttons: "Screen", "Screen and camera", "Camera only". Each adds the sources, with the standard microphone.

The small control window, while you work in another app, is one row: level, time, Pause, Stop. It and the app itself are kept out of the recording where Windows allows it.

## Sources

No fixed limit on their number. When the computer cannot keep up, the app says so, it does not block.

| Kind | Lands as |
|---|---|
| Whole screen, one window | Video layer |
| Part of a screen | Video layer with the whole screen, cropped. The crop can be changed later |
| Camera, capture card | Video layer |
| Phone (CreatorCam) | Video layer, the full quality arrives after Stop as today |
| Any number of microphones | One sound layer for each |
| Sound of the computer | Sound layer |
| Picture, text, logo | A normal clip, as long as the recording. Nothing is encoded |

## Pause and Resume

One clock for the whole recording. It stands still while paused.

1. Pause notes one moment, T1. Every source drops what comes after T1.
2. Devices stay open, so Resume needs no waiting.
3. Resume notes T2. Every source goes on from T2, and T2 - T1 is taken off its times.

Example: record 10 s, pause for 60 s, record 5 s. Every file is 15 s long, and all go on at second 10.

- Pausing each recorder by itself is not enough: each reacts a little later than the other, and after many pauses the voice would no longer fit the lips. With shared moments the error does not add up.
- A mark is set on the timeline at each pause, so the place is easy to find.
- A phone goes on recording on itself. OneClick knows the pauses and cuts them out of the original when it arrives. So CreatorCam needs no change.

## Quality

The present recorder (`MediaRecorder`) gives little control and no exact times. It is replaced by a recorder on `mediabunny`, which is already in the project. It uses the encoder of the graphics card when there is a good one.

| Choice | For | Picture |
|---|---|---|
| Standard | Long recordings, small files | About 12 Mbit/s at 1080p |
| High (normal) | Nearly everything | About 25 Mbit/s at 1080p60 |
| Best | Small text, later zoom | About 50 Mbit/s at 1080p60, more for 4K |
| Custom | | Size, frames, codec, Mbit/s |

- Size is the real size of the screen. It is never made smaller unless you choose it.
- The numbers are start values. They are set after step 0 has measured them.
- Sound: 320 kbit/s Opus, or without loss. No noise removal while recording, it can be added later.
- The files are used as they are. Only the export encodes again.

**What cannot be promised:** no loss at all. Video encoders of graphics cards normally keep color at half the detail, so thin red or blue text can be a little soft. "Best" should look the same as the screen to the eye. Step 0 checks this with small text. If it is not good enough, a recorder outside the browser (ffmpeg) is the second way.

## Changes in the code

The feature has its own folder, by the rule in `AGENTS.md`.

```text
src/features/record/
  index.ts          the only door for the rest of the app
  RecordView.tsx    the whole view
  SourcesPanel.tsx  list, "+" and settings of the chosen source
  Stage.tsx         live picture, places of the sources
  RecordBar.tsx     Record, Pause, Stop, quality, time
  useRecord.ts      state: start, pause, resume, stop, move to the editor
  recorder.ts       new recorder with exact times and pause
  clock.ts          clock with pauses. Pure
  quality.ts        choices and the space they need. Pure
electron/record.cjs   small pictures of screens, keys that work everywhere, control window
tests/record*.test.ts
```

Existing files only get what connects it:

| Where | Change |
|---|---|
| `src/App.tsx`, `src/editor/useEditor.ts` | A state `recording` beside `home`: home, record view or editor. No seventh screen in the switch of the editor |
| `src/editor/HomePage.tsx` | Two large choices, "Record" and "Edit a video" |
| `src/editor/DesktopEditor.tsx` | "Record" button that opens the record view for the open project |
| `src/editor/studioTools.ts`, `sources.ts`, `src/engine/recorder.ts` | Shared with phones and voice over, so they stay in their place at first. They get openings for pause, size and frames, and use the new recorder |
| `src/model/takes.ts` | Pauses cut out of an original of a phone |
| `electron/main.cjs`, `preload.cjs` | Connect `record.cjs` |
| `src/design/components.css`, `src/styles/editor.css`, `ui.tsx`, `DESIGN.md` | Source row and record bar, also in the gallery |

`LiveStudio.tsx` goes away when the record view can do all it does, so there is only one place to record. What then belongs only to recording moves into the folder, as a step of its own without a change of behavior.

What is kept: one layer for each source, writing to the disk, recovery after a crash, camera cut with the keys 1 to 9, cut by who speaks.

## Risks to test first

1. **Load.** This computer has a Ryzen 7 5800U with built-in graphics and a 1080p screen at 60 Hz. Screen at 60 frames with one camera has to run without lost frames. Several screens or 4K may be too much.
2. **H.264 started late or not at all** on this computer with the old recorder (noted in `recorder.ts`). It must be tried again with the new one.
3. **Small text** in "High" and "Best".
4. **In step** after an hour and 20 pauses: every device has its own clock.
5. **Computer sound** is the whole computer, as one sound. One app alone is not in this plan.
6. **Protected video** (Netflix and others) is black. That is on purpose by Windows and cannot be changed.

## Steps

| Step | Content | Result to try |
|---|---|---|
| 0 | Small test of the new recorder: load, small text, H.264, pause | We know codec and numbers |
| 1 | New recorder with quality and pause, in the present live studio | Pause and full quality work |
| 2 | Two choices on the home page, record view with sources, settings, record bar and timeline, "Edit this recording" | From home to a recording to the editor |
| 3 | Places in the picture: drag and size of each source, kept on the clips | Screen with the camera in a corner |
| 4 | Keys that work everywhere, control window, countdown | Record while you work in another app |
| 5 | Part of a screen, pictures and text as sources, saved sets of sources | Free choice, as in OBS |

## Tests

Clock, pauses and space with unit tests. `npm run test:studio` gets pauses: all clips must have the same length and go on at the same moment. A real recording of the screen with a clock and a beep shows picture and sound in step, and lost frames are counted.

## Not in this plan

Live streaming, changing scenes with transitions while recording, the sound of one app alone, plugins of OBS, and recording the screen on Android.
