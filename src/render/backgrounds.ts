import clips from '../data/backgrounds.json';
import { FADE, type Format, type Segment } from './timeline';

export interface Clip {
  id: string;
  orientation: Format;
  title: string;
  url: string;
  page: string;
  /** Length of the source file in seconds. */
  duration: number;
  kind: string;
  /** Clips that show the same place share a number. */
  place?: number;
}

/** One background clip shown from `start` to `end`. It also keeps running for FADE seconds under the next shot. */
export interface Shot {
  start: number;
  end: number;
  clip: Clip;
  /** Playback speed; below 1 only when a very long video would otherwise run out of clips. */
  rate: number;
}

const ALL = clips as Clip[];
const MAX_SHOT = 20;
const MIN_SHOT = 4;
/** Clips shorter than this make the video feel restless. */
const MIN_CLIP = 7;
/** Never touch the very last frames of a file. */
const TAIL = 0.25;

function shuffle<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Random order in which neighbours are always of a different kind, as long as the mix allows it. */
function mix(clips: Clip[], before?: string): Clip[] {
  const left = shuffle(clips);
  const out: Clip[] = [];
  while (left.length) {
    const last = out[out.length - 1]?.kind ?? before;
    const count = (kind: string) => left.filter((c) => c.kind === kind).length;
    // A kind that fills more than half of what is left must go now, or it would end up next to itself.
    let i = left.findIndex((c) => c.kind !== last && count(c.kind) * 2 > left.length);
    if (i < 0) i = left.findIndex((c) => c.kind !== last);
    out.push(...left.splice(Math.max(i, 0), 1));
  }
  return out;
}

/** One clip per place first; other clips of a place already shown come only after everything else. */
function order(clips: Clip[]): Clip[] {
  const seen = new Set<number>();
  const later: Clip[] = [];
  const first = shuffle(clips).filter((c) => {
    if (c.place === undefined) return true;
    if (seen.has(c.place)) { later.push(c); return false; }
    seen.add(c.place);
    return true;
  });
  const head = mix(first);
  return [...head, ...mix(later, head[head.length - 1]?.kind)];
}

function tryPlan(segments: Segment[], queue: Clip[], rate: number, cap: number): Shot[] | null {
  const total = segments[segments.length - 1].end;
  const shots: Shot[] = [];
  let t = 0;
  for (const clip of queue) {
    const limit = t + Math.min(cap, (clip.duration - TAIL) / rate - FADE);
    let end: number;
    if (limit >= total) end = total;
    else {
      // Prefer to change the background where an ayah ends.
      const cut = segments.filter((s) => s.end <= limit && s.end >= t + MIN_SHOT).pop();
      if (cut) end = cut.end;
      else {
        end = limit;
        // Do not leave a flash of a shot before the ayah ends.
        const next = segments.find((s) => s.end > limit)!.end;
        if (next - end < MIN_SHOT) end = Math.max(t + MIN_SHOT / 2, next - MIN_SHOT);
      }
    }
    shots.push({ start: t, end, clip, rate });
    t = end;
    if (t >= total) return shots;
  }
  return null;
}

/**
 * Covers the whole timeline with clips that are never looped and never shown twice.
 * Long recitations first allow longer shots, then slower playback. Only a video longer than the whole library repeats.
 */
export function planShots(segments: Segment[], orientation: Format): Shot[] {
  const good = order(ALL.filter((c) => c.orientation === orientation && c.duration >= MIN_CLIP));
  for (const [rate, cap] of [[1, MAX_SHOT], [1, 60], [0.75, 60], [0.5, 120]]) {
    const plan = tryPlan(segments, good, rate, cap);
    if (plan) return plan;
  }
  const many: Clip[] = [];
  const total = segments[segments.length - 1].end;
  for (let covered = 0; covered < total * 4; ) {
    many.push(...good);
    covered += good.reduce((n, c) => n + c.duration, 0);
  }
  return tryPlan(segments, many, 0.5, 120)!;
}

export function shotIndexAt(shots: Shot[], t: number): number {
  for (let i = shots.length - 1; i > 0; i--) if (t >= shots[i].start) return i;
  return 0;
}

