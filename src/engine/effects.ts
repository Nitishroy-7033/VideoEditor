// The sound effects of a clip as Web Audio nodes. The chain in sound.ts puts them together, for playback and for an export.
import { ECHO_BACK, ECHO_GAP, isUsed, REVERB_SECONDS, type PressKind } from '../model/audio.ts';
import { clamp, type Item } from '../model/project.ts';

export type StageKind = 'pitch' | 'denoise' | 'wind' | 'hum' | 'eq' | 'hiss' | 'dirt' | 'dirtMoves' | 'chorus' | 'press' | 'limit' | 'echo' | 'reverb';
/** Gives a value to a node: at once, softly, or at a later moment of an export. */
export type Put = (param: AudioParam, value: number) => void;
/** One effect that is switched on. `item` is the clip as it is at that moment. */
export interface Stage { in: AudioNode; out: AudioNode; set(item: Item, put: Put): void; close(): void }
type File = 'denoise.js' | 'effects.js';
interface StageMaker {
  kind: StageKind;
  /** At some time of the clip. */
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

const goals = new WeakMap<AudioParam, number>(); // where a value is on its way to
export const put: Put = (param, value) => { goals.delete(param); if (param.value !== Math.fround(value)) param.value = value; };
/** For playback of keyframes. Steps from picture to picture would be heard. */
export const glide = (ctx: BaseAudioContext): Put => (param, value) => {
  const goal = goals.get(param);
  if (goal === undefined ? param.value === Math.fround(value) : goal === value) return;
  goals.set(param, value);
  param.setTargetAtTime(value, ctx.currentTime, 0.015);
};
/** For an export: straight lines from one moment to the next. A value that stays the same gets nothing to do. */
export function line() {
  const last = new Map<AudioParam, { value: number; at: number; rests: boolean }>();
  return (param: AudioParam, value: number, at: number) => {
    const from = last.get(param);
    if (!from) { put(param, value); last.set(param, { value, at, rests: true }); return; }
    if (from.value !== value) {
      if (from.rests) param.setValueAtTime(from.value, from.at);
      param.linearRampToValueAtTime(value, at);
    }
    last.set(param, { value, at, rests: from.value === value });
  };
}

function filter(ctx: BaseAudioContext, type: BiquadFilterType, frequency: number, Q: number) {
  return new BiquadFilterNode(ctx, { type, frequency: Math.min(frequency, ctx.sampleRate / 2), Q });
}
/** Nodes behind each other as one stage. */
function row(nodes: AudioNode[], set: Stage['set']): Stage {
  nodes.reduce((a, b) => a.connect(b));
  return { in: nodes[0], out: nodes[nodes.length - 1], set, close: () => nodes.forEach((n) => n.disconnect()) };
}
function worklet(ctx: BaseAudioContext, name: string, values: Record<string, (item: Item) => number>): Stage {
  const node = new AudioWorkletNode(ctx, name);
  return { in: node, out: node, set: (item, put) => { for (const [param, value] of Object.entries(values)) put(node.parameters.get(param)!, value(item)); }, close: () => { node.disconnect(); node.port.postMessage('stop'); } }; // else it would run until the app is closed
}
/** The sound itself goes through, and `wet` is added to it. */
function beside(ctx: BaseAudioContext, connect: (from: AudioNode, wet: GainNode) => AudioNode[], set: (item: Item, put: Put, dry: AudioParam, wet: AudioParam) => void, stop?: () => void): Stage {
  const [from, dry, wet, out] = [0, 1, 2, 3].map(() => ctx.createGain());
  from.connect(dry).connect(out);
  const nodes = connect(from, wet);
  wet.connect(out);
  return { in: from, out, set: (item, put) => set(item, put, dry.gain, wet.gain), close: () => { stop?.(); [from, dry, wet, out, ...nodes].forEach((n) => n.disconnect()); } };
}

/* ---------- The effects, in the order the sound goes through them ---------- */

const HUMS = 8; // the hum itself and the tones above it
const PRESS: Record<PressKind, { threshold: number; ratio: number; knee: number; attack: number; release: number }> = {
  voice: { threshold: -42, ratio: 3.5, knee: 12, attack: 0.005, release: 0.15 },
  music: { threshold: -34, ratio: 2, knee: 10, attack: 0.03, release: 0.3 },
  strong: { threshold: -50, ratio: 9, knee: 6, attack: 0.002, release: 0.1 },
};
export const ratioOf = (semitones: number) => 2 ** (semitones / 12);
const share = (amount = 0) => clamp(amount, 0, 100) / 100;
const moves = (item: Item, key: string) => !!item.auto?.[key];
/**
 * Some effects are heard a little as soon as they are there, also with the amount 0. With keyframes they are there all the time.
 * So then the first 5% of the amount bring them in from nothing. Above that they sound the same as without keyframes.
 */
const comeIn = (amount: number) => Math.min(1, amount / 0.05);

/** How far a sound is pushed into the curve of the distortion, and how loud it is after that: at half the height it stays as high as it was. */
function driven(amount: number): [drive: number, level: number] {
  const drive = 1 + 24 * amount ** 2;
  return [drive, 0.5 / Math.tanh(drive * 0.5)];
}
const WIDE = 8; // a curve ends at 1, but after the equalizer a sound can be higher

export const STAGES: StageMaker[] = [
  // First of all, because an export makes it for the whole clip before anything else.
  { kind: 'pitch', on: (i) => isUsed(i, 'pitch'), file: 'effects.js', make: (ctx) => {
    // Tones that would be too high for the file go away first. Else they would come back as wrong ones.
    const top = filter(ctx, 'lowpass', 20000, 0);
    const shift = worklet(ctx, 'pitch', { ratio: (i) => ratioOf(i.pitch ?? 0) });
    top.connect(shift.in);
    return { ...shift, in: top, set: (i, put) => { put(top.frequency, Math.min(20000, (0.45 * ctx.sampleRate) / Math.max(1, ratioOf(i.pitch ?? 0)))); shift.set(i, put); }, close: () => { top.disconnect(); shift.close(); } };
  } },
  { kind: 'denoise', on: (i) => isUsed(i, 'denoise'), file: 'denoise.js', make: (ctx) => worklet(ctx, 'denoise', { amount: (i) => share(i.denoise) }) },
  { kind: 'wind', on: (i) => isUsed(i, 'fx.wind'), make: (ctx) => {
    // Two together fall by 24 dB for each octave.
    const cuts = [-5.33, 2.32].map((q) => filter(ctx, 'highpass', 40, q));
    return row(cuts, (i, put) => {
      const amount = share(i.fx?.wind);
      const low = moves(i, 'fx.wind') ? comeIn(amount) : 1;
      cuts.forEach((c) => put(c.frequency, (40 + 160 * amount) * low));
    });
  } },
  { kind: 'hum', on: (i) => isUsed(i, 'fx.hum'), make: (ctx) => {
    const cuts = Array.from({ length: HUMS }, (_, n) => filter(ctx, 'peaking', 50 * (n + 1), 40 * (n + 1))); // each takes the same few hertz away
    return row(cuts, (i, put) => cuts.forEach((c, n) => { put(c.frequency, (i.fx?.humHz ?? 50) * (n + 1)); put(c.gain, -40 * share(i.fx?.hum)); }));
  } },
  { kind: 'eq', on: (i) => ['eq.low', 'eq.mid', 'eq.high'].some((path) => isUsed(i, path)), make: (ctx) => {
    const bands = ([['low', 'lowshelf', 160], ['mid', 'peaking', 1200], ['high', 'highshelf', 5000]] as const).map(([key, type, hz]) => ({ key, node: filter(ctx, type, hz, 0.8) }));
    return row(bands.map((b) => b.node), (i, put) => bands.forEach((b) => put(b.node.gain, i.eq?.[b.key] ?? 0)));
  } },
  { kind: 'hiss', on: (i) => isUsed(i, 'fx.hiss'), file: 'effects.js', make: (ctx) => worklet(ctx, 'hiss', { amount: (i) => share(i.fx?.hiss) }) },
  { kind: 'dirt', on: (i) => isUsed(i, 'fx.dirt') && !moves(i, 'fx.dirt'), make: (ctx) => {
    const node = new WaveShaperNode(ctx, { oversample: '2x' });
    let made = -1;
    return row([node], (i) => {
      const amount = share(i.fx?.dirt);
      if (amount === made) return;
      made = amount;
      const [drive, level] = driven(amount);
      node.curve = Float32Array.from({ length: 4097 }, (_, x) => Math.tanh(drive * (x / 2048 - 1)) * level);
    });
  } },
  // With keyframes the curve stays, and the sound goes into it louder and louder. The clean sound takes the same way, so both of them are late by the same time.
  { kind: 'dirtMoves', on: (i) => isUsed(i, 'fx.dirt') && moves(i, 'fx.dirt'), make: (ctx) => {
    const [from, into, dirty, low, clean, out] = [1, 1, 0, 1 / WIDE, 0, 1].map((gain) => new GainNode(ctx, { gain }));
    const most = driven(1)[0];
    const bent = new WaveShaperNode(ctx, { oversample: '2x', curve: Float32Array.from({ length: 16385 }, (_, x) => Math.tanh(most * (x / 8192 - 1))) });
    const straight = new WaveShaperNode(ctx, { oversample: '2x', curve: new Float32Array([-1, 1]) });
    from.connect(into).connect(bent).connect(dirty).connect(out);
    from.connect(low).connect(straight).connect(clean).connect(out);
    return { in: from, out, close: () => [from, into, bent, dirty, low, straight, clean, out].forEach((n) => n.disconnect()), set: (i, put) => {
      const amount = share(i.fx?.dirt);
      const [drive, level] = driven(amount);
      put(into.gain, drive / most);
      put(dirty.gain, level * comeIn(amount));
      put(clean.gain, WIDE * (1 - comeIn(amount)));
    } };
  } },
  { kind: 'chorus', on: (i) => isUsed(i, 'fx.chorus'), make: (ctx, since) => {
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
    }), (i, put, dry, wet) => { put(dry, 1 - 0.3 * share(i.fx?.chorus)); put(wet, 0.9 * share(i.fx?.chorus)); }, () => waves.forEach((w) => w.stop()));
  } },
  { kind: 'press', on: (i) => isUsed(i, 'fx.press'), make: (ctx) => {
    const node = new DynamicsCompressorNode(ctx);
    return row([node], (i, put) => {
      const { threshold, ratio, ...rest } = PRESS[i.fx?.pressKind ?? 'voice'];
      const amount = share(i.fx?.press);
      put(node.threshold, threshold * amount);
      put(node.ratio, moves(i, 'fx.press') ? 1 + (ratio - 1) * comeIn(amount) : ratio);
      for (const [key, value] of Object.entries(rest)) put(node[key as keyof typeof rest], value);
    });
  } },
  { kind: 'limit', on: (i) => isUsed(i, 'fx.limit'), file: 'effects.js', make: (ctx) => worklet(ctx, 'limit', {
    drive: (i) => 10 ** ((18 * share(i.fx?.limit)) / 20), moving: (i) => (moves(i, 'fx.limit') ? share(i.fx?.limit) : -1),
  }) },
  { kind: 'echo', on: (i) => isUsed(i, 'fx.echo'), late: true, make: (ctx) => {
    const delay = new DelayNode(ctx, { maxDelayTime: 2, delayTime: ECHO_GAP });
    return beside(ctx, (from, wet) => {
      const back = new GainNode(ctx, { gain: ECHO_BACK });
      from.connect(delay).connect(wet);
      delay.connect(back).connect(delay);
      return [delay, back];
    }, (i, put, _dry, wet) => { put(delay.delayTime, i.fx?.gap ?? ECHO_GAP); put(wet, 0.8 * share(i.fx?.echo)); });
  } },
  { kind: 'reverb', on: (i) => isUsed(i, 'fx.reverb'), late: true, make: (ctx) => beside(ctx, (from, wet) => {
    const room = new ConvolverNode(ctx, { buffer: roomOf(ctx) });
    from.connect(room).connect(wet);
    return [room];
  }, (i, put, dry, wet) => { put(dry, 1 - 0.4 * share(i.fx?.reverb)); put(wet, 1.2 * share(i.fx?.reverb)); }) },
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
