# Audio Studio plan

The Audio screen gets two modes, Basic and Advanced, in the same place. Basic is the default and covers the everyday work in a few clicks. Advanced shows every control. Nothing that works today is rebuilt.

Decided on 2026-12-28:

- The Audio Studio is the existing Audio screen and Sound panel, not a new workspace.
- Built phase by phase. Each phase is approved on its own.
- The sound effects keep their fixed order in phases 1 and 2. A rack that can be reordered comes in phase 3, with a migration of old projects.
- The library grows by sounds made by the app itself and by the files of the user. No licensed music is shipped. Changed on 2026-12-29: a starter pack of CC0 sounds and an online search, see below.

## What is there today

Found by reading the code on 2026-12-28. The 25 tests of `tests/audio.test.ts` pass. The app itself was not opened for this audit, so "works" means: model, chain, panel and tests are there, and playback and export share one chain (`src/engine/sound.ts`).

| Feature | Status | Where |
|---|---|---|
| Clip volume to 200%, mute, fades, keyframes, volume line and fade grips on the clip | Fully working | `audioPanels.tsx`, `VolumeLine.tsx`, `sound.ts` |
| Crossfade, repeat, cut out silence | Fully working | `model/audio.ts` |
| Noise, hum 50/60 Hz, wind, sharp S | Fully working, one slider each | `effects.ts`, `public/denoise.js`, `public/effects.js` |
| Compressor (3 kinds), limiter | Fully working, amount only | `effects.ts` |
| Music gets quieter under speech ("Give way") | Fully working, amount only | `sound.ts` `talk()` |
| Equalizer with 3 bands and 4 presets | Fully working, basic | `effects.ts`, `catalog.ts` |
| Pitch, reverb, echo, chorus, distortion | Fully working | `effects.ts` |
| Speed without another pitch | Fully working | `engine/stretch.ts` |
| Loudness to −14 / −16 / −23 LUFS, clip or project | Fully working | `model/loudness.ts`, `listen.ts` |
| Live LUFS (now, so far), peak, "too loud" light, frequencies, left against right | Fully working | `meters.tsx`, `engine/meter.ts` |
| Mixer: volume, left/right, mute, solo for each layer | Fully working | `screens.tsx` |
| Sync by sound, start, end, playhead, marker. Move by ms | Fully working. Without a clear match it moves nothing, but shows no score | `audioTools.ts`, `model/match.ts` |
| Sound of a video on its own layer, linked | Fully working | `useEditor.ts` `detach` |
| Sound saved as MP3, WAV, M4A | Fully working. No FLAC, no choice of rate or channels | `listen.ts` |
| Voice over with microphone and level | Fully working | `audioPanels.tsx` |
| Waveform on clips | Fully working, one line for both channels | `Timeline.tsx` `Wave` |
| Library: 7 sounds made by the app, own files | Partly: no search, groups, favorites or preview | `library.tsx`, `catalog.ts` |
| Undo, saving, presets for sound | Fully working (part of `Item`) | `project.ts`, `presets.ts` |

Missing:

- Basic / Advanced switch, and the mode remembered
- One button "Enhance voice" with Light, Balanced, Strong, that looks at the sound first
- Before / after for the sound of one clip
- Less room echo
- Sync: a score, a question when the score is low, "replace the sound of the video" as one step
- Parametric equalizer with a curve to drag, 5 and 10 bands, high-pass, low-pass, notch
- Own values for compressor, limiter, sharp S, gate, expander
- "Give way" with attack, release, hold, threshold, a chosen voice layer, and its line on the music clip
- Delay, flanger, phaser, stereo width, exciter. Wet/dry for each
- Mono, swap sides, one side only, turn the phase
- True peak, momentary loudness
- Noise print, spectrogram, editing by frequency
- Effect rack: order, bypass, copy and paste
- FLAC, sample rate and channels when saving. More than 2 channels
- Layers: color, groups. Two lines in the waveform for stereo

## Phase 1: Basic mode and the gaps of the essentials (built on 2026-12-28)

