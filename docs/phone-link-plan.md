# CreatorCam and OneClick together: plan

Date: 2026-12-28. CreatorCam is in `E:\Camera`, OneClick is this project.

| Step | Feature | State |
|---|---|---|
| 1 | Send a Studio project from CreatorCam to OneClick, as a file or over Wi-Fi | Built. Tried on a phone over Wi-Fi: clips, look and order arrive. The way with a file is not tried |
| 2 | The same look in both apps: a sent project brings its looks as LUTs, and the camera copies "Your LUTs" of OneClick | Built. Tried on a phone, both directions |
| 3 | Script to rough cut: OneClick listens to the videos and puts the last good take of each line in the order of the script. The phone sends the text of its teleprompter along | Built. The text of the teleprompter arrives. A rough cut of a spoken take is not tried on a phone |
| 4 | Shoot list: OneClick asks for a shot (also for lines of the script that nobody said), the new clip lands in that place | Built. Tried on a phone: asked, recorded, sent, and it lands at its place |
| 5 | Phones as live cameras: several are seen in OneClick, recorded together and put in step by their sound | Built. Does not work through the hotspot of the phone, see below. Not tried again in a normal Wi-Fi |
| 6 | Steady picture from the motion sensor of the phone | Built. Tried on a phone. The motion is only in clips that were recorded with Stabilization off |

Tried on 2026-12-29 with one phone (TECNO LJ7, Android 16). The line went over USB debugging (`adb reverse`), because the Windows firewall of that computer blocked the way in. So the way through the Wi-Fi itself was not part of the test.

**Live cameras and the hotspot.** The computer was in the hotspot of the phone. The offer arrived, but no picture: the phone names only its address in the other Wi-Fi, not the one of its hotspot. OneClick now says so after 12 seconds, and it says "is a live camera now" only when the picture is really there.

## Rules

- The phone sends its own project as it is, and OneClick turns it into its own kind (`src/model/fromCamera.ts`). So there is one converter, and it can be tested without a phone.
- The file and the Wi-Fi way carry the same things: `creatorcam.json` and the media files.
- Everything over Wi-Fi is encrypted. The key is only in the QR code. Nothing goes through the internet.

## The package

`creatorcam.json`: `{ format: 1, app: 'creatorcam', project, files: [{ uri, name, kind, seconds, width, height }], looks: { [name or path]: { name, matrix } or { name, file } }, adjusts: { [clip id]: matrix }, script }`.
`files[n]` is `media/n` in the zip. `looks[..].file` is `luts/n`, in the binary form of CreatorCam (`Lut.kt`).
In the zip nothing is compressed. The ending is `.vproj`, so "Open backup" takes both kinds.

## Wi-Fi

Plain TCP, `electron/link.cjs` on the computer and `ComputerLink.kt` on the phone.

1. QR code: `creatorcamera://oneclick?h=<addresses>&p=<port>&k=<key>&n=<name of the computer>`. The key has 32 bytes.
2. The phone sends `OCL1` and 16 random bytes, the computer answers with 16 random bytes.
3. Each side has its own key: HMAC-SHA256 of the QR key over `phone` or `computer` and both random parts.
4. Then frames: length (4 bytes, big endian), then AES-256-GCM. The nonce is a counter. So nothing can be read, changed, left out or sent again by others.
5. The first byte of a frame is 0 for JSON or 1 for a piece of a file (`file` 4 bytes, `at` 8 bytes, then the bytes).
6. `begin` answers how much of each file is already there, so a broken transfer goes on where it stopped.
7. `ask` gets something from the page: `luts` is the list of the LUTs, `lut:<id>` is one of them (`src/model/toCamera.ts`).

   `shots` is the shoot list of the open project, `live:<json>` is the offer of a live camera.

## Shoot list

`Project.shots` (`src/model/shots.ts`). A shot remembers the clip before it, so it moves with the video. The library page "Phone" (`PhonePanel.tsx`) shows the list; "Cut to script" adds the lines that nobody said.
The clip comes in the same package, with `creatorcam.json` as `{ format: 1, app: 'creatorcam', shot: { id, project }, files: [one] }`. In an empty space it is cut to the length of that space. Elsewhere everything behind it moves back, on all layers. When the shot is gone, the clip goes to the library.

## Live cameras

WebRTC, `src/editor/liveTools.ts` here and `StreamOut.kt` on the phone. The phone sends its offer as `live:{"id","name","offer"}`, the answer comes back in the same reply. So no website and no internet is needed. Over the data channel OneClick sends `preview` at once, `onAir` while it records or streams, `facing` and `bye`.
Each phone is recorded with `MediaRecorder` as VP9. H.264 was tried: the encoder of the computer sometimes gives a file without a picture. The recording has the quality of the live picture, not that of a clip recorded on the phone.
Up to 6 phones. The clips start by the clock of the computer, then `matchClips` puts them exactly in step.

## Motion data

A clip that CreatorCam records without its own stabilization has one more box at the end of the MP4: `uuid`, id `OneClickTurns001` (`TurnTrail.kt`, read by `src/model/turns.ts`). All numbers are big endian.
Head: version 1, `held` in degrees, `flip` (0 or 1), width and height of the video as floats (long side of the camera picture = 1), count. Then for each picture six floats: time in seconds (negative after a pause), focal length (negative for the front camera), quaternion w, x, y, z from the phone to the world.
"Make steady" uses it when it is there, else it looks at the pictures as before. The box is lost when another app saves the video again. It does not correct the bending of single pictures, and it only knows how the phone turned, not how it moved to the side.

## What is not exactly the same

Fonts become the closest ones of Windows. The black cut is made of a fade and keyframes.

## Tests

`npm run test:phone` starts the built app and plays the phone (`tests/phone.mjs`). Chrome plays two live cameras. `TurnTrailTest.kt` writes its box to the file in `ONECLICK_TRAIL`. `ComputerLinkTest.kt` in CreatorCam talks to the real receiver when `ONECLICK_LINK` has its port and key.

## Live recording

The data channel of a live camera carries JSON.

| Way | Message | Meaning |
|---|---|---|
| To the phone | `{preview}` | OneClick shows the picture. It goes out, and the phone stays free. Sent with every new connection |
| To the phone | `{onAir}` | A recording or a stream runs (true) or ended (false). The phone is locked on its live screen meanwhile. A CreatorCam before 1.1.6 does not know `preview` and sends its picture only while this is true. It is known by a state without `held` |
| To the phone | `{facing}`, `{bye}` | Turn the camera, the connection ends |
| To the phone | `{clock: n}` | Answered at once with `{clock: n, at}`, the clock of the phone in milliseconds |
| To the phone | `{record: {on, take, project}}` | Start or stop the recording on the phone |
| From the phone | `{recording: {take, on, at, lost}}` | `at` is the first picture by the clock of the phone, `lost` means there is no own recording |
| From the phone | `{state: {camera, records, power: {battery, charging, free, hot}}}` | The parts can come apart |

The recording is sent as a package with `take: {id, project, device, after, more}`. `device` is the id the phone always uses. A long recording can be several files: `after` is the start of a file in seconds from the first one, `more` says that another one follows.
