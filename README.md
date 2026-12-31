<div align="center">

<img src="public/icon-192.png" width="96" alt="OneClick icon" />

# OneClick

**A full video editor, recorder and live studio that works on your own device.**
One React app for Windows and Linux (Electron) and Android (Capacitor).

[![Release](https://img.shields.io/github/v/release/Nitishroy-7033/VideoEditor?label=download)](https://github.com/Nitishroy-7033/VideoEditor/releases/latest)
![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20Linux%20%7C%20Android-4b5563)
![React 19](https://img.shields.io/badge/React-19-61dafb)
![Electron 39](https://img.shields.io/badge/Electron-39-47848f)

<img src="docs/screenshots/edit.png" alt="The Edit screen of OneClick" width="100%" />

</div>

---

## Contents

- [Why OneClick](#why-oneclick)
- [Screenshots](#screenshots)
- [Features](#features)
- [Download and install](#download-and-install)
- [Run from source](#run-from-source)
- [Scripts](#scripts)
- [Project structure](#project-structure)
- [How it works](#how-it-works)
- [Tests](#tests)
- [Design system](#design-system)
- [Contributing](#contributing)
- [Documentation](#documentation)

## Why OneClick

- **Everything stays on your device.** Captions, cutouts, face tracking and translation run locally. No account and no upload.
- **One app for the whole job.** Record, edit, grade colors, fix sound, make subtitles, export, and go live.
- **One code base.** The same React UI runs on the desktop and on an Android phone.

## Screenshots

### Home

Projects save automatically. Start a new project in a shape, open a backup, or continue the last edit.

<img src="docs/screenshots/home.png" alt="Home page with projects" width="100%" />

### Edit

Free layers for video, text, effects and audio. Move, trim, split, snap, zoom and add markers. The panel at the right changes every value of the selected clip.

<img src="docs/screenshots/edit.png" alt="Edit screen" width="100%" />

### Audio

Volume, fades, noise removal, equalizer, compressor, loudness in LUFS, and meters.

<img src="docs/screenshots/audio.png" alt="Audio screen" width="100%" />

### Color

Basic correction, wheels, curves, HSL, toning, LUTs, film looks, masks and live scopes.

<img src="docs/screenshots/color.png" alt="Color screen" width="100%" />

### Effects

A sorted list of effects on each clip, or on an effect layer that changes everything below it.

<img src="docs/screenshots/effects.png" alt="Effects screen" width="100%" />

### Subtitles

Captions from speech (Whisper, on this device), a transcript, word times, looks, speakers and translations. Opens and saves SRT, VTT, ASS and SSA.

<img src="docs/screenshots/subtitles.png" alt="Subtitles screen" width="100%" />

### Export

MP4, MOV, MKV and WebM with H.264, H.265, VP9 or AV1. Presets, ranges, a background queue, and a check of every finished file.

<img src="docs/screenshots/export.png" alt="Export screen" width="100%" />

### Record and live

Scenes and sources: screens, cameras, phones, microphones, text and pictures. Record them, or stream to several platforms at the same time.

<img src="docs/screenshots/record.png" alt="Record screen" width="100%" />

### Settings

Mode (dark, dim, black, blue, light), accent color, roundness, animations, storage and more.

<img src="docs/screenshots/settings.png" alt="Settings" width="100%" />

### Phone

The same editor with a touch layout for Android.

<p align="center"><img src="docs/screenshots/phone-edit.png" alt="Phone layout" width="320" /></p>

## Features

| Area | What you can do |
|---|---|
| **Import** | Videos, images and sounds by button, by drop on the window, or by drag from the library |
| **Timeline** | Any number of layers. Move, trim, split, duplicate, copy, paste, snap, zoom, markers. Lock, hide and mute layers |
| **Picture** | Position, size, rotation, slant, flip, crop, perspective corners, 13 blend modes, opacity, 14 color adjustments |
| **Text and shapes** | Fonts, spacing, box, border, shadow. Rectangles, stars, arrows and more |
| **Animate** | Keyframes for almost every value, speed curves, motion paths, motion blur, text letter by letter |
| **Transitions** | At the start and end of a clip. Two clips that touch blend together |
| **Cutout** | Remove the background of people without a green screen (MediaPipe), chroma key, drawn masks |
| **Tracking** | A clip, mask or effect follows an object or a face. The result is normal keyframes |
| **Color** | Wheels, curves, HSL, split toning, `.cube` LUTs, auto color, match clips, camera color spaces, scopes |
| **Sound** | Remove noise, echo, hum and wind. Compressor, limiter, EQ, pitch, reverb. Ducking, silence cut, sync of two recordings |
| **Captions** | From speech on this device (Whisper), from text, or from SRT / VTT files. Translation on this device |
| **Structure** | Merge clips, layouts, anchor point, cuts at scene changes, stabilization, freeze frame, reverse |
| **Projects** | Auto save, home page, `.vproj` backup with all media, restore of the last 20 states |
| **Export** | MP4, MOV, MKV, WebM. H.264, H.265, VP9, AV1. Other shapes (reframe), several outputs, subtitle files, loudness goal |
| **Record** | Screens, cameras, the sound of one program, phones as cameras, scenes, pause, quality presets |
| **Live** | Stream to several platforms with RTMP. Stream keys are encrypted |
| **Phone link** | Use an Android phone as a wireless camera with a QR code |
| **Remote** | Control from tools that speak obs-websocket 5 |
| **Plugins** | Built-in plugins with a switch for each one. Each plugin runs in its own process |
| **Updates** | The app finds a new version on GitHub and installs it after you agree |

## Download and install

Get the latest version from the [Releases page](https://github.com/Nitishroy-7033/VideoEditor/releases/latest).

| Platform | File |
|---|---|
| Windows | `OneClick-Setup.exe` |
| Linux (x64) | `OneClick-<version>-x86_64.AppImage` or `OneClick-<version>-amd64.deb` (see [docs/linux.md](docs/linux.md)) |
| Android | Build it from source (see below) |

Every push to `main` makes a new release with GitHub Actions.

## Run from source

You need:

- Node.js 26 (the version that the release build uses)
- Google Chrome (for the UI tests)
- `ffmpeg` on the `PATH` (for the tests only)
- Android Studio (for Android only)

1. Install the packages.

   ```powershell
   npm install
   ```

2. Start the app in the browser at `http://localhost:5173`.

   ```powershell
   npm run dev
   ```

3. Or start the desktop app with Electron.

   ```powershell
   npm run desktop
   ```

4. Or run it on an Android phone.

   ```powershell
   npm run android:run
   ```

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the web app with Vite |
| `npm run desktop` | Starts Vite and Electron together |
| `npm run build` | Checks the design system and types, then builds `dist/` |
| `npm test` | Runs the unit tests in `tests/*.test.ts` |
| `npm run test:ui` | Runs the UI tests in headless Chrome |
| `npm run check:design` | Finds code that breaks the design system |
| `npm run dist:win` | Builds the Windows installer |
| `npm run dist:linux` | Builds the Linux packages |
| `npm run android:sync` | Builds and copies the app into the Android project |
| `npm run site:build` | Builds the showcase website |

Other test commands: `test:desktop`, `test:phone`, `test:studio`, `test:record`, `test:live`, `test:formats`, `test:plugins`, `test:setup`, `test:update`.

## Project structure

```text
src/
  model/        Project data and every edit as a pure function
  engine/       Drawing, playback, sound, export, vision, speech
  editor/       Desktop and phone screens, panels, timeline
  features/     One folder for each feature (record, live, plugins, ...)
  design/       Tokens, base styles, shared control styles, gallery
  components/   Icon and other shared parts
  data/         Catalog of filters, effects, fonts, templates, sounds
electron/       Main process: files, recording, live, plugins, updates
android/        Capacitor Android project
tests/          Unit tests; tests/ui has the UI tests
scripts/        Build, test and design-check scripts
docs/           Plans and how each part works
website/        Showcase website
```

## How it works

- **The project is plain data.** Every change is a pure function that returns a new project. Undo keeps 50 steps.
- **One engine draws one moment.** `src/engine/draw.ts` draws the project on a canvas. The graphics card does the colors and the green screen.
- **Export writes frame by frame.** `mediabunny` and WebCodecs write the file. Then the app opens the file and checks it.
- **AI runs locally.** Whisper makes captions, MediaPipe finds people, and Transformers.js translates.

More detail: [docs/editor-plan.md](docs/editor-plan.md).

## Tests

```powershell
npm test
```

```powershell
npm run test:ui
```

The UI tests make their own test media with `ffmpeg`. Then they open the real app in headless Chrome. To run only some tests, add their names: `npm run test:ui -- audio color`.

## Design system

The look is a calm charcoal studio. Gold marks where you are, blue shows an amount, and green means on.

- All values are tokens in `src/design/tokens.css`.
- All shared controls are in `src/editor/ui.tsx`.
- Open `http://localhost:5173/design.html` to see every part.

Read [DESIGN.md](DESIGN.md) before you change a screen.

## Contributing

1. Read [AGENTS.md](AGENTS.md) and [DESIGN.md](DESIGN.md).
2. Put a new feature in its own folder: `src/features/<name>/`.
3. Make sure these pass before you open a pull request:

   ```powershell
   npm run check:design
   ```

   ```powershell
   npm test
   ```

   ```powershell
   npm run test:ui
   ```

   ```powershell
   npm run build
   ```

## Documentation

| Topic | File |
|---|---|
| Editor | [docs/editor-plan.md](docs/editor-plan.md) |
| Record | [docs/record-workspace-plan.md](docs/record-workspace-plan.md) |
| Live streaming | [docs/live-stream-plan.md](docs/live-stream-plan.md) |
| Live studio | [docs/live-studio-plan.md](docs/live-studio-plan.md) |
| Phone link | [docs/phone-link-plan.md](docs/phone-link-plan.md) |
| Audio studio | [docs/audio-studio-plan.md](docs/audio-studio-plan.md) |
| Plugins | [docs/plugins/](docs/plugins/) |
| Installer and updates | [docs/installer.md](docs/installer.md) |
| Linux | [docs/linux.md](docs/linux.md) |
