import { MP4, Input, UrlSource, VideoSampleSink, type VideoSample } from 'mediabunny';
import type { Layer } from './backgrounds';
import { clipUrl, shotIndexAt, type Shot } from './plan';
import { FADE, FPS, type Resolution } from './timeline';

/** Decodes one shot frame by frame, streaming only the part of the file that is used. */
class ShotFrames {
  private input: Input;
  private frames: Promise<AsyncGenerator<VideoSample | null, void, unknown>>;
  private pending: Promise<VideoSample | null>;
  private last: VideoSample | null = null;

  constructor(shot: Shot, firstFrame: number, lastFrame: number, resolution: Resolution) {
    const input = new Input({ formats: [MP4], source: new UrlSource(clipUrl(shot.clip, resolution)) });
    this.input = input;
    this.frames = (async () => {
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error('الخلفية مش فيديو صالح');
      const offset = await track.getFirstTimestamp();
      const times: number[] = [];
      for (let f = firstFrame; f <= lastFrame; f++) times.push(offset + Math.max(0, f / FPS - shot.start) * shot.rate);
      return new VideoSampleSink(track).samplesAtTimestamps(times);
    })();
    // Start decoding right away, so the first picture is waiting when the shot begins.
    this.pending = this.pull();
    this.pending.catch(() => {});
  }

  private async pull(): Promise<VideoSample | null> {
    const r = await (await this.frames).next();
    return r.done ? null : r.value;
  }

  /** Must be called once per output frame, in order. */
  async next(): Promise<VideoSample | null> {
    const sample = await this.pending;
    this.pending = this.pull();
    this.pending.catch(() => {});
    if (sample) {
      this.last?.close();
      this.last = sample;
    }
    return this.last;
  }

  async close() {
    this.last?.close();
    this.last = null;
    (await this.pending.catch(() => null))?.close();
    await (await this.frames.catch(() => null))?.return();
    this.input.dispose();
  }
}

/** Exact background pictures for every output frame, independent of playback speed or connection speed. */
export class FrameReader {
  private shots: Shot[];
  private frameCount: number;
  private resolution: Resolution;
  private open = new Map<number, ShotFrames>();

  constructor(shots: Shot[], frameCount: number, resolution: Resolution) {
    this.shots = shots;
    this.frameCount = frameCount;
    this.resolution = resolution;
  }

  private get(i: number): ShotFrames {
    let s = this.open.get(i);
    if (!s) {
      const shot = this.shots[i];
      const first = Math.ceil(shot.start * FPS);
      const last = Math.min(this.frameCount - 1, Math.ceil((shot.end + FADE) * FPS));
      s = new ShotFrames(shot, first, last, this.resolution);
      this.open.set(i, s);
    }
    return s;
  }

  async layers(frame: number): Promise<Layer[]> {
    const t = frame / FPS;
    const i = shotIndexAt(this.shots, t);
    const shot = this.shots[i];
    const alpha = i === 0 ? 1 : Math.min(1, (t - shot.start) / FADE);
    if (i + 1 < this.shots.length && shot.end - t < 3) this.get(i + 1);

    const wanted = alpha < 1 ? [i - 1, i] : [i];
    for (const [k, s] of this.open) {
      if (k < wanted[0]) {
        this.open.delete(k);
        s.close().catch(() => {});
      }
    }
    const samples = await Promise.all(wanted.map((k) => this.get(k).next()));
    return samples.flatMap((s, n) => s ? [{
      width: s.displayWidth,
      height: s.displayHeight,
      alpha: wanted[n] === i ? alpha : 1,
      draw: (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => s.draw(c, x, y, w, h),
    }] : []);
  }

  async close() {
    await Promise.all([...this.open.values()].map((s) => s.close().catch(() => {})));
    this.open.clear();
  }
}
