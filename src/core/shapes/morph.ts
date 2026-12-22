// src/core/shapes/morph.ts
//
// Cubic-to-cubic shape morphing, after androidx.graphics.shapes Morph.kt,
// FeatureMapping.kt, PolygonMeasure.kt and FloatMapping.kt.
//
// M3 shape morph (read 2026-12-22):
// - https://m3.material.io/styles/shape/overview-principles
// - https://m3.material.io/styles/shape/shape-morph
//   (uses the expressive motion scheme by default, switchable to standard).

import {
  type Cubic,
  DISTANCE_EPSILON,
  distance,
  lerp,
  pointOnCurve,
  splitCubic,
} from './cubic';
import type { RoundedPolygon } from './polygon';

/** A precomputed morph between two polygons: maps progress (unclamped) to a polygon. */
export type PolygonMorph = (progress: number) => RoundedPolygon;

const ANGLE_EPSILON = 1e-6;
const MEASURE_STEPS = 8;

const positiveModulo = (value: number, mod: number): number => ((value % mod) + mod) % mod;

const progressDistance = (p1: number, p2: number): number => {
  const d = Math.abs(p1 - p2);
  return Math.min(d, 1 - d);
};

const progressInRange = (progress: number, from: number, to: number): boolean =>
  to >= from ? progress >= from && progress <= to : progress >= from || progress <= to;

/** Approximate arc length of a cubic over [0, tEnd] by chord subdivision (LengthMeasurer). */
const measureCubic = (c: Cubic, tEnd = 1): number => {
  let len = 0;
  let prevX = c[0];
  let prevY = c[1];
  for (let i = 1; i <= MEASURE_STEPS; i++) {
    const [x, y] = pointOnCurve(c, (i / MEASURE_STEPS) * tEnd);
    len += distance(x - prevX, y - prevY);
    prevX = x;
    prevY = y;
  }
  return len;
};

/** Binary search for `t` in [0, 1] whose arc length from 0 to `t` equals `target`. */
const findCubicCutPoint = (c: Cubic, target: number): number => {
  if (target <= 0) return 0;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 16; i++) {
    const mid = (low + high) / 2;
    if (measureCubic(c, mid) < target) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
};

interface MeasuredCubic {
  cubic: Cubic;
  start: number;
  end: number;
  size: number;
}

interface ProgressableCorner {
  progress: number;
  convex: boolean;
  repX: number;
  repY: number;
}

interface MeasuredPolygon {
  cubics: MeasuredCubic[];
  corners: ProgressableCorner[];
}

const cutMeasuredCubic = (mc: MeasuredCubic, cutProgress: number): [MeasuredCubic, MeasuredCubic] => {
  const bounded = Math.max(mc.start, Math.min(mc.end, cutProgress));
  const span = mc.end - mc.start;
  const rel = span > 0 ? (bounded - mc.start) / span : 0.5;
  const t = findCubicCutPoint(mc.cubic, rel * mc.size);
  const [c1, c2] = splitCubic(mc.cubic, t);
  return [
    { cubic: c1, start: mc.start, end: bounded, size: measureCubic(c1) },
    { cubic: c2, start: bounded, end: mc.end, size: measureCubic(c2) },
  ];
};

