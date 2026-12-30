// What goes in and what comes out of every address. Fastify checks requests with these, and Swagger is made from them.
import { KINDS } from './check.ts';

/** The same rule for an id as the app has (electron/plugin-check.cjs). */
export const ID = '^[a-z][a-z0-9-]*(\\.[a-z][a-z0-9-]*)+$';
const VERSION = '^\\d+\\.\\d+\\.\\d+$';

const id = { type: 'string', pattern: ID, maxLength: 80, description: 'The id of a plugin, as "oneclick.look-pack"' } as const;
const version = { type: 'string', pattern: VERSION, maxLength: 30 } as const;
const place = { type: 'string', enum: ['record', 'edit'], description: 'record: the recording workspace. edit: the video editing workspace' } as const;

export const problem = {
  type: 'object', required: ['error', 'code'], additionalProperties: false,
  properties: { error: { type: 'string', description: 'A text for people' }, code: { type: 'string', description: 'A short name for programs, as "not_found"' } },
} as const;

const count = { type: 'object', required: [...KINDS], additionalProperties: false, properties: Object.fromEntries(KINDS.map((k) => [k, { type: 'integer', minimum: 0 }])) } as const;

const pluginFields = {
  id, name: { type: 'string' }, by: { type: 'string', description: 'Who made it. May be empty' }, about: { type: 'string' },
  version: { ...version, description: 'The newest version' }, api: { type: 'integer', description: 'The number of the plugin rules that it is made for' },
  places: { type: 'array', items: place, description: 'Where it can work' },
  full: { type: 'boolean', description: 'It has a program part, which can read files and use the internet' },
  count: { ...count, description: 'How many things of each kind it adds' },
  size: { type: 'integer', description: 'Bytes of the file of the newest version' },
  sha256: { type: 'string', description: 'SHA-256 sum of that file, in hex' },
  downloads: { type: 'integer' }, listed: { type: 'boolean' },
  updatedAt: { type: 'string', format: 'date-time' },
} as const;
export const plugin = { type: 'object', required: Object.keys(pluginFields), additionalProperties: false, properties: pluginFields } as const;

const versionFields = {
  version, api: { type: 'integer' }, size: { type: 'integer' }, sha256: { type: 'string' },
  notes: { type: 'string', description: 'What is new in it' }, publishedAt: { type: 'string', format: 'date-time' },
} as const;
export const detail = {
  type: 'object', required: [...Object.keys(pluginFields), 'versions'], additionalProperties: false,
  properties: { ...pluginFields, versions: { type: 'array', description: 'The newest first', items: { type: 'object', required: Object.keys(versionFields), additionalProperties: false, properties: versionFields } } },
} as const;

export const list = {
  type: 'object', required: ['items', 'total', 'page', 'limit'], additionalProperties: false,
  properties: { items: { type: 'array', items: plugin }, total: { type: 'integer', description: 'How many plugins fit the question, on all pages' }, page: { type: 'integer' }, limit: { type: 'integer' } },
} as const;

export const listQuery = {
  type: 'object', additionalProperties: false,
  properties: {
    search: { type: 'string', maxLength: 60, description: 'Letters that are in the name, in the text or in the maker' },
    place,
    ids: { type: 'string', maxLength: 4000, pattern: '^[a-z0-9.,-]*$', description: 'Only these plugins: ids with a comma between them, 100 at most' },
    page: { type: 'integer', minimum: 1, maximum: 10000, default: 1 },
    limit: { type: 'integer', minimum: 1, maximum: 50, default: 24 },
  },
} as const;

export const idParams = { type: 'object', required: ['id'], additionalProperties: false, properties: { id } } as const;
export const versionParams = { type: 'object', required: ['id', 'version'], additionalProperties: false, properties: { id, version } } as const;
export const fileParams = { type: 'object', required: ['id', 'version'], additionalProperties: false, properties: { id, version: { type: 'string', pattern: `^(latest|${VERSION.slice(1, -1)})$`, maxLength: 30, description: 'A version, or "latest"' } } } as const;

export const listedBody = { type: 'object', required: ['listed'], additionalProperties: false, properties: { listed: { type: 'boolean', description: 'false: people do not find it any more, and cannot download it' } } } as const;

/** Only for Swagger: the upload is read part by part, and checked by hand. */
export const upload = {
  type: 'object', required: ['file'],
  properties: { file: { type: 'string', format: 'binary', description: 'The .ocplugin file' }, notes: { type: 'string', maxLength: 2000, description: 'What is new in this version' } },
} as const;

export const health = { type: 'object', required: ['ok', 'database'], additionalProperties: false, properties: { ok: { type: 'boolean' }, database: { type: 'boolean' } } } as const;
