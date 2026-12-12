// src/core/scroll/release.ts
//
// The motion of a release, as pure functions of time: no frame, no element.

/** Where the strip is at `t` seconds, and when it is there for good. */
export interface ReleaseMotion {
  kind: "throw" | "settle" | "free";
  duration: number;
  at: (t: number) => number;
}

export interface ReleaseInput {
  position: number;
  /** px/s, positive towards the end of the strip */
  velocity: number;
  /** The stop to land on, or null to coast freely */
  landing: number | null;
  /** Where it can go: an endless strip has infinite ends */
  start?: number;
  end: number;
}

/** A release at this speed or faster (px/s) is a throw. */
export const FLING_SPEED = 400;
/** A throw that would take longer than this (s) settles on a spring instead. */
const LONGEST_THROW = 2;
/** The settling spring, critically damped (rad/s) */
export const SETTLE_RATE = 20;
/** Within this distance (px) and speed (px/s) of its stop a spring is at rest. */
export const REST_DISTANCE = 0.5;
export const REST_SPEED = 5;

const FLING_RATE = Math.log(0.78) / Math.log(0.9);
const FLING_DECELERATION = 0.015 * 9.80665 * 39.37 * 160 * 0.84;

/**
 * How far Compose's spline decay carries a speed, at unit density.
 * `friction` scales the deceleration (1 = carousel pages; >1 = tighter row stops).
 */
export const flingDistance = (velocity: number, friction = 1): number => {
  const speed = Math.abs(velocity);
  if (!(speed > 0)) return 0;
  const decel = FLING_DECELERATION * friction;
  const raw = decel * Math.exp((FLING_RATE / (FLING_RATE - 1)) * Math.log((0.35 * speed) / decel));
  return Number.isFinite(raw) && raw < 1e150 ? raw : 1e150;
};

/**
 * The curve of a throw towards its stop: it starts at the hand's speed, only
 * loses speed and reaches the stop at rest. This is the one place that curve
 * lives. Another curve replaces this function.
 */
export const towardSnap = (position: number, landing: number, speed: number): { duration: number; at: (t: number) => number } => {
  const delta = landing - position;
  const duration = (3 * Math.abs(delta)) / speed;
  return { duration, at: (t) => landing - delta * (1 - t / duration) ** 3 };
};

/** Coasting on an exponential decay, up to the end of the strip. */
const coast = (position: number, velocity: number, start: number, end: number): ReleaseMotion => {
  const speed = Math.abs(velocity);
  const low = Math.min(start, end, position);
  const high = Math.max(start, end, position);
  const room = velocity > 0 ? high - position : velocity < 0 ? position - low : 0;
  if (speed < FLING_SPEED || !(room > 0)) return { kind: "free", duration: 0, at: () => position };
  const distance = flingDistance(speed);
  const tau = distance / speed;
  const restDistance = distance * (1 - 20 / speed);
  const hitsEnd = room < restDistance;
  const duration = tau * (hitsEnd ? -Math.log1p(-room / distance) : Math.log(speed / 20));
  const final = hitsEnd ? (velocity > 0 ? high : low) : position + Math.sign(velocity) * restDistance;
  return {
    kind: "free",
    duration: Number.isFinite(duration) ? duration : 0,
    at: (t) => !(t > 0) ? position : t >= duration ? final
      : Math.min(high, Math.max(low, position - Math.sign(velocity) * distance * Math.expm1(-t / tau))),
  };
};

/** Compose's spring without bounce, from the hand's speed. */
const settle = (position: number, velocity: number, landing: number): ReleaseMotion => {
  const offset = position - landing;
  const carry = velocity + SETTLE_RATE * offset;
  const sample = (t: number): [number, number] => {
    const decay = Math.exp(-SETTLE_RATE * t);
    const timed = t * decay;
    return [offset * decay + carry * timed, velocity * decay - carry * (SETTLE_RATE * timed)];
  };
  const rests = (t: number): boolean => {
    const [distance, speed] = sample(t);
    return Math.abs(distance) <= REST_DISTANCE && Math.abs(speed) <= REST_SPEED;
  };
  const turn = carry !== 0 && Number.isFinite(carry) ? Math.max(0, velocity / (SETTLE_RATE * carry)) : 0;
  let low = rests(turn) ? 0 : turn;
  let high = !Number.isFinite(offset) || !Number.isFinite(carry) || (rests(0) && rests(turn)) ? 0 : Math.max(low + 0.05, 1);
  while (high > 0 && high < 35 && !rests(high)) high *= 2;
  for (let i = 0; high > 0 && i < 32; i++) {
    if (rests((low + high) / 2)) high = (low + high) / 2;
    else low = (low + high) / 2;
  }
  return {
    kind: "settle",
    duration: high,
    at: (t) => !(t > 0) ? position : t >= high ? landing : landing + sample(t)[0],
  };
};

export const release = ({ position, velocity, landing, start = 0, end }: ReleaseInput): ReleaseMotion => {
  if (landing === null) return coast(position, velocity, start, end);
  const speed = Math.abs(velocity);
  const delta = landing - position;
  if (speed >= FLING_SPEED && delta !== 0 && Math.sign(delta) === Math.sign(velocity)) {
    const curve = towardSnap(position, landing, speed);
    if (curve.duration <= LONGEST_THROW) {
      return {
        kind: "throw",
        duration: curve.duration,
        at: (t) => !(t > 0) ? position : t >= curve.duration ? landing : curve.at(t),
      };
    }
  }
  return settle(position, velocity, landing);
};
