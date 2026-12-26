// Panels can live in their own windows. Whatever listens on the main window has to listen there as well.
const windows = new Set<Window>([window]);
const watchers = new Set<(w: Window) => () => void>();
const cleanups = new Map<(w: Window) => () => void, Map<Window, () => void>>();

/** Runs `attach` for every window of the app, now and later. It gives back what undoes it. */
export function onEachWindow(attach: (w: Window) => () => void): () => void {
  const undo = new Map([...windows].map((w) => [w, attach(w)]));
  watchers.add(attach);
  cleanups.set(attach, undo);
  return () => {
    undo.forEach((fn) => fn());
    watchers.delete(attach);
    cleanups.delete(attach);
  };
}

export function addWindow(w: Window) {
  if (windows.has(w)) return;
  windows.add(w);
  for (const attach of watchers) cleanups.get(attach)!.set(w, attach(w));
  // A canvas finds SVG filters only in its own document.
  const filters = document.getElementById('svg-filters');
  if (filters) w.document.body.append(w.document.importNode(filters, true));
}

export function removeWindow(w: Window) {
  windows.delete(w);
  for (const undo of cleanups.values()) {
    undo.get(w)?.();
    undo.delete(w);
  }
}