/** Something drawable that fills the frame. */
export interface Layer {
  width: number;
  height: number;
  alpha: number;
  draw(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void;
}

/**
 * Live preview: streams only the current clip and the next one.
 * If the next clip is late, the previous one stays on screen until it is ready, so there is never a black flash.
 */
export class ShotPlayer {
  readonly shots: Shot[];
  private videos = new Map<number, HTMLVideoElement>();
  private shownAt = new Map<number, number>();
  /** Clips whose first picture can really be drawn: `loadeddata` fires a moment too early for that. */
  private painted = new Map<HTMLVideoElement, Promise<void>>();
  private drawable = new Set<HTMLVideoElement>();

  constructor(shots: Shot[]) {
    this.shots = shots;
  }

  private ensure(i: number): HTMLVideoElement | undefined {
    const shot = this.shots[i];
    if (!shot) return undefined;
    let v = this.videos.get(i);
    if (!v) {
      v = document.createElement('video');
      // The CDN sends CORS headers, so the canvas stays readable.
      v.crossOrigin = 'anonymous';
      v.muted = true;
      v.playsInline = true;
      v.preload = 'auto';
      v.src = shot.clip.url;
      v.defaultPlaybackRate = v.playbackRate = shot.rate;
      this.videos.set(i, v);
      const el = v;
      this.painted.set(el, new Promise((resolve, reject) => {
        const done = () => { this.drawable.add(el); resolve(); };
        el.requestVideoFrameCallback?.(done);
        // Pages in the background get no frame callbacks.
        el.addEventListener('loadeddata', () => setTimeout(done, 1500), { once: true });
        el.addEventListener('error', () => reject(new Error('تعذر تحميل الخلفية. جرّب تاني.')), { once: true });
      }));
      this.painted.get(el)!.catch(() => {});
    }
    return v;
  }

  private drop(i: number) {
    const v = this.videos.get(i);
    if (!v) return;
    v.pause();
    v.removeAttribute('src');
    v.load();
    this.videos.delete(i);
    this.painted.delete(v);
    this.drawable.delete(v);
  }

  /** Waits for the first picture. */
  ready(timeoutMs = 20000): Promise<void> {
    const v = this.ensure(0)!;
    return Promise.race([
      this.painted.get(v)!,
      new Promise<void>((_, reject) => setTimeout(() => reject(new Error('الخلفية اتأخرت في التحميل. جرّب تاني.')), timeoutMs)),
    ]);
  }

  /** Goes back to the start, paused. */
  rewind() {
    [...this.videos.keys()].filter((i) => i > 0).forEach((i) => this.drop(i));
    this.shownAt.clear();
    const v = this.ensure(0)!;
    v.pause();
    v.currentTime = 0;
  }

  /** Runs the clips needed at time t and returns what to draw, bottom layer first. */
  play(t: number): Layer[] {
    const i = shotIndexAt(this.shots, t);
    const cur = this.ensure(i)!;
    this.ensure(i + 1);
    [...this.videos.keys()].filter((k) => k < i - 1 || k > i + 1).forEach((k) => this.drop(k));
    if (cur.paused && !cur.ended) cur.play().catch(() => {});
    if (this.drawable.has(cur) && !this.shownAt.has(i)) this.shownAt.set(i, t);
    const at = this.shownAt.get(i);
    const alpha = i === 0 ? 1 : at === undefined ? 0 : Math.min(1, (t - at) / FADE);
    if (alpha >= 1) this.videos.get(i - 1)?.pause();
    return this.layers(i, alpha);
  }

  /** The opening picture, for the paused preview. */
  still(): Layer[] {
    return this.layers(0, 1);
  }

  private layers(i: number, alpha: number): Layer[] {
    const out: Layer[] = [];
    const add = (v: HTMLVideoElement | undefined, a: number) => {
      if (v && this.drawable.has(v) && a > 0) {
        out.push({ width: v.videoWidth, height: v.videoHeight, alpha: a, draw: (c, x, y, w, h) => c.drawImage(v, x, y, w, h) });
      }
    };
    if (alpha < 1) add(this.videos.get(i - 1), 1);
    add(this.videos.get(i), alpha);
    return out;
  }

  pause() {
    this.videos.forEach((v) => v.pause());
  }

  dispose() {
    [...this.videos.keys()].forEach((i) => this.drop(i));
  }
}