const measurePolygon = (polygon: RoundedPolygon): MeasuredPolygon => {
  const raw = polygon.cubics;
  const sizes = raw.map((c) => measureCubic(c));
  const total = sizes.reduce((a, b) => a + b, 0);

  const starts: number[] = new Array(raw.length);
  const ends: number[] = new Array(raw.length);
  let acc = 0;
  for (let i = 0; i < raw.length; i++) {
    starts[i] = total > 0 ? acc / total : i / Math.max(1, raw.length);
    acc += sizes[i]!;
    ends[i] = total > 0 ? acc / total : (i + 1) / Math.max(1, raw.length);
  }
  if (ends.length > 0) ends[ends.length - 1] = 1;

  const cubics: MeasuredCubic[] = [];
  for (let i = 0; i < raw.length; i++) {
    const span = ends[i]! - starts[i]!;
    if (span > ANGLE_EPSILON || raw.length === 1) {
      cubics.push({ cubic: raw[i]!, start: starts[i]!, end: ends[i]!, size: sizes[i]! });
    }
  }
  if (cubics.length === 0 && raw.length > 0) {
    cubics.push({ cubic: raw[0]!, start: 0, end: 1, size: sizes[0]! });
  }
  // Ensure contiguous [0..1] progress coverage after dropping zero-span cubics.
  if (cubics.length > 0) {
    cubics[0]!.start = 0;
    for (let i = 1; i < cubics.length; i++) cubics[i]!.start = cubics[i - 1]!.end;
    cubics[cubics.length - 1]!.end = 1;
  }

  // Extract corner features only when `features` obeys the PolygonFeature
  // contract: non-empty, non-negative counts summing to `cubics.length`,
  // strictly alternating corner/edge starting with a corner, and if the last
  // run is a corner it is the first corner's other half (matching `convex`).
  const corners: ProgressableCorner[] = [];
  const feats = polygon.features;
  const validFeatures = (() => {
    if (!feats || feats.length < 2) return false;
    let sum = 0;
    for (let i = 0; i < feats.length; i++) {
      const f = feats[i]!;
      if (f.count < 0 || !Number.isInteger(f.count)) return false;
      if (f.kind !== (i % 2 === 0 ? 'corner' : 'edge')) return false;
      sum += f.count;
    }
    if (sum !== raw.length) return false;
    const last = feats[feats.length - 1]!;
    const first = feats[0]!;
    if (last.kind === 'corner' && first.kind === 'corner' && last.convex !== first.convex) return false;
    return true;
  })();

  if (validFeatures && feats) {
    const firstIdx: number[] = new Array(feats.length);
    let cursor = 0;
    for (let i = 0; i < feats.length; i++) {
      firstIdx[i] = cursor;
      cursor += feats[i]!.count;
    }

    const lastIdx = feats.length - 1;
    const splitWrap = feats[lastIdx]!.kind === 'corner';
    const startRun = splitWrap ? 1 : 0;
    const endRun = splitWrap ? lastIdx : feats.length;

    if (splitWrap) {
      const head = feats[0]!;
      const tail = feats[lastIdx]!;
      if (head.kind === 'corner' && tail.kind === 'corner') {
        const cStart = raw[tail.count > 0 ? firstIdx[lastIdx]! : 0]!;
        const cEnd = raw[head.count > 0 ? head.count - 1 : raw.length - 1]!;
        corners.push({
          progress: 0,
          convex: head.convex,
          repX: head.count === 0 && tail.count === 0 ? cStart[0] : (cStart[0] + cEnd[6]) / 2,
          repY: head.count === 0 && tail.count === 0 ? cStart[1] : (cStart[1] + cEnd[7]) / 2,
        });
      }
    }
    for (let i = startRun; i < endRun; i++) {
      const f = feats[i]!;
      if (f.kind !== 'corner') continue;
      const start = firstIdx[i]!;
      if (f.count === 0) {
        const c = raw[start % raw.length]!;
        corners.push({
          progress: positiveModulo(start < raw.length ? starts[start]! : 0, 1),
          convex: f.convex,
          repX: c[0],
          repY: c[1],
        });
        continue;
      }
      const end = start + f.count - 1;
      const cStart = raw[start]!;
      const cEnd = raw[end]!;
      corners.push({
        progress: positiveModulo((starts[start]! + ends[end]!) / 2, 1),
        convex: f.convex,
        repX: (cStart[0] + cEnd[6]) / 2,
        repY: (cStart[1] + cEnd[7]) / 2,
      });
    }
  }

  return { cubics, corners };
};

