// Puts the optional plugins of OneClick (electron/plugins) into the store:  npm run seed
// A plugin whose version is there already is left as it is, so this can run again at any time.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { send, target } from './send.ts';

const EXAMPLES = join(import.meta.dirname, '..', '..', 'electron', 'plugins');
const { storeUrl, key } = target();

let failed = false;
for (const one of readdirSync(EXAMPLES, { withFileTypes: true })) {
  if (!one.isDirectory()) continue;
  const sent = await send(join(EXAMPLES, one.name), 'The first version', storeUrl, key);
  if (sent.ok) console.log(sent.text);
  else if (sent.there) console.log(`${one.name}: this version is in the store already`);
  else { failed = true; console.error(`${one.name}: ${sent.text}`); }
}
process.exit(failed ? 1 : 0);
