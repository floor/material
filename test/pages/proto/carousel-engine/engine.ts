// test/pages/proto/carousel-engine/engine.ts
//
// The prototype's synthetic scroll engine: one logical position, pointer,
// wheel and key input, throw, settle, fold and a window contract. Adapted and
// simplified from vlist's src/synthetic/{motion,handler,driver}.ts at
// 56651dbd (3.8.13), MIT, Copyright (c) 2026 Floor IO; the wheel-click
// recognition and the speed-keeping spring are adapted from material's time
// picker scroll field (lead-time-picker-scroll 5b6d649ab). Simplified here:
// no native runway, no size cache, no plugin state, one axis. Prototype only.
//
// The MIT permission notice of vlist travels with this file: see NOTICE-vlist.

export type Phase = "idle" | "pending" | "tracking" | "inertia" | "settle";

export interface EngineOptions {
  /** Finite bounds in logical px, or null for an endless (looping) coordinate. */
  min: number | null;
  max: number | null;
  /** Length of one loop lap in logical px; 0 or null for finite. */
  lap: number | null;
  reducedMotion: () => boolean;
  /** Called with the committed logical position before a frame paints. */
  onFrame: (position: number, velocity: number, phase: Phase) => void;
  /** Resolve a projected end position to a landing target, or null to decay. */
  snapTarget: (releasePosition: number, projectedEnd: number, velocity: number) => number | null;
  /** Spring rate (rad/s) for the settle, 20 for Compose, 12 for the wheel. */
  omega: () => number;
}

const SLOP = 6;
const LOCK = 1.2;
const MAX_VELOCITY = 3; // px/ms
const RELEASE_WINDOW = 80; // ms
const GAP_KILL = 100; // ms
// The web's fling curve, Compose's spline decay (see the carousel's throw).
const RATE = Math.log(0.78) / Math.log(0.9);
const DECEL = 0.015 * 9.80665 * 39.37 * 160 * 0.84;
const flingDistance = (velocity: number): number => {
  const magnitude = Math.abs(velocity);
  if (magnitude <= 0) return 0;
  return DECEL * Math.exp((RATE / (RATE - 1)) * Math.log((0.35 * magnitude) / DECEL));
};

