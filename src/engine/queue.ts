// The exports, one after another. Each job keeps the project as it was when it was added, so editing can go on.
import { loadFile } from '../model/db';
import type { Media } from '../model/media';
import { shapeOf } from '../model/reframe';
import { CODEC_NAME, fileSize, fitted, KINDS, sizeText, spanText, type Output, type Part } from '../model/output';
import { newId } from '../model/project';
import { getPlatform, type SaveFile } from '../platform';
import { blobOf } from './files';

export interface Job {
  id: string;
  name: string; // of the file
  state: 'waiting' | 'working' | 'paused' | 'failed' | 'stopped';
  done: number; // 0 to 1
  left: number | null; // seconds
  speed: number; // frames a second
  error?: string;
  log: string[];
  readonly part: Part;
  readonly output: Output;
  media: Media[];
  file: SaveFile | null;
  /** The chapters for YouTube, written next to the video when it is ready. */
  readonly chapters?: string;
  /** Subtitle files beside it: what comes after the name, and the text. */
  readonly beside?: readonly (readonly [ending: string, text: string])[];
}
/** One file to make, with choices of its own. */
export interface Order { part: Part; output: Output; ending?: string; chapters?: string; beside?: Job['beside'] }
/** A finished export. It stays in the list when the app is closed. */
export interface Finished { id: string; name: string; place: string; size: number; seconds: number; took: number; at: number; warnings: number; log: string; /** Million pixels a second and the codec, to tell how long the next one takes. */ pace?: number; codec?: string }

const HISTORY = 'video-editor:exports';
const MOST = 50;

const readHistory = (): Finished[] => {
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY) ?? '[]');
    return Array.isArray(list) ? list.filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string') : [];
  } catch { return []; }
};

export const textOf = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong');

class ExportQueue {
  jobs: Job[] = [];
  finished: Finished[] = readHistory();
  /** Off: new jobs wait until "Start". */
  going = false;
  /** Goes up with every change, so the screen knows when to look again. */
  version = 0;
  /** Called when a job is ready or did not work. */
  onEnd: ((job: Job, done: Finished | null) => void) | null = null;

  private listeners = new Set<() => void>();
  private abort: AbortController | null = null;
  private open: (() => void) | null = null; // ends the pause
  private gate: Promise<void> | null = null;
  private files = new Map<string, SaveFile>(); // of finished jobs, to show them in their folder

  listen = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private tell() { this.version++; for (const fn of this.listeners) fn(); }

  /** The job that is being made now. */
  get current() { return this.jobs.find((j) => j.state === 'working' || j.state === 'paused'); }
  get waiting() { return this.jobs.filter((j) => j.state === 'waiting'); }

  /**
   * Asks where to save and adds the jobs. Asking later would interrupt the work.
   * `now` puts them before the others and starts. Gives their ids, none when nothing was chosen.
   */
  add(parts: Part[], media: Media[], wish: Output, now: boolean, ending = '', chapters?: (part: Part) => string): Promise<string[]> {
    return this.addAll(parts.map((part) => ({ part, output: wish, ending, chapters: chapters?.(part) })), media, now);
  }
  /** The same for files that each have their own choices. */
  async addAll(orders: Order[], media: Media[], now: boolean): Promise<string[]> {
    const outputs = orders.map((o) => fitted(o.output));
    const names = orders.map((o, i) => `${o.part.name}${o.ending ?? ''}.${outputs[i].kind}`);
    const files = await askFor(names, outputs.map((o) => KINDS[o.kind].type));
    if (!files) return [];
    const jobs = await Promise.all(orders.map(async ({ part, chapters, beside }, i): Promise<Job> => ({
      id: newId(), name: names[i], state: 'waiting', done: 0, left: null, speed: 0, log: [], part, output: outputs[i], media: await ownFiles(part, media), file: files[i], chapters: chapters || undefined, beside,
    })));
    const first = now ? this.jobs.findIndex((j) => j.state === 'waiting') : -1;
    this.jobs.splice(first < 0 ? this.jobs.length : first, 0, ...jobs);
    if (now) this.going = true;
    this.tell();
    void this.next();
    return jobs.map((j) => j.id);
  }

