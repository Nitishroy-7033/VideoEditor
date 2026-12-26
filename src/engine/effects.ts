// The sound effects of a clip as Web Audio nodes. The chain in sound.ts puts them together, for playback and for an export.
import { ECHO_BACK, ECHO_GAP, REVERB_SECONDS, type PressKind } from '../model/audio';
import type { Item } from '../model/project';

export type StageKind = 'pitch' | 'denoise' | 'wind' | 'hum' | 'eq' | 'hiss' | 'dirt' | 'chorus' | 'press' | 'limit' | 'echo' | 'reverb';
/** One effect that is switched on. */
export interface Stage { in: AudioNode; out: AudioNode; set(item: Item): void; close(): void }
type File = 'denoise.js' | 'effects.js';
interface StageMaker {
  kind: StageKind;
  on(item: Item): boolean;
  /** The part of it that runs on the audio thread. It has to be loaded first. */
  file?: File;
  /** It comes after the volume, because it is heard longer than the clip. */
  late?: boolean;
  make(ctx: BaseAudioContext, since: number): Stage;
}

/* ---------- Loading ---------- */

const loading = new WeakMap<BaseAudioContext, Map<File, Promise<void>>>();
const ready = new WeakMap<BaseAudioContext, Set<File>>();
export const isReady = (ctx: BaseAudioContext, file: File) => !!ready.get(ctx)?.has(file);
const filesOf = (item: Item) => new Set(STAGES.filter((s) => s.file && s.on(item)).map((s) => s.file!));
export const isLoaded = (ctx: BaseAudioContext, item: Item) => [...filesOf(item)].every((f) => loading.get(ctx)?.has(f));

export function loadFile(ctx: BaseAudioContext, file: File): Promise<void> {
  const all = loading.get(ctx) ?? new Map<File, Promise<void>>();
  loading.set(ctx, all);
  let p = all.get(file);
  if (!p) {
    p = ctx.audioWorklet.addModule(new URL(file, document.baseURI).href).then(() => { ready.set(ctx, (ready.get(ctx) ?? new Set()).add(file)); });
    all.set(file, p);
  }
  return p;
}
export const loadEffects = async (ctx: BaseAudioContext, items: Item[]) => { await Promise.all([...new Set(items.flatMap((i) => [...filesOf(i)]))].map((f) => loadFile(ctx, f))); };

/* ---------- Building blocks ---------- */

const put = (param: AudioParam, value: number) => { if (param.value !== Math.fround(value)) param.value = value; };

function filter(ctx: BaseAudioContext, type: BiquadFilterType, frequency: number, Q: number) {
  return new BiquadFilterNode(ctx, { type, frequency: Math.min(frequency, ctx.sampleRate / 2), Q });
}
/** Nodes behind each other as one stage. */
function row(nodes: AudioNode[], set: Stage['set']): Stage {
  nodes.reduce((a, b) => a.connect(b));
  return { in: nodes[0], out: nodes[nodes.length - 1], set, close: () => nodes.forEach((n) => n.disconnect()) };
}
function worklet(ctx: BaseAudioContext, name: string, param: string, value: (item: Item) => number): Stage {
  const node = new AudioWorkletNode(ctx, name);
  const own = node.parameters.get(param)!;
  return { in: node, out: node, set: (item) => put(own, value(item)), close: () => { node.disconnect(); node.port.postMessage('stop'); } }; // else it would run until the app is closed
}
/** The sound itself goes through, and `wet` is added to it. */
function beside(ctx: BaseAudioContext, connect: (from: AudioNode, wet: GainNode) => AudioNode[], set: (item: Item, dry: AudioParam, wet: AudioParam) => void, stop?: () => void): Stage {
  const [from, dry, wet, out] = [0, 1, 2, 3].map(() => ctx.createGain());
  from.connect(dry).connect(out);
  const nodes = connect(from, wet);
  wet.connect(out);
  return { in: from, out, set: (item) => set(item, dry.gain, wet.gain), close: () => { stop?.(); [from, dry, wet, out, ...nodes].forEach((n) => n.disconnect()); } };
}

