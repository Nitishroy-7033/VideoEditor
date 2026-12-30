// What the installer window knows, and the words it shows. No screen and no Windows in here, so it can be tested alone.
// The window itself is a small Windows program (build/setup). It sends `Told` and takes `Ask`.

export type Mode = 'install' | 'update' | 'remove';

/** The first thing the window tells the page. */
export interface Hello {
  mode: Mode;
  /** An update that the app started: it goes on without a question. */
  auto: boolean;
  version: string;
  /** The version that is on the computer now. Empty: none. */
  from: string;
  folder: string;
  /** The folder stays: the app is there already, or it is being removed. */
  fixed: boolean;
  /** Bytes that are free on the disk of the folder, and that the app needs. */
  free: number;
  need: number;
  /** The icon on the desktop: wanted, or there already. */
  desktop: boolean;
  running: boolean;
  /** Installed for everybody, so Windows asks for the administrator. */
  admin: boolean;
}

export type Told =
  | ({ type: 'hello' } & Hello)
  | { type: 'folder'; folder: string; free: number; problem: string }
  | { type: 'running'; running: boolean }
  | { type: 'progress'; percent: number; step: number }
  | { type: 'done' }
  | { type: 'failed'; problem: string };

export type Ask =
  | { do: 'ready' | 'browse' | 'minimize' | 'close' | 'drag' | 'open' | 'classic' }
  | { do: 'start'; desktop: boolean };

export interface State {
  phase: 'start' | 'work' | 'done' | 'failed';
  hello: Hello | null;
  percent: number;
  step: number;
  problem: string;
}

export const FIRST: State = { phase: 'start', hello: null, percent: 0, step: 0, problem: '' };

export function after(s: State, told: Told | { type: 'started' }): State {
  if (told.type === 'hello') { const { type: _, ...hello } = told; return { ...FIRST, hello }; }
  if (!s.hello) return s;
  switch (told.type) {
    case 'folder': return { ...s, hello: { ...s.hello, folder: told.folder, free: told.free }, problem: told.problem };
    case 'running': return { ...s, hello: { ...s.hello, running: told.running } };
    case 'started': return { ...s, phase: 'work', percent: 0, step: 0, problem: '' };
    // The bar never goes back, also when the size of a file is told late.
    case 'progress': return s.phase === 'work' ? { ...s, percent: Math.max(s.percent, Math.min(100, told.percent)), step: Math.max(s.step, told.step) } : s;
    case 'done': return { ...s, phase: 'done', percent: 100, step: STEPS[s.hello.mode].length };
    case 'failed': return { ...s, phase: 'failed', problem: told.problem };
  }
}

/** The steps, as the window counts them. */
export const STEPS: Record<Mode, readonly string[]> = {
  install: ['Get ready', 'Unpack', 'Put in place', 'Finish'],
  update: ['Get ready', 'Unpack', 'Put in place', 'Finish'],
  remove: ['Get ready', 'Remove the app', 'Finish'],
};

/** Room that has to stay free, so Windows can go on working. */
const SPARE = 200e6;
export const fits = (h: Hello) => h.mode === 'remove' || h.free < 0 || h.free > h.need + SPARE;

export function size(bytes: number) {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(bytes >= 1e10 ? 0 : 1)} GB`;
  return `${Math.round(bytes / 1e6)} MB`;
}

/** How long it still takes, in words. Empty while nobody can know: the first part says little about the rest. */
export function timeLeft(percent: number, seconds: number) {
  if (percent < 20 || seconds < 3 || percent >= 100) return '';
  const left = (seconds / percent) * (100 - percent);
  if (left < 6) return 'A few seconds left';
  if (left < 90) return `About ${Math.ceil(left / 5) * 5} seconds left`;
  return `About ${Math.round(left / 60)} minutes left`;
}

/** What the bar shows when nothing was told for some seconds. It goes on slowly, so nobody thinks that it hangs. */
export const goesOn = (percent: number, still: number) => Math.max(percent, Math.min(99, percent + 6 * (1 - Math.exp(-still / 20))));

/** After this many seconds without a change, the time that is left means nothing. */
export const QUIET = 10;

/** The words for the button and the head of the left side. */
export function words(s: State, h: Hello) {
  const update = h.mode === 'update';
  if (h.mode === 'remove') return {
    start: { title: 'Remove OneClick?', line: 'The app goes away. Your projects, your settings and the videos you exported stay on this computer.', go: 'Remove' },
    work: { title: 'Removing OneClick', line: '' },
    done: { title: 'OneClick is removed', line: 'Your projects are still here. Install OneClick again and they are back.' },
    failed: { title: 'It could not be removed', line: s.problem },
  };
  return {
    start: update
      ? { title: h.from === h.version ? 'Install it again' : 'A new version is here', line: h.from === h.version ? `Version ${h.version} is on this computer already. This repairs it. Your projects stay.` : `From ${h.from || 'your version'} to ${h.version}. Your projects and settings stay.`, go: h.from === h.version ? 'Repair' : 'Update' }
      : { title: 'Edit anything. In one click.', line: 'A video editor with everything in one place: cut, color, sound, captions, recording and live.', go: 'Install' },
    work: { title: update ? 'Updating OneClick' : 'Installing OneClick', line: 'Look around while you wait.' },
    done: { title: 'OneClick is ready', line: update ? 'The new version is in place.' : 'Everything is in place. Have fun with your first cut.' },
    failed: { title: update ? 'The update did not work' : 'It could not be installed', line: s.problem },
  };
}
