import { shotIndexAt, type Shot } from './plan';
import { FADE } from './timeline';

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
