import type { Curve } from "./reference";

interface Frame {
  /** Animation time in ms from the action, including any delay. */
  time: number;
  /** Elapsed frame clock in ms, required on live runs. */
  wall?: number;
  value: number;
  /** Unclipped opacity, if separate from the painted alpha. */
  authored?: number;
}

export interface Trace {
  before: number;
  sync: number;
  frames: readonly Frame[];
  /** Independent read after cleanup, or just before the interrupt. */
  final: number;
  live?: boolean;
}

export interface Expected {
  from: number;
  to: number;
  curve: Curve;
  delay?: number;
  /** CSS reversing shortening factor. */
  factor?: number;
  until?: number;
  bounds?: readonly [number, number];
  opacity?: boolean;
  endTolerance?: number;
  reduced?: boolean;
}

interface Failure {
  kind: "invalid" | "gap" | "clock" | "start" | "jump" | "path" | "peak" | "plateau" | "end" | "reduced";
  time: number;
  actual: number;
  expected: number;
}

// A browser may round a shortened transition to the nearest microsecond.
const clockEpsilon = 0.001;

// A deterministic run includes the exact endpoints even for fractional
// durations. Component-specific critical times may be interleaved freely.
export function seekTimes(end: number): number[] {
  if (!Number.isFinite(end) || end < 0) throw new RangeError("Invalid sample duration");
  const times: number[] = [];
  for (let t = 0; t < end - clockEpsilon; t += 16) times.push(t);
  return [...times, end];
}

function timing(trace: Trace, end: number): Failure | undefined {
  const { frames, live } = trace;
  const required = live ? [] : seekTimes(end);
  let next = 0;
  let previous = -1;
  let wall = -1;
  // Cover at least three intervals on a short run where 60 Hz permits.
  // Never allow more than three 60 Hz frames between live observations.
  const gap = Math.min(50, Math.max(1000 / 60, end / 3));
  for (const { time, value, wall: now } of frames) {
    if (!Number.isFinite(time) || !Number.isFinite(value) || time < 0 || time > end + clockEpsilon) {
      return { kind: "invalid", time, actual: value, expected: end };
    }
    if (time <= previous) return { kind: "clock", time, actual: time, expected: previous };
    if (live) {
      if (now === undefined || !Number.isFinite(now) || now < 0 || now <= wall) {
        return { kind: "clock", time, actual: now ?? NaN, expected: wall };
      }
      const elapsed = Math.max(time - Math.max(previous, 0), now - Math.max(wall, 0));
      if (Math.abs(time - now) > gap + clockEpsilon) return { kind: "clock", time, actual: time, expected: now };
      if (elapsed > gap + clockEpsilon) return { kind: "gap", time, actual: elapsed, expected: gap };
      wall = now;
    } else if (next < required.length) {
      const expected = required[next]!;
      if (time > expected + clockEpsilon) return { kind: "gap", time: expected, actual: time, expected };
      if (Math.abs(time - expected) <= clockEpsilon) next++;
    }
    previous = time;
  }
  if (live && (frames.length < 2 || end - previous > gap + clockEpsilon)) {
    return { kind: "gap", time: end, actual: end - previous, expected: gap };
  }
  if (next < required.length) return { kind: "gap", time: required[next]!, actual: previous, expected: required[next]! };
}

// Compare one signed edge over one uninterrupted segment. Keep the trace
// intact so the browser adapter can report neighbours of the worst sample.
export function compare(trace: Trace, expected: Expected): Failure[] {
  const { from, to, curve, delay = 0, factor = 1, opacity, reduced } = expected;
  const tolerance = opacity ? 0.01 : 1;
  const endpoint = expected.endTolerance ?? tolerance;
  const [low, high] = expected.bounds ?? (opacity ? [0, 1] : [-Infinity, Infinity]);
  const duration = delay + curve.duration * factor;
  const end = expected.until ?? duration;
  const { before, sync, frames, final } = trace;
  if (![from, to, duration, end, endpoint, before, sync, final].every(Number.isFinite)
    || curve.duration <= 0 || end <= 0 || end > duration + clockEpsilon || delay < 0 || factor <= 0 || factor > 1 || endpoint < 0
    || !(low <= Math.min(from, to) && high >= Math.max(from, to))) {
    return [{ kind: "invalid", time: 0, actual: before, expected: from }];
  }
  const failures: Failure[] = [];
  const travel = to - from;
  const project = (time: number) => {
    const progress = curve.at(Math.max(0, time - delay) / factor);
    return Number.isFinite(progress) ? Math.max(low, Math.min(high, from + travel * progress)) : NaN;
  };
  if (Math.abs(before - from) > endpoint) failures.push({ kind: "start", time: 0, actual: before, expected: from });
  const immediate = reduced ? to : from;
  if (Math.abs(sync - immediate) > endpoint) failures.push({ kind: "jump", time: 0, actual: sync, expected: immediate });
  const target = !reduced && end < duration ? project(end) : to;
  if (!Number.isFinite(target) || Math.abs(final - target) > endpoint) {
    failures.push({ kind: "end", time: end, actual: final, expected: target });
  }
  if (reduced) {
    if (frames.length) failures.push({ kind: "reduced", time: 0, actual: frames.length, expected: 0 });
    return failures;
  }

  const issue = timing(trace, end);
  if (issue) return [...failures, issue];
  for (const [i, { time, value, authored }] of frames.entries()) {
    const point = project(time);
    const prev = frames[i - 1];
    const left = trace.live ? project(prev?.time ?? 0) : point;
    const right = trace.live ? project(frames[i + 1]?.time ?? end) : point;
    const min = Math.min(left, point, right);
    const max = Math.max(left, point, right);
    if (opacity && authored !== undefined && (!Number.isFinite(authored) || Math.abs(authored - value) > tolerance)) {
      failures.push({ kind: "path", time, actual: authored, expected: value });
    }
    if (![min, max].every(Number.isFinite)) {
      failures.push({ kind: "invalid", time, actual: value, expected: point });
    } else if (value < min - tolerance || value > max + tolerance || value < low - tolerance || value > high + tolerance) {
      // Classify only after applying the live window. The first frame of a
      // genuine return can still be within one pixel of the clamped edge.
      const plateau = prev && Math.abs(prev.value - to) <= tolerance && Math.abs(value - to) <= tolerance
        && Math.abs(point - to) > tolerance;
      failures.push({ kind: plateau ? "plateau" : "path", time, actual: value, expected: point });
    }
    if (curve.peak !== undefined && travel !== 0) {
      const peak = from + travel * curve.peak;
      if ((value - peak) * Math.sign(travel) > tolerance) {
        failures.push({ kind: "peak", time, actual: value, expected: peak });
      }
    }
  }
  return failures;
}
