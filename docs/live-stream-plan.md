# Live streaming: go live on YouTube, Instagram and others

Date: 2026-12-29. State: all 5 steps are built and tested with servers on this computer. **No real platform was tried yet.** It builds on `docs/record-workspace-plan.md`.

## The goal

Press "Go live" and be seen on one or more platforms at the same time. No knowledge of bitrate, codec or keyframes is needed: the app chooses the settings and says why.

## Where it belongs: in the Record workspace, with a switch

At the top of the workspace: **[ Record | Go live ]**. The home page has one button for both, "Record or go live". The workspace opens on the side that was used last.

| Part | There already | Only for live |
|---|---|---|
| Screens, cameras, phones, microphones, sound of one program | Yes | |
| Places in the picture, crop, snap | Yes | |
| Texts, pictures, videos on top | Yes | A video also needs its sound in the stream |
| Setups (scenes) | Yes | Change them while live |
| Small window, keys in every program | Yes | "Live" and the time in it |
| Mixing everything into one picture and one sound | | New |
| Sending to platforms | | New |
| List of platforms, settings, advice, state of the connection | | New |

A workspace of its own would need the first five parts a second time, and people would set up their sources twice. What is new on the screen is small: one panel and one bar. So it is one workspace for people, but its code is a feature of its own: `src/features/live/`.

## What people see

```text
+--------------------------------------------------------------+
| Home   My stream             [ Record | Go live ]   Settings |
+-------------+------------------------------+-----------------+
| Sources     |                              | Where to        |
|  Screen     |                              |  YouTube    (on)|
|  Camera     |        The picture           |  Instagram  (on)|
|  Microphone |        as viewers see it     |  + Add platform |
|             |                              |                 |
| Setups      |                              | Quality         |
|             |                              |  Good (advised) |
|             |                              |  Check internet |
+-------------+------------------------------+-----------------+
| [ Go live ]      Ready: 2 platforms, internet is fast enough |
+--------------------------------------------------------------+
```

While live, the bar shows: LIVE, the time, mute, the state in words ("Good", "Internet is slow, quality lowered"), and "End stream". Every platform has its own state: Connecting, Live, Trying again, Failed. The timeline is not shown, because nothing on it is used while live.

## Add a platform

1. Choose YouTube, Instagram, Facebook, Twitch or Other.
2. Paste the stream key. The address is filled in where it is always the same. For Instagram and "Other", paste both.
3. A short help says where the key is found, with a button that opens the page of the platform in the browser.

- Several platforms can be on at the same time. One that fails does not stop the others.
- Instagram gives a new key for each stream, so the app asks for it every time.
- Title, privacy and chat stay on the page of the platform. No sign-in, no app that Google or Meta has to approve.
- Some platforms show the stream to viewers only after a click on their own page. The help says so, so nobody thinks it is broken.

## Settings without hard words

Recording and live have separate settings. Recording writes to the disk, so more is better. Live goes through the internet, so too much makes the picture stop.

| Choice | Picture | Sent for each platform | Internet needed for one platform |
|---|---|---|---|
| Easy on the internet | 720p, 30 frames | 3 Mbit/s | about 5 Mbit/s upload |
| **Good (normal)** | 1080p, 30 frames | 5 Mbit/s | about 8 Mbit/s upload |
| Smooth, for games | 1080p, 60 frames | 6 Mbit/s | about 9 Mbit/s upload |

- **The app advises one choice** and says why: "Good. Your internet can send 24 Mbit/s, and 2 platforms need 11." It looks at the internet, the number of platforms, and if the graphics card can encode.
- **Check internet** sends test data to a public speed test (Cloudflare), only after a click. No key and no video is in it.
- **Copy from recording** takes the frames, the size and the shape. The amount of data is lowered to what live can carry, and the app says so: "Copied. The quality was lowered to fit your internet." Copy the other way is there too.
- Hard numbers (Mbit/s) are under "More", closed.
- When the internet gets slow while live, the app lowers the amount by itself and raises it again later.

**Shape.** YouTube, Facebook and Twitch are normally wide, Instagram is tall. One stream has one shape. With both kinds chosen the app says so and offers: Wide (black bars on Instagram) or Tall (black bars on the others). A separate picture for each shape needs a second encoder and is not in the first version.

## Recording while live

The timeline stays on the screen while live, so the Go live side has everything that Record has, plus the platforms. There is no pause while live: the pause key mutes.

Before the stream starts, Go live asks "Keep a recording of this stream?":

- Yes: every source is recorded on its own layer, as in Record, and the finished picture is kept on a hidden, muted "Live stream" layer. After the stream the project opens with all of it, to edit.
- No: only the stream is made. That is light work for the computer, and nothing comes into the project.

Settings > Live > Keep a recording can change this to Always or Never, so it is not asked. The key that starts the stream uses the last answer.

A recording that was cut off by a crash stays on the disk, and comes back on the timeline when its project is opened again.

## Settings and folders

The settings have a page Recording and a page Live when the record workspace is open. The old recording dialog is gone; its button opens the settings on Recording. The panel Where to has only the platforms, and Add opens a window that asks for everything a platform needs. The panel Stream settings has the quality and the shape, and "More live settings".

The bar has a button for each scene, Mute, Hide camera and Pause. Mute silences everything for the viewers: microphones, the computer, films and music. Before the stream, Pause only links a scene. While it is live, a click shows that scene and mutes the microphones (Settings > Live > Pause). Without a linked scene the first click asks for it. Resume, or another scene chosen by hand, ends the pause and lets the microphones be heard again. Hide camera hides the cameras of the shown scene in all formats. The recording of each source keeps its sound.

