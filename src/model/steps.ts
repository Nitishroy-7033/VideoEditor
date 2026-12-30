// The list of undo steps with a name for each. The name is read from what is different, so nothing that changes a project has to give one.
import { endOf, type History, type Item, type Project } from './project.ts';

export interface Step { name: string; at: number }

const PARTS: Partial<Record<keyof Item, string>> = {
  volume: 'Volume', fadeIn: 'Fade in', fadeOut: 'Fade out', scale: 'Size', scaleX: 'Size', scaleY: 'Size', turn: 'Turn', skewX: 'Slant', skewY: 'Slant', x: 'Place', y: 'Place', ax: 'Anchor point', ay: 'Anchor point', fit: 'Fit', flipX: 'Flip', flipY: 'Flip',
  crop: 'Crop', cropRatio: 'Crop', frame: 'Border and shape', blend: 'Blend mode', opacity: 'Opacity', adjust: 'Colors', wheels: 'Colors', grade: 'Colors', parts: 'Masks of the colors', filter: 'Filter', filterAmount: 'Filter', gradeOff: 'Colors on or off',
  tIn: 'Transition', tOut: 'Transition', effects: 'Effect', effectsOff: 'Effects on or off', plugs: 'Sound effect', matte: 'Layer matte', shape: 'Shape', trails: 'Track', corners: 'Perspective', loop: 'Movement', chroma: 'Green screen', masks: 'Mask', person: 'Cutout', smear: 'Motion blur', eq: 'Sound', denoise: 'Sound', duck: 'Sound', duckBy: 'Sound', pitch: 'Pitch', fx: 'Sound effect',
  words: 'Words', link: 'Link clips', steady: 'Steady picture', media: 'Replace file', name: 'Rename clip',
};

/** What changed in one clip. */
function itemStep(a: Item, b: Item): string {
  const changed = (Object.keys({ ...a, ...b }) as (keyof Item)[]).filter((k) => a[k] !== b[k]);
  const has = (...keys: (keyof Item)[]) => keys.some((k) => changed.includes(k));
  if (has('media')) return a.forward || b.forward ? 'Reverse' : 'Replace file';
  if (has('speed', 'ramp')) return 'Speed';
  if (has('text') && a.text && b.text) return a.text.content !== b.text.content ? 'Edit text' : 'Text style';
  if (has('start', 'end')) return 'Trim';
  if (has('at', 'track')) return 'Move clip';
  if (has('auto')) return 'Keyframes';
  return changed.map((k) => PARTS[k]).find(Boolean) ?? 'Change clip';
}

/** What was done between two states of a project, in a few words. */
export function stepName(a: Project, b: Project): string {
  if (a.items !== b.items) {
    const before = new Map(a.items.map((i) => [i.id, i]));
    const after = new Map(b.items.map((i) => [i.id, i]));
    const added = b.items.filter((i) => !before.has(i.id));
    const gone = a.items.filter((i) => !after.has(i.id));
    const changed = b.items.filter((i) => before.has(i.id) && before.get(i.id) !== i);
    const clips = (n: number) => (n === 1 ? 'clip' : `${n} clips`);
    if (added.length && gone.length) return added.length < gone.length ? 'Merge clips' : 'Replace clips';
    // A cut leaves the first part at its place, and the new clip begins where it ends.
    if (added.length && added.every((n) => changed.some((c) => Math.abs(endOf(c) - n.at) < 1e-3 && endOf(before.get(c.id)!) > n.at + 1e-3))) return 'Split';
    if (added.length) return added.length === 1 ? `Add ${added[0].shape ? 'shape' : added[0].type === 'image' ? 'picture' : added[0].type === 'audio' ? 'sound' : added[0].type}` : `Add ${clips(added.length)}`;
    if (gone.length) return `Delete ${clips(gone.length)}`;
    if (changed.length) {
      const names = [...new Set(changed.map((i) => itemStep(before.get(i.id)!, i)))];
      return names.length === 1 ? names[0] : names.includes('Move clip') && names.every((n) => n === 'Move clip' || n === 'Trim') ? 'Trim' : `Change ${clips(changed.length)}`;
    }
  }
  if (a.tracks !== b.tracks) return a.tracks.length < b.tracks.length ? 'Add layer' : a.tracks.length > b.tracks.length ? 'Delete layer' : 'Change layer';
  if (a.chapters !== b.chapters) return 'Chapters';
  if (a.markers !== b.markers) return 'Marker';
  if (a.guides !== b.guides) return 'Guide line';
  if (a.background !== b.background) return 'Background';
  if (a.ratio !== b.ratio) return `Ratio ${b.ratio}`;
  if (a.name !== b.name) return 'Rename project';
  if (a.volume !== b.volume) return 'Volume of everything';
  if (a.range !== b.range) return 'Part to export';
  return 'Change';
}

/** Every state that can be reached, from the oldest to the newest, and which one is shown now. */
export function stepsOf(h: History): { steps: Step[]; now: number } {
  const all = [...h.past, h.now, ...h.future];
  return { steps: all.map((p, i) => ({ name: i ? stepName(all[i - 1], p) : 'Start', at: p.changed })), now: h.past.length };
}

/** Goes to one of these states. The others stay, before and after it. */
export function goToStep(h: History, index: number): History {
  const all = [...h.past, h.now, ...h.future];
  if (index === h.past.length || !all[index]) return h;
  return { past: all.slice(0, index), now: all[index], future: all.slice(index + 1), group: null };
}
