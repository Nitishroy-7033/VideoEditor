// Watches how smooth the preview plays, and makes its picture smaller when the computer cannot keep up.

const SCALES = [1, 0.75, 0.5]; // of the chosen quality
const LOOK = 20; // pictures between two decisions
const SLOW = 30; // ms for one picture. Above it is seen as not smooth
const FAST = 20;
const PAUSE = 500; // ms. Longer is not a slow picture, but a window that was covered

export class Pace {
  /** Pictures a second just now. */
  fps = 0;
  /** Pictures that came too late since the start of this playback. */
  late = 0;
  private level = 0;
  private recent: number[] = [];
  private was = 0; // ms for one picture before it was made smaller, while that is not judged yet
  private stuck = false; // smaller does not help, so something else is slow, as reading the file
  private good = 0; // seconds it has been fast
  private hold = 4; // seconds it has to be fast before it is made sharper
  private raised = Infinity; // seconds since it was made sharper

  /** How large the picture is, as a part of the chosen quality. */
  get scale() { return SCALES[this.level]; }

  /** A new playback. What was learned about this project stays. */
  start() { this.recent = []; this.fps = 0; this.late = 0; this.was = 0; this.good = 0; this.raised = Infinity; }

  /** The project is another one now. */
  reset() { this.start(); this.level = 0; this.stuck = false; this.hold = 4; }

  /** Tells how long the last picture took. `change`: the size may be changed. */
  frame(ms: number, change = true) {
    if (ms <= 0 || ms > PAUSE) return;
    this.recent.push(ms);
    if (ms > 40) this.late++;
    this.raised += ms / 1000;
    const mean = this.recent.reduce((a, b) => a + b, 0) / this.recent.length;
    this.fps = 1000 / mean;
    if (this.recent.length < LOOK) return;
    this.recent = [];
    if (!change) return;
    if (this.was) {
      const helped = mean < this.was * 0.93;
      this.was = 0;
      if (!helped) { this.level--; this.stuck = true; return; }
    }
    if (mean > SLOW) {
      this.good = 0;
      if (this.stuck || this.level === SCALES.length - 1) return;
      if (this.raised < 3) this.hold *= 2; // it was made sharper too early
      this.was = mean;
      this.level++;
    } else if (mean < FAST && this.level) {
      this.good += (mean * LOOK) / 1000;
      if (this.good < this.hold) return;
      this.good = 0;
      this.raised = 0;
      this.level--;
    }
  }
}
