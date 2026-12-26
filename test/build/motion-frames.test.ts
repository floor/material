import { describe, expect, test } from "bun:test";
import { compare, type Expected, type Trace } from "../../browser-checks/motion/compare";
import { cssSpring, emphasized, physicalSpring, reverseFactor } from "../../browser-checks/motion/reference";

// Measured in Chromium 161.0.8219.4 at fee8e4c18 and 02f853edb. Seek the
// transitions together every 16 ms, then at the exact end. Preserve the bad
// samples even after the faulty components disappear from the checkout.
function recording(from: number, to: number, duration: number, values: number[]): Trace {
  return {
    before: from, sync: from, final: to,
    frames: values.map((value, i) => ({ time: Math.min(i * 16, duration), value })),
  };
}

describe("recorded motion regressions", () => {
  test("sheet opening to a 212 px peek in a 920 px viewport, natural height 640 px", () => {
    const expected = { from: 920, to: 708, curve: cssSpring("default-spatial"), endTolerance: 0.5 };
    const original = recording(920, 708, 450, [
      920, 889.963, 828.267, 750.323, 667.575, 633.186, 621.336, 625.689, 638.735, 655.262,
      671.772, 686.157, 697.45, 705.656, 711.16, 713.956, 715.253, 715.604, 715.242, 714.353,
      713.483, 712.618, 711.35, 710.694, 710.03, 709.33, 708.915, 708.485, 708.056, 708,
    ]);
    const repaired = recording(920, 708, 450, [
      920, 910.05, 889.613, 863.795, 836.384, 809.915, 785.872, 765.248, 748.831, 735.721,
      725.568, 718.015, 712.656, 709.015, 706.663, 705.498, 704.967, 704.82, 704.973, 705.334,
      705.696, 706.058, 706.584, 706.861, 707.143, 707.435, 707.616, 707.797, 707.977, 708,
    ]);
    expect(compare(original, expected)).toContainEqual(expect.objectContaining({ kind: "peak", time: 96 }));
    expect(compare(repaired, expected)).toEqual([]);
    expect(compare(repaired, { ...expected, to: 280 }).some(f => f.kind === "end")).toBe(true);
  });

  test("48 px label with a 12em cap stays wide while the reference is closing", () => {
    const expected: Expected = { from: 48, to: 0, curve: cssSpring("fast-spatial"), bounds: [0, Infinity] };
    const original = recording(48, 0, 425, [
      48, 48, 48, 48, 48, 25.766, 3.281, 0, 0, 0, 0, 0, 0, 0, 0, 0.172, 1.219, 1.594,
      1.672, 1.438, 0.922, 0.578, 0.234, 0.031, 0, 0, 0, 0,
    ]);
    const repaired = recording(48, 0, 425, [
      48, 43.563, 34.531, 24.063, 14.328, 6.438, 0.813, 0, 0, 0, 0, 0, 0, 0, 0, 0.031,
      0.297, 0.391, 0.406, 0.359, 0.219, 0.141, 0.047, 0, 0, 0, 0, 0,
    ]);
    expect(compare(original, expected)).toContainEqual(expect.objectContaining({ kind: "path", time: 64 }));
    expect(compare(repaired, expected)).toEqual([]);
  });

  test("drawer with a second transform exposes just 15 px at a panel height of 76 px", () => {
    const expected = { from: 168, to: 0, curve: emphasized };
    const original = recording(168, 0, 250, [
      168, 158.123, 116.139, 47.032, 15.372, 5.589, 2.138, 0.819, 0.3, 0.102, 0.031, 0.008, 0.001, 0, 0, 0, 0,
    ]);
    const repaired = recording(168, 0, 250, [
      168, 164.641, 148.547, 109.906, 75.703, 54.031, 39.219, 28.484, 20.422, 14.297, 9.641, 6.125,
      3.563, 1.766, 0.641, 0.078, 0,
    ]);
    expect(compare(original, expected)).toContainEqual(expect.objectContaining({ kind: "path", time: 64 }));
    expect(compare(repaired, expected)).toEqual([]);
  });
});

