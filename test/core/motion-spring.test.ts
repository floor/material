// test/core/motion-spring.test.ts
//
// Public M3 motion spring helper (`material/core/motion`, #2092).
import { describe, expect, test } from "bun:test";
import {
  evaluateSpring,
  motionSpring,
  runSpring,
  type MotionScheme,
  type MotionSpringToken,
  type SpringRun,
  type SpringSpec,
  type SpringState,
} from "../../src/core/motion";
import { LOADING_INDICATOR_SPRING } from "../../src/components/loading-indicator/constants";
import { morphProgress, MORPH_SETTLE_SECONDS } from "../../src/components/loading-indicator/features/motion";
import { compileString } from "sass";

const createFakeView = (reducedMotion = false) => {
  let now = 0;
  let nextId = 1;
  const callbacks = new Map<number, FrameRequestCallback>();

  const view = {
    performance: { now: () => now },
    requestAnimationFrame: (cb: FrameRequestCallback): number => {
      const id = nextId++;
      callbacks.set(id, cb);
      return id;
    },
    cancelAnimationFrame: (id: number): void => {
      callbacks.delete(id);
    },
    matchMedia: (query: string) => ({
      matches: reducedMotion && query === "(prefers-reduced-motion: reduce)",
      media: query,
    }),
  } as unknown as Window;

  const step = (dtMs: number) => {
    now += dtMs;
    const pending = [...callbacks.entries()];
    callbacks.clear();
    for (const [, cb] of pending) cb(now);
  };

  return { view, step, pendingCount: () => callbacks.size };
};

describe("motionSpring", () => {
  test("returns exact M3 token values for expressive (default) and standard schemes", () => {
    const expected: Record<MotionScheme, Record<MotionSpringToken, SpringSpec>> = {
      expressive: {
        "fast-spatial": { dampingRatio: 0.6, stiffness: 800 },
        "default-spatial": { dampingRatio: 0.8, stiffness: 380 },
        "slow-spatial": { dampingRatio: 0.8, stiffness: 200 },
        "fast-effects": { dampingRatio: 1.0, stiffness: 3800 },
        "default-effects": { dampingRatio: 1.0, stiffness: 1600 },
        "slow-effects": { dampingRatio: 1.0, stiffness: 800 },
      },
      standard: {
        "fast-spatial": { dampingRatio: 0.9, stiffness: 1400 },
        "default-spatial": { dampingRatio: 0.9, stiffness: 700 },
        "slow-spatial": { dampingRatio: 0.9, stiffness: 300 },
        "fast-effects": { dampingRatio: 1.0, stiffness: 3800 },
        "default-effects": { dampingRatio: 1.0, stiffness: 1600 },
        "slow-effects": { dampingRatio: 1.0, stiffness: 800 },
      },
    };

    for (const token of Object.keys(expected.expressive) as MotionSpringToken[]) {
      expect(motionSpring(token)).toEqual(expected.expressive[token]);
      expect(motionSpring(token, "expressive")).toEqual(expected.expressive[token]);
      expect(motionSpring(token, "standard")).toEqual(expected.standard[token]);
    }
  });
});

describe("evaluateSpring", () => {
  test("handles underdamped, critically damped, and overdamped plain SpringSpec objects", () => {
    // Underdamped expressive fast-spatial overshoots ~9.5%
    const fast = motionSpring("fast-spatial", "expressive");
    let peak = 0;
    for (let ms = 0; ms <= 500; ms += 4) {
      const s = evaluateSpring(fast, ms);
      if (s.value > peak) peak = s.value;
    }
    expect(peak).toBeGreaterThan(1.08);
    expect(peak).toBeLessThan(1.11);
    expect(evaluateSpring(fast, 0)).toEqual({ value: 0, velocity: 0, settled: false });
    expect(evaluateSpring(fast, 600)).toEqual({ value: 1, velocity: 0, settled: true });

    // Critically damped effects spring never overshoots
    const effects = motionSpring("default-effects");
    let maxEffects = 0;
    for (let ms = 0; ms <= 400; ms += 4) {
      const s = evaluateSpring(effects, ms);
      if (s.value > maxEffects) maxEffects = s.value;
    }
    expect(maxEffects).toBeLessThanOrEqual(1);
    expect(evaluateSpring(effects, 400)).toEqual({ value: 1, velocity: 0, settled: true });

    // Overdamped custom plain object (no registry) approaches target monotonically
    const over: SpringSpec = { dampingRatio: 1.5, stiffness: 400 };
    let prev = -Infinity;
    for (let ms = 0; ms <= 1500; ms += 25) {
      const s = evaluateSpring(over, ms);
      expect(s.value).toBeGreaterThanOrEqual(prev - 1e-9);
      expect(s.value).toBeLessThanOrEqual(1);
      prev = s.value;
    }
    expect(evaluateSpring(over, 2000)).toEqual({ value: 1, velocity: 0, settled: true });
  });

  test("matches the loading indicator Compose spring as a plain SpringSpec with threshold 0.1", () => {
    const spec: SpringSpec = {
      dampingRatio: LOADING_INDICATOR_SPRING.DAMPING,
      stiffness: LOADING_INDICATOR_SPRING.STIFFNESS,
    };
    const threshold = LOADING_INDICATOR_SPRING.THRESHOLD;
    for (const ms of [0, 50, 120, 200, 280]) {
      const sample = evaluateSpring(spec, ms, { threshold });
      expect(sample.value).toBeCloseTo(morphProgress(ms), 6);
    }
    const afterSettle = evaluateSpring(spec, MORPH_SETTLE_SECONDS * 1000 + 1, { threshold });
    expect(afterSettle.settled).toBe(true);
    expect(afterSettle.value).toBe(1);
  });

  test("respects from, to, velocity (units/s), and already-settled initial state", () => {
    const spec = motionSpring("default-spatial", "standard");
    expect(evaluateSpring(spec, 0, { from: 5, to: 5, velocity: 0 })).toEqual({
      value: 5,
      velocity: 0,
      settled: true,
    });

    // Positive initial velocity pushes the value higher at 16ms than zero initial velocity
    const still = evaluateSpring(spec, 16, { from: 0, to: 1, velocity: 0 });
    const moving = evaluateSpring(spec, 16, { from: 0, to: 1, velocity: 10 });
    expect(moving.value).toBeGreaterThan(still.value);
    expect(moving.velocity).toBeGreaterThan(0);
  });
});

