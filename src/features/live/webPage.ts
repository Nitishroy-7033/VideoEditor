// Pages of the web over the picture, as alerts, a goal or a chat: the desktop app draws each one away from the screen with a clear background, and its pictures come here.
// The record view and the stream watch the same page, so it is opened once.

/** The size that a page is drawn in. Pages made for 1920 pixels are made smaller, so all of them fits. */
export const PAGE = { width: 1280, height: 720, shape: 16 / 9 };
export const canShowPages = () => !!window.desktop?.pageOpen;

interface Open { id: Promise<number | null>; watchers: Set<(f: VideoFrame) => void>; last: VideoFrame | null }
const pages = new Map<string, Open>();

/** What came from a page before its number was known here. A page that stands still sends only one picture. */
const early = new Map<number, VideoFrame>();
const byId = new Map<number, Open>();
let listens = false;
/** One listener for all pages, because each listener gets a copy of every picture. */
function listen() {
  if (listens) return;
  listens = true;
  window.desktop!.onPageFrame((id, width, height, data) => {
    const frame = new VideoFrame(data, { format: 'BGRA', codedWidth: width, codedHeight: height, timestamp: performance.now() * 1000 });
    const open = byId.get(id);
    if (open) return show(open, frame);
    early.get(id)?.close();
    if (gone.has(id)) return frame.close();
    early.set(id, frame);
  });
}
/** Numbers of pages that were closed. One more picture can be on its way. */
const gone = new Set<number>();
function show(open: Open, frame: VideoFrame) {
  open.last?.close();
  open.last = frame;
  for (const w of open.watchers) w(frame.clone());
}

/** An address that can be opened, or null. */
export function pageAddress(text: string): string | null {
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname.includes('.') ? url.href : null;
  } catch { return null; }
}

/** Gives each new picture of the page to `see`, which closes it. The last picture comes at once. Returns the end of watching. */
export function watchPage(url: string, see: (frame: VideoFrame) => void): () => void {
  const bridge = window.desktop;
  if (!bridge?.pageOpen) return () => {};
  let page = pages.get(url);
  if (!page) {
    const open: Open = { id: bridge.pageOpen(url).catch(() => null), watchers: new Set(), last: null };
    pages.set(url, page = open);
    listen();
    void open.id.then((id) => {
      if (id === null) return;
      const first = early.get(id);
      early.delete(id);
      if (pages.get(url) !== open) { gone.add(id); first?.close(); return; } // closed before it was open
      byId.set(id, open);
      if (first) show(open, first);
    });
  }
  const own = page;
  own.watchers.add(see);
  if (own.last) see(own.last.clone());
  return () => {
    own.watchers.delete(see);
    if (own.watchers.size || pages.get(url) !== own) return;
    pages.delete(url);
    own.last?.close();
    void own.id.then((id) => { if (id === null) return; byId.delete(id); gone.add(id); bridge.pageClose(id); });
  };
}
