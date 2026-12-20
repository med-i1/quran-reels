import clips from '../data/backgrounds.json' with { type: 'json' };
import { FADE, type Format, type Resolution, type Segment } from './timeline.ts';

export interface Clip {
  id: string;
  orientation: Format;
  title: string;
  /** 720p file. */
  url: string;
  /** 1080p file; a few clips have none. */
  hd?: string;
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

export const clipUrl = (clip: Clip, resolution: Resolution) => (resolution > 720 && clip.hd) || clip.url;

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

/** One clip per place that has a 1080p file, then the places that only have 720p, then other clips of a place already shown. */
function order(clips: Clip[]): Clip[] {
  const seen = new Set<number>();
  const again: Clip[] = [];
  const unique = shuffle(clips).filter((c) => {
    if (c.place === undefined) return true;
    if (seen.has(c.place)) { again.push(c); return false; }
    seen.add(c.place);
    return true;
  });
  const out: Clip[] = [];
  for (const group of [unique.filter((c) => c.hd), unique.filter((c) => !c.hd), again]) {
    out.push(...mix(group, out[out.length - 1]?.kind));
  }
  return out;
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