test("reverse the real label close at 48 ms and shorten the new transition", () => {
  const curve = cssSpring("fast-spatial");
  const until = 48;
  const from = 24.0625;
  const close = recording(48, from, until, [48, 43.563, 34.531, from]);
  expect(compare(close, { from: 48, to: 0, curve, until })).toEqual([]);
  const factor = reverseFactor(curve.at(until));
  expect(425 * factor).toBeCloseTo(211.869, 3);
  const reopened = recording(from, 48, 211.869, [
    from, 30.797, 40.906, 47.625, 48, 48, 48, 48, 47.844, 47.781, 47.875, 47.969, 48, 48, 48,
  ]);
  const expected: Expected = { from, to: 48, curve, factor, bounds: [0, 48] };
  expect(compare(reopened, expected)).toEqual([]);
  expect(compare({ ...reopened, final: 0 }, expected)[0]?.kind).toBe("end");
  expect(reverseFactor(0.25, 0.5)).toBeCloseTo(0.625);
});

describe("bounded spring return", () => {
  // 300 px makes the 0.9% return larger than layout tolerance.
  const expected: Expected = { from: 300, to: 0, curve: cssSpring("fast-spatial"), bounds: [0, Infinity] };
  const returning = recording(300, 0, 425, [
    300, 272.35, 215.85, 150.45, 89.64, 40.27, 5.1, 0, 0, 0, 0, 0, 0, 0, 0,
    0.27, 1.84, 2.45, 2.62, 2.26, 1.47, 0.9, 0.38, 0.08, 0, 0, 0, 0,
  ]);
  const pinned = { ...returning, frames: returning.frames.map(f => f.time >= 112 ? { ...f, value: 0 } : f) };

  test("may hit zero early but must come back inside the range", () => {
    expect(compare(returning, expected)).toEqual([]);
    expect(compare(pinned, expected)).toContainEqual(expect.objectContaining({ kind: "plateau", time: 288 }));
  });

  test("a live return one frame late is valid, a pinned edge is still caught", () => {
    const lag = (trace: Trace): Trace => ({
      ...trace, live: true,
      frames: trace.frames.map(({ time }, i) => ({
        time, wall: time, value: trace.frames[Math.max(0, i - 1)]!.value,
      })),
    });
    expect(compare(lag(returning), expected)).toEqual([]);
    expect(compare(lag(pinned), expected)).toContainEqual(expect.objectContaining({ kind: "plateau", time: 272 }));
  });
});

const linear = { duration: 96, at: (ms: number) => ms / 96, peak: 1 };
const path = { from: 0, to: 96, curve: linear };
const trace = recording(0, 96, 96, [0, 16, 32, 48, 64, 80, 96]);

test("missing and invalid samples cannot hide motion", () => {
  for (const skip of [0, 3, 6]) {
    expect(compare({ ...trace, frames: trace.frames.filter((_, i) => i !== skip) }, path)[0]?.kind).toBe("gap");
  }
  expect(compare({ ...trace, before: NaN }, path)[0]?.kind).toBe("invalid");
  expect(compare({ ...trace, frames: [{ time: 0, value: NaN }] }, path)[0]?.kind).toBe("invalid");
  expect(compare({ ...trace, before: 12 }, path)[0]?.kind).toBe("start");
  expect(compare({ ...trace, sync: 48 }, path)[0]?.kind).toBe("jump");
  const early = recording(0, 96, 96, [0, 16, 32, 96, 96, 96, 96]);
  expect(compare(early, path).some(f => f.kind === "plateau")).toBe(true);
});

