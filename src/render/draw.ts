import type { Layer } from './backgrounds';
import { BASE, FADE, segmentAt, type Format, type Segment, type Timeline } from './timeline';

const AR_FONT = '"Amiri Quran", "Amiri", serif';
const TR_FONT = '"Source Serif 4", Georgia, serif';
const TR_FONT_RTL = '"IBM Plex Sans Arabic", sans-serif';

export interface TextScene {
  tl: Timeline;
  translationRtl: boolean;
  format: Format;
  /** 0.85 small, 1 medium, 1.15 large. */
  textScale: number;
}

export async function loadFonts(): Promise<void> {
  await Promise.all([
    document.fonts.load(`48px ${AR_FONT}`, 'بِسْمِ'),
    document.fonts.load(`28px ${TR_FONT}`, 'In the name'),
    document.fonts.load(`28px ${TR_FONT_RTL}`, 'نام'),
  ]);
}

// The text stays in a centred column: `width` and `height` are the share of the frame it may use.
const LAYOUT = {
  portrait: { width: 0.74, height: 0.6, size: 44 },
  landscape: { width: 0.6, height: 0.74, size: 44 },
};
const MIN_SIZE = 14;
const AR_LINE = 1.8;
const TR_LINE = 1.45;
const trSize = (size: number) => Math.max(13, Math.round(size * 0.54));

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  // Split on ordinary spaces only: no-break spaces (U+00A0) must keep their neighbours together.
  const words = text.split(/[ \t\n]+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (line && ctx.measureText(test).width > maxWidth) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

/** Same number of lines as a plain wrap, but in the narrowest column that allows it, so the lines come out even. */
function wrapBalanced(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const best = wrap(ctx, text, maxWidth);
  if (best.length < 2) return best;
  let lo = maxWidth / best.length / 2;
  let hi = maxWidth;
  while (hi - lo > 2) {
    const mid = (lo + hi) / 2;
    if (wrap(ctx, text, mid).length <= best.length) hi = mid;
    else lo = mid;
  }
  return wrap(ctx, text, hi);
}

const arNum = (n: number) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);
/** The ayah followed by its end-of-ayah medallion, which is glued to the last word. */
const ayahText = (seg: Segment) => `${seg.ayah.text}\u00A0\u06DD${arNum(seg.ayah.number)}`;

/** How much larger the frame is than the one the text is laid out for. */
const zoom = (ctx: CanvasRenderingContext2D) => Math.min(ctx.canvas.width, ctx.canvas.height) / BASE;

interface TextPlan {
  key: string;
  tl: Timeline;
  sizes: number[];
  images: Map<number, HTMLCanvasElement>;
}
let plan: TextPlan | null = null;

/** One text size for the whole video. Only an unusually long ayah may be smaller than the rest. */
function textPlan(ctx: CanvasRenderingContext2D, scene: TextScene): TextPlan {
  const k = zoom(ctx);
  const key = `${k}|${scene.format}|${scene.textScale}|${scene.translationRtl}`;
  if (plan?.key === key && plan.tl === scene.tl) return plan;
  const L = LAYOUT[scene.format];
  const maxW = (ctx.canvas.width / k) * L.width;
  const maxH = (ctx.canvas.height / k) * L.height;
  const base = Math.round(L.size * scene.textScale);
  const trFont = scene.translationRtl ? TR_FONT_RTL : TR_FONT;

  ctx.save();
  const fits = scene.tl.segments.map((seg) => {
    let size = base;
    for (; size > MIN_SIZE; size--) {
      ctx.font = `${size}px ${AR_FONT}`;
      let h = wrap(ctx, ayahText(seg), maxW).length * size * AR_LINE;
      if (seg.ayah.translation) {
        ctx.font = `${trSize(size)}px ${trFont}`;
        h += size * 0.4 + wrap(ctx, seg.ayah.translation, maxW).length * trSize(size) * TR_LINE;
      }
      if (h <= maxH) break;
    }
    return size;
  });
  ctx.restore();
  const normal = fits.filter((s) => s >= base * 0.7);
  const shared = Math.min(...(normal.length ? normal : fits));
  plan = { key, tl: scene.tl, sizes: fits.map((s) => Math.min(s, shared)), images: new Map() };
  return plan;
}