const cutAndShift = (measured: MeasuredPolygon, cutPoint: number): MeasuredCubic[] => {
  const cut = positiveModulo(cutPoint, 1);
  if (cut < ANGLE_EPSILON || 1 - cut < ANGLE_EPSILON) return measured.cubics.map((mc) => ({ ...mc }));

  const list = measured.cubics;
  let targetIdx = list.findIndex((mc) => cut >= mc.start && cut <= mc.end);
  if (targetIdx < 0) targetIdx = 0;

  const target = list[targetIdx]!;
  let rotated: MeasuredCubic[];
  if (cut - target.start < ANGLE_EPSILON) {
    rotated = [...list.slice(targetIdx), ...list.slice(0, targetIdx)].map((mc) => ({ ...mc }));
  } else if (target.end - cut < ANGLE_EPSILON) {
    const next = (targetIdx + 1) % list.length;
    rotated = [...list.slice(next), ...list.slice(0, next)].map((mc) => ({ ...mc }));
  } else {
    const [before, after] = cutMeasuredCubic(target, cut);
    rotated = [after, ...list.slice(targetIdx + 1), ...list.slice(0, targetIdx), before].map((mc) => ({ ...mc }));
  }

  let prevEnd = 0;
  for (let i = 0; i < rotated.length; i++) {
    const mc = rotated[i]!;
    const span = positiveModulo(mc.end - mc.start, 1);
    mc.start = prevEnd;
    mc.end = i === rotated.length - 1 ? 1 : Math.min(1, prevEnd + (span > 0 ? span : mc.end - mc.start));
    prevEnd = mc.end;
  }
  return rotated;
};

interface DoubleMapper {
  map(x: number): number;
  mapBack(x: number): number;
}

const linearMap = (xs: readonly number[], ys: readonly number[], x: number): number => {
  const n = xs.length;
  let idx = 0;
  for (let i = 0; i < n; i++) {
    if (progressInRange(x, xs[i]!, xs[(i + 1) % n]!)) {
      idx = i;
      break;
    }
  }
  const next = (idx + 1) % n;
  const spanX = positiveModulo(xs[next]! - xs[idx]!, 1);
  const spanY = positiveModulo(ys[next]! - ys[idx]!, 1);
  const pos = spanX < 1e-3 ? 0.5 : positiveModulo(x - xs[idx]!, 1) / spanX;
  return positiveModulo(ys[idx]! + spanY * pos, 1);
};

const createDoubleMapper = (pairs: readonly [number, number][]): DoubleMapper => {
  const xs = pairs.map((p) => p[0]);
  const ys = pairs.map((p) => p[1]);
  return {
    map: (x) => linearMap(xs, ys, positiveModulo(x, 1)),
    mapBack: (x) => linearMap(ys, xs, positiveModulo(x, 1)),
  };
};

const featureDistSquared = (a: ProgressableCorner, b: ProgressableCorner): number => {
  if (a.convex !== b.convex) return Infinity;
  const dx = a.repX - b.repX;
  const dy = a.repY - b.repY;
  return dx * dx + dy * dy;
};

const featureMapper = (c1: readonly ProgressableCorner[], c2: readonly ProgressableCorner[]): DoubleMapper => {
  const candidates: { dist: number; f1: ProgressableCorner; f2: ProgressableCorner }[] = [];
  for (const f1 of c1) {
    for (const f2 of c2) {
      const dist = featureDistSquared(f1, f2);
      if (Number.isFinite(dist)) candidates.push({ dist, f1, f2 });
    }
  }
  candidates.sort((a, b) => a.dist - b.dist);

  if (candidates.length === 0) return createDoubleMapper([[0, 0], [0.5, 0.5]]);
  if (candidates.length === 1) {
    const p1 = candidates[0]!.f1.progress;
    const p2 = candidates[0]!.f2.progress;
    return createDoubleMapper([[p1, p2], [positiveModulo(p1 + 0.5, 1), positiveModulo(p2 + 0.5, 1)]]);
  }

  const mapping: [number, number][] = [];
  const used1 = new Set<ProgressableCorner>();
  const used2 = new Set<ProgressableCorner>();

  for (const { f1, f2 } of candidates) {
    if (used1.has(f1) || used2.has(f2)) continue;
    // Find sorted insertion index by f1.progress
    let insertAt = 0;
    while (insertAt < mapping.length && mapping[insertAt]![0] < f1.progress) insertAt++;
    if (insertAt < mapping.length && Math.abs(mapping[insertAt]![0] - f1.progress) < DISTANCE_EPSILON) continue;

    const n = mapping.length;
    if (n >= 1) {
      const [before1, before2] = mapping[(insertAt + n - 1) % n]!;
      const [after1, after2] = mapping[insertAt % n]!;
      if (
        progressDistance(f1.progress, before1) < DISTANCE_EPSILON ||
        progressDistance(f1.progress, after1) < DISTANCE_EPSILON ||
        progressDistance(f2.progress, before2) < DISTANCE_EPSILON ||
        progressDistance(f2.progress, after2) < DISTANCE_EPSILON
      ) {
        continue;
      }
      if (n > 1 && !progressInRange(f2.progress, before2, after2)) continue;
    }

    mapping.splice(insertAt, 0, [f1.progress, f2.progress]);
    used1.add(f1);
    used2.add(f2);
  }

  if (mapping.length === 0) return createDoubleMapper([[0, 0], [0.5, 0.5]]);
  if (mapping.length === 1) {
    const [p1, p2] = mapping[0]!;
    return createDoubleMapper([[p1, p2], [positiveModulo(p1 + 0.5, 1), positiveModulo(p2 + 0.5, 1)]]);
  }
  return createDoubleMapper(mapping);
};

