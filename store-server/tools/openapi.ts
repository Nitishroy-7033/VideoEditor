// Writes openapi.json from the schemas of the addresses:  npm run openapi
// The file is in the repository so a change of the API is seen in a review. A test fails when it is old.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildApp } from '../src/app.ts';
import { readConfig } from '../src/config.ts';
import type { Store } from '../src/store.ts';

/** The same text for the tool and for the test. No address is called, so no database is needed. */
export async function openapiText() {
  const app = await buildApp({ ...readConfig({}), log: false }, {} as Store);
  await app.ready();
  const text = `${JSON.stringify(app.swagger(), null, 2)}\n`;
  await app.close();
  return text;
}

export const OPENAPI_FILE = join(import.meta.dirname, '..', 'openapi.json');

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  writeFileSync(OPENAPI_FILE, await openapiText());
  console.log(`Wrote ${OPENAPI_FILE}`);
}