describe("runSpring", () => {
  test("drives frames to exact target and resolves finished to true", async () => {
    const { view, step, pendingCount } = createFakeView(false);
    const frames: number[] = [];

    const run: SpringRun = runSpring(motionSpring("fast-spatial", "standard"), {
      from: 0,
      to: 1,
      view,
      onFrame: (v) => frames.push(v),
    });

    expect(pendingCount()).toBe(1);
    for (let i = 0; i < 40 && pendingCount() > 0; i++) step(16);

    expect(await run.finished).toBe(true);
    expect(pendingCount()).toBe(0);
    expect(frames.length).toBeGreaterThan(5);
    expect(frames[frames.length - 1]).toBe(1);
  });

  test("honours prefers-reduced-motion by default (immediate jump, no rAF)", async () => {
    const { view, pendingCount } = createFakeView(true);
    const frames: number[] = [];

    const run = runSpring(motionSpring("default-spatial"), {
      from: 0,
      to: 1,
      view,
      onFrame: (v) => frames.push(v),
    });

    expect(pendingCount()).toBe(0);
    expect(frames).toEqual([1]);
    expect(await run.finished).toBe(true);
    expect(run.stop()).toEqual({ value: 1, velocity: 0 });
  });

  test("reducedMotion: false animates even when matchMedia matches reduce", async () => {
    const { view, step, pendingCount } = createFakeView(true);
    const frames: number[] = [];

    const run = runSpring(motionSpring("fast-effects"), {
      from: 0,
      to: 1,
      reducedMotion: false,
      view,
      onFrame: (v) => frames.push(v),
    });

    expect(pendingCount()).toBe(1);
    for (let i = 0; i < 30 && pendingCount() > 0; i++) step(16);
    expect(await run.finished).toBe(true);
    expect(frames.length).toBeGreaterThan(3);
  });

  test("stop() cancels, resolves finished to false, and returns { value, velocity } for retargeting", async () => {
    const { view, step, pendingCount } = createFakeView(false);
    const spec = motionSpring("fast-spatial", "expressive");
    const frames: number[] = [];

    const first = runSpring(spec, {
      from: 0,
      to: 1,
      view,
      onFrame: (v) => frames.push(v),
    });

    step(16);
    step(16);
    step(16);
    const state: SpringState = first.stop();

    expect(pendingCount()).toBe(0);
    expect(await first.finished).toBe(false);
    expect(state.value).toBeGreaterThan(0);
    expect(state.value).toBeLessThan(1);
    expect(state.velocity).toBeGreaterThan(0);

    // Retarget back to 0 carrying momentum
    const returnFrames: number[] = [];
    const second = runSpring(spec, {
      from: state.value,
      to: 0,
      velocity: state.velocity,
      view,
      onFrame: (v) => returnFrames.push(v),
    });

    step(16);
    // Initial positive velocity carries it slightly forward before turning back toward 0
    expect(returnFrames[0]).toBeGreaterThan(state.value);

    for (let i = 0; i < 60 && pendingCount() > 0; i++) step(16);
    expect(await second.finished).toBe(true);
    expect(returnFrames[returnFrames.length - 1]).toBe(0);
  });
});

describe("Sass standard spring tokens", () => {
  test("compile cleanly and match evaluateSpring(motionSpring(token, 'standard'))", () => {
    const tokens = [
      ["fast-spatial", "spring-standard-fast-spatial", 250],
      ["default-spatial", "spring-standard-default-spatial", 325],
      ["slow-spatial", "spring-standard-slow-spatial", 500],
    ] as const;

    const scss = `@use 'abstract/variables' as v;\n` + tokens.map(
      ([, sassName], i) => `.t${i} { animation-duration: v.motion('${sassName}-duration'); animation-timing-function: v.motion('${sassName}-easing'); }`,
    ).join("\n");

    const css = compileString(scss, { loadPaths: ["src/styles"], style: "expanded" }).css;

    tokens.forEach(([token, , expectedMs], i) => {
      const durMatch = css.match(new RegExp(`\\.t${i}[^}]*animation-duration:\\s*(\\d+)ms`));
      const easeMatch = css.match(new RegExp(`\\.t${i}[^}]*animation-timing-function:\\s*linear\\(([^)]+)\\)`));
      expect(Number(durMatch?.[1])).toBe(expectedMs);
      const pts = (easeMatch?.[1] ?? "").split(",").map((s) => Number(s.trim()));
      expect(pts).toHaveLength(25);
      const spec = motionSpring(token, "standard");
      for (let k = 0; k < 25; k++) {
        const expected = k === 24 ? 1 : evaluateSpring(spec, (k / 24) * expectedMs).value;
        expect(Math.abs(pts[k]! - expected)).toBeLessThan(0.002);
      }
    });
  });
});
