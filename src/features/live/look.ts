// A small picture of the scene a few times a second, for the phone desk. It is apart from the stream, so the stream does not wait for it.
// Effects and changes between scenes are not drawn: it shows what is there, not how it looks in the end.
import { TEXT } from '../../data/catalog';
import { canvasPainter } from './canvas';
import { stillOf, wordsOf } from './mixer';
import { layersFrom, type OverOf, type Scene } from './scene';
import { watchPage } from './webPage';

const EVERY = 200; // ms
const LONG = 640; // pixels of the longer side

export interface Look { update(scene: Scene): void; stop(): void }

/** `shape`: width by height. `see` gets each picture as a JPEG. */
export function startLook(first: Scene, shape: number, see: (jpeg: Uint8Array) => void): Look {
  const even = (n: number) => Math.round(n / 2) * 2;
  const [W, H] = shape >= 1 ? [LONG, even(LONG / shape)] : [even(LONG * shape), LONG];
  let scene = first;
  let over = false;
  const begun = performance.now();
  const films = new Map<string, { of: unknown; el: HTMLVideoElement }>();
  const stills = new Map<string, { key: string; picture?: ImageBitmap }>();
  const pages = new Map<string, { url: string; picture?: VideoFrame; end(): void }>();
  let taken: VideoFrame[] = [];
  const painter = canvasPainter(W, H, {
    mask: () => undefined,
    get(id) {
      const film = films.get(id)?.el;
      if (!film) return stills.get(id)?.picture ?? pages.get(id)?.picture;
      if (film.readyState < 2) return null;
      const frame = new VideoFrame(film, { timestamp: 0 });
      taken.push(frame);
      return frame;
    },
  });
  const film = (id: string, of: MediaStream | string, loop = true) => {
    const old = films.get(id);
    if (old?.of === of) return;
    if (old) drop(old.el);
    const el = Object.assign(document.createElement('video'), { muted: true, playsInline: true, loop, ...(typeof of === 'string' ? { src: of } : { srcObject: of }) });
    films.set(id, { of, el });
    void el.play().catch(() => {});
  };
  const drop = (el: HTMLVideoElement) => { el.pause(); el.srcObject = null; el.removeAttribute('src'); };
  const still = (id: string, key: string, make: () => ImageBitmap | Promise<ImageBitmap>) => {
    const old = stills.get(id);
    if (old?.key === key) return;
    const own: { key: string; picture?: ImageBitmap } = { key, picture: old?.picture };
    stills.set(id, own);
    void Promise.resolve().then(make).then((p) => { if (over || stills.get(id) !== own) return p.close(); own.picture?.close(); own.picture = p; }, () => {});
  };
  const slide = (o: OverOf) => Math.floor((performance.now() - begun) / 1000 / (o.seconds ?? 5)) % o.urls!.length;

  const update = (next: Scene) => {
    if (over) return;
    scene = next;
    const used = new Set<string>();
    for (const p of scene.pictures) if (p.seen) { used.add(p.id); film(p.id, p.stream); }
    for (const o of scene.overs) {
      if (!o.seen || o.kind === 'sound') continue;
      if (o.kind === 'slides') o.urls!.forEach((url, i) => { used.add(`${o.id}/${i}`); still(`${o.id}/${i}`, url, () => stillOf(url)); });
      else used.add(o.id);
      if (o.kind === 'text') { const px = (TEXT.size / 1080) * Math.min(W, H) * o.place.scale; still(o.id, JSON.stringify([o.text, px, o.style]), () => wordsOf(o.text || ' ', px, o.style)); }
      if (o.kind === 'image') still(o.id, o.urls![0], () => stillOf(o.urls![0]));
      if (o.kind === 'media') film(o.id, o.urls![0], !!o.loop);
      if (o.kind === 'web' && pages.get(o.id)?.url !== o.urls![0]) {
        pages.get(o.id)?.end();
        const own: { url: string; picture?: VideoFrame; end(): void } = { url: o.urls![0], end: () => {} };
        pages.set(o.id, own);
        const off = watchPage(own.url, (f) => { own.picture?.close(); own.picture = f; });
        own.end = () => { off(); own.picture?.close(); };
      }
    }
    for (const [id, f] of films) if (!used.has(id)) { drop(f.el); films.delete(id); }
    for (const [id, s] of stills) if (!used.has(id)) { s.picture?.close(); stills.delete(id); }
    for (const [id, p] of pages) if (!used.has(id)) { p.end(); pages.delete(id); }
  };

  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      painter.draw({ color: scene.color, layers: layersFrom(scene.pictures, scene.overs, (id) => id, slide) }, null, 0);
      const blob = await painter.canvas.convertToBlob({ type: 'image/jpeg', quality: 0.6 });
      if (!over) see(new Uint8Array(await blob.arrayBuffer()));
    } catch { /* the next one is only a moment away */ } finally { for (const f of taken) f.close(); taken = []; busy = false; }
  }, EVERY);
  update(first);
  return {
    update,
    stop() { clearInterval(timer); update({ ...scene, pictures: [], overs: [] }); over = true; },
  };
}
