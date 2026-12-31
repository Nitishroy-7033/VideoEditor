// The first screen of the page: the logo of the app in a field of small shapes that fills the whole part, on one canvas.
// The shapes come together when the page opens. They move away from the pointer and come back, the pointer leaves sparks,
// a press sends a ring over the whole part, and a band of light crosses it from time to time.
// The other parts use the same field with a picture of their own, so the whole page has one look.
// A visitor who asked for less movement gets the picture without these moves.
import { useEffect, useRef, type ReactNode } from 'react';
import { calm, chance, clamp, cn, useFrame } from '../lib/util';

/** The colors of the logo, as `public/logo.svg` has them. A cell of the logo takes the nearest one, so its edges stay sharp. */
const PAINT = ['#16171a', '#ffffff', '#ea4335', '#fbbc04', '#34a853', '#4285f4'] as const;
const INKS = [...PAINT, '#134262', '#ff6b5a', '#86cbf5'] as const;
const RGB = INKS.map((hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)));
const NAVY = '#134262';
const CORAL = '#ff6b5a';
const SPARKS = [CORAL, CORAL, '#ffffff', NAVY] as const;
/** How strongly a shape is pulled to its place, and how much of its speed it keeps in each step. */
const PULL = 0.07;
const KEEP = 0.86;

/** Paints the logo as `public/logo.svg` draws it, on a square of `size` pixels. */
function paintLogo(c: CanvasRenderingContext2D, size: number) {
  c.save();
  c.scale(size / 100, size / 100);
  c.fillStyle = PAINT[0];
  c.beginPath(); c.roundRect(0, 0, 100, 100, 23); c.fill();
  c.save();
  c.translate(16, 37); c.rotate((-8 * Math.PI) / 180); c.translate(-16, -37);
  ([[PAINT[2], 16], [PAINT[3], 33.5], [PAINT[4], 51], [PAINT[5], 68.5]] as const).forEach(([color, x]) => {
    c.fillStyle = color;
    c.beginPath(); c.roundRect(x, 24, 15.5, 13, 3); c.fill();
  });
  c.restore();
  c.fillStyle = PAINT[1];
  c.beginPath(); c.roundRect(16, 42, 68, 40, 9); c.fill();
  c.fillStyle = c.strokeStyle = PAINT[0];
  c.lineWidth = 2.5; c.lineJoin = 'round';
  c.beginPath(); c.moveTo(44, 53); c.lineTo(44, 71); c.lineTo(59, 62); c.closePath(); c.fill(); c.stroke();
  c.restore();
}

/** The pictures of the parts. Each one is a tile with the same corners as the logo, in navy, white, coral and light blue. */
type Paint = (c: CanvasRenderingContext2D) => void;
const [, WHITE, , , , , TILE, WARM, LIGHT] = INKS;
const bar = (c: CanvasRenderingContext2D, color: string, x: number, y: number, w: number, h: number, r = 3) => { c.fillStyle = color; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };
const disc = (c: CanvasRenderingContext2D, color: string, x: number, y: number, r: number) => { c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); };
const ART = {
  record: (c) => { disc(c, WHITE, 50, 50, 32); disc(c, TILE, 50, 50, 25); disc(c, WARM, 50, 50, 18); },
  live: (c) => {
    c.strokeStyle = WHITE; c.lineWidth = 7;
    for (const r of [21, 35]) for (const a of [0, Math.PI]) { c.beginPath(); c.arc(50, 50, r, a - 0.85, a + 0.85); c.stroke(); }
    disc(c, WARM, 50, 50, 10);
  },
  phones: (c) => { bar(c, LIGHT, 18, 30, 24, 44, 5); bar(c, LIGHT, 58, 30, 24, 44, 5); bar(c, WHITE, 34, 18, 32, 62, 6); disc(c, WARM, 50, 42, 9); bar(c, TILE, 43, 68, 14, 5, 2); },
  edit: (c) => { bar(c, WHITE, 16, 26, 40, 13); bar(c, LIGHT, 61, 26, 23, 13); bar(c, LIGHT, 16, 45, 24, 13); bar(c, WHITE, 45, 45, 39, 13); bar(c, WHITE, 16, 64, 58, 13); bar(c, WARM, 48, 15, 6, 71, 2); },
  plugins: (c) => { bar(c, WHITE, 18, 18, 29, 29, 5); bar(c, WHITE, 18, 53, 29, 29, 5); bar(c, LIGHT, 53, 53, 29, 29, 5); bar(c, WARM, 63, 17, 9, 31, 2); bar(c, WARM, 52, 28, 31, 9, 2); },
  features: (c) => { for (let i = 0; i < 9; i++) bar(c, i === 4 ? WARM : i % 2 ? LIGHT : WHITE, 18 + (i % 3) * 23, 18 + Math.floor(i / 3) * 23, 18, 18, 4); },
  private: (c) => { c.strokeStyle = LIGHT; c.lineWidth = 8; c.beginPath(); c.moveTo(35, 50); c.lineTo(35, 36); c.arc(50, 36, 15, Math.PI, 0); c.lineTo(65, 50); c.stroke(); bar(c, WHITE, 24, 46, 52, 36, 6); disc(c, WARM, 50, 61, 6); bar(c, WARM, 47, 61, 6, 13, 1); },
  roadmap: (c) => { c.fillStyle = WARM; c.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 15 : 35, a = -Math.PI / 2 + (i * Math.PI) / 5; c.lineTo(50 + Math.cos(a) * r, 52 + Math.sin(a) * r); } c.fill(); },
} satisfies Record<string, Paint>;
export type Art = keyof typeof ART;
function paintArt(c: CanvasRenderingContext2D, size: number, art: Art) {
  c.save(); c.scale(size / 100, size / 100);
  bar(c, TILE, 0, 0, 100, 100, 23);
  (ART[art] as Paint)(c);
  c.restore();
}

