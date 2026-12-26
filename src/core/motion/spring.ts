// src/core/motion/spring.ts
//
// Public M3 motion spring helper (#2092).
//
// Layering rule: `motionSpring` looks up Material 3's preset springs just like
// `shape(name)` looks up Material 3's shapes; `evaluateSpring` and `runSpring`
// accept any `SpringSpec`, so an app's own spring is a plain
// `{ dampingRatio, stiffness }` object — no registry.
//
// M3 motion references (read 2026-12-22):
// - https://m3.material.io/styles/motion/overview/how-it-works
// - https://m3.material.io/styles/motion/overview/specs
// - Compose Material 3 ExpressiveMotionTokens.kt / StandardMotionTokens.kt (v41.1.19)

/** Material 3 motion scheme (`expressive` is default; `standard` has minimal bounce). */
export type MotionScheme = 'expressive' | 'standard';

/**
 * Material 3 spring token names, matching the Sass spring vocabulary in
 * `src/styles/abstract/_variables.scss`.
 */
export type MotionSpringToken =
  | 'fast-spatial'
  | 'default-spatial'
  | 'slow-spatial'
  | 'fast-effects'
  | 'default-effects'
  | 'slow-effects';

/** Plain-data spring parameters (damping ratio ζ, stiffness k; mass = 1). */
export interface SpringSpec {
  readonly dampingRatio: number;
  readonly stiffness: number;
}

/** Options for pure closed-form spring evaluation. */
export interface SpringEvalOptions {
  /** Starting value (default 0). */
  from?: number;
  /** Target value (default 1). */
  to?: number;
  /** Initial velocity in units/second (default 0). */
  velocity?: number;
  /** Displacement/envelope settle threshold (default 0.001 for unit progress). */
  threshold?: number;
}

/** Instantaneous spring state (`velocity` is in units/second). */
export interface SpringState {
  readonly value: number;
  /** Current velocity in units/second. */
  readonly velocity: number;
}

/** Result of evaluating a spring at a point in time. */
export interface SpringSample extends SpringState {
  readonly settled: boolean;
}

/** Options for driving a spring over `requestAnimationFrame`. */
export interface SpringRunOptions extends SpringEvalOptions {
  /** Called each animation frame with the current value, and with exact `to` on settle. */
  onFrame: (value: number) => void;
  /**
   * Reduced-motion policy (default `'auto'`, checking
   * `matchMedia('(prefers-reduced-motion: reduce)')` on `view`). Pass `true` to
   * jump immediately or `false` to always animate.
   */
  reducedMotion?: 'auto' | boolean;
  /** Owning window for `requestAnimationFrame` and `matchMedia` (defaults to `globalThis`). */
  view?: Window;
}

/** Handle returned by `runSpring` to stop/retarget or await completion. */
export interface SpringRun {
  /**
   * Cancel the animation at its current state and return `{ value, velocity }`
   * (velocity in units/second) so a new run can retarget seamlessly from it.
   */
  stop(): SpringState;
  /** Resolves to `true` when settled at `to`, or `false` if stopped early. */
  readonly finished: Promise<boolean>;
}

const EXPRESSIVE_SPRINGS: Readonly<Record<MotionSpringToken, SpringSpec>> = {
  'fast-spatial': { dampingRatio: 0.6, stiffness: 800 },
  'default-spatial': { dampingRatio: 0.8, stiffness: 380 },
  'slow-spatial': { dampingRatio: 0.8, stiffness: 200 },
  'fast-effects': { dampingRatio: 1.0, stiffness: 3800 },
  'default-effects': { dampingRatio: 1.0, stiffness: 1600 },
  'slow-effects': { dampingRatio: 1.0, stiffness: 800 },
};

const STANDARD_SPRINGS: Readonly<Record<MotionSpringToken, SpringSpec>> = {
  'fast-spatial': { dampingRatio: 0.9, stiffness: 1400 },
  'default-spatial': { dampingRatio: 0.9, stiffness: 700 },
  'slow-spatial': { dampingRatio: 0.9, stiffness: 300 },
  'fast-effects': { dampingRatio: 1.0, stiffness: 3800 },
  'default-effects': { dampingRatio: 1.0, stiffness: 1600 },
  'slow-effects': { dampingRatio: 1.0, stiffness: 800 },
};

/**
 * Look up an M3 motion scheme spring spec from the Material 3 tokens
 * (expressive by default; standard beside it).
 */
export const motionSpring = (
  token: MotionSpringToken,
  scheme: MotionScheme = 'expressive',
): SpringSpec => (scheme === 'standard' ? STANDARD_SPRINGS[token] : EXPRESSIVE_SPRINGS[token]);

/**
 * Pure closed-form spring evaluation at `elapsedMs` (milliseconds) from `from`
 * to `to`, with `velocity` in units/second. Handles underdamped, critically
 * damped, and overdamped springs with no frame-rate integration drift.
 */
