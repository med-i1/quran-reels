import type { Ayah } from '../api';

export type Format = 'portrait' | 'landscape';
/** Output resolution: the short side of the frame in pixels. */
export type Resolution = 720 | 1080;
/** The preview always uses this, and text is laid out for it and scaled up, so every resolution looks the same. */
export const BASE: Resolution = 720;

export function frameSize(format: Format, resolution: Resolution): { w: number; h: number } {
  const long = (resolution * 16) / 9;
  return format === 'portrait' ? { w: resolution, h: long } : { w: long, h: resolution };
}
export const FPS = 30;
export const SAMPLE_RATE = 44100;
/** Silence added after each ayah so the text does not vanish the moment the voice stops. */
export const GAP = 0.35;
export const FADE = 0.5;

export interface Segment {
  index: number;
  start: number;
  end: number;
  ayah: Ayah;
}

export interface Timeline {
  segments: Segment[];
  duration: number;
  audio: AudioBuffer;
}

/** Joins the per-ayah buffers into one stereo track and records where each ayah starts and ends. */
export function buildTimeline(ayahs: Ayah[], buffers: AudioBuffer[]): Timeline {
  const gapFrames = Math.round(GAP * SAMPLE_RATE);
  const total = buffers.reduce((n, b) => n + b.length + gapFrames, 0);
  const audio = new AudioBuffer({ length: total, numberOfChannels: 2, sampleRate: SAMPLE_RATE });
  const segments: Segment[] = [];
  let offset = 0;
  buffers.forEach((b, i) => {
    for (let ch = 0; ch < 2; ch++) {
      audio.copyToChannel(b.getChannelData(Math.min(ch, b.numberOfChannels - 1)), ch, offset);
    }
    const start = offset / SAMPLE_RATE;
    offset += b.length + gapFrames;
    segments.push({ index: i, start, end: offset / SAMPLE_RATE, ayah: ayahs[i] });
  });
  return { segments, duration: total / SAMPLE_RATE, audio };
}

export function segmentAt(tl: Timeline, t: number): Segment {
  const s = tl.segments;
  for (let i = s.length - 1; i >= 0; i--) if (t >= s[i].start) return s[i];
  return s[0];
}
