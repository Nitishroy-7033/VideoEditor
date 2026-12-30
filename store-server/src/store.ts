// Everything that the server keeps, in MongoDB: the plugins, their versions, and the files in GridFS.
import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import { GridFSBucket, MongoClient, MongoServerError, type ObjectId } from 'mongodb';
import { API, countOf, newer, placesOf, type Count, type Manifest, type Place } from './check.ts';

/** One plugin, as its newest version says. `_id` is the id of the plugin, as "oneclick.look-pack". */
export interface PluginDoc {
  _id: string; name: string; by: string; about: string; places: Place[];
  /** It has a program part, which can read files and use the internet. */
  full: boolean; count: Count;
  latest: string; api: number; size: number; sha256: string;
  downloads: number; listed: boolean; createdAt: Date; updatedAt: Date;
}
/** One version. It never changes after it is in the store. */
export interface VersionDoc {
  _id: ObjectId; pluginId: string; version: string; api: number; manifest: Manifest;
  fileId: ObjectId; size: number; sha256: string; notes: string; publishedAt: Date;
}

/** Something that the caller did wrong, with the text that people read. */
export class Problem extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, text: string) { super(text); this.status = status; this.code = code; }
}
const notFound = () => new Problem(404, 'not_found', 'This plugin is not in the store');

export interface ListQuery { search?: string; place?: Place; ids?: string[]; page: number; limit: number }
export type Store = Awaited<ReturnType<typeof openStore>>;

const DUPLICATE = 11000;
/** Text of a person as a pattern that finds exactly these letters. */
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function openStore(uri: string, database: string) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000, appName: 'oneclick-store' });
  await client.connect();
  const db = client.db(database);
  const plugins = db.collection<PluginDoc>('plugins');
  const versions = db.collection<VersionDoc>('versions');
  const files = new GridFSBucket(db, { bucketName: 'files' });
  await versions.createIndex({ pluginId: 1, version: 1 }, { unique: true });
  await plugins.createIndex({ listed: 1, updatedAt: -1 });

  const save = (bytes: Buffer, name: string) => new Promise<ObjectId>((done, failed) => {
    const up = files.openUploadStream(name, { metadata: { type: 'application/zip' } });
    up.once('error', failed);
    up.once('finish', () => done(up.id as ObjectId));
    up.end(bytes);
  });

  /** Writes the plugin again from its versions. Without a version the plugin is gone. */
  const refresh = async (pluginId: string): Promise<PluginDoc | null> => {
    const all = await versions.find({ pluginId }).toArray();
    if (!all.length) { await plugins.deleteOne({ _id: pluginId }); return null; }
    const top = all.reduce((a, b) => (newer(b.version, a.version) ? b : a));
    const last = all.reduce((a, b) => (b.publishedAt > a.publishedAt ? b : a));
    const m = top.manifest;
    await plugins.updateOne({ _id: pluginId }, {
      $set: { name: m.name, by: m.by, about: m.about, places: placesOf(m), full: !!m.main, count: countOf(m), latest: top.version, api: top.api, size: top.size, sha256: top.sha256, updatedAt: last.publishedAt },
      $setOnInsert: { downloads: 0, listed: true, createdAt: new Date() },
    }, { upsert: true });
    return plugins.findOne({ _id: pluginId });
  };

  return {
    async ping() { await db.command({ ping: 1 }); },

    /** The listed plugins, the one with the newest version first. */
    async list(q: ListQuery): Promise<{ items: PluginDoc[]; total: number }> {
      const search = q.search?.trim();
      const pattern = search ? { $regex: literal(search), $options: 'i' } : null;
      const filter = {
        listed: true,
        ...(q.place && { places: q.place }),
        ...(q.ids && { _id: { $in: q.ids } }),
        ...(pattern && { $or: [{ name: pattern }, { about: pattern }, { by: pattern }] }),
      };
      const [items, total] = await Promise.all([
        plugins.find(filter).sort({ updatedAt: -1, _id: 1 }).skip((q.page - 1) * q.limit).limit(q.limit).toArray(),
        plugins.countDocuments(filter),
      ]);
      return { items, total };
    },

    /** `all`: also one that is not listed, for the admin. */
    async get(id: string, all = false): Promise<{ plugin: PluginDoc; versions: VersionDoc[] }> {
      const plugin = await plugins.findOne({ _id: id, ...(!all && { listed: true }) });
      if (!plugin) throw notFound();
      const list = await versions.find({ pluginId: id }).toArray();
      return { plugin, versions: list.sort((a, b) => (newer(a.version, b.version) ? -1 : 1)) };
    },

    /** Puts a checked plugin in. A version that is there already is refused: it never changes. */
    async publish(bytes: Buffer, plugin: Manifest, notes: string): Promise<PluginDoc> {
      const taken = () => new Problem(409, 'version_exists', `Version ${plugin.version} of "${plugin.id}" is in the store already. Give the plugin a higher version`);
      if (await versions.findOne({ pluginId: plugin.id, version: plugin.version }, { projection: { _id: 1 } })) throw taken();
      const fileId = await save(bytes, `${plugin.id}-${plugin.version}.ocplugin`);
      try {
        await versions.insertOne({ pluginId: plugin.id, version: plugin.version, api: API, manifest: plugin, fileId, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), notes, publishedAt: new Date() } as VersionDoc);
      } catch (e) {
        await files.delete(fileId).catch(() => {}); // two uploads of the same version at once: the second one leaves nothing behind
        throw e instanceof MongoServerError && e.code === DUPLICATE ? taken() : e;
      }
      return (await refresh(plugin.id))!;
    },

    /** The .ocplugin of one version, or of the newest with "latest". It counts as one download. */
    async file(id: string, version: string): Promise<{ stream: Readable; size: number; sha256: string; name: string }> {
      const plugin = await plugins.findOne({ _id: id, listed: true });
      if (!plugin) throw notFound();
      const one = await versions.findOne({ pluginId: id, version: version === 'latest' ? plugin.latest : version });
      if (!one) throw new Problem(404, 'not_found', 'This version is not in the store');
      await plugins.updateOne({ _id: id }, { $inc: { downloads: 1 } });
      return { stream: files.openDownloadStream(one.fileId), size: one.size, sha256: one.sha256, name: `${id}-${one.version}.ocplugin` };
    },

    async setListed(id: string, listed: boolean): Promise<PluginDoc> {
      const plugin = await plugins.findOneAndUpdate({ _id: id }, { $set: { listed } }, { returnDocument: 'after' });
      if (!plugin) throw notFound();
      return plugin;
    },

    /** Takes one version and its file away. The plugin goes with its last version. */
    async removeVersion(id: string, version: string): Promise<PluginDoc | null> {
      const one = await versions.findOneAndDelete({ pluginId: id, version });
      if (!one) throw new Problem(404, 'not_found', 'This version is not in the store');
      await files.delete(one.fileId).catch(() => {});
      return refresh(id);
    },

    /** For tests: the whole database goes away. */
    async drop() { await db.dropDatabase(); },
    async close() { await client.close(); },
  };
}
