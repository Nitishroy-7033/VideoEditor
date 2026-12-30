# The plugin store of OneClick

**Not in use since 2026-12-30.** All plugins are a part of the app now, and people switch them on and off in its plugin manager. See `docs/plugin-plan.md`.
This folder keeps the server, and in `app/` the parts of the app that used it. Nothing here goes into the installer.
The files in `app/feature`, `app/tests` and `app/plugins.cjs` are as they were in the app. They run only when they are put back.

A small server that keeps the plugins people can install from the app. The app shows them in its plugin store
(the button "Plugins" in the top bar) and installs them for recording, for video editing, or for both.

- Node 22.18 or later, Fastify, MongoDB. The files of the plugins are in MongoDB too (GridFS), so one backup has everything.
- The server checks every plugin with the same code as the app (`electron/plugin-check.cjs`). It never takes a plugin that the app refuses.
- Everybody can read. Only who has the key can put a plugin in, hide it or take a version out.
- The plan with all decisions: `docs/plugin-store-plan.md`.

## Run it on this computer

MongoDB must run (the normal address is `mongodb://127.0.0.1:27017`).

1. `cd store-server`
2. `npm install`
3. Copy `.env.example` to `.env`. Put a key of 24 letters or more in `STORE_ADMIN_KEY`. The file says how to make one. Never commit `.env`.
4. `npm start`
5. `npm run seed` puts the plugins of the app (`electron/plugins`) into the store.

Then `http://127.0.0.1:4610/docs` shows every request, and you can try them there. The app looks at `http://127.0.0.1:4610` when no other address is set.

## Run it with Docker

From the folder of the whole project, because the build needs three files of the app:

```sh
docker compose -f store-server/compose.yaml up -d --build
```

This starts the store and its own MongoDB. The store listens on this computer only. `STORE_ADMIN_KEY` comes from `store-server/.env` or from the environment.

## Put a plugin in the store

```sh
npm run publish-plugin -- ../docs/plugins/starter --notes "The first version"
npm run publish-plugin -- C:/plugins/glow-pack.ocplugin
```

- A folder is packed for you. Files that begin with a dot are left out.
- The address is `STORE_URL`, the key is `STORE_ADMIN_KEY`. Both come from `.env` or from the environment, never from the command line.
- A version can be put in once. For a change, raise `version` in `plugin.json`. So what people installed is what the store still has.
- The tool tells in plain words what is wrong with a plugin, before it sends anything.

## The requests

| Request | What it does | Key |
|---|---|---|
| `GET /v1/health` | Is the server there, and its database | no |
| `GET /v1/plugins?search=&place=&ids=&page=&limit=` | The plugins, newest first. `place` is `record` or `edit` | no |
| `GET /v1/plugins/{id}` | One plugin with all its versions | no |
| `GET /v1/plugins/{id}/versions/{version}/file` | The file. `latest` is the newest version | no |
| `POST /v1/plugins` | A new plugin or a new version: `file` and `notes` as a form | yes |
| `PATCH /v1/plugins/{id}` | `{ "listed": false }` hides a plugin, `true` shows it again | yes |
| `DELETE /v1/plugins/{id}/versions/{version}` | Takes one version out | yes |

The key goes in the header `Authorization: Bearer <key>`. Every error is `{ "error": "text for people", "code": "for programs" }`.
`openapi.json` is the full description. `npm run openapi` writes it again after a change, and a test fails when it is old.

## Settings

| Name | Normal value | What it is |
|---|---|---|
| `STORE_ADMIN_KEY` | none | The key for changes. Without it the store can only be read |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017` | Where MongoDB is |
| `MONGODB_DB` | `oneclick_store` | The name of the database |
| `HOST`, `PORT` | `127.0.0.1`, `4610` | Where the server listens |
| `STORE_MAX_BYTES` | `300000000` | The largest plugin. The app refuses more than this |
| `STORE_RATE` | `300` | The requests that one caller may make in a minute |
| `TRUST_PROXY` | `0` | `1` behind a proxy that gives the address of the caller |
| `STORE_LOG` | on | `0` writes no log |

## Before other computers use it

- Put a proxy with https in front of it, as nginx or Caddy, and set `TRUST_PROXY=1`. The app refuses a store without https, but for a store on the same computer.
- Keep the key in the secrets of the host. Change it when somebody who knows it leaves.
- Back up the database: `mongodump --db oneclick_store`.
- In the app: Settings > Plugins > Address of the plugin store. Or start the app with `ONECLICK_STORE=https://...`.

## What the app believes

The store only gives bytes. The app checks the size and the SHA-256 against the list of the store, then checks the plugin as it checks a file from the computer,
and asks people before it installs. A plugin with a program gets the same warning as always.
A store is as trusted as the people who have its key: publish only plugins that you read.

## Tests

```sh
npm run check   # the types
npm test        # 18 tests against a real MongoDB, in a database of its own that is removed at the end
```
