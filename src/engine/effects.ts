// The sound effects of a clip as Web Audio nodes. The chain in sound.ts puts them together, for playback and for an export.
import { ECHO_GAP, isUsed, REVERB_SECONDS, type PressKind } from '../model/audio.ts';
import { FILTER, filterQ, hasDb, MOST_BANDS, SLIDERS, type Band } from '../model/eq.ts';
import { plugged, trouble, type PluginSound } from '../model/plugins.ts';
import { heardPlugs } from '../model/plugs.ts';
import { clamp, valuesOf, type Item } from '../model/project.ts';

/** Those of a plugin have the name `plug:` and the entry of the clip. */
export type StageKind = `plug:${string}` | 'pitch' | 'sides' | 'denoise' | 'noiseAi' | 'noiseBest' | 'wind' | 'hum' | 'gate' | 'eq' | 'bands' | 'hiss' | 'excite' | 'dirt' | 'dirtMoves' | 'chorus' | 'flanger' | 'phaser' | 'width' | 'press' | 'pressOwn' | 'limit' | 'echo' | 'echoSides' | 'reverb';
/** Gives a value to a node: at once, softly, or at a later moment of an export. */
export type Put = (param: AudioParam, value: number) => void;
/** One effect that is switched on. `item` is the clip as it is at that moment. */
export interface Stage { in: AudioNode; out: AudioNode; set(item: Item, put: Put): void; close(): void }
/** A file of the app, or the address of a sound effect of a plugin. */
type File = 'denoise.js' | 'effects.js' | 'noise:ai' | 'noise:best' | `blob:${string}`;
export interface StageMaker {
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

/** The AI noise models. They are given by features/aimodels at the start of the app, so that this file needs no browser parts of them. */
export interface NoiseAiParts { load(ctx: BaseAudioContext, kind: 'ai' | 'best'): Promise<void>; node(ctx: BaseAudioContext, kind: 'ai' | 'best'): { node: AudioNode; stop(): void } }
let noiseAi: NoiseAiParts | null = null;
export const giveNoiseAi = (parts: NoiseAiParts) => { noiseAi = parts; };
const loadNoiseAi = (ctx: BaseAudioContext, kind: 'ai' | 'best') => (noiseAi ? noiseAi.load(ctx, kind) : Promise.reject(new Error('No AI noise models here')));
const noiseNode = (ctx: BaseAudioContext, kind: 'ai' | 'best') => { if (!noiseAi) throw new Error('No AI noise models here'); return noiseAi.node(ctx, kind); };

const loading = new WeakMap<BaseAudioContext, Map<File, Promise<void>>>();
const ready = new WeakMap<BaseAudioContext, Set<File>>();
export const isReady = (ctx: BaseAudioContext, file: File) => !!ready.get(ctx)?.has(file);
const filesOf = (item: Item) => new Set(stagesOf(item).filter((s) => s.file).map((s) => s.file!));
export const isLoaded = (ctx: BaseAudioContext, item: Item) => [...filesOf(item)].every((f) => loading.get(ctx)?.has(f));

export function loadFile(ctx: BaseAudioContext, file: File): Promise<void> {
  const all = loading.get(ctx) ?? new Map<File, Promise<void>>();
  loading.set(ctx, all);
  let p = all.get(file);
  if (!p) {
    p = (file === 'noise:ai' || file === 'noise:best' ? loadNoiseAi(ctx, file === 'noise:ai' ? 'ai' : 'best') : ctx.audioWorklet.addModule(new URL(file, document.baseURI).href)).then(() => { ready.set(ctx, (ready.get(ctx) ?? new Set()).add(file)); });
    // A plugin with a mistake must not stop the sound of the whole video.
    if (file.startsWith('blob:')) p = p.catch((e) => { const own = [...plugged.sounds.values()].find((s) => s.url === file); if (own) trouble(own.id, String((e as Error).message || 'The file has a mistake')); });
    all.set(file, p);
  }
  return p;
}
export const loadEffects = async (ctx: BaseAudioContext, items: Item[]) => { await Promise.all([...new Set(items.flatMap((i) => [...filesOf(i)]))].map((f) => loadFile(ctx, f))); };

/* ---------- Building blocks ---------- */

const goals = new WeakMap<AudioParam, number>(); // where a value is on its way to
export const put: Put = (param, value) => { if (goals.delete(param) || param.value !== Math.fround(value)) param.value = value; };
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
function worklet(ctx: BaseAudioContext, name: string, values: Record<string, (item: Item) => number>, options?: AudioWorkletNodeOptions): Stage {
  const node = new AudioWorkletNode(ctx, name, options);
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

/** Each side of the sound made of both: left from left, left from right, right from left, right from right. */
function matrix(ctx: BaseAudioContext, parts: (item: Item) => [number, number, number, number]): Stage {
  const from = new GainNode(ctx, { channelCount: 2, channelCountMode: 'explicit' }); // a mono sound is on both sides
  const [split, join] = [new ChannelSplitterNode(ctx, { numberOfOutputs: 2 }), new ChannelMergerNode(ctx, { numberOfInputs: 2 })];
  const gains = [0, 1, 2, 3].map((n) => { const g = new GainNode(ctx); split.connect(g, n % 2).connect(join, 0, n >> 1); return g; });
  from.connect(split);
  return { in: from, out: join, set: (item, put) => parts(item).forEach((v, n) => put(gains[n].gain, v)), close: () => [from, split, join, ...gains].forEach((n) => n.disconnect()) };
}
/** Goes up and down for ever. It begins where it would be by now, so the pieces of an export fit together. */
function swing(ctx: BaseAudioContext, hz: number, since: number, depth: number): [OscillatorNode, GainNode] {
  const turn = 2 * Math.PI * ((since * hz) % 1);
  const wave = new OscillatorNode(ctx, { frequency: hz, type: 'custom', periodicWave: new PeriodicWave(ctx, { real: [0, Math.sin(turn)], imag: [0, Math.cos(turn)], disableNormalization: true }) });
  const gain = new GainNode(ctx, { gain: depth });
  wave.connect(gain);
  wave.start();
  return [wave, gain];
}

/* ---------- The effects, in the order the sound goes through them ---------- */

const HUMS = 8; // the hum itself and the tones above it
const PRESS: Record<Exclude<PressKind, 'own'>, { threshold: number; ratio: number; knee: number; attack: number; release: number }> = {
  voice: { threshold: -42, ratio: 3.5, knee: 12, attack: 0.005, release: 0.15 },
  music: { threshold: -34, ratio: 2, knee: 10, attack: 0.03, release: 0.3 },
  strong: { threshold: -50, ratio: 9, knee: 6, attack: 0.002, release: 0.1 },
};
export const ratioOf = (semitones: number) => 2 ** (semitones / 12);
const share = (amount = 0) => clamp(amount, 0, 100) / 100;
/** A value that has its own normal one. */
const own = (item: Item, key: string) => valuesOf({ ...item, auto: undefined }, `fx.${key}`)[0];
const isOwn = (item: Item) => item.fx?.pressKind === 'own';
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

const SIDES = { stereo: [1, 0, 0, 1], mono: [0.5, 0.5, 0.5, 0.5], swap: [0, 1, 1, 0], left: [1, 0, 1, 0], right: [0, 1, 0, 1] } as const;

export const STAGES: StageMaker[] = [
  // First of all, because an export makes it for the whole clip before anything else.
  { kind: 'pitch', on: (i) => isUsed(i, 'pitch'), file: 'effects.js', make: (ctx) => {
    // Tones that would be too high for the file go away first. Else they would come back as wrong ones.
    const top = filter(ctx, 'lowpass', 20000, 0);
    const shift = worklet(ctx, 'pitch', { ratio: (i) => ratioOf(i.pitch ?? 0) });
    top.connect(shift.in);
    return { ...shift, in: top, set: (i, put) => { put(top.frequency, Math.min(20000, (0.45 * ctx.sampleRate) / Math.max(1, ratioOf(i.pitch ?? 0)))); shift.set(i, put); }, close: () => { top.disconnect(); shift.close(); } };
  } },
  { kind: 'sides', on: (i) => !!(i.fx?.channels || i.fx?.flip), make: (ctx) => matrix(ctx, (i) => {
    const [ll, lr, rl, rr] = SIDES[i.fx?.channels ?? 'stereo'];
    const [l, r] = [i.fx?.flip === 'both' || i.fx?.flip === 'left' ? -1 : 1, i.fx?.flip === 'both' || i.fx?.flip === 'right' ? -1 : 1];
    return [ll * l, lr * l, rl * r, rr * r];
  }) },
  // Noise and room echo in one stage: each of them alone would make the sound 21 ms late.
  { kind: 'denoise', on: (i) => (!i.denoiseBy && isUsed(i, 'denoise')) || isUsed(i, 'fx.room'), file: 'denoise.js', make: (ctx) => worklet(ctx, 'denoise', { amount: (i) => (i.denoiseBy ? 0 : share(i.denoise)), room: (i) => share(i.fx?.room), seconds: (i) => own(i, 'roomFor') }) },
  // The AI models take the noise out. The amount mixes the cleaned sound with the sound as it was.
  ...(['ai', 'best'] as const).map((by): StageMaker => ({
    kind: by === 'ai' ? 'noiseAi' : 'noiseBest', on: (i) => i.denoiseBy === by && isUsed(i, 'denoise'), file: `noise:${by}`,
    make: (ctx) => {
      let made: ReturnType<typeof noiseNode> | null = null;
      return beside(ctx, (from, wet) => {
        // If the model cannot work here, the sound goes on as it is, so that playing does not stop.
        try { made = noiseNode(ctx, by); from.connect(made.node).connect(wet); } catch { from.connect(wet); }
        return [];
      }, (i, put, dry, wet) => { const a = share(i.denoise); put(dry, 1 - a); put(wet, a); }, () => made?.stop());
    },
  })),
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
  { kind: 'gate', on: (i) => isUsed(i, 'fx.gate'), file: 'effects.js', make: (ctx) => worklet(ctx, 'gate', {
    floor: (i) => -80 * share(i.fx?.gate), slope: (i) => (i.fx?.gateKind === 'expand' ? 1 : 0), at: (i) => own(i, 'gateAt'),
    in: (i) => own(i, 'gateIn') / 1000, hold: (i) => own(i, 'gateHold') / 1000, out: (i) => own(i, 'gateOut') / 1000,
  }) },
  { kind: 'eq', on: (i) => ['eq.low', 'eq.mid', 'eq.high'].some((path) => isUsed(i, path)), make: (ctx) => {
    const bands = SLIDERS.map(([key, kind, hz]) => ({ key, node: filter(ctx, FILTER[kind], hz, 0.8) }));
    return row(bands.map((b) => b.node), (i, put) => bands.forEach((b) => put(b.node.gain, i.eq?.[b.key] ?? 0)));
  } },
  { kind: 'bands', on: (i) => valuesOf<Band[]>(i, 'eq.bands').some((all) => all.length), make: (ctx) => {
    // All of them are always there, so a new point does not take the sound apart. One without a use lets everything through.
    const nodes = Array.from({ length: MOST_BANDS }, () => filter(ctx, 'peaking', 1000, 1));
    return row(nodes, (i, put) => nodes.forEach((n, k) => {
      const b = i.eq?.bands?.[k];
      const type = b && !b.off ? FILTER[b.kind] : 'peaking';
      if (n.type !== type) n.type = type;
      put(n.gain, b && !b.off && hasDb(b.kind) ? b.db : 0);
      if (!b || b.off) return;
      put(n.frequency, Math.min(b.hz, ctx.sampleRate / 2));
      put(n.Q, filterQ(b));
    }));
  } },
  { kind: 'hiss', on: (i) => isUsed(i, 'fx.hiss'), file: 'effects.js', make: (ctx) => worklet(ctx, 'hiss', { amount: (i) => share(i.fx?.hiss), hz: (i) => own(i, 'hissHz') }) },
  { kind: 'excite', on: (i) => isUsed(i, 'fx.excite'), make: (ctx) => {
    // The clean sound goes through a straight curve, so it is late by the same time as the new tones.
    const [from, low, clean, into, wet, out] = [1, 1 / WIDE, WIDE, 4, 0, 1].map((gain) => new GainNode(ctx, { gain }));
    const straight = new WaveShaperNode(ctx, { oversample: '2x', curve: new Float32Array([-1, 1]) });
    const bent = new WaveShaperNode(ctx, { oversample: '2x', curve: Float32Array.from({ length: 4097 }, (_, x) => Math.tanh(2 * (x / 2048 - 1) + 0.4) - Math.tanh(0.4)) });
    const [above, rest] = [filter(ctx, 'highpass', 2500, 0), filter(ctx, 'highpass', 4000, 0)];
    from.connect(low).connect(straight).connect(clean).connect(out);
    from.connect(above).connect(into).connect(bent).connect(rest).connect(wet).connect(out);
    return { in: from, out, set: (i, put) => put(wet.gain, 0.5 * share(i.fx?.excite)), close: () => [from, low, clean, into, wet, out, straight, bent, above, rest].forEach((n) => n.disconnect()) };
  } },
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
  { kind: 'flanger', on: (i) => isUsed(i, 'fx.flanger'), make: (ctx, since) => {
    const [wave, depth] = swing(ctx, 0.25, since, 0.002);
    return beside(ctx, (from, wet) => {
      const delay = new DelayNode(ctx, { maxDelayTime: 0.01, delayTime: 0.003 });
      depth.connect(delay.delayTime);
      from.connect(delay).connect(wet);
      return [wave, depth, delay];
    }, (i, put, dry, wet) => { put(dry, 1 - 0.4 * share(i.fx?.flanger)); put(wet, 0.6 * share(i.fx?.flanger)); }, () => wave.stop());
  } },
  { kind: 'phaser', on: (i) => isUsed(i, 'fx.phaser'), make: (ctx, since) => {
    const [wave, depth] = swing(ctx, 0.4, since, 1500);
    return beside(ctx, (from, wet) => {
      const turns = Array.from({ length: 4 }, () => filter(ctx, 'allpass', 900, 0.7));
      turns.forEach((t) => depth.connect(t.detune));
      turns.reduce<AudioNode>((a, b) => a.connect(b), from).connect(wet);
      return [wave, depth, ...turns];
    }, (i, put, dry, wet) => { put(dry, 1 - 0.5 * share(i.fx?.phaser)); put(wet, 0.5 * share(i.fx?.phaser)); }, () => wave.stop());
  } },
  { kind: 'width', on: (i) => isUsed(i, 'fx.width'), make: (ctx) => matrix(ctx, (i) => {
    const wide = 1 + clamp(i.fx?.width ?? 0, -100, 100) / 100;
    const [same, other] = [(1 + wide) / 2, (1 - wide) / 2];
    return [same, other, other, same];
  }) },
  { kind: 'pressOwn', on: (i) => isUsed(i, 'fx.press') && isOwn(i), file: 'effects.js', make: (ctx) => worklet(ctx, 'press', {
    mix: (i) => share(i.fx?.press), at: (i) => own(i, 'pressAt'), ratio: (i) => own(i, 'pressRatio'), knee: (i) => own(i, 'pressKnee'),
    in: (i) => own(i, 'pressIn') / 1000, out: (i) => own(i, 'pressOut') / 1000, gain: (i) => i.fx?.pressGain ?? 0,
  }) },
  { kind: 'press', on: (i) => isUsed(i, 'fx.press') && !isOwn(i), make: (ctx) => {
    const node = new DynamicsCompressorNode(ctx);
    return row([node], (i, put) => {
      const { threshold, ratio, ...rest } = PRESS[(i.fx?.pressKind ?? 'voice') as keyof typeof PRESS] ?? PRESS.voice;
      const amount = share(i.fx?.press);
      put(node.threshold, threshold * amount);
      put(node.ratio, moves(i, 'fx.press') ? 1 + (ratio - 1) * comeIn(amount) : ratio);
      for (const [key, value] of Object.entries(rest)) put(node[key as keyof typeof rest], value);
    });
  } },
  { kind: 'limit', on: (i) => isUsed(i, 'fx.limit'), file: 'effects.js', make: (ctx) => worklet(ctx, 'limit', {
    drive: (i) => 10 ** ((18 * share(i.fx?.limit)) / 20), moves: (i) => (moves(i, 'fx.limit') ? 1 : 0), top: (i) => own(i, 'limitTop'),
  }) },
  { kind: 'echo', on: (i) => isUsed(i, 'fx.echo') && !i.fx?.sides, late: true, make: (ctx) => {
    const delay = new DelayNode(ctx, { maxDelayTime: 2, delayTime: ECHO_GAP });
    const back = new GainNode(ctx);
    return beside(ctx, (from, wet) => {
      from.connect(delay).connect(wet);
      delay.connect(back).connect(delay);
      return [delay, back];
    }, (i, put, _dry, wet) => { put(delay.delayTime, i.fx?.gap ?? ECHO_GAP); put(back.gain, own(i, 'back') / 100); put(wet, 0.8 * share(i.fx?.echo)); });
  } },
  // The first echo is on the left, the next one on the right, and so on.
  { kind: 'echoSides', on: (i) => isUsed(i, 'fx.echo') && !!i.fx?.sides, late: true, make: (ctx) => {
    const delays = [0, 1].map(() => new DelayNode(ctx, { maxDelayTime: 2, delayTime: ECHO_GAP, channelCount: 1, channelCountMode: 'explicit' }));
    const backs = [0, 1].map(() => new GainNode(ctx));
    return beside(ctx, (from, wet) => {
      const pans = [-1, 1].map((pan) => new StereoPannerNode(ctx, { pan }));
      from.connect(delays[0]);
      delays.forEach((d, n) => { d.connect(pans[n]).connect(wet); d.connect(backs[n]).connect(delays[1 - n]); });
      return [...delays, ...backs, ...pans];
    }, (i, put, _dry, wet) => { delays.forEach((d) => put(d.delayTime, i.fx?.gap ?? ECHO_GAP)); backs.forEach((b) => put(b.gain, own(i, 'back') / 100)); put(wet, 0.8 * share(i.fx?.echo)); });
  } },
  { kind: 'reverb', on: (i) => isUsed(i, 'fx.reverb'), late: true, make: (ctx) => beside(ctx, (from, wet) => {
    const room = new ConvolverNode(ctx, { buffer: roomOf(ctx) });
    from.connect(room).connect(wet);
    return [room];
  }, (i, put, dry, wet) => { put(dry, 1 - 0.4 * share(i.fx?.reverb)); put(wet, 1.2 * share(i.fx?.reverb)); }) },
];

/** The name on the audio thread, as src/features/plugins/things.ts gives it. */
const nameOf = (info: PluginSound) => `${info.id}#${info.stamp}`;
/** The sound effects of plugins on this clip. A broken one lets the sound through, and that is told once. */
const plugsOf = (item: Item): StageMaker[] => heardPlugs(item).map(({ plug, info }) => ({
  kind: `plug:${plug.id}:${nameOf(info)}`, on: () => true, file: info.url as File,
  make(ctx, since) {
    const now = (i: Item) => i.plugs?.find((e) => e.id === plug.id) as unknown as Record<string, number | undefined> | undefined;
    try {
      const { in: node, ...stage } = worklet(ctx, nameOf(info), {
        amount: (i) => share(now(i)?.amount), ...Object.fromEntries((info.values ?? []).map((v) => [v.key, (i: Item) => now(i)?.[v.key] ?? v.normal])),
      }, { channelCount: 2, channelCountMode: 'explicit', outputChannelCount: [2], processorOptions: { since } });
      (node as AudioWorkletNode).port.onmessage = ({ data }) => { if (data?.broken) trouble(info.id, String(data.broken)); };
      (node as AudioWorkletNode).onprocessorerror = () => trouble(info.id, 'It cannot be started');
      return { in: node, ...stage };
    } catch {
      trouble(info.id, 'It has no sound processor. The file must call registerProcessor');
      return row([new GainNode(ctx)], () => {});
    }
  },
}));
const BEFORE = STAGES.findIndex((s) => s.kind === 'pressOwn');
/** Everything that this clip needs, in the order the sound goes through it. Plugins come before the compressor and the limiter, so a loud one is held down. */
export const stagesOf = (item: Item): StageMaker[] => {
  const plugs = plugsOf(item);
  return (plugs.length ? [...STAGES.slice(0, BEFORE), ...plugs, ...STAGES.slice(BEFORE)] : STAGES).filter((s) => s.on(item));
};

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
