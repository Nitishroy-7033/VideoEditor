// The settings of the server. All of them come from the environment, so no secret is in a file of the code.

export interface Config {
  port: number;
  /** The address that the server listens at. 127.0.0.1: this computer only. */
  host: string;
  mongoUri: string;
  database: string;
  /** Who has this key may put plugins into the store. Empty: nobody may. */
  adminKey: string;
  /** The largest .ocplugin, in bytes. The app refuses more than 300 MB, so more makes no sense. */
  maxBytes: number;
  /** Requests that one caller may make in a minute. */
  rate: number;
  /** The server is behind a proxy that says who the caller is. */
  trustProxy: boolean;
  log: boolean;
}

const SHORTEST_KEY = 24;

/** Throws a text for people when a setting cannot be used. */
export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const number = (name: string, normal: number, least: number, most: number) => {
    const raw = env[name];
    if (raw === undefined || raw === '') return normal;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < least || n > most) throw new Error(`${name} must be a whole number from ${least} to ${most}`);
    return n;
  };
  const adminKey = env.STORE_ADMIN_KEY ?? '';
  if (adminKey && adminKey.length < SHORTEST_KEY) throw new Error(`STORE_ADMIN_KEY must have ${SHORTEST_KEY} letters or more. A short key can be guessed`);
  const database = env.MONGODB_DB || 'oneclick_store';
  if (!/^[A-Za-z0-9_-]{1,60}$/.test(database)) throw new Error('MONGODB_DB may have letters, numbers, _ and - only');
  return {
    port: number('PORT', 4610, 1, 65535),
    host: env.HOST || '127.0.0.1',
    mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017',
    database,
    adminKey,
    maxBytes: number('STORE_MAX_BYTES', 300e6, 1000, 300e6),
    rate: number('STORE_RATE', 300, 1, 100000),
    trustProxy: env.TRUST_PROXY === '1',
    log: env.STORE_LOG !== '0',
  };
}
