import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clipUrl, planShots, shotIndexAt, type Shot } from '../src/render/plan.ts';
import { FADE, frameSize, type Format, type Segment } from '../src/render/timeline.ts';

const FORMATS: Format[] = ['portrait', 'landscape'];
/** planShots picks clips at random, so every rule is checked over many draws. */
const RUNS = 200;
const EPS = 1e-9;

function segments(...lengths: number[]): Segment[] {
  let t = 0;
  return lengths.map((length, index) => {
    const start = t;
    t += length;
    return { index, start, end: t, ayah: { surah: 1, number: index + 1, text: '', translation: '' } };
  });
}

/** A recitation of `count` ayahs that are each `length` seconds long. */
const even = (count: number, length: number) => segments(...Array<number>(count).fill(length));

function forEveryPlan(segs: Segment[], check: (shots: Shot[], format: Format) => void) {
  for (const format of FORMATS) {
    for (let run = 0; run < RUNS; run++) check(planShots(segs, format), format);
  }
}

const RECITATIONS = {
  'one short ayah': segments(3),
  'a few ayahs': segments(6.2, 9.8, 4.1, 12.5, 7.3),
  'twenty ayahs': even(20, 14),
  'one very long ayah': segments(95),
};

for (const [name, segs] of Object.entries(RECITATIONS)) {
  const total = segs[segs.length - 1].end;

  test(`${name}: shots cover the whole video with no gap or overlap`, () => {
    forEveryPlan(segs, (shots) => {
      assert.equal(shots[0].start, 0);
      assert.equal(shots[shots.length - 1].end, total);
      shots.forEach((s, i) => {
        assert.ok(s.end > s.start);
        if (i > 0) assert.equal(s.start, shots[i - 1].end);
      });
    });
  });

  test(`${name}: no clip is shown twice and every clip has the right orientation`, () => {
    forEveryPlan(segs, (shots, format) => {
      assert.equal(new Set(shots.map((s) => s.clip.id)).size, shots.length);
      assert.ok(shots.every((s) => s.clip.orientation === format));
    });
  });

  test(`${name}: no shot needs more footage than its clip has, so nothing loops`, () => {
    forEveryPlan(segs, (shots) => {
      // A shot keeps running for FADE seconds under the next one.
      for (const s of shots) assert.ok((s.end - s.start + FADE) * s.rate <= s.clip.duration + EPS);
    });
  });
}

test('neighbouring shots are never of the same kind', () => {
  forEveryPlan(even(20, 14), (shots) => {
    shots.slice(1).forEach((s, i) => assert.notEqual(s.clip.kind, shots[i].clip.kind));
  });
});

test('a normal video never shows the same place twice', () => {
  forEveryPlan(even(20, 14), (shots) => {
    const places = shots.flatMap((s) => (s.clip.place === undefined ? [] : [s.clip.place]));
    assert.equal(new Set(places).size, places.length);
  });
});

test('a video of two minutes uses only clips that also exist in 1080p', () => {
  forEveryPlan(even(10, 12), (shots) => {
    for (const s of shots) assert.ok(s.clip.hd, `${s.clip.id} has no 1080p file`);
  });
});

test('a clip is streamed in the chosen resolution, or in 720p when that is all there is', () => {
  const clip = planShots(segments(5), 'portrait')[0].clip;
  assert.equal(clipUrl({ ...clip, hd: 'big.mp4' }, 1080), 'big.mp4');
  assert.equal(clipUrl({ ...clip, hd: 'big.mp4' }, 720), clip.url);
  assert.equal(clipUrl({ ...clip, hd: undefined }, 1080), clip.url);
});

test('the frame has the chosen resolution on its short side', () => {
  assert.deepEqual(frameSize('portrait', 720), { w: 720, h: 1280 });
  assert.deepEqual(frameSize('landscape', 720), { w: 1280, h: 720 });
  assert.deepEqual(frameSize('portrait', 1080), { w: 1080, h: 1920 });
  assert.deepEqual(frameSize('landscape', 1080), { w: 1920, h: 1080 });
});

test('a normal video plays at full speed with shots of at most 20 seconds', () => {
  forEveryPlan(even(20, 14), (shots) => {
    for (const s of shots) {
      assert.equal(s.rate, 1);
      assert.ok(s.end - s.start <= 20 + EPS);
    }
  });
});

test('the background changes where an ayah ends when the ayahs are short enough', () => {
  const segs = even(30, 5);
  const ends = new Set(segs.map((s) => s.end));
  forEveryPlan(segs, (shots) => {
    for (const s of shots) assert.ok(ends.has(s.end));
  });
});

test('a cut in the middle of a long ayah leaves at least 4 seconds of that ayah', () => {
  const segs = segments(23, 41, 22, 43);
  forEveryPlan(segs, (shots) => {
    for (const s of shots) {
      const ayahEnd = segs.find((g) => g.end >= s.end)!.end;
      if (ayahEnd !== s.end) assert.ok(ayahEnd - s.end >= 4 - EPS, `cut ${ayahEnd - s.end}s before an ayah ends`);
    }
  });
});

test('a recitation near the size of the library slows the clips down instead of repeating them', () => {
  const segs = even(95, 10);
  for (let run = 0; run < RUNS; run++) {
    const shots = planShots(segs, 'portrait');
    assert.equal(new Set(shots.map((s) => s.clip.id)).size, shots.length);
    assert.ok(shots[0].rate < 1);
    assert.equal(shots[shots.length - 1].end, 950);
  }
});

test('clips are slowed down no more than needed', () => {
  // 800 s is more than the portrait clips last at full speed, and less than they last at 0.75.
  const shots = planShots(segments(800), 'portrait');
  assert.ok(shots.every((s) => s.rate === 0.75));
});

test('a recitation longer than the whole library is still covered to the end', () => {
  const segs = even(400, 10);
  for (const format of FORMATS) {
    const shots = planShots(segs, format);
    assert.equal(shots[shots.length - 1].end, 4000);
  }
});

test('shotIndexAt finds the shot that is on screen', () => {
  const shots = planShots(even(20, 14), 'portrait');
  shots.forEach((s, i) => {
    assert.equal(shotIndexAt(shots, s.start), i);
    assert.equal(shotIndexAt(shots, (s.start + s.end) / 2), i);
    assert.equal(shotIndexAt(shots, s.end - 0.001), i);
  });
  assert.equal(shotIndexAt(shots, -1), 0);
  assert.equal(shotIndexAt(shots, 10_000), shots.length - 1);
});
