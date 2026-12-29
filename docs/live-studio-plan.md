# Live studio: record many devices straight into the timeline

Date: 2026-12-28. State: steps 1 to 4 are built in both apps, step 5 in OneClick (it needs nothing from the phone). Step 0 has begun: see "Tried on real phones". It builds on `docs/phone-link-plan.md` (live cameras, step 5).

## How it is built

| Part | Where |
|---|---|
| Layers and their devices | `Track.source`, `Track.cut` in `src/model/project.ts`, list of devices in `src/editor/sources.ts` |
| Recording, landing, originals | `src/editor/studioTools.ts`, `src/engine/recorder.ts`, `electron/recordings.cjs` (pieces on disk, recovery after a crash) |
| Places and speed of an original | `src/model/takes.ts`, sound compared by `lineUp` in `src/engine/listen.ts` |
| Camera cut, keys 1 to 9 | `src/model/angles.ts` |
| Cut by who speaks | `src/model/speakers.ts`, window in `src/editor/speakerCut.tsx` |
| Screen | `src/editor/LiveStudio.tsx` (Shift + C), growing clips in `src/editor/Timeline.tsx` |
| Phone | CreatorCam: `StreamOut.kt`, `ClipWriter.kt`, `CameraScreen.tsx`, `src/features/stream/originals.ts` |

On the phone WebRTC owns the microphone, and the clip hears along (`StreamOut.feed`). An original is sent as a package with `creatorcam.json` and the id of the recording. A phone that cannot record while it is live says so, and its layer keeps the live quality.

**Cut by who speaks.** It compares the loudness of the microphones, ten times a second. Every microphone hears everyone, so first the difference in how loud they are set is taken out. Then the best row of cameras is calculated for the whole recording: each shot lasts at least the chosen time, and a short word of another person is no cut. In a pause the camera stays. A camera that shows everyone is seen while several people speak. `Track.voice` remembers which microphone belongs to a camera. When the microphones do not tell who speaks, nothing is cut and a message says so. The result lies on the layer "Camera cut", so every cut can be changed as usual. It was tried with made sounds only, not with a real conversation.

`npm run test:studio` plays three phones in Chrome, with one lost connection, the originals and a crash. What only real phones can show: two encoders and one microphone together, heat, and an hour of recording.

## Tried on real phones

| Date | Test | Result |
|---|---|---|
| 2026-12-29 | One phone (TECNO LJ7), one minute | Works, reported by the user |
| 2026-12-29 | One phone, the computer in its hotspot | No picture. The phone names only its address in the other Wi-Fi. Use the same Wi-Fi for both |
| | Two or three phones: in step, originals arrive | Open |
| | One hour: heat, battery, in step at the end | Open |

## The goal

A podcast with 3 phones: open a project, link each phone to a layer, press Record once. Three clips grow on their layers while people talk. Press Stop: they are in step, and the edit can begin at once. Any layer can be linked to any device that gives picture, sound or both.

## What was there before, and what was missing

| Part | Today | Missing |
|---|---|---|
| Many phones live | Up to 6, seen on the library page "Phone" | A phone gets a new id each time, so a layer cannot remember it |
| Record all at once | Yes, one button | It is not linked to layers. Clips appear only after Stop, always behind the video |
| In step | By the clock, then by sound | Correction of clocks that drift apart in a long recording |
| Quality | Only the live picture | The full recording of the phone. Today going live ends a recording on the phone |
| Long recordings | Kept in memory until Stop. At 12 Mbit/s that is 5.4 GB for each phone and hour | Must be written to disk while recording. This comes first |
| Microphone of the computer | Voice over: a growing waveform on its layer | One microphone only, only as voice over |
| Webcam, screen, capture card | No | All |
| Changing between angles | Cut and hide by hand | One key for each camera |

## How it works for the user

1. **Link.** The head of each layer gets a source button. Its list shows every device: phones, cameras, microphones, screen, sound of the computer. For a device with both: "Picture and sound", "Picture only", "Sound only". The project remembers it, and the layer shows a dot: connected or not.
2. **See.** While sources are linked, the preview can show a grid of all live pictures, with sound meters and battery, free space and connection of each phone.
3. **Record.** One button. On every linked layer a clip grows, from the playhead on, or at the end of the video.
4. **Switch while recording (optional).** Keys 1 to 9 choose the camera that is seen. Each press becomes a cut.
5. **Stop.** The clips are in step and can be edited at once. The full quality of the phones arrives in the background and takes the place of the live copy. All cuts stay.

"Realtime" means: the clip grows and its live picture is seen. Playing back or cutting the part that is still being recorded is not in this plan. That is possible from the moment of Stop.