/** All shapes of the field. One index is one shape. The first `count` places are in use. */
interface Field {
  wide: number; high: number; cell: number; count: number;
  /** The place a shape belongs to, where it is now, and its speed. */
  hx: Float32Array; hy: Float32Array; x: Float32Array; y: Float32Array; vx: Float32Array; vy: Float32Array;
  /** 1 while the pointer or a wave is near, then it cools down. */
  heat: Float32Array;
  /** How well a shape of the pattern can be seen: less behind the words and at the lower edge. */
  fall: Float32Array;
  /** The color of a cell of the logo as an index of `PAINT`, or -1 for a shape of the pattern. */
  paint: Int8Array;
}
interface Box { x: number; y: number; w: number; h: number }

/** The color of every cell of the logo, or -1 where it is empty. A cell takes the color that most of its 36 pixels have. */
function readLogo(cells: number, art?: Art) {
  const fine = 6, wide = cells * fine;
  const sheet = document.createElement('canvas');
  sheet.width = sheet.height = wide;
  const pen = sheet.getContext('2d', { willReadFrequently: true })!;
  if (art) paintArt(pen, wide, art); else paintLogo(pen, wide);
  const pixels = pen.getImageData(0, 0, wide, wide).data;
  const votes = new Uint8Array(INKS.length);
  const out = new Int8Array(cells * cells).fill(-1);
  for (let cell = 0; cell < out.length; cell++) {
    const col = cell % cells, row = Math.floor(cell / cells);
    votes.fill(0);
    let empty = 0;
    for (let py = 0; py < fine; py++) {
      for (let px = 0; px < fine; px++) {
        const at = ((row * fine + py) * wide + col * fine + px) * 4;
        if (pixels[at + 3] < 128) { empty++; continue; }
        const r = pixels[at], g = pixels[at + 1], b = pixels[at + 2];
        // A grey pixel is an edge between black and white. It must not become the nearest color, which is green.
        if (Math.max(r, g, b) - Math.min(r, g, b) < 40) { votes[r + g + b > 384 ? 1 : 0]++; continue; }
        let best = Infinity, pick = 0;
        RGB.forEach(([cr, cg, cb], i) => {
          if (!art && i >= PAINT.length) return;
          const d = (r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;
          if (d < best) { best = d; pick = i; }
        });
        votes[pick]++;
      }
    }
    if (empty <= (fine * fine) / 2) votes.forEach((v, i) => { if (out[cell] < 0 || v > votes[out[cell]]) out[cell] = i; });
  }
  return out;
}

/** Fills the whole box with the pattern and puts the logo at `logo`. `words` is where the text lies: the pattern is pale there. */
function build(wide: number, high: number, logo: Box, words: Box, scatter: boolean, quiet: boolean, art?: Art): Field {
  const cell = logo.w < 180 ? 4 : logo.w < 300 ? 6 : 8;
  const cells = Math.round(logo.w / cell);
  const left = logo.x + (logo.w - cells * cell) / 2, top = logo.y + (logo.h - cells * cell) / 2;
  // The space between two shapes of the pattern. A very large window gets a wider one, so the number of shapes has a limit.
  const gap = Math.max(wide < 700 ? 10 : 12, Math.sqrt((wide * high) / 14000));
  const max = cells * cells + (Math.ceil(wide / gap) + 1) * (Math.ceil(high / gap) + 1);
  const f: Field = {
    wide, high, cell, count: 0,
    hx: new Float32Array(max), hy: new Float32Array(max), x: new Float32Array(max), y: new Float32Array(max),
    vx: new Float32Array(max), vy: new Float32Array(max), heat: new Float32Array(max), fall: new Float32Array(max), paint: new Int8Array(max),
  };
  const add = (hx: number, hy: number, fall: number, paint: number) => {
    const i = f.count++;
    f.hx[i] = hx; f.hy[i] = hy; f.fall[i] = fall; f.paint[i] = paint;
    f.x[i] = scatter ? hx + (chance(i * 3 + 1) - 0.5) * 700 : hx;
    f.y[i] = scatter ? hy + (chance(i * 3 + 2) - 0.5) * 700 : hy;
  };
  const size = cells * cell, round = size * 0.23, room = gap * 0.45;
  for (let hy = gap / 2; hy < high; hy += gap) {
    for (let hx = gap / 2; hx < wide; hx += gap) {
      // How far the place is from the rounded square of the logo. The pattern leaves that square free.
      const qx = Math.abs(hx - left - size / 2) - size / 2 + round, qy = Math.abs(hy - top - size / 2) - size / 2 + round;
      if (cells && Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - round < room) continue;
      const out = Math.hypot(Math.max(words.x - hx, 0, hx - words.x - words.w), Math.max(words.y - hy, 0, hy - words.y - words.h));
      // In a quiet part the pattern ends before the controls of the demo, so their words stay easy to read.
      const low = quiet ? clamp((high - hy - 100) / 140) * clamp(hy / 140) : clamp((high - hy) / 140);
      const fall = (0.14 + 0.86 * clamp(out / 130)) * low;
      if (fall > 0.03) add(hx, hy, fall, -1);
    }
  }
  // The logo comes last, so it lies on top.
  if (cells) readLogo(cells, art).forEach((paint, i) => { if (paint >= 0) add(left + ((i % cells) + 0.5) * cell, top + (Math.floor(i / cells) + 0.5) * cell, 1, paint); });
  return f;
}

interface Spark { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; color: string; round: boolean }
interface Ring { x: number; y: number; r: number }
/** The pattern is drawn in groups of one color and one strength: a group is one path, which is much faster than one path for each shape. */
const LEVELS = 10;

/** A part of the page with the field behind it. Inside, `data-logo` marks the place of the logo and `data-words` the text.
 *  `art` shows the picture of a part in place of the logo. `quiet` leaves out the moves that run by themselves. `dark` is for a navy part. */
export function LogoField({ children, className, art, quiet = false, dark = false }: { children: ReactNode; className?: string; art?: Art; quiet?: boolean; dark?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const el = useRef<HTMLCanvasElement>(null);
  const now = useRef({
    field: null as Field | null, ratio: 1, sparks: [] as Spark[], rings: [] as Ring[],
    px: 0, py: 0, over: false, sx: 0, sy: 0,
    last: 0, born: -1, drawn: false, n: 0,
  });

  // The canvas has the size of the part. A new size makes new shapes.
  useEffect(() => {
    const canvas = el.current, root = box.current;
    if (!canvas || !root) return;
    /** The place of an element inside the part, without the moves of the scroll. */
    const find = (name: string): Box => {
      const node = root.querySelector<HTMLElement>(`[${name}]`);
      const at = { x: 0, y: 0, w: node?.offsetWidth ?? 0, h: node?.offsetHeight ?? 0 };
      for (let n = node; n && n !== root; n = n.offsetParent as HTMLElement | null) { at.x += n.offsetLeft; at.y += n.offsetTop; }
      return at;
    };
    let was = '';
    const fit = () => {
      const s = now.current, wide = root.clientWidth, high = root.clientHeight;
      const logo = find('data-logo'), words = find('data-words');
      const key = [wide, high, logo.x, logo.y, logo.w, words.y, words.h].join();
      if (!wide || key === was) return;
      was = key;
      s.ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(wide * s.ratio); canvas.height = Math.round(high * s.ratio);
      s.field = build(wide, high, logo, words, !quiet && !s.field && !calm(), quiet, art);
      s.drawn = false;
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(root);
    root.querySelectorAll('[data-logo], [data-words]').forEach((n) => watch.observe(n));
    return () => watch.disconnect();
  }, [art, quiet]);

  const spark = (x: number, y: number, power: number) => {
    const s = now.current;
    if (s.sparks.length > 200) return;
    const turn = chance(++s.n) * Math.PI * 2, speed = (0.5 + chance(s.n + 0.5) * 1.8) * power;
    s.sparks.push({ x, y, vx: Math.cos(turn) * speed, vy: Math.sin(turn) * speed, age: 0, life: 0.5 + chance(s.n + 0.2) * 0.7,
      size: 3 + chance(s.n + 0.7) * 4, color: SPARKS[s.n % SPARKS.length], round: s.n % 3 === 0 });
  };

  useFrame(el, (t) => {
    const s = now.current, f = s.field, c = el.current?.getContext('2d');
    if (!f || !c) return;
    const still = calm();
    if (still && s.drawn) return;
    s.drawn = true;
    if (s.born < 0) s.born = t;
    // One step is the time of one picture at 60 for each second. A slow screen takes larger steps.
    const pace = still ? 0 : Math.min(2, Math.max(0.5, (t - s.last) * 60));
    s.last = t;
    const shown = still || quiet ? 1 : Math.min(1, (t - s.born) / 0.9);
    const { wide, high, cell } = f;
    const reach = wide < 700 ? 80 : 150, reach2 = reach * reach;
    // The band of light goes over the whole part from the top left to the bottom right, then it waits.
    const band = still || quiet ? -1 : ((t % 7) / 7) * 1.9 - 0.3;
    for (const r of s.rings) r.r += 15 * pace;
    s.rings = s.rings.filter((r) => r.r < Math.hypot(wide, high));

    c.setTransform(s.ratio, 0, 0, s.ratio, 0, 0);
    c.clearRect(0, 0, wide, high);
    const cool: (Path2D | undefined)[] = [], hot: (Path2D | undefined)[] = [];
    const drift = still ? 0 : t * 0.22;
    let logoFirst = f.count;
    for (let i = 0; i < f.count; i++) {
      if (pace) {
        if (s.over) {
          const dx = f.x[i] - s.px, dy = f.y[i] - s.py, d2 = dx * dx + dy * dy;
          if (d2 < reach2) {
            const d = Math.sqrt(d2) || 1, near = 1 - d / reach, push = near * near * 3.4 * pace;
            f.vx[i] += (dx / d) * push; f.vy[i] += (dy / d) * push;
            if (near > f.heat[i]) f.heat[i] = near;
          }
        }
        for (const r of s.rings) {
          const dx = f.hx[i] - r.x, dy = f.hy[i] - r.y, d = Math.sqrt(dx * dx + dy * dy) || 1, off = Math.abs(d - r.r);
          if (off > 45) continue;
          const force = (1 - off / 45) * Math.exp(-r.r / 700);
          f.vx[i] += (dx / d) * force * (3 + chance(i) * 4) * pace; f.vy[i] += (dy / d) * force * (3 + chance(i + 0.5) * 4) * pace;
          if (force > f.heat[i]) f.heat[i] = force;
        }
        f.vx[i] = (f.vx[i] + (f.hx[i] - f.x[i]) * PULL * pace) * KEEP;
        f.vy[i] = (f.vy[i] + (f.hy[i] - f.y[i]) * PULL * pace) * KEEP;
        f.x[i] += f.vx[i] * pace; f.y[i] += f.vy[i] * pace;
        f.heat[i] *= 0.95;
      }
      if (f.paint[i] >= 0) { logoFirst = Math.min(logoFirst, i); continue; }
      const heat = f.heat[i], hx = f.hx[i], hy = f.hy[i], x = f.x[i], y = f.y[i];
      const light = Math.max(0, 1 - Math.abs((hx / wide + hy / high) / 2 - band) / 0.05);
      // Patches of dots, squares and triangles that drift slowly over the part, as light on water.
      const wave = Math.sin(hx * 0.011 + drift * 1.7) + Math.sin(hy * 0.014 - drift * 1.3 + 1.3) + Math.sin((hx + hy) * 0.007 + drift + 4);
      const strong = clamp((1.6 - wave) / 3.4);
      const half = 1.5 + strong * 1.5 + heat * 2.4 + light * 1.1;
      const level = Math.min(LEVELS - 1, Math.floor(f.fall[i] * (0.16 + 0.3 * strong + 0.6 * Math.max(heat, light * 0.55)) * LEVELS));
      const group = heat > 0.25 ? hot : cool;
      const path = (group[level] ??= new Path2D());
      if (wave > 0.7) { path.moveTo(x, y - half * 1.15); path.lineTo(x + half * 1.15, y + half); path.lineTo(x - half * 1.15, y + half); path.closePath(); }
      else if (wave > -0.5) { path.moveTo(x + half, y); path.arc(x, y, half, 0, Math.PI * 2); }
      else path.rect(x - half, y - half, half * 2, half * 2);
    }
    ([[cool, dark ? LIGHT : NAVY], [hot, CORAL]] as const).forEach(([group, color]) => {
      c.fillStyle = color;
      group.forEach((path, level) => { if (path) { c.globalAlpha = shown * Math.min(1, (level + 0.6) / LEVELS); c.fill(path); } });
    });
    c.globalAlpha = shown;
    for (let i = logoFirst; i < f.count; i++) {
      const light = Math.max(0, 1 - Math.abs((f.hx[i] / wide + f.hy[i] / high) / 2 - band) / 0.05);
      const size = cell * 0.86 * (1 + f.heat[i] * 0.3 + light * 0.2);
      c.fillStyle = INKS[f.paint[i]];
      c.fillRect(f.x[i] - size / 2, f.y[i] - size / 2, size, size);
    }

    // The sparks fly, slow down, fall a little and fade.
    s.sparks = s.sparks.filter((p) => (p.age += pace / 60) < p.life);
    for (const p of s.sparks) {
      p.vx *= 0.96; p.vy = p.vy * 0.96 + 0.03 * pace;
      p.x += p.vx * pace; p.y += p.vy * pace;
      const left = 1 - p.age / p.life, size = p.size * (0.4 + 0.6 * left);
      c.globalAlpha = left;
      c.fillStyle = p.color;
      if (p.round) { c.beginPath(); c.arc(p.x, p.y, size / 2, 0, Math.PI * 2); c.fill(); }
      else c.fillRect(p.x - size / 2, p.y - size / 2, size, size);
    }
    c.globalAlpha = 1;
  });

  const place = (e: { clientX: number; clientY: number }) => {
    const r = el.current!.getBoundingClientRect(), s = now.current;
    s.px = e.clientX - r.left; s.py = e.clientY - r.top; s.over = true;
  };
  const away = () => { now.current.over = false; };

  return (
    <div ref={box} className={cn('relative', className)} onPointerLeave={away} onPointerCancel={away}
      onPointerMove={(e) => {
        place(e);
        const s = now.current;
        if (calm() || Math.hypot(s.px - s.sx, s.py - s.sy) < 9) return;
        s.sx = s.px; s.sy = s.py;
        spark(s.px, s.py, 1); spark(s.px, s.py, 1);
      }}
      onPointerDown={(e) => {
        place(e);
        const s = now.current;
        if (e.pointerType !== 'mouse') s.over = false;
        if (calm() || (e.target as Element).closest('a, button')) return;
        // A press sends a ring over the whole part. It throws every shape that it passes.
        if (s.rings.length < 3) s.rings.push({ x: s.px, y: s.py, r: 0 });
        for (let i = 0; i < 40; i++) spark(s.px, s.py, 3);
      }}>
      <canvas ref={el} aria-hidden className="pointer-events-none absolute inset-0 size-full" />
      {children}
    </div>
  );
}
