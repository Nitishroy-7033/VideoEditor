# Plugin store: a server with the plugins, and a pop-up to install them

Date: 2026-12-30. State: **built.** How to run the server: `store-server/README.md`. It builds on `docs/plugin-plan.md`, which had no store.

**Not in use since 2026-12-30.** The owner chose to have all plugins in the app, with a plugin manager and without a store. See `docs/plugin-plan.md`. The server and the parts of the app that used it are kept in `store-server/`.

## The goal

People open one pop-up, see the plugins that they have and the plugins that they can get, and install one with a click.
At install they choose where the plugin works: in the recording workspace, in the video editing workspace, or in both.

## What was decided

| Question | Answer |
|---|---|
| Where the available plugins come from | A store server of our own, with MongoDB. Not a list inside the app |
| Where a plugin works | People choose "Recording" and "Video editing" at install, and can change it later |
| Where the store opens | A pop-up over the app. A button opens it in the top bar of both workspaces |
| Settings > Plugins | Keeps the safe start and the address of the store, and gets a button that opens the store. The list of installed plugins moves to the store |
| Who puts plugins into the store | Only we, with an admin key. Accounts for outside makers are not in this plan |
| Essential plugins (`locked`) | Shown as installed, with a lock and the word "Essential". No switch, no Remove, no Install |

## The parts

```
store-server/            a program of its own, with its own package.json
  src/server.ts          starts it: settings, MongoDB, the routes
  src/app.ts             the addresses of the API
  src/schemas.ts         what each address takes and gives
  src/config.ts          the settings from the environment
  src/store.ts           reads and writes MongoDB
  src/check.ts           checks an uploaded .ocplugin with electron/plugin-check.cjs and plugin-zip.cjs
  tools/publish.ts       puts a folder or a .ocplugin into the store
  tools/seed.ts          puts our optional plugins in
  tests/                 against a real MongoDB with a database for the test only
  Dockerfile, compose.yaml, README.md, openapi.json

electron/store.cjs       asks the server, downloads a plugin, checks its size and its sum
src/features/store/      the pop-up: StoreDialog, the cards, the pure logic, index.ts as its door
tests/store.test.ts, tests/ui/store.test.mjs
```

The server is not a part of the app that people install. Its dependencies are in `store-server/package.json`, so the installer of OneClick does not grow.

## The data in MongoDB

Database `oneclick_store`.

| Collection | One document | Indexes |
|---|---|---|
| `plugins` | `_id` (the plugin id), `name`, `by`, `about`, `places` (`record`, `edit`), `full`, `count` of each kind, `latest`, `size`, `downloads`, `listed`, `createdAt`, `updatedAt` | text on `name`, `about`, `by`; `listed` with `places` |
| `versions` | `pluginId`, `version`, `api`, `manifest` (the checked `plugin.json`), `fileId`, `size`, `sha256`, `notes`, `publishedAt` | unique on `pluginId` with `version` |
| `files` (GridFS) | The `.ocplugin` file of one version | by `_id` |

- A version never changes after it is in the store. A new file needs a new version number.
- `places` comes from what the plugin has. Effects, transitions, looks and sound effects work in both. Sources, panels, platforms and a program part work in recording only.

## The API, version 1

All answers are JSON, except the file. An error is `{ "error": "text for people", "code": "short_name" }`.

| Method and address | Who | What it does |
|---|---|---|
| `GET /v1/health` | all | `{ ok, database }`. For the host that watches the server |
| `GET /v1/plugins?search=&place=&ids=&page=&limit=` | all | The listed plugins, newest first. `place` is `record` or `edit`. `limit` is 1 to 50 |
| `GET /v1/plugins/{id}` | all | One plugin with all its versions and their notes |
| `GET /v1/plugins/{id}/versions/{version}/file` | all | The `.ocplugin`. `version` may be `latest`. Counts one download |
| `POST /v1/plugins` | admin | Uploads a `.ocplugin` with `notes`. The server checks it with the same rules as the app |
| `PATCH /v1/plugins/{id}` | admin | `{ listed }`: takes a plugin out of the list, or puts it back |
| `DELETE /v1/plugins/{id}/versions/{version}` | admin | Removes one version and its file |
| `GET /docs`, `GET /openapi.json` | all | Swagger |