  start() { this.going = true; this.tell(); void this.next(); }

  pause() {
    const job = this.current;
    if (job?.state !== 'working') return;
    job.state = 'paused';
    this.gate = new Promise((done) => { this.open = done; });
    this.tell();
  }

  resume() {
    const job = this.current;
    if (job?.state !== 'paused') return;
    job.state = 'working';
    this.go();
    this.tell();
  }
  private go() { this.open?.(); this.open = this.gate = null; }

  /** Stops the job that is being made. It stays in the list, so it can be tried again. */
  cancel(id: string) {
    if (this.current?.id !== id) return;
    this.abort?.abort();
    this.go();
  }

  remove(id: string) {
    const job = this.jobs.find((j) => j.id === id);
    if (!job || job === this.current) return;
    void job.file?.cancel().catch(() => {});
    this.free(job);
    this.jobs = this.jobs.filter((j) => j !== job);
    this.tell();
  }

  /** Puts a waiting job before the one above it. */
  up(id: string) {
    const list = this.waiting;
    const at = list.findIndex((j) => j.id === id);
    if (at < 1) return;
    const [a, b] = [this.jobs.indexOf(list[at - 1]), this.jobs.indexOf(list[at])];
    [this.jobs[a], this.jobs[b]] = [this.jobs[b], this.jobs[a]];
    this.tell();
  }

  /** Asks for the place again, because nothing is left of the first try. */
  async retry(id: string) {
    const job = this.jobs.find((j) => j.id === id && (j.state === 'failed' || j.state === 'stopped'));
    if (!job) return;
    let file: SaveFile | null;
    try { file = await getPlatform().save(job.name, KINDS[job.output.kind].type); } catch (e) {
      Object.assign(job, { state: 'failed', error: textOf(e) });
      return this.tell();
    }
    if (!file) return;
    Object.assign(job, { state: 'waiting', done: 0, left: null, speed: 0, error: undefined, log: [], file });
    this.start();
  }

  canReveal(id: string) { return !!this.files.get(id)?.reveal; }
  reveal(id: string) { this.files.get(id)?.reveal?.(); }
  /** Forgets finished exports. The files themselves stay. */
  forget(id?: string) {
    this.finished = id ? this.finished.filter((f) => f.id !== id) : [];
    this.keep();
  }
  private keep() {
    try { localStorage.setItem(HISTORY, JSON.stringify(this.finished)); } catch { /* the list is only for looking back */ }
    this.tell();
  }

  private free(job: Job) { for (const m of job.media) if (m.url) URL.revokeObjectURL(m.url); }

