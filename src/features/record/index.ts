// The door of the recording feature. Everything else in this folder is its own business.
import { lazy } from 'react';

export { findPrograms, isProgram, openGrab, openProgram, startGrab, type Grab } from './capture';
export { isLeftOut, isPaused, joints, newClock, passed, pauseAt, resumeAt, skipped, type Clock } from './clock';
export type { Extra } from './extras';
export type { Record_ } from './useRecord';
export { recordProject } from './newRecording';
export { bitsFor, keepSettings, onSettings, readSettings, sizeFor } from './quality';
export { lookOf, placeOf, screensBelow, shapeOf } from './places';
export { canRecordExactly, canRecordSound, startExact, wayFor, type Way } from './recorder';
/** Loaded when it is opened. It needs the editor, which itself needs what is above. */
export const RecordView = lazy(() => import('./RecordView'));