/* ---------- The effects, in the order the sound goes through them ---------- */

const HUMS = 8; // the hum itself and the tones above it
const PRESS: Record<PressKind, { threshold: number; ratio: number; knee: number; attack: number; release: number }> = {
  voice: { threshold: -42, ratio: 3.5, knee: 12, attack: 0.005, release: 0.15 },
  music: { threshold: -34, ratio: 2, knee: 10, attack: 0.03, release: 0.3 },
  strong: { threshold: -50, ratio: 9, knee: 6, attack: 0.002, release: 0.1 },
};
export const ratioOf = (semitones: number) => 2 ** (semitones / 12);
const share = (amount?: number) => (amount ?? 0) / 100;

export const STAGES: StageMaker[] = [
  // First of all, because an export makes it for the whole clip before anything else.
  { kind: 'pitch', on: (i) => !!i.pitch, file: 'effects.js', make: (ctx) => {
    // Tones that would be too high for the file go away first. Else they would come back as wrong ones.
    const top = filter(ctx, 'lowpass', 20000, 0);
    const shift = worklet(ctx, 'pitch', 'ratio', (i) => ratioOf(i.pitch ?? 0));
    top.connect(shift.in);
    return { ...shift, in: top, set: (i) => { put(top.frequency, Math.min(20000, (0.45 * ctx.sampleRate) / Math.max(1, ratioOf(i.pitch ?? 0)))); shift.set(i); }, close: () => { top.disconnect(); shift.close(); } };
  } },
  { kind: 'denoise', on: (i) => !!i.denoise, file: 'denoise.js', make: (ctx) => worklet(ctx, 'denoise', 'amount', (i) => share(i.denoise)) },
  { kind: 'wind', on: (i) => !!i.fx?.wind, make: (ctx) => {
    // Two together fall by 24 dB for each octave.
    const cuts = [-5.33, 2.32].map((q) => filter(ctx, 'highpass', 40, q));
    return row(cuts, (i) => cuts.forEach((c) => put(c.frequency, 40 + 160 * share(i.fx?.wind))));
  } },
  { kind: 'hum', on: (i) => !!i.fx?.hum, make: (ctx) => {
    const cuts = Array.from({ length: HUMS }, (_, n) => filter(ctx, 'peaking', 50 * (n + 1), 40 * (n + 1))); // each takes the same few hertz away
    return row(cuts, (i) => cuts.forEach((c, n) => { put(c.frequency, (i.fx?.humHz ?? 50) * (n + 1)); put(c.gain, -40 * share(i.fx?.hum)); }));
  } },
  { kind: 'eq', on: (i) => !!(i.eq?.low || i.eq?.mid || i.eq?.high), make: (ctx) => {
    const bands = ([['low', 'lowshelf', 160], ['mid', 'peaking', 1200], ['high', 'highshelf', 5000]] as const).map(([key, type, hz]) => ({ key, node: filter(ctx, type, hz, 0.8) }));
    return row(bands.map((b) => b.node), (i) => bands.forEach((b) => put(b.node.gain, i.eq?.[b.key] ?? 0)));
  } },
  { kind: 'hiss', on: (i) => !!i.fx?.hiss, file: 'effects.js', make: (ctx) => worklet(ctx, 'hiss', 'amount', (i) => share(i.fx?.hiss)) },
  { kind: 'dirt', on: (i) => !!i.fx?.dirt, make: (ctx) => {
    const node = new WaveShaperNode(ctx, { oversample: '2x' });
    let made = -1;
    return row([node], (i) => {
      const amount = share(i.fx?.dirt);
      if (amount === made) return;
      made = amount;
      const drive = 1 + 24 * amount ** 2;
      const level = 0.5 / Math.tanh(drive * 0.5); // a sound at half the height stays as high as it was
      node.curve = Float32Array.from({ length: 4097 }, (_, x) => Math.tanh(drive * (x / 2048 - 1)) * level);
    });
  } },
  { kind: 'chorus', on: (i) => !!i.fx?.chorus, make: (ctx, since) => {
    const waves: OscillatorNode[] = [];
    return beside(ctx, (from, wet) => ([[0.55, 0.018, -0.7], [0.8, 0.026, 0.7]] as const).flatMap(([hz, late, pan]) => {
      // A second voice that is a little late and never in the same place. An export starts it where it would be by now.
      const wave = new OscillatorNode(ctx, { frequency: hz });
      const depth = new GainNode(ctx, { gain: 0.0035 });
      const delay = new DelayNode(ctx, { maxDelayTime: 0.05, delayTime: late });
      const side = new StereoPannerNode(ctx, { pan });
      wave.connect(depth).connect(delay.delayTime);
      wave.start(ctx.currentTime + (1 - ((since * hz) % 1)) / hz);
      waves.push(wave);
      from.connect(delay).connect(side).connect(wet);
      return [wave, depth, delay, side];
    }), (i, dry, wet) => { put(dry, 1 - 0.3 * share(i.fx?.chorus)); put(wet, 0.9 * share(i.fx?.chorus)); }, () => waves.forEach((w) => w.stop()));
  } },
  { kind: 'press', on: (i) => !!i.fx?.press, make: (ctx) => {
    const node = new DynamicsCompressorNode(ctx);
    return row([node], (i) => {
      const { threshold, ...rest } = PRESS[i.fx?.pressKind ?? 'voice'];
      put(node.threshold, threshold * share(i.fx?.press));
      for (const [key, value] of Object.entries(rest)) put(node[key as keyof typeof rest], value);
    });
  } },
  { kind: 'limit', on: (i) => !!i.fx?.limit, file: 'effects.js', make: (ctx) => worklet(ctx, 'limit', 'drive', (i) => 10 ** ((18 * share(i.fx?.limit)) / 20)) },
  { kind: 'echo', on: (i) => !!i.fx?.echo, late: true, make: (ctx) => {
    const delay = new DelayNode(ctx, { maxDelayTime: 2, delayTime: ECHO_GAP });
    return beside(ctx, (from, wet) => {
      const back = new GainNode(ctx, { gain: ECHO_BACK });
      from.connect(delay).connect(wet);
      delay.connect(back).connect(delay);
      return [delay, back];
    }, (i, _dry, wet) => { put(delay.delayTime, i.fx?.gap ?? ECHO_GAP); put(wet, 0.8 * share(i.fx?.echo)); });
  } },
  { kind: 'reverb', on: (i) => !!i.fx?.reverb, late: true, make: (ctx) => beside(ctx, (from, wet) => {
    const room = new ConvolverNode(ctx, { buffer: roomOf(ctx) });
    from.connect(room).connect(wet);
    return [room];
  }, (i, dry, wet) => { put(dry, 1 - 0.4 * share(i.fx?.reverb)); put(wet, 1.2 * share(i.fx?.reverb)); }) },
];

const rooms = new Map<number, AudioBuffer>();
/** The sound of a clap in a large room. It is always the same, so an export sounds like the playback. */
function roomOf(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  let room = rooms.get(rate);
  if (room) return room;
  room = new AudioBuffer({ length: Math.round(REVERB_SECONDS * rate), numberOfChannels: 2, sampleRate: rate });
  let seed = 1;
  for (const c of [0, 1]) {
    const data = room.getChannelData(c);
    let soft = 0;
    for (let i = Math.round(0.012 * rate); i < data.length; i++) {
      seed = (seed * 48271) % 2147483647;
      const t = i / data.length;
      // High tones die away first, like between real walls.
      soft += (seed / 1073741823.5 - 1 - soft) * (0.75 - 0.6 * t);
      data[i] = soft * 10 ** (-3 * t) * (1 - t);
    }
  }
  rooms.set(rate, room);
  return room;
}