Settings > Storage has two folders, chosen once (desktop only):

- Folder for recordings: every finished recording and kept stream is saved there as a video file by itself, named "Project - Source date time".
- Folder for exports: exports are saved there at once, without the dialog.

Projects stay in the storage of the app. It is fast, keeps older versions and survives a crash in the middle of a save. A whole project with its files can still be saved as one backup file.

## How it works

```text
sources -> mix picture (worker) -> H.264 --+--> copy on the disk
        -> mix sound            -> AAC ----+--> YouTube
                                           +--> Instagram
```

- Picture and sound are encoded once, then the same data is sent to every platform.
- **No ffmpeg.** Chromium encodes, and a small RTMP/RTMPS sender in `electron/live.cjs` sends. This keeps the installer small and avoids the license questions of ffmpeg.
- The mixing runs in a worker, so it goes on while another program is in front.
- **Keys are secrets.** They are encrypted with `safeStorage` of Electron and stay in the main process. The page can save and use a key, but never reads it back. Never in a log, a project or a backup.
- Only on the desktop. Android and the browser cannot open an RTMP connection from the page.

```text
src/features/live/
  index.ts        the only door
  LivePanel.tsx   platforms, quality, advice
  LiveBar.tsx     Go live, state, end
  useLive.ts      state
  platforms.ts    names, addresses, limits, help. Pure
  advice.ts       which quality fits, copy from recording. Pure
  mixer.ts, mixer.worker.ts   one picture and one sound, H.264 and AAC
  scene.ts        what is seen and heard, and where. Pure
  copy.ts         the copy on the disk
src/features/record/onAir.ts   gives the sources to the stream, the switch
electron/live.cjs   keys, internet check, connections
electron/rtmp.cjs   the RTMP sender
tests/live*.test.ts, scripts/test-live.mjs
```

The record view opens the live feature through its `index.ts`. The live feature does not know the record view.

## What was measured

In the Electron of this project on this computer, with a moving test picture, for 4 seconds of video each:

| Picture | Graphics card | Software |
|---|---|---|
| 720p, 30 frames | 72 a second | 58 a second |
| 1080p, 30 frames | 40 a second | 29 a second |
| 1080p, 60 frames | **49 a second, too slow** | 27 a second |
| 1080x1920, 30 frames | 46 a second | 29 a second |

- The numbers include drawing the test picture. H.264 with a constant amount and AAC both work here without another program.
- So "Good" fits this computer, but there is not much left over beside it. "Smooth" is not advised here.
- The Record workspace gets 18 to 29 pictures a second of a whole screen from Chromium. That fits 30 frames, not 60.

Limits of the platforms: YouTube's own page asks for a whole picture every 2 seconds, at most 4, with a constant amount. Facebook's own page asks for RTMPS. For Twitch, 6 Mbit/s is the limit named by Restream, not checked on a page of Twitch. For Instagram no official limit was found. Reports differ on which Instagram accounts get a key.

## What was tested

`npm run test:live` starts the built app with the test camera of Chromium and two RTMP servers of ffmpeg on this computer:

- Two servers get the stream at once, while a third address fails. Each file has H.264 and AAC, 1080p, close to 30 pictures a second, a whole picture at least every 2 seconds, and plays without an error, also after the amount was lowered.
- A film with a flash and a tone: picture and sound were less than 0.06 seconds apart, over the first 7 seconds only.
- Camera and film switched off and on while live, and mute: all seen or heard in the file.
- Tall, 1080x1920, with every source on its own layer. The copy is on the timeline, and the key is not in the stored file.
- A setup chosen while live changes the picture. A source that was off at the start gets no layer of its own, it is only in the copy.
- `tests/live.test.ts`: refused keys, a lost connection that comes back, slow internet, the advice.
- The hosts of YouTube, Facebook and Twitch answer with a valid certificate. No key was sent.

Not tested: a real platform, RTMPS up to the first picture, streams longer than half a minute, a game beside it.

## Risks to test first

1. **Load:** mix, encode and send, with a game or a call beside it.
2. **Our own RTMP sender** has to be accepted by every platform. First against a test server on this computer, then with a private stream of yours.
3. **Picture and sound in step** after an hour.
4. **Sending the same stream to several platforms:** Twitch allows it since 2023, with conditions. The help names them.

## Steps

| Step | Content | Result to try |
|---|---|---|
| 1 | Mixer, encoder, sender, against a test server on this computer | One stream plays in a player |
| 2 | Switch, platforms with keys, Go live and End, state of each platform | Live on several platforms |
| 3 | Quality, advice, internet check, copy from recording, lower and raise by itself | Nobody has to know a number |
| 4 | Change setups, hide, mute and move while live. A finished video as a source, with sound | Like scenes in OBS |
| 5 | Copy on the disk, every source on its own layer, "Edit this recording" | Edit the stream afterwards |

## Taken as given, because it was not answered

- Several platforms at once: yes.
- While live: change setups, hide, mute and move, with a direct cut. No fades.
- "Choose a recording and send it live" is step 4: a finished video is added as a source and plays in the stream.

## Not in this plan

Sign-in with YouTube or Meta, chat in the app, fades between setups, guests over the internet, live from Android.

A wide and a tall picture at the same time came later, as the plugin Output formats: see `docs/output-formats/plan.md`.
