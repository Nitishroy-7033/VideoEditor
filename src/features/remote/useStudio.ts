// Tells the state of the record view to everything outside of it, and does what is asked from there.
import { useEffect, useRef } from 'react';
import { act, type Hands, type StudioState } from './studio';

let now: StudioState | null = null;
let told = 'null';
const watchers = new Set<(state: StudioState | null) => void>();
export const studioNow = () => now;
/** Calls back after each change. Gives a function that ends it. */
export const onStudio = (cb: (state: StudioState | null) => void) => { watchers.add(cb); return () => { watchers.delete(cb); }; };
function tell(state: StudioState | null) {
  const text = JSON.stringify(state);
  if (text === told) return;
  told = text;
  now = state;
  window.desktop?.studioState?.(state);
  for (const w of watchers) w(state);
}

/** Called by the record view with each drawing. */
export function useStudio(state: StudioState, hands: Hands) {
  const latest = useRef({ state, hands });
  latest.current = { state, hands };
  useEffect(() => tell(state));
  useEffect(() => {
    const off = window.desktop?.onStudioAsk?.((what, args) => act(latest.current.state, latest.current.hands, what, Array.isArray(args) ? args : []));
    return () => { off?.(); tell(null); };
  }, []);
}