export const createEngine = (options: EngineOptions) => {
  let position = 0;
  let velocity = 0;
  let phase: Phase = "idle";
  let pointer: number | null = null;
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastTime = 0;
  let frameTime: number | null = null;
  let target = 0;
  let targetFrom = 0;
  let targetVelocity = 0;
  let lastFrame: number | null = null;
  const fold = (value: number): { value: number; laps: number } => {
    const lap = options.lap;
    if (!lap || lap <= 0) return { value, laps: 0 };
    const laps = Math.floor(value / lap);
    return { value: value - laps * lap, laps };
  };
  const clamp = (value: number): number => {
    const { min, max } = options;
    return Math.max(min ?? -Infinity, Math.min(max ?? Infinity, value));
  };
  const commit = (value: number): void => {
    const next = clamp(value);
    if (next !== position) position = next;
  };
  const cancel = (): void => {
    velocity = 0;
    targetVelocity = 0;
    frameTime = null;
    pointer = null;
    phase = "idle";
  };
  const settle = (from: number, to: number, v0: number): void => {
    target = to;
    targetFrom = from;
    targetVelocity = v0;
    position = from;
    velocity = v0;
    frameTime = null;
    phase = "settle";
  };
  const stepSettle = (dt: number): void => {
    const omega = options.omega();
    let offset = position - target;
    let carry = velocity + omega * offset;
    const decay = Math.exp(-omega * dt);
    position = target + (offset + carry * dt) * decay;
    velocity = (velocity - omega * carry * dt) * decay;
    if (Math.abs(position - target) < 0.5 && Math.abs(velocity) < 5) {
      position = target;
      velocity = 0;
      phase = "idle";
    }
  };
  const frame = (time: number): void => {
    const active = phase === "inertia" || phase === "settle";
    if (!active) return;
    if (frameTime === null) {
      frameTime = time;
      requestAnimationFrame(frame);
      return;
    }
    const dt = Math.min(0.05, (time - frameTime) / 1000);
    frameTime = time;
    if (phase === "inertia") {
      // Exponential decay whose total distance is the fling distance.
      const distance = Math.max(flingDistance(velocity * 1000), 1) / 1000;
      const rate = Math.abs(velocity) / distance;
      velocity *= Math.exp(-rate * dt);
      position += velocity * dt;
      const { value, laps } = fold(position);
      if (laps !== 0) {
        position = value + laps * 0;
        position = value;
        options.onFrame(position, velocity, phase);
      }
      const projected = position + velocity / Math.max(rate, 1e-6);
      if (Math.abs(velocity) < 0.06) {
        const landing = options.snapTarget(position, projected, velocity);
        if (landing !== null) settle(position, landing, velocity);
        else {
          velocity = 0;
          phase = "idle";
        }
      }
    } else {
      stepSettle(dt);
    }
    options.onFrame(position, velocity, phase);
    if (phase === "inertia" || phase === "settle") requestAnimationFrame(frame);
  };
  const start = (): void => {
    if (frameTime === null) requestAnimationFrame(frame);
  };
  return {
    get position() { return position; },
    get velocity() { return velocity; },
    get phase() { return phase; },
    /** Where a running settle is heading; the position when idle. */
    get destination() { return phase === "settle" ? target : position; },
    get active() { return phase === "inertia" || phase === "settle"; },
    jump(value: number): void {
      cancel();
      position = clamp(value);
      options.onFrame(position, 0, phase);
    },
    by(delta: number): boolean {
      if (!Number.isFinite(delta) || delta === 0) return false;
      const before = position;
      cancel();
      position = clamp(position + delta);
      options.onFrame(position, 0, phase);
      return position !== before;
    },
    /** Retarget one running motion, keeping speed (the picker's rule). */
    retarget(to: number): void {
      const v = velocity;
      if (phase === "inertia" || phase === "settle") settle(position, clamp(to), v);
      else {
        cancel();
        settle(position, clamp(to), 0);
      }
      start();
    },
    cancel,
    begin(id: number, x: number, y: number, time: number): void {
      cancel();
      pointer = id;
      startX = lastX = x;
      startY = y;
      lastTime = time;
      phase = "pending";
    },
    move(id: number, x: number, y: number, time: number): boolean {
      if (id !== pointer || (phase !== "pending" && phase !== "tracking")) return false;
      const along = Math.abs(x - startX);
      const across = Math.abs(y - startY);
      if (phase === "pending") {
        if (Math.max(along, across) < SLOP) return false;
        if (across > along * LOCK) { cancel(); return false; }
        phase = "tracking";
      }
      const delta = lastX - x;
      const dt = time - lastTime;
      if (dt > 0) {
        const sample = Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, delta / dt));
        velocity = dt > RELEASE_WINDOW ? 0 : sample * velocity < 0 ? sample : 0.65 * sample + 0.35 * velocity;
      }
      lastX = x;
      lastTime = time;
      const before = position;
      position = clamp(position + delta);
      if (position !== before + delta) velocity = 0;
      options.onFrame(position, velocity, phase);
      return true;
    },
    end(id: number, time: number): void {
      if (id !== pointer) return;
      pointer = null;
      if (phase === "tracking" && !options.reducedMotion() && time - lastTime <= RELEASE_WINDOW && Math.abs(velocity) >= 0.02) {
        // A release that would cross its target keeps its speed into the
        // settle; the landing was chosen from the projection.
        const projected = position + Math.sign(velocity) * flingDistance(velocity * 1000) / 1000;
        const landing = options.snapTarget(position, projected, velocity);
        if (landing !== null) {
          settle(position, landing, velocity);
          start();
        } else {
          phase = "inertia";
          start();
        }
      } else {
        const landing = options.snapTarget(position, position, 0);
        if (landing !== null && !options.reducedMotion()) {
          settle(position, landing, 0);
          start();
        } else {
          velocity = 0;
          phase = "idle";
          if (landing !== null) { position = clamp(landing); options.onFrame(position, 0, "idle"); }
        }
      }
    },
    wheel(delta: number, mode: "pixel" | "line" | "page", time: number): void {
      if (lastFrame !== null && time - lastFrame > GAP_KILL) cancel();
      lastFrame = time;
      const step = mode === "page" ? 320 : mode === "line" ? 40 : 0;
      if (mode !== "pixel" || Math.abs(delta) >= 30) {
        // A coarse wheel tick is a destination, retargeted on one spring with
        // its speed intact (the picker's click handling).
        const move = step * Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta) / (step || 1)));
        const projected = position + (mode === "pixel" ? delta : move);
        const landing = options.snapTarget(position, projected, 0);
        this.retarget(landing ?? projected);
        return;
      }
      cancel();
      position = clamp(position + delta);
      options.onFrame(position, 0, "idle");
    },
    tick(time: number): void {
      if (phase === "inertia" || phase === "settle") {
        if (frameTime === null) frameTime = time;
        return;
      }
      lastFrame = time;
    },
  };
};

export type Engine = ReturnType<typeof createEngine>;
export { flingDistance };
