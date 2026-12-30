// Starts the store: reads the settings, opens MongoDB, listens, and ends cleanly when it is told to stop.
import { buildApp } from './app.ts';
import { readConfig } from './config.ts';
import { openStore } from './store.ts';

let config;
try { config = readConfig(); } catch (e) { console.error((e as Error).message); process.exit(1); }

let store;
try { store = await openStore(config.mongoUri, config.database); } catch (e) {
  console.error(`MongoDB cannot be reached. Check MONGODB_URI. ${(e as Error).message}`);
  process.exit(1);
}

const app = await buildApp(config, store);
if (!config.adminKey) app.log.warn('STORE_ADMIN_KEY is not set: the store can be read, but nothing can be put in');

let ending = false;
const end = async (signal: string) => {
  if (ending) return;
  ending = true;
  app.log.info(`${signal}: the store stops`);
  await app.close().catch(() => {}); // requests that run are answered first
  await store.close().catch(() => {});
  process.exit(0);
};
process.on('SIGINT', () => void end('SIGINT'));
process.on('SIGTERM', () => void end('SIGTERM'));

try { await app.listen({ port: config.port, host: config.host }); } catch (e) {
  app.log.error(e);
  await store.close().catch(() => {});
  process.exit(1);
}
