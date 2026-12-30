// Turns what a plugin says about itself, with the texts of its files, into the things that the app can use.
import type { EffectInfo } from '../../data/catalog.ts';
import { parseCube } from '../../model/lut.ts';
import type { Things } from '../../model/plugins.ts';
import type { PluginInfo } from '../../platform/desktop.ts';

type Said = Pick<PluginInfo, 'id' | 'name' | 'stamp' | 'things'>;
export const addressOf = (plugin: string, file: string) => `plugin://${plugin}/${file.split('/').map(encodeURIComponent).join('/')}`;
/** The files whose text is needed before the plugin can be used. Pages are opened by their address. */
export const filesOf = (p: Said) => (p.things ? [...new Set([...p.things.effects, ...p.things.moves, ...p.things.looks, ...p.things.sounds].map((t) => t.file))] : []);

/** The name of a sound effect on the audio thread. Each loading has its own, because a name can be given only once. */
export const soundName = (id: string, stamp: number) => `${id}#${stamp}`;
/**
 * The code of a sound effect, ready for the audio thread. The file calls `registerProcessor` as always, and the app does the rest:
 * it gives the name and the parameters from plugin.json, a silent sound where none comes in, and lets the sound through when the effect breaks.
 */
export const soundCode = (id: string, stamp: number, code: string, values: { key: string; min: number; max: number; normal: number; part?: true }[], amount = 60) => `((registerProcessor) => {
${code}
})(((done) => (_, Own) => {
  if (done) return;
  done = true;
  const list = ${JSON.stringify([{ name: 'amount', minValue: 0, maxValue: 1, defaultValue: amount / 100, automationRate: 'k-rate' }, ...values.map((v) => ({ name: v.key, minValue: v.part ? 0 : v.min, maxValue: v.part ? 1 : v.max, defaultValue: v.normal, automationRate: 'k-rate' }))])};
  globalThis.registerProcessor(${JSON.stringify(soundName(id, stamp))}, class extends Own {
    #over = false; #broken = false; #quiet = [];
    static get parameterDescriptors() { return list; }
    constructor(options) { super(options); this.port.addEventListener('message', (e) => { if (e.data === 'stop') this.#over = true; }); this.port.start(); }
    process(from, to, values) {
      if (this.#over) return false;
      if (!from[0].length) {
        if (this.#quiet.length !== to[0].length || this.#quiet[0]?.length !== to[0][0].length) this.#quiet = to[0].map((c) => new Float32Array(c.length));
        from = [this.#quiet];
      }
      if (!this.#broken) try { super.process(from, to, values); return true; } catch (e) { this.#broken = true; this.port.postMessage({ broken: String(e) }); }
      to[0].forEach((c, i) => c.set(from[0][i] ?? from[0][0]));
      return true;
    }
  });
})(false));
`;

/** `texts` has the text of each file, and `urlOf` makes an address for code. What cannot be read is told in `bad`, and the rest works. */
export function thingsOf(p: Said, texts: Map<string, string>, urlOf: (code: string) => string): { things: Things; bad: { id: string; text: string }[] } {
  const bad: { id: string; text: string }[] = [];
  const t = p.things;
  if (!t) return { things: {}, bad };
  const base = ({ id, name }: { id: string; name: string }) => ({ id, name, plugin: p.id, pluginName: p.name, stamp: p.stamp });
  /** Without its file a thing is left out. */
  const withText = <T extends { id: string; file: string }, R>(list: T[], make: (one: T, text: string) => R): R[] => list.flatMap((one) => {
    const text = texts.get(one.file);
    if (text === undefined) { bad.push({ id: one.id, text: `The file "${one.file}" could not be read` }); return []; }
    try { return [make(one, text)]; } catch (e) { bad.push({ id: one.id, text: (e as Error).message }); return []; }
  });
  const things: Things = {
    effects: withText(t.effects, ({ group, values, amount, both, people, ...e }, code) => ({ ...base(e), group, values: values as EffectInfo['values'], ...(amount !== undefined && { amount }), ...(both && { both }), ...(people && { people }), code })),
    moves: withText(t.moves, (m, code) => ({ ...base(m), code })),
    // Another id after each loading, so a changed look is put on the graphics card again.
    looks: withText(t.looks, (l, text) => ({ ...base(l), kind: l.kind, lut: { ...parseCube(text, l.name), id: `${l.id}#${p.stamp}`, name: l.name } })),
    sounds: withText(t.sounds, ({ values, amount, ...s }, code) => ({ ...base(s), values: values as EffectInfo['values'], ...(amount !== undefined && { amount }), url: urlOf(soundCode(s.id, p.stamp, code, values, amount)) })),
    sources: t.sources.map((s) => ({ ...base(s), url: addressOf(p.id, s.file) })),
    panels: t.panels.map((s) => ({ ...base(s), url: addressOf(p.id, s.file) })),
    platforms: t.platforms.map(({ server, mbit, tallest, help, ...x }) => ({ ...base(x), server, mbit, tallest, help })),
    parts: t.parts.map(base),
  };
  return { things, bad };
}
