# The installer

One file, `OneClick-Setup.exe`. Its name is the same for every version. It shows our own window, and the features of the app slide by while it works.

## Parts

| Part | Job |
|---|---|
| `src/features/setup/` | The page in the window. `slides.ts` has the features, `pictures.tsx` their moving pictures, `state.ts` the states and the words |
| `build/setup/host/` | A small Windows program (C#) that shows the page with WebView2 and starts the real installer |
| `build/setup/webview2/` | The WebView2 library of Microsoft, version 1.0.2903.40 from nuget.org, with its license |
| `build/installer.nsh` | Puts the window into the installer and the uninstaller of electron-builder |
| `scripts/build-setup.mjs` | Builds the page and the program into `dist-setup` |

## How it works

1. The person starts the installer. It unpacks our window to the temporary folder and starts it.
2. The window starts **the same installer again** with `/S` (without a window). That one does the work.
3. The window counts the files that are written, and shows the progress from that. When nothing changes for some seconds, for example because Windows checks a large file, the bar goes on slowly and the words say so.
4. It checks that the app is in its folder and that Windows has the new version number. Only then it says "ready".

So electron-builder still does the installing. Updates in the app, `latest.yml` and the block map work as before.

**The plain installer is the safety net.** The window answers 0 (done), 1 (closed) or something else. With something else, the pages of electron-builder follow. This happens without WebView2, when the page does not come within 15 seconds, or when somebody chooses it after a problem.

## Three uses

| Use | What is different |
|---|---|
| Install | One button. Options: folder, icon on the desktop, open the app when done. For this person only, so no administrator |
| Update | From the app it goes on by itself when the app is closed. After 4 seconds it asks. Started by hand it asks first |
| Remove | Projects, settings and exports stay. There is no choice to delete them. The copy of the installer that is kept for the next update goes away |

An update that is installed when the app is closed has no window, as before.

## Updates in the app

`electron/update.cjs` looks at the releases of `Nitishroy-7033/oneclick` (public, only the releases; the code is private) when the app starts, and again every 4 hours. `src/features/update/` shows it.

1. A newer version is there: a card asks, on every screen except the record view. Later closes it until the next start. The button in the bar of the editor stays.
2. Update downloads it in the background. Only the parts that changed are loaded, when the app was installed with an update before.
3. When the app closes, the new version is installed without a window. The next start opens it. "Restart now" does it at once, but not while a stream, a recording or an export runs.

Only the installed app does this, not `npm run desktop`.

## Publish a new version

Push or merge to `main`. `.github/workflows/release.yml` tests the app, builds it and publishes it. Every installed app then offers the update. When a test fails, nothing is published.

- Every push to `main` makes a release, also one that only changes a text. Work that is not finished belongs on another branch.
- The number goes up by itself: 1.0.1, 1.0.2. `scripts/next-version.mjs` takes the newest tag and adds one. The number in `package.json` is not changed in the repository.
- For a larger step, set it before the push: `npm version 1.1.0 --no-git-tag-version`.
- When several pushes come while a release is built, only the newest one is built after it. It has the work of all of them.
- The name `OneClick-Setup.exe` never changes, so the link of the website always gives the newest version. The number that the website shows is set by hand in `website/src/data/content.ts`.
- A tag or a release made by hand works too: its new tag starts the same workflow, and the files are added to that release after some minutes. Do not upload them yourself.

`.github/workflows/website.yml` puts `website/` on GitHub Pages with every push to `main` that changes it.

## Rules

- The app always gets a folder of its own. Removing it deletes that folder, so it is never one with other files in it.
- While it works, the window cannot be closed. Half of the app would be missing.
- A slide only shows what the app really does.
- Only packages that `electron/` loads itself belong in `dependencies` of `package.json`. electron-builder packs all of them, with everything they need. What Vite puts into `dist` belongs in `devDependencies`. Before this rule the app had about 600 MB that nothing used, and files with paths so long that Windows could not update the app.

## Try and test

- An update in the real app: `npm run test:update -- old.exe new.exe`. It installs the old one into a test folder, serves the new one from this computer, clicks Update, closes the app and starts it again. A newer one to try with: `npx electron-builder --win --publish never -c.extraMetadata.version=1.0.1 -c.directories.output=release-next`. It does not start when OneClick is installed on this computer.
- The page in a browser: `npm run dev`, then `/setup.html`. Add `?mode=update&running=1`, `?mode=remove`, `?fail=1`, `?full=1` or `?seconds=60`.
- Pictures of every state: `node scripts/look-setup.mjs`.
- The finished file: `npm run dist:win`, then `npm run test:setup`. It installs the app into a test folder and removes it. It does not start when OneClick is installed on this computer. With a second file it also tests an update: `npm run test:setup -- old.exe new.exe`.
- `setup.exe /D=C:\Some folder` sets the folder, `/S` installs without a window.
