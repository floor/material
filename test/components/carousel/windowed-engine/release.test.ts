import { describe, expect, test } from "bun:test";
import { FLING_SPEED, flingDistance, release } from "../../../../src/components/carousel/engine/release";

describe("carousel release motion (pure closed-form)", () => {
  test("throw: starts at the hand's exact speed (within 1%), only slows, monotone, exact end at T = 3 * gap / speed", () => {
    for (const [position, velocity, landing] of [
      [200, 500, 286],
      [200, 700, 286],
      [200, 1000, 286],
      [200, 2000, 858],
      [572, -800, 286],
      [858, -1500, 286],
    ] as const) {
      const m = release({ position, velocity, landing, end: 2000 });
      const gap = Math.abs(landing - position);
      const expectedT = (3 * gap) / Math.abs(velocity);
      expect(m.kind).toBe("throw");
      expect(m.duration).toBeCloseTo(expectedT, 9);
      expect(m.at(0)).toBe(position);
      expect(m.at(-1)).toBe(position);
      expect(m.at(m.duration)).toBe(landing);
      expect(m.at(m.duration + 5)).toBe(landing);

      const dt = 1e-6;
      const startSpeed = (m.at(dt) - m.at(0)) / dt;
      expect(Math.abs(startSpeed - velocity) / Math.abs(velocity)).toBeLessThan(0.01);

      const dir = Math.sign(landing - position);
      let prevX: number = position;
      let prevSpeed = Math.abs(velocity) * 1.0001;
      const steps = 100;
      for (let i = 1; i <= steps; i++) {
        const t = (m.duration * i) / steps;
        const x = m.at(t);
        expect((x - prevX) * dir).toBeGreaterThanOrEqual(0);
        const instSpeed = Math.abs((m.at(Math.min(m.duration, t + dt)) - m.at(Math.max(0, t - dt))) / (2 * dt));
        expect(instSpeed).toBeLessThanOrEqual(prevSpeed + 1e-4);
        prevX = x;
        prevSpeed = instSpeed;
      }
    }
  });

  test("throw vs settle boundary: 3 * gap / speed <= 2.0 s", () => {
    // At 1000 px/s, 3 * gap / 1000 <= 2.0 => gap <= 666.67
    expect(release({ position: 0, velocity: 1000, landing: 666, end: 2000 }).kind).toBe("throw");
    expect(release({ position: 0, velocity: 1000, landing: 667, end: 2000 }).kind).toBe("settle");
    // Below fling threshold (400 px/s) always settles
    expect(release({ position: 0, velocity: FLING_SPEED - 1, landing: 50, end: 2000 }).kind).toBe("settle");
    // Reversed velocity (moving away from landing) always settles
    expect(release({ position: 100, velocity: -1000, landing: 286, end: 2000 }).kind).toBe("settle");
    expect(release({ position: 286, velocity: 1000, landing: 100, end: 2000 }).kind).toBe("settle");
  });

  test("settle: critically damped spring (omega 20), start speed matches hand to 1%, monotone towards slot, <= 1 s inside one slide", () => {
    for (const [position, velocity, landing] of [
      [126, 0, 0],
      [126, -15, 0],
      [260, -250, 0],
      [240, 200, 286],
      [0, 1000, 700], // 3 * 700 / 1000 = 2.1 > 2.0 => settle
      [200, -600, 286], // reversed => settle
    ] as const) {
      const m = release({ position, velocity, landing, end: 2000 });
      expect(m.kind).toBe("settle");
      expect(m.duration).toBeGreaterThan(0);
      expect(m.duration).toBeLessThanOrEqual(1);
      expect(m.at(0)).toBe(position);
      expect(m.at(m.duration)).toBe(landing);
      expect(m.at(m.duration + 1)).toBe(landing);

      const dt = 1e-6;
      const startSpeed = (m.at(dt) - m.at(0)) / dt;
      if (velocity === 0) {
        expect(Math.abs(startSpeed)).toBeLessThan(5);
      } else {
        expect(Math.abs(startSpeed - velocity) / Math.abs(velocity)).toBeLessThan(0.01);
      }

      // Just before duration, within 0.5 px and 5 px/s
      const nearEnd = Math.max(0, m.duration - 1e-4);
      expect(Math.abs(m.at(nearEnd) - landing)).toBeLessThanOrEqual(0.55);
      const endSpeed = Math.abs((m.at(nearEnd) - m.at(Math.max(0, nearEnd - dt))) / dt);
      expect(endSpeed).toBeLessThanOrEqual(5.5);

      // When velocity is 0 or towards landing with |v| <= 20 * gap, motion is monotone
      if (velocity * (landing - position) >= 0 && Math.abs(velocity) <= 20 * Math.abs(landing - position)) {
        const dir = Math.sign(landing - position);
        let prev: number = position;
        for (let i = 1; i <= 80; i++) {
          const x = m.at((m.duration * i) / 80);
          expect((x - prev) * dir).toBeGreaterThanOrEqual(-1e-9);
          prev = x;
        }
      }
    }
  });

  test("settle: natural rest is <= 1 s from any start inside one slide", () => {
    const slideWidth = 760;
    for (const gap of [0, 1, 10, 50, 126, 260, 380, 572, slideWidth]) {
      for (const velocity of [-2000, -1000, -400, -200, -15, 0, 15, 200, 399]) {
        const m = release({ position: slideWidth - gap, velocity, landing: slideWidth, end: slideWidth * 4 });
        expect(m.kind).toBe("settle");
        expect(m.duration).toBeLessThanOrEqual(1);
        expect(m.at(m.duration)).toBe(slideWidth);
      }
    }
  });

  test("free: under fling threshold stays where it is; above threshold decays symmetrically in both directions and clamps at ends", () => {
    const held = release({ position: 200, velocity: 0, landing: null, end: 2000 });
    expect(held.kind).toBe("free");
    expect(held.duration).toBe(0);
    expect(held.at(0)).toBe(200);
    expect(held.at(1)).toBe(200);

    const slow = release({ position: 200, velocity: -350, landing: null, end: 2000 });
    expect(slow.kind).toBe("free");
    expect(slow.duration).toBe(0);
    expect(slow.at(0.5)).toBe(200);

    const forward = release({ position: 500, velocity: 1200, landing: null, end: 2000 });
    const backward = release({ position: 500, velocity: -1200, landing: null, end: 2000 });
    expect(forward.kind).toBe("free");
    expect(backward.kind).toBe("free");
    expect(forward.duration).toBeCloseTo(backward.duration, 9);

    const forwardTravel = forward.at(forward.duration) - 500;
    const backwardTravel = 500 - backward.at(backward.duration);
    expect(forwardTravel).toBeGreaterThan(200);
    expect(forwardTravel).toBeCloseTo(backwardTravel, 9);

    const dt = 1e-5;
    expect(Math.abs((forward.at(dt) - forward.at(0)) / dt - 1200) / 1200).toBeLessThan(0.01);
    expect(Math.abs((backward.at(dt) - backward.at(0)) / dt - -1200) / 1200).toBeLessThan(0.01);

    // Clamped at 0 and end
    const hitZero = release({ position: 80, velocity: -1200, landing: null, end: 2000 });
    expect(hitZero.at(hitZero.duration)).toBe(0);
    expect(hitZero.duration).toBeLessThan(backward.duration);

    const hitEnd = release({ position: 1920, velocity: 1200, landing: null, end: 2000 });
    expect(hitEnd.at(hitEnd.duration)).toBe(2000);
    expect(hitEnd.duration).toBeLessThan(forward.duration);
  });

  test("closed-form and finite for 0, tiny, huge, negative and reversed inputs", () => {
    const positions = [0, -0, 1e-12, -1e-12, 100, -100, 1e6, 1e100, 1e300, -1e300];
    const velocities = [0, -0, 1e-15, -1e-15, 1, -1, 399, 400, -400, 1200, -1200, 1e9, -1e9, 1e200, -1e200, 1e300, -1e300];
    const landings: Array<number | null> = [null, 0, -0, 1e-12, 286, -286, 1e6, 1e300, -1e300];
    const ends = [0, -100, 1e-9, 1000, 1e100, 1e300];
    const times = [-10, 0, 1e-9, 0.016, 0.1, 0.5, 1, 2, 100, 1e100];

    for (const position of positions) {
      for (const velocity of velocities) {
        for (const landing of landings) {
          const end = ends[(Math.abs(Math.trunc(position)) + Math.abs(Math.trunc(velocity))) % ends.length]!;
          const m = release({ position, velocity, landing, end });
          expect(Number.isFinite(m.duration)).toBe(true);
          expect(m.duration).toBeGreaterThanOrEqual(0);
          for (const t of times) {
            const x = m.at(t);
            expect(Number.isFinite(x)).toBe(true);
            // Frame-rate independent: calling at(t) repeatedly returns the exact same value
            expect(m.at(t)).toBe(x);
          }
        }
      }
    }
    expect(Number.isFinite(flingDistance(0))).toBe(true);
    expect(Number.isFinite(flingDistance(1e300))).toBe(true);
  });
});