1. **Mode.** `Segmented` Basic / Advanced in the head of the Sound panel. Kept in `model/settings.ts`. Both modes show the same `Item`, so nothing is lost by switching.
2. **Basic panel.** Four cards (`card-btn`): Enhance voice, Remove noise, Even loudness, Sync clips. Below them Volume, Fade in, Fade out. Then Speed, Pitch, Left/right in a closed section. Advanced is the panel of today.
3. **Enhance voice.** New `model/enhance.ts`: plain function from a `Scan` and a short spectrum to a patch of `Item` (denoise, hum, wind, sharp S, eq, compressor, limiter). It picks only what the sound needs: hum only when 50 or 60 Hz stand out, noise by the level of the quiet parts, no voice steps for music. Light, Balanced, Strong scale the patch. One undo step.
4. **Before / after.** The preview plays the selected clip without its changes (`Engine.hearPlain`, `plainSound`). Only for listening; export is not touched.
5. **Sync.** `matchClips` gives its score. Under a limit the app shows the result and asks before it moves. New button "Use this sound for the video": sync, mute the sound of the video, link both.
6. **Saving sound.** FLAC, sample rate (44.1 / 48 kHz), mono or stereo. Copy of the stream without encoding when nothing changes the sound and the kind fits.
7. **Tests.** Unit tests for `enhance.ts` and the score. UI tests for mode, cards, before / after. Export test: enhanced clip sounds the same as in playback.

Not in phase 1: less room echo (needs its own algorithm; built after phase 2).

## Phase 2: tools for creators (built on 2026-12-28)

Different from the plan below: the curve is `<PointCurve tone="sound">`, not a control of its own. The delay is the echo, now with "Echo again" and "Echo from side to side". Less room echo was built on 2026-12-29, after phase 2 (see below). New sounds are made by the app (`SOUNDS` in `catalog.ts`).

- Equalizer with points: `Item.eq` gets an optional list of bands (kind, Hz, dB, Q, on). The 3 sliders stay and are read as before. New control `<EqCurve>` in `ui.tsx`, built like `<PointCurve>`, in the gallery and `DESIGN.md`. Presets: Voice, Podcast, Music, Bass boost, Treble boost, Warm voice, Bright voice, Flat.
- Own values in Advanced for compressor (threshold, ratio, attack, release, knee, gain), limiter (ceiling), sharp S (frequency), and a new gate / expander stage.
- "Give way": attack, release, hold, threshold, the layer that counts as voice. Its line drawn on the music clip. "Make keyframes of it" for changes by hand.
- New stages: delay, flanger, phaser, stereo width, exciter. Mono, swap sides, one side, phase.
- Library: more sounds made by the app (risers, impacts, whooshes, room tones), groups, `Search`, favorites, used lately, listening before adding, length shown.
- Layers: color and name are there; add gain line in the head, and two lines in the waveform for stereo.

- Less room echo (built on 2026-12-29): `fx.room` and `fx.roomFor` in the noise worklet `public/denoise.js`. It guesses the late echo from what was heard up to now and turns that part of each frequency down. Tried on a computer voice in made rooms: at 100 with the normal length the pauses get 8 dB (echo of 1 s) to 19 dB (0.3 s) quieter, the words about 1 dB. With a length of 1 s the long echo gets 20 dB quieter, but the voice sounds less natural. Not tried on a recording of a real room.

## Sounds of other people (built on 2026-12-29)

Two parts, both only for a free app. If it ever earns money, the terms of Openverse, Freesound and Jamendo have to be read again.

- **Starter pack.** CC0 sounds and songs from Wikimedia Commons in `public/sounds`, listed in `src/data/soundPack.json`. `scripts/make-sound-pack.mjs` makes both again and stops when Commons does not say CC0. They work without the internet.
- **Online search.** Openverse, which searches Freesound, Jamendo and Wikimedia Commons (`src/model/sounds.ts`, `src/editor/soundSearch.ts`). Only CC0 and CC BY: licences that forbid changes or videos that earn money are left out. Without a key Openverse allows 10 searches a day for each internet address, so it searches only on Enter and keeps answers for a week. More would need a key on a server of our own, never in the app.
- **Getting the files.** Jamendo refuses web pages, so the desktop app loads the file in `electron/main.cjs` (only from these three sites) and Android in the system. In a browser Jamendo sounds can be played but not added.
- **Credits.** Each file keeps who made it (`MediaMeta.credits`), also after reversing and merging. The Audio screen lists the ones on the timeline and copies them as text.

## Phase 3: professional

- Effect rack: `Item.chain`, an ordered list. Old projects are read as the fixed order of today. Bypass, reset, copy and paste, own presets.
- Noise print and spectral noise removal (new worklet). Listening to only what is taken away.
- Spectrogram panel with a selection in time and frequency.
- True peak and momentary loudness in `LoudnessMeter`. Goals as presets that can be changed.
- More than 2 channels: reading, mapping, export.

## Rules for all phases

- One chain for playback and export (`sound.ts`). A new effect is a `StageMaker` in `effects.ts`, never code in a panel.
- Every new value is in `Item`, so undo, saving, presets and keyframes work without more code. Add it to `SOUND` in `project.ts`.
- Controls only from `ui.tsx`, values only from tokens. `npm run check:design`, `npm test`, `npm run test:ui`, `npm run build` before a phase is done, and a look at the screen in the running app.
