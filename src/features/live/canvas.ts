// Draws the scenes of a stream with the canvas of the browser, for computers without a graphics card that can do it. Effects are not there: they need the card.
import { edgeOf, type Edge } from './frame.ts';
import { ease, partOf, type Layer, type Four, type Painter, type Pictures, type SceneNow } from './scene.ts';

export function canvasPainter(W: number, H: number, pictures: Pictures): Painter {
  const canvas = new OffscreenCanvas(W, H);
  const main = canvas.getContext('2d', { alpha: false })!;
  /** The scene that comes in is drawn here first, when it must be see-through as a whole and not each layer by itself. */
  const second = new OffscreenCanvas(W, H).getContext('2d', { alpha: false })!;
  main.imageSmoothingQuality = second.imageSmoothingQuality = 'medium';

  /** A source with an edge is made here first: its corners are cut, then it is put on the scene with its shadow and border. */
  const [cut, mold] = [new OffscreenCanvas(1, 1).getContext('2d')!, new OffscreenCanvas(1, 1).getContext('2d')!];

  const one = (ctx: OffscreenCanvasRenderingContext2D, layer: Layer, picture: CanvasImageSource, w: number, h: number) => {
    const { part, box } = partOf(layer, w, h, W, H);
    const edge = edgeOf(layer.place.frame);
    if (edge && box[2] >= 1 && box[3] >= 1) return framed(ctx, layer, edge, picture, part, box);
    colored(ctx, layer, picture, part, box);
  };
  const framed = (ctx: OffscreenCanvasRenderingContext2D, layer: Layer, e: Edge, picture: CanvasImageSource, part: Four, [x, y, w, h]: Four) => {
    const least = Math.min(w, h);
    for (const { canvas } of [cut, mold]) { canvas.width = Math.ceil(w); canvas.height = Math.ceil(h); }
    colored(cut, layer, picture, part, [0, 0, w, h]);
    const corners = e.corners.map((c) => c * least);
    const inset = e.inset * least;
    mold.beginPath();
    mold.roundRect(inset, inset, Math.max(1, w - inset * 2), Math.max(1, h - inset * 2), corners.map((c) => Math.max(0, c - inset)));
    mold.fill();
    cut.globalCompositeOperation = 'destination-in';
    if (e.blur) cut.filter = `blur(${e.blur * least}px)`;
    cut.drawImage(mold.canvas, 0, 0);
    ctx.save();
    if (e.cast) {
      ctx.shadowColor = e.castColor + Math.round(e.cast * 255).toString(16).padStart(2, '0');
      ctx.shadowBlur = e.spread * least * 2;
      [ctx.shadowOffsetX, ctx.shadowOffsetY] = [e.dx * least, e.dy * least];
    }
    ctx.drawImage(cut.canvas, x, y);
    ctx.shadowColor = 'transparent';
    if (e.line) {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, corners);
      ctx.clip();
      ctx.strokeStyle = e.lineColor;
      ctx.lineWidth = e.line * least * 2; // half of it is cut away
      ctx.stroke();
    }
    ctx.restore();
  };
  const colored = (ctx: OffscreenCanvasRenderingContext2D, layer: Layer, picture: CanvasImageSource, part: Four, box: Four) => {
    if (!layer.tone) { ctx.drawImage(picture, ...part, ...box); return; }
    // The filters of the source: its colors, then the warmth as a color it is multiplied with.
    ctx.save();
    ctx.filter = layer.tone.css;
    ctx.drawImage(picture, ...part, ...box);
    if (layer.tone.tint) { ctx.filter = 'none'; ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = `rgb(${layer.tone.tint.join(',')})`; ctx.fillRect(...box); }
    ctx.restore();
  };
  const paint = (scene: SceneNow, ctx = main) => {
    ctx.fillStyle = scene.color;
    ctx.fillRect(0, 0, W, H);
    for (const layer of scene.layers) {
      const { from, place } = layer;
      const picture = pictures.get(from);
      if (!picture) continue;
      const [w, h] = 'displayWidth' in picture ? [picture.displayWidth, picture.displayHeight] : [picture.width, picture.height];
      // How it is seen: see-through, turned and mirrored around its middle.
      const looked = (place.opacity ?? 1) < 1 || !!place.turn || place.flipX || place.flipY;
      if (looked) {
        ctx.save();
        ctx.globalAlpha = place.opacity ?? 1;
        ctx.translate(place.x * W, place.y * H);
        ctx.rotate(((place.turn ?? 0) * Math.PI) / 180);
        ctx.scale(place.flipX ? -1 : 1, place.flipY ? -1 : 1);
        ctx.translate(-place.x * W, -place.y * H);
      }
      one(ctx, layer, picture, w, h);
      if (looked) ctx.restore();
    }
  };

  return {
    canvas, kind: 'canvas', lost: () => false, drop() {},
    draw(scene, leaving) {
      if (!leaving) return paint(scene);
      const e = ease(leaving.t);
      const { kind } = leaving.move;
      const ctx = main;
      ctx.save();
      if (kind === 'push') ctx.translate(-W * e, 0);
      paint(leaving.scene);
      ctx.restore();
      ctx.save();
      const solid = kind === 'slide' || kind === 'push' || kind === 'wipe';
      if (!solid) paint(scene, second);
      if (kind === 'slide' || kind === 'push') ctx.translate(W * (1 - e), 0);
      else if (kind === 'zoom') { ctx.globalAlpha = e; const z = 0.8 + 0.2 * e; ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.translate(-W / 2, -H / 2); }
      else if (kind === 'wipe') { ctx.beginPath(); ctx.rect(0, 0, W * e, H); ctx.clip(); }
      else ctx.globalAlpha = e; // a movement of a plugin needs the graphics card, so it fades
      if (solid) paint(scene); else ctx.drawImage(second.canvas, 0, 0);
      ctx.restore();
    },
  };
}
