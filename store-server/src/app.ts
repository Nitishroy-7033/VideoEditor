// The server itself: its addresses, who may use them, and what it answers when something is wrong.
import { createHash, timingSafeEqual } from 'node:crypto';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyError, type FastifyRequest } from 'fastify';
import { readPlugin, type Place } from './check.ts';
import type { Config } from './config.ts';
import * as schemas from './schemas.ts';
import { Problem, type PluginDoc, type Store, type VersionDoc } from './store.ts';

const MOST_NOTES = 2000;
const MOST_IDS = 100;
const ID = new RegExp(schemas.ID);

const shown = (p: PluginDoc) => ({
  id: p._id, name: p.name, by: p.by, about: p.about, version: p.latest, api: p.api, places: p.places, full: p.full, count: p.count,
  size: p.size, sha256: p.sha256, downloads: p.downloads, listed: p.listed, updatedAt: p.updatedAt.toISOString(),
});
const shownVersion = (v: VersionDoc) => ({ version: v.version, api: v.api, size: v.size, sha256: v.sha256, notes: v.notes, publishedAt: v.publishedAt.toISOString() });

const sum = (text: string) => createHash('sha256').update(text).digest();

export async function buildApp(config: Config, store: Store) {
  const app = Fastify({ logger: config.log, trustProxy: config.trustProxy, bodyLimit: 100_000 });

  /* ---------- What is wrong, in one form ---------- */

  app.setErrorHandler((err: FastifyError | Problem, req, reply) => {
    if (err instanceof Problem) return reply.status(err.status).send({ error: err.message, code: err.code });
    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
    if (status >= 500) { req.log.error(err); return reply.status(status).send({ error: 'The store has a problem. Try again later', code: 'server' }); }
    if (status === 413) return reply.status(413).send({ error: 'The file is too large for the store', code: 'too_large' });
    if (status === 429) return reply.status(429).send({ error: 'Too many requests. Wait a minute', code: 'too_many' });
    return reply.status(status).send({ error: err.validation ? `The request is not right: ${err.message}` : err.message, code: 'bad_request' });
  });
  app.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: 'This address is not there', code: 'not_found' }));

  await app.register(rateLimit, { max: config.rate, timeWindow: '1 minute' });
  await app.register(multipart, { limits: { fileSize: config.maxBytes, files: 1, fields: 4, fieldSize: MOST_NOTES * 4 } });
  await app.register(swagger, {
    openapi: {
      openapi: '3.0.3',
      info: { title: 'OneClick plugin store', version: '1.0.0', description: 'The plugins that people can install into OneClick. An error is always `{ error, code }`: `error` is a text for people.' },
      tags: [{ name: 'Plugins', description: 'What the app reads' }, { name: 'Admin', description: 'Putting plugins in and taking them out. Needs the admin key' }, { name: 'Server' }],
      components: { securitySchemes: { adminKey: { type: 'http', scheme: 'bearer', description: 'The value of STORE_ADMIN_KEY of the server' } } },
    },
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  /* ---------- Who may ---------- */

  const wanted = config.adminKey ? sum(config.adminKey) : null;
  /** The sums are compared, not the keys: they have the same length, and the time says nothing about the key. */
  const admin = async (req: FastifyRequest) => {
    if (!wanted) throw new Problem(503, 'admin_off', 'This server has no admin key, so nothing can be changed. Set STORE_ADMIN_KEY');
    const [kind, key] = (req.headers.authorization ?? '').split(' ');
    if (kind !== 'Bearer' || !key || !timingSafeEqual(sum(key), wanted)) throw new Problem(401, 'no_key', 'The admin key is missing or wrong');
  };
  const security = [{ adminKey: [] }];
  const errors = (...codes: number[]) => Object.fromEntries(codes.map((c) => [c, schemas.problem]));

  /* ---------- What the app reads ---------- */

  app.get('/v1/health', { schema: { tags: ['Server'], summary: 'Does the server work, and does it reach its database', response: { 200: schemas.health, 503: schemas.health } } }, async (_req, reply) => {
    const database = await store.ping().then(() => true, () => false);
    return reply.status(database ? 200 : 503).send({ ok: database, database });
  });

  app.get<{ Querystring: { search?: string; place?: Place; ids?: string; page: number; limit: number } }>('/v1/plugins', {
    schema: { tags: ['Plugins'], summary: 'The plugins of the store, the one with the newest version first', querystring: schemas.listQuery, response: { 200: schemas.list, ...errors(400, 429) } },
  }, async (req) => {
    const { search, place, page, limit } = req.query;
    const ids = req.query.ids === undefined ? undefined : req.query.ids.split(',').filter(Boolean);
    if (ids && (ids.length > MOST_IDS || !ids.every((id) => ID.test(id)))) throw new Problem(400, 'bad_request', `"ids" must be at most ${MOST_IDS} ids of plugins, with a comma between them`);
    const { items, total } = await store.list({ search, place, ids, page, limit });
    return { items: items.map(shown), total, page, limit };
  });

  app.get<{ Params: { id: string } }>('/v1/plugins/:id', {
    schema: { tags: ['Plugins'], summary: 'One plugin with all its versions', params: schemas.idParams, response: { 200: schemas.detail, ...errors(400, 404, 429) } },
  }, async (req) => {
    const { plugin, versions } = await store.get(req.params.id);
    return { ...shown(plugin), versions: versions.map(shownVersion) };
  });

  app.get<{ Params: { id: string; version: string } }>('/v1/plugins/:id/versions/:version/file', {
    schema: {
      tags: ['Plugins'], summary: 'The .ocplugin file of one version', description: 'The header `x-sha256` has the SHA-256 sum of the file. It counts as one download.', params: schemas.fileParams, produces: ['application/zip'],
      response: { 200: { description: 'The file', content: { 'application/zip': { schema: { type: 'string', format: 'binary' } } } }, ...errors(400, 404, 429) },
    },
  }, async (req, reply) => {
    const file = await store.file(req.params.id, req.params.version);
    return reply.header('content-type', 'application/zip').header('content-length', file.size).header('content-disposition', `attachment; filename="${file.name}"`)
      .header('x-sha256', file.sha256).header('cache-control', 'no-store').send(file.stream);
  });

  /* ---------- Admin ---------- */

  app.post('/v1/plugins', {
    preHandler: admin,
    validatorCompiler: () => () => true, // the body is read part by part below, not by a schema
    schema: {
      tags: ['Admin'], summary: 'Puts a new version of a plugin into the store', description: 'The server opens the file and checks it with the rules of the app. A version that is in the store never changes: a new file needs a higher version.',
      consumes: ['multipart/form-data'], body: schemas.upload, security, response: { 201: schemas.plugin, ...errors(400, 401, 409, 413, 422, 503) },
    },
  }, async (req, reply) => {
    if (!req.isMultipart()) throw new Problem(400, 'bad_request', 'Send the file as multipart/form-data, in the field "file"');
    let bytes: Buffer | null = null;
    let notes = '';
    for await (const part of req.parts()) {
      if (part.type === 'file' && part.fieldname === 'file') bytes = await part.toBuffer();
      else if (part.type === 'file') await part.toBuffer(); // it must be read to the end, or the request never ends
      else if (part.fieldname === 'notes' && typeof part.value === 'string') notes = part.value.trim();
    }
    if (!bytes?.length) throw new Problem(400, 'bad_request', 'The field "file" with the .ocplugin is missing');
    if (notes.length > MOST_NOTES) throw new Problem(400, 'bad_request', `"notes" can have at most ${MOST_NOTES} letters`);
    const { plugin, errors: wrong } = readPlugin(bytes);
    if (!plugin) throw new Problem(422, 'bad_plugin', `This plugin cannot be used. ${wrong.join('. ')}`);
    return reply.status(201).send(shown(await store.publish(bytes, plugin, notes)));
  });

  app.patch<{ Params: { id: string }; Body: { listed: boolean } }>('/v1/plugins/:id', {
    preHandler: admin,
    schema: { tags: ['Admin'], summary: 'Takes a plugin out of the list, or puts it back', params: schemas.idParams, body: schemas.listedBody, security, response: { 200: schemas.plugin, ...errors(400, 401, 404, 503) } },
  }, async (req) => shown(await store.setListed(req.params.id, req.body.listed)));

  app.delete<{ Params: { id: string; version: string } }>('/v1/plugins/:id/versions/:version', {
    preHandler: admin,
    schema: {
      tags: ['Admin'], summary: 'Removes one version and its file', description: 'The plugin goes with its last version. People who have it installed keep it.', params: schemas.versionParams, security,
      response: { 204: { type: 'null', description: 'It is gone' }, ...errors(400, 401, 404, 503) },
    },
  }, async (req, reply) => { await store.removeVersion(req.params.id, req.params.version); return reply.status(204).send(); });

  app.get('/openapi.json', { schema: { hide: true } }, async () => app.swagger());

  return app;
}