## Main decisions

**Two recordings for each phone.** The phone records in full quality on itself, and OneClick records the live picture as a small copy. A weak Wi-Fi then spoils only the copy, not the recording. The editor already has small copies for playback (`proxyUrl`), so the live picture becomes that copy and the file of the phone the original. Until it has arrived, export asks to wait or to use the live quality.

**Clips on normal layers.** No new kind of clip. Every device has its own layer. A layer "Camera cut" above them holds clips of the same files, one for each switch. So all present tools, effects and exports work with it, and a cut can be moved with the roll tool.

**Exact time.** OneClick measures the clock of each phone over the data channel, starts all together, and checks with the sound. Clocks of devices drift: at 30 millionths that is 0.1 s in an hour, which can be seen on lips. So the sound is compared at the start and at the end, and the speed is corrected by that tiny part.

**One sound for the podcast.** By default only one sound is heard: the best microphone, for example one linked directly to the computer. The sound of the phones is kept but muted, and used to put them in step.

## Changes in OneClick

| Where | Change |
|---|---|
| `src/model/project.ts` | `Track.source?: { device, name, picture, sound }`, kept in the project |
| `src/editor/sources.ts` (new) | One list of all devices with one shape: `{ id, name, kind, stream, state }`. Phones from `liveTools.ts`; cameras, capture cards and microphones with `getUserMedia`; the screen with `getDisplayMedia` |
| `src/editor/liveTools.ts` | Record by layer, in pieces to disk, go on after a lost connection |
| `electron/main.cjs`, `preload.cjs` | Write the pieces to a file, find unfinished recordings after a crash, choice of screen, sound of the computer |
| `src/editor/Timeline.tsx` | Source button in the head of a layer, the growing clip (as `LiveVoice` does for the voice) |
| `src/editor/Preview.tsx` | Grid of the live pictures |
| `src/model/angles.ts` (new) | Camera cut: from switches to clips, change the angle of a clip, tests |
| `src/engine/listen.ts` | Compare at start and end, correct the drift |
| `src/editor/cameraTools.ts` | Take the original of a phone and put it under the clip of the live copy |
| `src/editor/useEditor.ts` | The voice over uses the same recorder, so there is only one |

## Changes in CreatorCam

| Where | Change |
|---|---|
| `StreamOut.kt` | A fixed id for each phone, answers for the clock, state (battery, free space, heat), more than one start without a new connection |
| `CameraScreen.tsx`, `streamControl.ts` | Commands to start and stop a recording. Going live no longer ends it. Lock screen shows "Recording" and the time |
| `ClipWriter.kt` | Notes the exact time of its first picture on the shared clock |
| Microphone | Recording and live sound need the microphone together. Best way: one reader that gives the sound to both |
| `Handoff.kt` | Sends the original after Stop, goes on where it stopped, keeps it on the phone until OneClick has it |
| Settings | "Use only as a microphone": no picture, less heat |

## Risks to test first

1. **Can the phone record and stream together?** The engine draws both from the same picture, so the way is there. Two video encoders and one microphone at the same time have to be tried on your phones. If it fails on one, that phone uses the live quality only.
2. **Heat and battery** in an hour of recording. Charge the phones. Live at 720p by default.
3. **Load of the computer.** It encodes every live picture again. Has to be measured with 3 and more.
4. **Space.** An hour in 1080p at 12 Mbit/s is 5.4 GB for each phone. Show the time that is left on both sides, and warn before the start.
5. **Wi-Fi.** Sending the originals takes time: 16 GB at 200 Mbit/s are about 11 minutes. They can be sent later, or by cable as files.

## Steps

| Step | Content | Result to try |
|---|---|---|
| 0 | Try risk 1 on real phones, together with the test of the present live cameras | We know if the main decision holds |
| 1 | Record to disk, layers linked to phones, growing clips, start at the playhead | A podcast in live quality, directly on the layers |
| 2 | Recording on the phone at the same time, originals replace the live copy, drift correction | Full quality without any extra work |
| 3 | Cameras, capture cards, microphones, screen and sound of the computer as sources | Any device on any layer |
| 4 | Camera cut: grid, keys 1 to 9 while recording and afterwards | Edit by pressing keys |
| 5 | Cut by who is speaking | A first edit without work |

Step 5 works best when every person has their own microphone, or a phone near them.

## Tests

Pure parts (angles, drift, layers) with unit tests. `npm run test:phone` gets three played phones, one that loses its connection, and a long recording. Real phones: one hour with three of them, checked at the start, middle and end.

## Not in this plan

Live streaming to YouTube or others, guests over the internet, cameras that are reached only through their own app, and OneClick on Android as the receiver.
