import { newProject, type Project } from '../../model/project.ts';

const SIDE = 'video-editor:record-side';
export type Side = 'record' | 'live';
/** The side of the switch that was used last. */
export const lastSide = (): Side => (window.desktop?.liveStart && localStorage.getItem(SIDE) === 'live' ? 'live' : 'record');
export const keepSide = (side: Side) => localStorage.setItem(SIDE, side);

/** The name of a new recording, as "Recording 29 Dec, 14:05". */
export const recordName = (what = 'Recording', d = new Date()) => `${what} ${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
/** An empty project for a recording. It has no layers: every source brings its own. */
export const recordProject = (): Project => ({ ...newProject(recordName(lastSide() === 'live' ? 'Live stream' : undefined)), tracks: [] });