export const evaluateSpring = (
  spec: SpringSpec,
  elapsedMs: number,
  options?: SpringEvalOptions,
): SpringSample => {
  const from = options?.from ?? 0;
  const to = options?.to ?? 1;
  const v0 = options?.velocity ?? 0;
  const threshold = options?.threshold ?? 0.001;

  const k = spec.stiffness;
  const zeta = spec.dampingRatio;
  if (!(k > 0) || !Number.isFinite(k) || !Number.isFinite(zeta) || zeta < 0) {
    return { value: to, velocity: 0, settled: true };
  }

  const omega = Math.sqrt(k);
  const x0 = from - to;

  if (Math.abs(x0) <= threshold && Math.abs(v0) <= threshold * omega) {
    return { value: to, velocity: 0, settled: true };
  }

  if (elapsedMs <= 0) {
    return { value: from, velocity: v0, settled: false };
  }

  const t = elapsedMs / 1000;

  if (zeta < 1 - 1e-7) {
    // Underdamped
    const omegaD = omega * Math.sqrt(1 - zeta * zeta);
    const c1 = x0;
    const c2 = (v0 + zeta * omega * x0) / omegaD;
    const decay = Math.exp(-zeta * omega * t);
    const amplitude = Math.hypot(c1, c2);
    if (amplitude * decay <= threshold) {
      return { value: to, velocity: 0, settled: true };
    }
    const cos = Math.cos(omegaD * t);
    const sin = Math.sin(omegaD * t);
    const x = decay * (c1 * cos + c2 * sin);
    const v = decay * ((c2 * omegaD - c1 * zeta * omega) * cos - (c1 * omegaD + c2 * zeta * omega) * sin);
    return { value: to + x, velocity: v, settled: false };
  }

  if (zeta <= 1 + 1e-7) {
    // Critically damped
    const c1 = x0;
    const c2 = v0 + omega * x0;
    const decay = Math.exp(-omega * t);
    const x = decay * (c1 + c2 * t);
    const v = decay * (c2 - omega * (c1 + c2 * t));
    if (Math.abs(x) <= threshold && Math.abs(v) <= threshold * omega) {
      return { value: to, velocity: 0, settled: true };
    }
    return { value: to + x, velocity: v, settled: false };
  }

  // Overdamped
  const gamma = omega * Math.sqrt(zeta * zeta - 1);
  const r1 = -zeta * omega + gamma;
  const r2 = -zeta * omega - gamma;
  const span = r1 - r2;
  const c1 = (v0 - r2 * x0) / span;
  const c2 = (r1 * x0 - v0) / span;
  const e1 = Math.exp(r1 * t);
  const e2 = Math.exp(r2 * t);
  const x = c1 * e1 + c2 * e2;
  const v = c1 * r1 * e1 + c2 * r2 * e2;
  if (Math.abs(x) <= threshold && Math.abs(v) <= threshold * omega) {
    return { value: to, velocity: 0, settled: true };
  }
  return { value: to + x, velocity: v, settled: false };
};

const prefersReducedMotion = (policy: 'auto' | boolean | undefined, view: Window | undefined): boolean => {
  if (policy === true) return true;
  if (policy === false) return false;
  return Boolean(view?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
};

/**
 * Drive a value from `from` to `to` over `requestAnimationFrame` using `spec`.
 * Honours `prefers-reduced-motion: reduce` by default (jumping straight to `to`).
 */
export const runSpring = (spec: SpringSpec, options: SpringRunOptions): SpringRun => {
  const to = options.to ?? 1;
  const from = options.from ?? 0;
  const velocity = options.velocity ?? 0;
  const evalOptions: SpringEvalOptions = {
    from,
    to,
    velocity,
    threshold: options.threshold,
  };
  const view = options.view ?? (typeof globalThis !== 'undefined' ? (globalThis as unknown as Window) : undefined);
  const raf = view?.requestAnimationFrame?.bind(view);
  const caf = view?.cancelAnimationFrame?.bind(view);

  if (
    prefersReducedMotion(options.reducedMotion, view)
    || !raf
    || evaluateSpring(spec, 0, evalOptions).settled
  ) {
    options.onFrame(to);
    return {
      stop: () => ({ value: to, velocity: 0 }),
      finished: Promise.resolve(true),
    };
  }

  const now = (): number => view?.performance?.now?.() ?? Date.now();
  const startMs = now();
  let done = false;
  let rafId = 0;
  let lastState: SpringState = { value: from, velocity };
  let resolveFinished!: (settled: boolean) => void;
  const finished = new Promise<boolean>((resolve) => {
    resolveFinished = resolve;
  });

  const tick = (frameMs: number): void => {
    if (done) return;
    const elapsedMs = Math.max(0, frameMs - startMs);
    const sample = evaluateSpring(spec, elapsedMs, evalOptions);
    lastState = { value: sample.value, velocity: sample.velocity };
    if (sample.settled) {
      done = true;
      rafId = 0;
      options.onFrame(to);
      resolveFinished(true);
      return;
    }
    options.onFrame(sample.value);
    if (!done) {
      rafId = raf(tick);
    }
  };

  rafId = raf(tick);

  return {
    stop(): SpringState {
      if (done) return lastState;
      done = true;
      if (rafId && caf) caf(rafId);
      rafId = 0;
      const sample = evaluateSpring(spec, Math.max(0, now() - startMs), evalOptions);
      lastState = { value: sample.value, velocity: sample.velocity };
      resolveFinished(false);
      return lastState;
    },
    finished,
  };
};
