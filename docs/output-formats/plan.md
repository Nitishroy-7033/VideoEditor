# Output formats: a format and a layout for each platform

Date: 2026-12-30. State: **built. The code is in `src/features/formats/`, the plugin in `electron/plugins/output-formats/`.** It was tested with servers on this computer (`npm run test:formats`), not with real platforms.

The mock uses the real controls: `npm run dev`, then `http://localhost:5173/docs/output-formats/mock.html`.

## What was decided

| Question | Answer of the owner |
|---|---|
| Format for each platform | Yes. Platforms can use the same format, or each one its own |
| Layout | It can be changed for each format |
| Resolution | A list of usual sizes, and an own width and height |
| Recording | One size only: the largest of all formats that are sent |
| Plugin | "Output formats", switched on or off in Plugins. It is on from the start since 2026-12-31 |

## How it works

- A **format** has a name, a width, a height and a layout. The app begins with Horizontal (1920 × 1080) and Vertical (1080 × 1920).
- In Where to, each platform has a list to choose its format. Instagram begins with Vertical, the others with Horizontal.
- Platforms with the same format share one picture. It is drawn and encoded once.
- Two platforms can have the same size and another layout: add a second format with that size.
- The preview has a tab for each format. A source that is moved, sized or hidden there changes only in that format, in that scene.
- Sound, scenes, filters, the Pause button and Mute are the same in all formats.
- A new format begins with the layout of the first one. "Copy layout from" takes the layout of another one later.
- Two formats can be equally large, as 1920 × 1080 and 1080 × 1920. Then the recording takes the one that is higher in the list.
- While live, layouts can be changed. Formats, sizes and platforms cannot.
- If the plugin is off, everything is as today: Wide or Tall, one picture for all. Formats and layouts are kept for later.

## Limits

- A size is from 240 to 3840 for each side, and even. The encoder needs even numbers.
- YouTube takes up to 2160p, the other known platforms up to 1080p (`TALLEST` in `platforms.ts`). A format that is too large gives a notice, and Go live waits until it is changed.
- Each format is more work for the computer and the internet. The last measurement was 88 pictures a second for one 1080p picture without effects, on the test computer. Two formats with 30 frames need 60, so they should fit. Two with 60 frames need 120 and do not fit.
- The check in Quality counts every format, and says so before the start when it is too much.

## What changes

| Part | Change |
|---|---|
| `electron/plugins/output-formats/plugin.json` | New plugin. It switches on a part that is in the app |
| `electron/plugin-check.cjs`, `src/model/plugins.ts`, `things.ts` | A new field `parts: ["formats"]`. The rules stay number 1, because nothing old changes |
| `src/features/formats/` | New feature: formats, their checks, layouts, the largest one, the list and the popup |
| `src/features/record/` | A scene keeps places for each format. The preview gets tabs, and Properties change the format that is shown |
| `src/features/live/mixer.ts`, `mixer.worker.ts` | One worker draws and encodes several formats. Sources and sound come in once |
| `src/features/live/useLive.ts`, `advice.ts` | Groups the platforms by format, and has megabits for each format. Only the largest goes to the copy |
| `electron/live.cjs`, `preload.cjs` | One stream for each format. A slow platform lowers the megabits of its own format only |

Old scenes and settings open as before. Their places become the layout of the first format.

## Steps

1. Plugin and formats: list, popup, a format for each platform. Unit tests for sizes, cleaning and the largest one.
2. Layout for each format: places in scenes, tabs in the preview, copy a layout.
3. Several pictures: worker, sender, megabits for each format.
4. Recording in the largest format, for the copy and for the layers in the project.
5. Tests and docs: `test-live.mjs` with two servers, one 1920 × 1080 and one 1080 × 1920. It checks the size and the layout of each, one recording, and sound in both. Then speed with 1, 2 and 3 formats, and all usual checks.

## Not in this plan

- Two previews side by side
- Other frames a second, or another delay, for each format
- Formats on the phone
- A test on the real platforms: it needs the accounts of the owner

## Open risk

`scripts/test-filters.mjs` and `scripts/test-record.mjs` failed now and then with the warning that a video frame was not closed. Chromium loses a picture that comes in while a read waits and the track stops. The recorder and the mixer now take that picture first. On a very busy computer the warning can still come, but rarely.