One plugin in a list:

```json
{
  "id": "oneclick.look-pack", "name": "Look pack", "by": "OneClick",
  "about": "Four looks for the colors: warm film, cold night, faded print and strong black and white.",
  "version": "1.0.0", "api": 1, "places": ["record", "edit"], "full": false,
  "count": { "effects": 0, "moves": 0, "looks": 4, "sounds": 0, "sources": 0, "panels": 0, "platforms": 0 },
  "size": 48213, "sha256": "9f2c…", "downloads": 12, "updatedAt": "2026-12-30T10:00:00.000Z"
}
```

Safety of the server:

- The admin key is in the environment (`STORE_ADMIN_KEY`). Without it, the server refuses every admin address. The key is compared in constant time.
- An upload has the size limit of the app (300 MB), and is opened and checked before anything is stored.
- Every input has a schema. Text from a request is never used as a MongoDB operator.
- A limit of requests for each address of a caller.

## The app

- `electron/store.cjs` reads the list and downloads a file in the main process. It refuses a file that is larger than the list said, or that has another SHA-256 sum. Then it gives the bytes to the install code that exists (`electron/plugins.cjs`), so the same checks and the same warning run.
- The address of the store is a setting. The default is `http://127.0.0.1:4610`, the server on this computer, until a real address exists. Another computer must use `https://`.
- `plugins.json` of the app gets `places` for each plugin. A plugin with no place is switched off.
- The lists in `src/model/plugins.ts` keep every loaded thing, so a project is always drawn right. Only the menus where people add a thing ask "what is offered in this workspace".
- Nothing is installed, changed or removed while a recording or a stream runs. This rule exists and stays.

## The screen

A pop-up, 920 wide. Mock: `.claude/reviews/plugin-store/design/store-mock.html`.

- Head: "Plugin store", a search field, close.
- Tabs: "Available" and "Installed", each with its number.
- A filter: All, Recording, Video editing. It starts with the workspace from which the store was opened.
- Available: cards with icon, name, version, maker, what it adds, where it works, and the full access warning. The button is "Install", "Update to 1.1.0", or the note "Installed".
- Install asks first: the safety text that exists, and two switches "Use in recording" and "Use in video editing". A place that the plugin cannot do is switched off and says why.
- Installed: one row for each plugin, with the two switches, the speed test, Remove, and errors. An essential plugin has a lock.
- "From your computer" keeps the two old ways: from a file, from a folder.
- States: looking, the store does not answer (the Installed tab still works), nothing found, not while you record or stream.

## The steps

| Step | What | Done when |
|---|---|---|
| 1 | The server: data, API, checks, Swagger, tests, Docker files | The tests pass against the MongoDB of this computer, and Swagger shows every address |
| 2 | Publish and seed tools | Scene deck, Own server and Green screen are in the store. Look pack is an essential now |
| 3 | The app talks to the store: `electron/store.cjs`, places in `electron/plugins.cjs` | A plugin installs from the server in the real app |
| 4 | The pop-up and its entry points, the menus that ask for the workspace | `check:design`, `npm test`, `test:ui` and `build` pass, and the screen was looked at |
| 5 | The guide: how to run the server and how to publish | `store-server/README.md` and a part in `docs/plugins/README.md` |

## Not in this plan

- Accounts, reviews, ratings and payment for makers.
- A real address on the internet. The server is ready for it (Docker, settings from the environment), but a host and a domain must be chosen.
- A signature of the maker on a plugin. The SHA-256 sum finds a broken download. It does not prove who made the file.
- The phone. Plugins work on the desktop only.
