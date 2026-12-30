// How the sound mixer is laid out. It is kept for the next time.
export const MIXER_VIEWS = ['auto', 'vertical', 'horizontal'] as const;
export type MixerView = (typeof MIXER_VIEWS)[number];

const KEY = 'video-editor:mixer-view';
export const cleanMixerView = (v: unknown): MixerView => (MIXER_VIEWS.includes(v as MixerView) ? (v as MixerView) : 'auto');
export const lastMixerView = (): MixerView => { try { return cleanMixerView(localStorage.getItem(KEY)); } catch { return 'auto'; } };
export const keepMixerView = (v: MixerView) => { try { localStorage.setItem(KEY, v); } catch { /* then only until the app is closed */ } };

/** Strips need this much height, else their sliders are too short to use. */
const STRIP_HEIGHT = 200;
/** Strips side by side? Auto: only in a panel that is wide and high enough. */
export const uprightFor = (view: MixerView, width: number, height: number) => (view === 'auto' ? width > height && height >= STRIP_HEIGHT : view === 'vertical');
