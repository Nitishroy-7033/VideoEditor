// Puts one plugin into the store:  npm run publish-plugin -- <folder or .ocplugin> [--notes "What is new"]
// The address comes from STORE_URL, the key from STORE_ADMIN_KEY.
import { parseArgs } from 'node:util';
import { send, target } from './send.ts';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { notes: { type: 'string', default: '' } } });
if (positionals.length !== 1) { console.error('Use: npm run publish-plugin -- <folder or .ocplugin> [--notes "What is new"]'); process.exit(1); }

const { storeUrl, key } = target();
const sent = await send(positionals[0], values.notes, storeUrl, key);
(sent.ok ? console.log : console.error)(sent.text);
process.exit(sent.ok ? 0 : 1);
