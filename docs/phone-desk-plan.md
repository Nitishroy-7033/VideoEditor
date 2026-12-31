# Phone desk: control OneClick from the phone, like a Stream Deck

Date: 2026-12-31. State: **built, not yet tried on a real phone** (see the end). The mock is `docs/mocks/phone-desk.html`.
It builds on `docs/plugin-plan.md` (remote control) and `docs/live-studio-plan.md`.

## The goal

OneClick opens a page in the browser of a phone on the same network. The phone stands on the desk, upright or on its side. It shows large buttons and live information. No app has to be installed on the phone.

## What was decided

| Question | Answer |
|---|---|
| Parts besides the buttons | Live chat, sound mixer, status and timer, live picture |
| Permission | Scan a QR code, then click Allow on the computer, once for each phone |
| Where to edit | On the phone and on the computer |
| Turning the phone | Two own layouts, one upright and one on its side |

## What is there already, and what is new

| There already | New |
|---|---|
| The state of the studio and its actions: `electron/studio.cjs`, `src/features/remote/studio.ts` | A server for the page and its messages: `electron/desk.cjs` |
| A small WebSocket server: `electron/websocket.cjs` | The page itself: `desk.html`, `src/features/desk/` |
| The addresses of this computer in the network: `electron/link.cjs` | The list of allowed phones, and the question on the computer |
| The QR code of the phone dialog | The layouts and their editor |

The desk uses its own port (4466) and its own permission. The remote control for OBS tools does not change.

## Parts

| Part | What it does |
|---|---|
| Scene | Shows one scene. The scene that is on air is marked |
| All scenes | One button for each scene. New scenes come by themselves |
| Mute | Mutes one microphone or sound. It says "Muted" and changes its surface, not only its color |
| Show or hide | Shows or hides one source of the scene, as the camera |
| Go live, Record, Pause, Mark | Go live and ending a stream or a recording need a press of one second, so a touch by mistake does nothing |
| Sound mixer | A slider and a mute button for each sound |
| Status | Live or recording, the time, frames and lost frames |
| Live picture | What viewers see, about 5 small pictures a second. It is sent only while a phone shows it |
| Live chat | Reads the chat. Writing is not in the first version |

## Edit and view

- **View** is normal. Nothing can be moved.
- **Edit**: drag a part to move it, drag its corner to change its size, tap the cross to remove it, tap Add for a new part.
- The grid is 4 by 8 upright and 8 by 4 on its side. Everything fits on one screen, so nothing scrolls away.
- The layouts are saved on the computer. A change on the computer shows on the phone at once, and the other way.

## Safety

1. It is **off** until the owner switches it on in Settings > Phone desk.
2. Only devices in the same network are answered: the address of the device has to be in the network of this computer. All others are closed at once, also when a router forwards the port.
3. The QR code holds a secret that works once and for 2 minutes.
4. The computer then asks "Allow this phone?" with the name of the phone and a number of 4 digits that the phone shows too.
5. An allowed phone gets its own key. The computer keeps only its hash. Each phone can be removed in the settings, and it is cut off at once.
6. After 5 wrong tries an address waits for 30 seconds.
7. The server checks the names `Host` and `Origin`, so another website in the browser of the phone cannot use the desk.
8. Stream keys, files and settings are never sent. The phone can only do the actions in the list above.

**A limit that stays:** the page uses `http`, because a computer in a home network has no certificate that phones trust. The key itself never travels after the first time: the phone proves that it knows it. But somebody on the same Wi-Fi with special tools could read what the desk shows. So use it in your own Wi-Fi, not in a public one.

## What is not certain yet

| Question | Why | How it is settled |
|---|---|---|
| Chat of YouTube | Google has no open way to read it without a login. The plan is to read the chat page that OneClick shows already. It can break when YouTube changes that page | Step 5, with a real stream |
| Chat of Twitch | It can be read without a login, through its open chat connection | Step 5, with a real channel |
| Chat of other platforms | Not in the first version | - |
| Screen of the phone stays on | Browsers allow this easily only on `https`. The plan is a small silent video that plays | Step 6, on a real Android phone and an iPhone |
| Full screen on an iPhone | Only when the page is added to the home screen | Step 6 |

## Steps

1. Server, network check, QR code, question on the computer, list of phones. Tests for every refusal.
2. The page with scenes, mute, live, record and status.
3. Edit mode on the phone and on the computer, with two layouts.
4. Sound mixer and live picture. Measured: the stream must not lose frames because of it.
5. Chat of Twitch and YouTube, reading only.
6. A test on real phones, upright and on the side.

Each step ends with tests, the design check and a look at the screen.

## Files

- `electron/desk.cjs`, connected in `main.cjs` and `preload.cjs`
- `src/features/desk/`: `index.ts`, the page, the parts, the grid (pure), the layouts (pure), the settings page
- `desk.html`, as a new page of the build
- `tests/desk*.test.ts`, `tests/ui/desk.test.mjs`
- A heading "Phone desk" in `src/styles/editor.css`, new controls in `ui.tsx` and `gallery.tsx`

## What was built, and what was found (2026-12-31)

- The computer side is `electron/desk.cjs` and `electron/deskChat.cjs`. The page and the settings are `src/features/desk/`. The small picture is `src/features/live/look.ts`.
- The page comes over `http`, because a computer in a home network has no certificate. So the browser has no `crypto.subtle` and no wake lock. `proof.ts` has its own SHA-256, and `awake.ts` plays a small silent video to keep the screen on.
- The keys and the code are never sent as they are. Somebody with special tools in the same Wi-Fi could still read or change the page itself. So the settings say: use it in your own Wi-Fi, not in a public one.
- The small picture does not show plugin effects and changes between scenes.
- A button for a scene, a sound or a source keeps its name, not its id. So a layout works in every project that uses the same names.
- `npm run test:desk` plays a phone with Chrome and streams to ffmpeg. The stream lost no picture in 12 seconds with the live picture on the phone, and none in 12 seconds without it. The phone got 5 pictures a second.
- The chat reader read public Twitch channels and YouTube streams.

Not tried yet: a real Android phone, an iPhone, and if the screen stays on there.