  private async next() {
    if (!this.going || this.current) return;
    const job = this.jobs.find((j) => j.state === 'waiting');
    if (!job) { this.going = false; this.tell(); return; }
    job.state = 'working';
    this.abort = new AbortController();
    const { signal } = this.abort;
    this.tell();
    const began = performance.now();
    const file = job.file!;
    let size = 0;
    let warnings = 0;
    let rested = 0; // ms in a pause
    let told = 0;
    let drawing = 0; // when the first picture was ready
    let restedThen = 0;
    const rest = getPlatform().awake?.();
    try {
      // Only now, because this part of the app is large.
      const { exportVideo } = await import('./exporter');
      const need = fileSize(shapeOf(job.part.project, job.output), job.output, job.part.to - job.part.from);
      const free = (await file.free?.().catch(() => Infinity)) ?? Infinity;
      if (free < need * 0.6 + 20e6) throw new Error(`Not enough space: it needs about ${sizeText(need)}, and ${sizeText(free)} are free`);
      const made = await exportVideo(job.part, job.media, job.output, {
        ...file, write: (data, position) => { size = Math.max(size, position + data.length); return file.write(data, position); },
      }, {
        signal,
        wait: async () => { while (this.gate) { const from = performance.now(); await this.gate; rested += performance.now() - from; } },
        log: (text, warning) => { if (warning) warnings++; job.log.push(warning ? `Warning: ${text}` : text); },
        onProgress: (done, frames) => {
          job.done = done;
          const now = performance.now();
          if (frames === 1) { drawing = now; restedThen = rested; }
          const seconds = (now - drawing - (rested - restedThen)) / 1000;
          if (frames > 1 && seconds > 0) job.speed = (frames - 1) / seconds;
          const active = (now - began - rested) / 1000;
          job.left = active > 1.5 && done > 0 ? (active / done) * (1 - done) : null;
          if (now - told > 150) { told = now; this.tell(); }
        },
      });
      // An encoder that ended is not yet a good file. So it is opened and looked at.
      const { checkFile } = await import('./check');
      for (const { text, warning } of await checkFile(file, size, { output: job.output, ...made })) { if (warning) warnings++; job.log.push(warning ? `Warning: ${text}` : text); }
      const place = await file.done();
      for (const [ending, text] of job.beside ?? []) {
        try { const where = await file.also?.(ending, text); job.log.push(`Subtitles: ${where || 'not saved'}`); } catch (e) { warnings++; job.log.push(`Warning: the subtitles were not saved: ${textOf(e)}`); }
      }
      if (job.chapters && file.beside) {
        try { job.log.push(`Chapters: ${await file.beside(job.chapters)}`); } catch (e) { warnings++; job.log.push(`Warning: the chapters were not saved: ${textOf(e)}`); }
      }
      const took = (performance.now() - began - rested) / 1000;
      const seconds = job.part.to - job.part.from;
      job.log.push(`Ready: ${sizeText(size)} in ${spanText(took)}, ${job.speed.toFixed(0)} frames a second`, `Saved: ${place}`);
      const done: Finished = { id: job.id, name: job.name, place, size, seconds, took, at: Date.now(), warnings, log: logText(job), pace: (made.width * made.height * job.speed) / 1e6, codec: job.output.codec };
      this.files.set(job.id, file);
      this.free(job);
      this.jobs = this.jobs.filter((j) => j !== job);
      this.finished = [done, ...this.finished].slice(0, MOST);
      this.keep();
      this.onEnd?.(job, done);
    } catch (e) {
      await file.cancel().catch(() => {});
      job.file = null;
      job.left = null;
      if (signal.aborted) { job.state = 'stopped'; job.log.push('Stopped'); } else {
        job.state = 'failed';
        job.error = textOf(e);
        job.log.push(`Error: ${job.error}`);
      }
      this.tell();
      if (job.state === 'failed') this.onEnd?.(job, null);
    }
    rest?.();
    this.abort = null;
    this.go();
    void this.next();
  }
}

/** What happened, as a text to read or to send to somebody. */
export const logText = (job: Job) => [`${job.name} (${KINDS[job.output.kind].name}, ${CODEC_NAME[job.output.codec]})`, `Part: ${job.part.from.toFixed(2)} s to ${job.part.to.toFixed(2)} s`, ...job.log].join('\n');

async function askFor(names: string[], types: string[]): Promise<SaveFile[] | null> {
  const platform = getPlatform();
  if (names.length > 1 && platform.saveMany) return platform.saveMany(names, types[0]);
  const files: SaveFile[] = [];
  for (const [i, name] of names.entries()) {
    const file = await platform.save(name, types[i]);
    if (file) { files.push(file); continue; }
    for (const f of files) await f.cancel().catch(() => {});
    return null;
  }
  return files.length ? files : null;
}

/** The used files with their own addresses, because those of the editor end when another project is opened. */
const ownFiles = ({ project }: Part, media: Media[]) => {
  const used = new Set(project.items.map((i) => i.media));
  return Promise.all(media.filter((m) => used.has(m.id)).map(async (m) => {
    const file = (await loadFile(m.id).catch(() => undefined)) ?? (m.url ? await blobOf(m).catch(() => undefined) : undefined);
    return { ...m, url: file ? URL.createObjectURL(file) : '' };
  }));
};

export const queue = new ExportQueue();
