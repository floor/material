// Independent test references. Never import the generator, Sass or production
// spring solver here. The ratio/stiffness pairs come from ExpressiveMotionTokens
// and StandardMotionTokens at 919e948e. Durations and CSS sampling describe
// the reviewed web paths (26 December 2026). Both schemes share effects.
const roles = {
  "fast-spatial": [425, 0.6, 800],
  "default-spatial": [450, 0.8, 380],
  "slow-spatial": [625, 0.8, 200],
  "standard-fast-spatial": [250, 0.9, 1400],
  "standard-default-spatial": [325, 0.9, 700],
  "standard-slow-spatial": [500, 0.9, 300],
  "fast-effects": [175, 1, 3800],
  "default-effects": [250, 1, 1600],
  "slow-effects": [350, 1, 800],
} as const;

type Role = keyof typeof roles;

export interface Curve {
  duration: number;
  /** Normalized progress at elapsed milliseconds after the delay. */
  at(ms: number): number;
  /** Maximum progress from rest. A moving start has no such cap. */
  peak?: number;
}

// Closed-form unit step, including the critically damped limit b -> 0.
// Velocity is signed in fractions of the new displacement per second.
export function physicalSpring(role: Role, velocity = 0): Curve {
  const [duration, damping, stiffness] = roles[role];
  const a = damping * Math.sqrt(stiffness);
  const b = Math.sqrt(stiffness * (1 - damping ** 2));
  return {
    duration,
    peak: velocity ? undefined : b ? 1 + Math.exp(-a * Math.PI / b) : 1,
    at(ms) {
      const t = ms / 1000;
      const sine = b ? Math.sin(b * t) / b : t;
      return 1 - Math.exp(-a * t) * (Math.cos(b * t) + (a - velocity) * sine);
    },
  };
}

// The browser interpolates 25 equally spaced, three-decimal stops. Clamp
// authored stops before interpolation only for an explicitly bounded curve.
// Physical constraints such as min-width apply afterwards, in compare().
export function cssSpring(role: Role, bounded = false): Curve {
  const spring = physicalSpring(role);
  const stops = Array.from({ length: 25 }, (_, i) => {
    const value = i === 24 ? 1 : Math.round(spring.at(i * spring.duration / 24) * 1000) / 1000;
    return bounded ? Math.min(value, 1) : value;
  });
  return {
    duration: spring.duration,
    peak: Math.max(...stops),
    at(ms) {
      const position = Math.min(24, Math.max(0, ms * 24 / spring.duration));
      const i = Math.min(23, Math.floor(position));
      return stops[i]! + (stops[i + 1]! - stops[i]!) * (position - i);
    },
  };
}

// CSS Transitions §3. Apply this factor to the full duration, restart the
// easing at zero and use the measured edge at the interruption as the origin.
export function reverseFactor(progress: number, previous = 1): number {
  return Math.min(1, Math.abs(progress * previous + 1 - previous));
}

// Drawer sections use cubic-bezier(.3, 0, 0, 1). Invert time, then read y.
export const emphasized: Curve = {
  duration: 250,
  peak: 1,
  at(ms) {
    const x = ms / 250;
    if (x <= 0 || x >= 1) return x <= 0 ? 0 : 1;
    let lo = 0, hi = 1;
    for (let i = 0; i < 28; i++) {
      const u = (lo + hi) / 2;
      if (0.9 * u * (1 - u) ** 2 + u ** 3 < x) lo = u;
      else hi = u;
    }
    return lo ** 2 * (3 - 2 * lo);
  },
};
