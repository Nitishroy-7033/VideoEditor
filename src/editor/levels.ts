// How a sound meter moves: up at once, down slowly, with a line that stays at the loudest moment. It counts in time and not in steps, so it moves the same on a slow and on a fast screen.

/** The quietest sound that a meter shows, in dB. */
export const FLOOR = -60;
/** The numbers next to a meter, in dB. */
export const LEVEL_MARKS = [-60, -48, -36, -24, -12, 0] as const;

/** Seconds until the bar has made most of its way up. It is too short to see, but it takes the jump out of the movement. */
const RISE = 0.015;
/** dB for each second that it falls. */
const FALL = 26;
/** Seconds that the line stays before it falls. */
const HOLD = 1.5;
/** After a pause, as in a hidden window, it goes on as if only this much time went by. */
const LONGEST = 0.1;

export interface LevelState { level: number; hold: number; held: number }
export const SILENT: LevelState = { level: FLOOR, hold: FLOOR, held: 0 };

/** A loudness from 0 to 1 in dB, never below the floor. */
export const toDb = (loud: number) => Math.max(FLOOR, 20 * Math.log10(Math.max(loud, 1e-6)));
/** Where a dB value is on a meter: 0 is the quiet end, 1 is the loud end. */
export const levelPlace = (db: number) => Math.max(0, Math.min(1, 1 - db / FLOOR));

/** The meter after some seconds, when the sound is this loud now. */
export function moveLevel(s: LevelState, loud: number, seconds: number): LevelState {
  const [db, time] = [toDb(loud), Math.min(seconds, LONGEST)];
  const level = db > s.level ? db - (db - s.level) * Math.exp(-time / RISE) : Math.max(db, s.level - FALL * time);
  if (db >= s.hold) return { level, hold: db, held: 0 };
  const held = s.held + time;
  return { level, held, hold: held > HOLD ? Math.max(db, s.hold - FALL * time) : s.hold };
}
