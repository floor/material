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

export type Phase = "idle" | "pending" | "tracking" | "decay" | "settle";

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
const MAX_VELOCITY = 8000; // px/s
// The picker's throw window: a release lands near where a 150 ms decay at the
// hand's speed ends.
const THROW = 0.15; // s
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
  let decayTau = 0;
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
    decayTau = 0;
    frameTime = null;
    pointer = null;
    phase = "idle";
  };
  const settle = (from: number, to: number, v0: number): void => {
    target = to;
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
  let frameQueued = false;
  const schedule = (): void => {
    if (frameQueued) return;
    frameQueued = true;
    requestAnimationFrame((time) => {
      frameQueued = false;
      frame(time);
    });
  };
  const frame = (time: number): void => {
    const active = phase === "decay" || phase === "settle";
    if (!active) return;
    if (frameTime === null) {
      frameTime = time;
      schedule();
      return;
    }
    const dt = Math.min(0.05, (time - frameTime) / 1000);
    frameTime = time;
    if (phase === "decay") {
      // The decay whose first speed is the hand's: it only loses speed.
      const offset = position - target;
      position = target + offset * Math.exp(-dt / decayTau);
      velocity = (target - position) / decayTau;
      const { value, laps } = fold(position);
      if (laps !== 0 && options.lap) {
        // Keep the remaining distance: the target moves with the folded position.
        position = value;
        target -= laps * options.lap;
      }
      if (Math.abs(target - position) < 1.5) settle(position, target, velocity);
    } else {
      stepSettle(dt);
    }
    options.onFrame(position, velocity, phase);
    if (phase === "decay" || phase === "settle") schedule();
  };
  const start = (): void => {
    if (frameTime === null) schedule();
  };
  return {
    get position() { return position; },
    get velocity() { return velocity; },
    get phase() { return phase; },
    /** Where a running settle is heading; the position when idle. */
    get destination() { return phase === "settle" || phase === "decay" ? target : position; },
    get active() { return phase === "decay" || phase === "settle"; },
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
      if (phase === "decay" || phase === "settle") settle(position, clamp(to), v);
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
        const sample = Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, (delta / dt) * 1000));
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
    end(id: number, time: number, release?: number): void {
      if (id !== pointer) return;
      pointer = null;
      const given = Number.isFinite(release);
      const hand = given ? (release as number) : velocity;
      // The caller measures the hand on the handler clock; its release does
      // not need the event-timestamp window, only a speed.
      const live = given ? Math.abs(hand) >= 20 : time - lastTime <= RELEASE_WINDOW && Math.abs(velocity) >= 20;
      if (phase === "tracking" && !options.reducedMotion() && live) {
        // The picker's throw: land near where a 150 ms decay at the hand's
        // speed ends, then decay with the hand's speed as its first speed.
        velocity = hand;
        const projected = position + hand * THROW;
        const landing = options.snapTarget(position, projected, hand);
        if (landing === null) {
          velocity = 0;
          phase = "idle";
        } else {
          const snapped = clamp(landing);
          const distance = snapped - position;
          const tau = Math.abs(hand) > 0 ? Math.abs(distance) / Math.abs(hand) : 0;
          if (Math.abs(distance) < 0.5) {
            position = snapped;
            velocity = 0;
            phase = "idle";
            options.onFrame(position, 0, "idle");
          } else if (tau >= 0.04 && tau <= 0.7) {
            target = snapped;
            decayTau = tau;
            frameTime = null;
            phase = "decay";
            start();
          } else {
            // A spring from far away would speed the hand up: take the nearer
            // legal point, or stay.
            const nearer = options.snapTarget(position, position, 0);
            const reach = (2 * Math.abs(hand)) / Math.max(options.omega(), 1e-6);
            const to = nearer === null || Math.abs(nearer - position) > reach ? position : clamp(nearer);
            settle(position, to, hand);
            start();
          }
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
        // its speed intact (the picker's click handling). The direction is
        // passed as a fling-speed velocity so a landing that needs a target
        // advances instead of rounding back to the slot under the finger.
        const move = step * Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta) / (step || 1)));
        const projected = position + (mode === "pixel" ? delta : move);
        const landing = options.snapTarget(position, projected, Math.sign(delta) * 500);
        this.retarget(landing ?? projected);
        return;
      }
      cancel();
      position = clamp(position + delta);
      options.onFrame(position, 0, "idle");
    },
    tick(time: number): void {
      if (phase === "decay" || phase === "settle") {
        if (frameTime === null) frameTime = time;
        return;
      }
      lastFrame = time;
    },
  };
};

export type Engine = ReturnType<typeof createEngine>;
export { flingDistance };
