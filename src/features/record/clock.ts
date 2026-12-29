/** The one clock of a recording. It stands still while the recording is paused, so every source leaves out exactly the same moments. */

/** All moments are `performance.now()`, in milliseconds. `to` is missing while it is still paused. */
export interface Pause { from: number; to?: number }
export interface Clock { begun: number; pauses: readonly Pause[] }

export const newClock = (begun: number): Clock => ({ begun, pauses: [] });
export const isPaused = (c: Clock) => { const last = c.pauses.at(-1); return !!last && last.to === undefined; };
export const pauseAt = (c: Clock, now: number): Clock => (isPaused(c) ? c : { ...c, pauses: [...c.pauses, { from: Math.max(now, c.begun) }] });
export const resumeAt = (c: Clock, now: number): Clock => (isPaused(c) ? { ...c, pauses: c.pauses.map((p) => (p.to === undefined ? { ...p, to: Math.max(now, p.from) } : p)) } : c);

/** Milliseconds of pause before this moment. */
export const skipped = (c: Clock, now: number) => c.pauses.reduce((sum, p) => sum + Math.max(0, Math.min(now, p.to ?? now) - p.from), 0);
/** Seconds that were recorded until this moment. */
export const passed = (c: Clock, now: number) => Math.max(0, now - c.begun - skipped(c, now)) / 1000;
/** Was the recording paused at this moment? What came in then is left out. */
export const isLeftOut = (c: Clock, now: number) => now < c.begun || c.pauses.some((p) => now >= p.from && now < (p.to ?? Infinity));
/** The seconds at which it goes on after each pause. */
export const joints = (c: Clock) => c.pauses.map((p) => passed(c, p.from));
