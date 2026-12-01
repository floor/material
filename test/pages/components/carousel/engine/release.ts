// test/pages/components/carousel/engine/release.ts
//
// The prototype and carousel share the release motion from 6ca5b9144.
// The production implementation lives in src/components/carousel/features.
// src/components/carousel/features/release.ts

export type ReleaseKind = "throw" | "settle" | "free";
export interface ReleaseInput {
  position: number;
  velocity: number;
  landing: number | null;
  end: number;
}
export interface ReleaseMotion {
  kind: ReleaseKind;
  duration: number;
  at: (t: number) => number;
}

export const FLING_SPEED = 400;
const OMEGA = 20;
const FLING_RATE = Math.log(0.78) / Math.log(0.9);
const FLING_DECEL = 0.015 * 9.80665 * 39.37 * 160 * 0.84;

/** Compose's spline fling distance at unit density (CarouselDefaults -> PagerDefaults). */
export const flingDistance = (velocity: number): number => {
  const speed = Math.abs(velocity);
  if (!(speed > 0)) return 0;
  const raw = FLING_DECEL * Math.exp((FLING_RATE / (FLING_RATE - 1)) * Math.log((0.35 * speed) / FLING_DECEL));
  return Number.isFinite(raw) && raw < 1e150 ? raw : 1e150;
};

export const release = ({ position, velocity, landing, end }: ReleaseInput): ReleaseMotion => {
  const speed = Math.abs(velocity);
  // A finite strip's bounds clamp every release sample: a hand that leaves a
  // boundary still carries its speed into the first frames, and those frames
  // must paint at the bound, not past it. A loop passes MAX_SAFE_INTEGER as
  // its end and has no lower bound — its position folds at the lap — so only
  // a finite strip clamps.
  const finite = end < Number.MAX_SAFE_INTEGER;
  const bound = (x: number): number => (finite ? Math.min(end, Math.max(0, x)) : x);
  if (landing === null) {
    // A finite strip's free coast stops at either bound; a loop's has none.
    const lo = finite ? 0 : -Infinity, hi = finite ? end : Infinity;
    const room = velocity > 0 ? hi - position : velocity < 0 ? position - lo : 0;
    if (speed < FLING_SPEED || !(room > 0)) return { kind: "free", duration: 0, at: () => position };
    const distance = flingDistance(speed), tau = distance / speed;
    const restDistance = distance * (1 - 20 / speed), hitsEnd = room < restDistance;
    const duration = tau * (hitsEnd ? -Math.log1p(-room / distance) : Math.log(speed / 20));
    const finalX = hitsEnd ? (velocity > 0 ? hi : lo) : position + Math.sign(velocity) * restDistance;
    return {
      kind: "free",
      duration: Number.isFinite(duration) ? duration : 0,
      at: (t) => !(t > 0) ? position : t >= duration ? finalX
        : Math.min(hi, Math.max(lo, position - Math.sign(velocity) * distance * Math.expm1(-t / tau))),
    };
  }
  const delta = landing - position, gap = Math.abs(delta);
  if (speed >= FLING_SPEED && gap > 0 && Math.sign(delta) === Math.sign(velocity) && (3 * gap) / speed <= 2) {
    const duration = (3 * gap) / speed;
    return {
      kind: "throw",
      duration,
      at: (t) => {
        const x = !(t > 0) ? position : t >= duration ? landing : landing - delta * (1 - t / duration) ** 3;
        return bound(x);
      },
    };
  }
  const offset = position - landing, carry = velocity + OMEGA * offset;
  const sample = (t: number): [number, number] => {
    const d = Math.exp(-OMEGA * t), td = t * d;
    return [offset * d + carry * td, velocity * d - carry * (OMEGA * td)];
  };
  const rest = (t: number): boolean => {
    const [y, v] = sample(t);
    return Math.abs(y) <= 0.5 && Math.abs(v) <= 5;
  };
  const turn = carry !== 0 && Number.isFinite(carry) ? Math.max(0, velocity / (OMEGA * carry)) : 0;
  let lo = rest(turn) ? 0 : turn;
  let hi = !Number.isFinite(offset) || !Number.isFinite(carry) || (rest(0) && rest(turn)) ? 0 : Math.max(lo + 0.05, 1);
  while (hi > 0 && hi < 35 && !rest(hi)) hi *= 2;
  for (let i = 0; hi > 0 && i < 32; i++) if (rest((lo + hi) / 2)) hi = (lo + hi) / 2; else lo = (lo + hi) / 2;
  return {
    kind: "settle",
    duration: hi,
    // The strip's bounds clamp every sample: a hand that leaves a boundary
    // still carries its speed into the first frames of this settle, and those
    // frames must paint at the bound, not past it (the carousel clamps its
    // landing but not the spring's outward part).
    at: (t) => {
      const x = !(t > 0) ? position : t >= hi ? landing : landing + sample(t)[0];
      return bound(x);
    },
  };
};