const widest = (ctx: CanvasRenderingContext2D, lines: string[]) => Math.max(0, ...lines.map((l) => ctx.measureText(l).width));

/** A soft dark area around a point, so the colours of the background do not mix with the text. */
function drawShade(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number) {
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, 'rgba(0,0,0,0.45)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.38)');
  g.addColorStop(0.8, 'rgba(0,0,0,0.14)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(rx, ry);
  ctx.fillStyle = g;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

/** Text is laid out once per ayah and reused, so it cannot shift between frames. */
function textImage(target: CanvasRenderingContext2D, scene: TextScene, seg: Segment): HTMLCanvasElement {
  const p = textPlan(target, scene);
  const cached = p.images.get(seg.index);
  if (cached) return cached;

  const k = zoom(target);
  const canvas = document.createElement('canvas');
  canvas.width = target.canvas.width;
  canvas.height = target.canvas.height;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(k, k);
  const W = canvas.width / k;
  const H = canvas.height / k;
  const maxW = W * LAYOUT[scene.format].width;
  const size = p.sizes[seg.index];
  const trFont = scene.translationRtl ? TR_FONT_RTL : TR_FONT;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'rtl';
  ctx.font = `${size}px ${AR_FONT}`;
  const ar = wrapBalanced(ctx, ayahText(seg), maxW);
  ctx.font = `${trSize(size)}px ${trFont}`;
  const tr = seg.ayah.translation ? wrapBalanced(ctx, seg.ayah.translation, maxW) : [];
  const trW = widest(ctx, tr);
  ctx.font = `${size}px ${AR_FONT}`;
  const textW = Math.max(trW, widest(ctx, ar));

  const arLH = size * AR_LINE;
  const trLH = trSize(size) * TR_LINE;
  const gap = tr.length ? size * 0.4 : 0;
  const textH = ar.length * arLH + gap + tr.length * trLH;
  let y = H / 2 - textH / 2;

  drawShade(ctx, W / 2, H / 2, textW * 0.75 + size * 4, textH * 0.75 + size * 3);
  ctx.shadowColor = 'rgba(0,0,0,0.85)';
  // Shadows ignore the canvas scale.
  ctx.shadowBlur = 12 * k;

  ctx.fillStyle = '#fff';
  ctx.font = `${size}px ${AR_FONT}`;
  for (const l of ar) {
    ctx.fillText(l, W / 2, y + arLH / 2);
    y += arLH;
  }
  y += gap;
  ctx.direction = scene.translationRtl ? 'rtl' : 'ltr';
  ctx.font = `${trSize(size)}px ${trFont}`;
  for (const l of tr) {
    ctx.fillText(l, W / 2, y + trLH / 2);
    y += trLH;
  }

  if (p.images.size > 3) p.images.clear();
  p.images.set(seg.index, canvas);
  return canvas;
}

function textAlpha(seg: Segment, t: number) {
  const fadeIn = (t - seg.start) / FADE;
  const fadeOut = (seg.end - t) / (FADE * 0.7);
  return Math.max(0, Math.min(1, fadeIn, fadeOut));
}

function drawCover(ctx: CanvasRenderingContext2D, l: Layer) {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const s = Math.max(W / l.width, H / l.height);
  const w = l.width * s;
  const h = l.height * s;
  ctx.globalAlpha = l.alpha;
  l.draw(ctx, (W - w) / 2, (H - h) / 2, w, h);
  ctx.globalAlpha = 1;
}

/** Draws the frame at time t. Preview and export share this function. */
export function drawFrame(ctx: CanvasRenderingContext2D, scene: TextScene, t: number, layers: Layer[]) {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  if (layers.length) {
    layers.forEach((l) => drawCover(ctx, l));
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0, 0, W, H);
  } else {
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, W, H);
  }
  const seg = segmentAt(scene.tl, t);
  const alpha = textAlpha(seg, t);
  if (alpha > 0) {
    ctx.globalAlpha = alpha;
    ctx.drawImage(textImage(ctx, scene, seg), 0, 0);
    ctx.globalAlpha = 1;
  }
}
