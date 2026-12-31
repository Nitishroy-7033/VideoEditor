# OneClick on Linux

The same app as on Windows, as an AppImage (one file that runs) and a deb (for Ubuntu and Debian). Only for computers with x64.

## Make the files

- `npm run dist:linux`. On Linux it builds directly. On Windows it needs Docker Desktop, and the first time takes long.
- The result is in `release/`: `OneClick-<version>-x86_64.AppImage`, `OneClick-<version>-amd64.deb` and `latest-linux.yml` for updates.

## What is different

| Part | On Linux |
|---|---|
| Screens with X11 | The list shows every screen and window, as on Windows |
| Screens with Wayland | A program cannot see the list. There is one entry, "Screen or window", and the computer asks which one it gives |
| A page of the web | With Wayland the page is recorded directly, not its window. Nobody is asked |
| Sound of the computer | Works through PulseAudio, or PipeWire with its PulseAudio part |
| Sound of one program | Not possible. That needs `capture.exe`, which is for Windows only |
| The fast recorder | Not there. The browser part of the app records |
| Hiding OneClick in a recording | Not possible, so the setting is not shown |
| H.265 | Electron has no encoder for it on Linux |
| AAC | Electron has no encoder for it on Linux. `src/engine/aac.ts` loads our own when it is needed |

## Where it is in the code

- `electron/linux.cjs`: Wayland or not, and what to give when a screen is asked for.
- `src/engine/aac.ts` and `src/features/live/sound.ts`: the sound of exports and of a stream.
- `scripts/dist-linux.mjs` and `build.linux` in `package.json`: the files.

## Known problem

A desktop that puts windows side by side (sway, i3, Hyprland) makes OneClick narrower when a page of the web opens. Below 1024 wide the app shows the phone layout, and that closes the page. Let the windows float there.

## Not tested yet

- A shared screen with Wayland on a real desktop, as GNOME or KDE
- The keys for every program with Wayland
- The speed with a real graphics card. Without one, live streaming in 1080p is much too slow
- An update from one version to the next. `.github/workflows/release.yml` publishes only the Windows files, so a Linux app does not find updates yet