const matchPolygons = (from: RoundedPolygon, to: RoundedPolygon): readonly [Cubic, Cubic][] => {
  const m1 = measurePolygon(from);
  const m2 = measurePolygon(to);
  const mapper = featureMapper(m1.corners, m2.corners);
  const cut2 = mapper.map(0);

  const bs1 = m1.cubics;
  const bs2 = cutAndShift(m2, cut2);

  const pairs: [Cubic, Cubic][] = [];
  let i1 = 0;
  let i2 = 0;
  let b1: MeasuredCubic | undefined = bs1[i1++];
  let b2: MeasuredCubic | undefined = bs2[i2++];

  while (b1 && b2) {
    const b1a = i1 === bs1.length ? 1 : b1.end;
    const b2a = i2 === bs2.length ? 1 : mapper.mapBack(positiveModulo(b2.end + cut2, 1));
    const minb = Math.min(b1a, b2a);

    let seg1: MeasuredCubic;
    if (b1a > minb + ANGLE_EPSILON) {
      [seg1, b1] = cutMeasuredCubic(b1, minb);
    } else {
      seg1 = b1;
      b1 = bs1[i1++];
    }

    let seg2: MeasuredCubic;
    if (b2a > minb + ANGLE_EPSILON) {
      [seg2, b2] = cutMeasuredCubic(b2, positiveModulo(mapper.map(minb) - cut2, 1));
    } else {
      seg2 = b2;
      b2 = bs2[i2++];
    }

    pairs.push([seg1.cubic, seg2.cubic]);
  }

  return pairs;
};

const lerpCubic = (a: Cubic, b: Cubic, t: number): Cubic => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
  lerp(a[3], b[3], t),
  lerp(a[4], b[4], t),
  lerp(a[5], b[5], t),
  lerp(a[6], b[6], t),
  lerp(a[7], b[7], t),
];

/**
 * Precompute a cubic-to-cubic morph between two polygons.
 *
 * Returns a pure function mapping `progress` (0 at `from`, 1 at `to`, unclamped
 * so spring overshoot works) to an interpolated `RoundedPolygon` with the same
 * matched cubic count at every progress and no `features` field. Each call
 * allocates a new `RoundedPolygon`.
 *
 * Render through `polygonPath(at(progress), size)` or `polygonClip(at(progress))`
 * (use `shape(name)` or individual `shapeX()` factories to obtain Material
 * shapes). Drive `progress` in `requestAnimationFrame` with an expressive or
 * standard spatial spring (#2092) for cross-engine animation: CSS
 * `transition: clip-path` between two `polygonClip` values from one morph
 * interpolates in Chromium and Firefox, while WebKit parses `shape()` without
 * CSS-transition interpolation (measured 2026-12-22). Under reduced motion
 * (`prefers-reduced-motion: reduce`), set the end shape without the morph
 * (M3 transitions, "Follows accessibility settings"). To retarget to a third
 * shape mid-morph, start a new `morph(at(p), third)` from the current outline
 * (matched by arc length since `at(p)` carries no `features`).
 */
export const morph = (from: RoundedPolygon, to: RoundedPolygon): PolygonMorph => {
  const pairs = matchPolygons(from, to);
  return (progress: number): RoundedPolygon => ({
    cubics: pairs.map(([a, b]) => lerpCubic(a, b, progress)),
    centerX: lerp(from.centerX, to.centerX, progress),
    centerY: lerp(from.centerY, to.centerY, progress),
  });
};