test("live samples allow adjacent frame timing, with two independently advancing clocks", () => {
  const frames = trace.frames.map(f => ({ ...f, wall: f.time }));
  const live = { ...trace, live: true, frames };
  expect(compare(live, path)).toEqual([]);
  const late = frames.map(f => f.time === 32 ? { ...f, value: 48 } : f);
  expect(compare({ ...live, frames: late }, path)).toEqual([]);
  expect(compare({ ...trace, frames: late }, path)[0]?.kind).toBe("path");
  expect(compare({ ...live, frames: frames.slice(3) }, path)[0]?.kind).toBe("gap");
  const gap = frames.filter(f => f.time < 32 || f.time > 48);
  expect(compare({ ...live, frames: gap }, path)[0]?.kind).toBe("gap");
  expect(compare({ ...live, frames: trace.frames }, path)[0]?.kind).toBe("clock");
  expect(compare({ ...live, frames: frames.slice(0, 3) }, path)[0]?.kind).toBe("gap");
  for (const clock of ["time", "wall"]) {
    const stuck = frames.map(f => ({ ...f, [clock]: 0 }));
    expect(compare({ ...live, frames: stuck }, path)[0]?.kind).toBe("clock");
  }
});

test("delay counts towards animation time and reduction settles synchronously", () => {
  const delayed = recording(0, 96, 128, [0, 0, 0, 16, 32, 48, 64, 80, 96]);
  expect(compare(delayed, { ...path, delay: 32 })).toEqual([]);
  const reduced = { ...path, reduced: true };
  expect(compare({ ...trace, frames: [], sync: 96 }, reduced)).toEqual([]);
  expect(compare(trace, reduced).map(f => f.kind)).toEqual(["jump", "reduced"]);
});

test("opacity uses alpha tolerance and no overshoot", () => {
  const expected = { from: 0, to: 1, opacity: true, curve: linear };
  const fade = recording(0, 1, 96, [0, 0.17, 0.33, 0.5, 0.67, 0.83, 1]);
  expect(compare(fade, expected)).toEqual([]);
  const off = recording(0, 1, 96, [0, 0.17, 0.33, 0.52, 0.67, 0.83, 1.03]);
  expect(compare(off, expected).map(f => f.kind)).toEqual(["path", "path", "peak"]);
  const clipped = fade.frames.map(f => f.time === 96 ? { ...f, authored: 1.12 } : f);
  expect(compare({ ...fade, frames: clipped }, expected)[0]?.actual).toBe(1.12);
});

test("physical motion keeps signed velocity independently of the CSS samples", () => {
  const moving = physicalSpring("fast-spatial", -8);
  expect(moving.peak).toBeUndefined();
  expect(moving.at(1)).toBeLessThan(0);
  expect(cssSpring("fast-spatial", true).peak).toBe(1);
});

test("independent 48 ms samples and first 90% crossings from the 1 ms motion audit", () => {
  for (const [role, duration, physical, sampled, crossing, peak] of [
    ["fast-spatial", 425, 0.49981311, 0.49851529, 84, 1.094],
    ["default-spatial", 450, 0.26376888, 0.26512, 154, 1.015],
    ["slow-spatial", 625, 0.15970753, 0.1622432, 212, 1.015],
    ["standard-fast-spatial", 250, 0.56996687, 0.567216, 92, 1.001],
    ["standard-default-spatial", 325, 0.38261994, 0.38115692, 130, 1.002],
    ["standard-slow-spatial", 500, 0.21116975, 0.21256, 198, 1.002],
    ["fast-effects", 175, 0.79463118, 0.79238286, 64, 1],
    ["default-effects", 250, 0.57190767, 0.56896, 98, 1],
    ["slow-effects", 350, 0.39345828, 0.3918, 139, 1],
  ] as const) {
    const css = cssSpring(role);
    expect(css.duration).toBe(duration);
    expect(css.peak).toBe(peak);
    expect(physicalSpring(role).at(48)).toBeCloseTo(physical, 7);
    expect(css.at(48)).toBeCloseTo(sampled, 7);
    expect(css.at(crossing - 1)).toBeLessThan(0.9);
    expect(css.at(crossing)).toBeGreaterThanOrEqual(0.9);
  }
});
