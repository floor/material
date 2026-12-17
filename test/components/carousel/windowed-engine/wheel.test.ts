// test/components/carousel/windowed-engine/wheel.test.ts
//
// Free strips follow pixel events immediately. Snapping strips project the
// turn in the engine before this path (see engine-parity/wheel.ts).
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { JSDOM } from "jsdom";
import { snapshotGlobals, restoreGlobals } from "../../../dom-globals";
import { createMotion } from "../../../../src/core/scroll/motion";
import { createInput } from "../../../../src/core/scroll/viewport";

let dom: JSDOM;
// bun test shares one global object across files: put the swapped realm back
// exactly as found, even if close() throws.
const GLOBALS = ["window", "document"] as const;
let saved: ReturnType<typeof snapshotGlobals>;
let now = 0;
let queue: Array<() => void> = [];
let timers = new Map<number, [due: number, run: () => void]>();
beforeEach(() => {
  saved = snapshotGlobals(GLOBALS);
  dom = new JSDOM("<!DOCTYPE html><div id=strip><p>A slide</p></div>");
  Object.assign(globalThis, { window: dom.window, document: dom.window.document });
  now = 0;
  queue = [];
  timers = new Map();
  let ids = 0;
  dom.window.setTimeout = ((run: () => void, delay = 0) => { timers.set(++ids, [now + delay, run]); return ids; }) as never;
  dom.window.clearTimeout = ((id: number) => { timers.delete(id); }) as never;
  Object.defineProperty(dom.window.performance, "now", { value: () => now });
  dom.window.requestAnimationFrame = (run) => queue.push(() => run(now));
  dom.window.cancelAnimationFrame = () => { queue = []; };
});
afterEach(() => {
  try {
    dom.window.close();
  } finally {
    restoreGlobals(saved);
  }
});

const PITCH = 287;
type Wheel = [t: number, delta: number];
interface Strip { sign?: number; axis?: "x" | "y"; bounds?: [number, number] | null; mode?: number; shift?: boolean; start?: number; between?: (at: { core: ReturnType<typeof createMotion>; input: ReturnType<typeof createInput> }) => void }
/** The strip after each event, with a frame every ms between them and for a second after. */
const turn = (events: readonly Wheel[], { sign = 1, axis = "x", bounds = null, mode = 0, shift = false, start = 0, between }: Strip = {}) => {
  const viewport = dom.window.document.querySelector("#strip") as unknown as HTMLElement;
  const clicks: number[] = [];
  const released: number[] = [];
  const core = createMotion({ bounds: () => bounds, reducedMotion: () => false, connected: () => true, onFrame: () => {}, onRest: () => {} });
  core.jump(start);
  const input = createInput({
    viewport, core, axis, sign: () => sign, takes: () => true, onPress: () => {}, onCatch: () => {}, onDrag: () => {}, onRelease: () => { released.push(now); },
    onWheel: () => true, onCross: () => {},
    onTurn: (travel) => {
      clicks.push(travel);
      core.moveTo((Math.floor(core.position() / PITCH) + Math.sign(travel)) * PITCH);
    },
  });
  const steps: Array<{ t: number; delta: number; before: number; at: number }> = [];
  let frame = events[0]![0];
  const until = (t: number): void => {
    for (; frame <= t; frame++) {
      now = frame;
      for (const [id, [due, run]] of [...timers]) if (due <= now) { timers.delete(id); run(); }
      if (frame % 16) continue;
      const due = queue;
      queue = [];
      due.forEach((run) => run());
    }
  };
  for (const [t, delta] of events) {
    until(t - 1);
    now = t;
    const event = new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: axis === "x" ? delta : 0, deltaY: axis === "y" ? delta : 0, deltaMode: mode, shiftKey: shift });
    Object.defineProperty(event, "timeStamp", { value: t });
    const before = core.position();
    viewport.firstElementChild!.dispatchEvent(event);
    steps.push({ t, delta, before, at: core.position() });
    if (steps.length === 1) between?.({ core, input });
  }
  const last = core.position();
  until(events[events.length - 1]![0] + 1000);
  input.destroy();
  return { steps, clicks, released, last, core };
};
const sum = (events: readonly Wheel[]): number => events.reduce((total, [, delta]) => total + delta, 0);

/** A ramp to a peak and a momentum tail, one event each interval. */
const swipe = ({ dt = 16, peak = 80, ramp = 160, tail = 750, at = 0 } = {}): Wheel[] => {
  const out: Wheel[] = [];
  for (let t = dt; t <= ramp + tail; t += dt) {
    out.push([at + t, Math.max(1, Math.round(t <= ramp ? 2 + (peak - 2) * (t / ramp) : peak * Math.exp(-Math.log(peak) * (t - ramp) / tail)))]);
  }
  return out;
};
/** A recorded shape: a ramp over 240 ms, and a tail that ends as a square. */
const squared = (dt: number, tail: number): Wheel[] => {
  const up = Math.ceil(240 / dt), down = Math.ceil(tail / dt);
  return [...Array.from({ length: up + 1 }, (_, i) => Math.round(2 + 78 * i / up)), ...Array.from({ length: down }, (_, i) => Math.max(1, Math.round(80 * (1 - (i + 1) / down) ** 2)))]
    .map((delta, i): Wheel => [i * dt, delta]);
};
const turned = (events: Wheel[]): Wheel[] => events.map(([t, delta]) => [t, -delta]);

describe("a trackpad's gesture", () => {
  const streams: Array<[string, Wheel[]]> = [
    ...[8, 16, 24].map((dt): [string, Wheel[]] => [`a fast swipe, ${dt} ms apart`, swipe({ dt })]),
    ...[8, 16, 33].flatMap((dt) => [600, 900].map((tail): [string, Wheel[]] => [`${dt} ms apart, a tail of ${tail} ms`, squared(dt, tail)])),
    ["a slow swipe", swipe({ peak: 24, ramp: 240, tail: 600 })],
    ["deltas to both sides of 30 px", swipe({ peak: 40 }).map(([t, delta], i): Wheel => [t, Math.max(1, Math.round(delta * [1, 0.5, 1.4, 0.8, 0.6, 1.3][i % 6]!))])],
    ["turned round", [...swipe({}).filter(([t]) => t <= 420), ...turned(swipe({ at: 430 }))]],
    ["a second swipe in the tail of the first", [...swipe({}).filter(([t]) => t <= 500), ...swipe({ at: 560 })]],
  ];
  for (const [name, events] of streams) for (const [where, strip] of [
    ["left to right", {}], ["right to left", { sign: -1 }], ["down", { axis: "y" }], ["bounded", { bounds: [-1e6, 1e6] }],
  ] as Array<[string, Strip]>) test(`${name}, ${where}: each event moves the strip by its delta`, () => {
    const { steps, clicks, last } = turn(events, strip);
    for (const { t, delta, before, at } of steps) expect([t, at - before]).toEqual([t, (strip.sign ?? 1) * delta]);
    expect(clicks).toEqual([]);
    expect(last).toBe((strip.sign ?? 1) * sum(events));
  });
  test("at an end it stays there", () => {
    expect(turn(swipe({}), { bounds: [0, 500], start: 300 }).core.position()).toBe(500);
  });

  // A hard start still tracks every pixel on a free strip.
  const hard: Array<[string, number[]]> = [
    ["80, 160, 79, 53", [80, 160, 79, 53, 41, 30, 22, 15, 9, 5, 2, 1]], ["45, then 94", [45, 94, 150, 120, 20, 1]], ["37, then 1 px", [37, 1, 1]],
    ["40, 80, 120, then 90", [40, 80, 120, 90, 12]], ["60 eight times", [...Array(8).fill(60), 44, 30, 18, 9, 4, 1]], ["-55, then -120", [-55, -120, -20]],
    ["45, then back by 30", [45, -30, -3]],
  ];
  for (const [name, deltas] of hard) for (const dt of [8, 16, 33]) for (const [where, strip] of [["", {}], [", right to left", { sign: -1 }], [", down", { axis: "y" }]] as Array<[string, Strip]>) test(`a hard start, ${name}, ${dt} ms apart${where}: no event moves it by more than its delta, and no frame by anything`, () => {
    const { steps, last, released } = turn(deltas.map((delta, i): Wheel => [i * dt, delta]), { ...strip, start: 1000 });
    let at = 1000;
    for (const step of steps) {
      // Where the one before left it, so nothing moved between them.
      expect([step.t, step.before]).toEqual([step.t, at]);
      at += (strip.sign ?? 1) * step.delta;
      expect([step.t, step.at]).toEqual([step.t, at]);
    }
    expect(last).toBe(at);
    expect(released.length).toBe(1);
  });
});

describe("free scrolling", () => {
  for (const notch of [53, 100, 120, -100]) for (const [count, gap] of [[1, 0], [2, 16], [2, 40], [3, 12], [3, 40]] as const) test(`${count} turns of ${notch} px at ${gap} ms release once`, () => {
    const events = Array.from({ length: count }, (_, i): Wheel => [i * gap, notch]);
    const { steps, clicks, released, core } = turn(events, { start: 5740 });
    for (const { before, at } of steps) expect(at - before).toBe(notch);
    expect(clicks).toEqual([]);
    expect(released).toEqual([(count - 1) * gap + 120]);
    expect(core.position()).toBe(5740 + count * notch);
  });
  test("turns 150 ms apart are released separately", () => {
    const { released, core } = turn([0, 150, 300].map((t): Wheel => [t, 100]));
    expect(released).toEqual([120, 270, 420]);
    expect(core.position()).toBe(300);
  });
  test("two notches in one event, and one back", () => {
    const { steps, released } = turn([[0, 100], [20, 200], [40, 100], [60, -100]]);
    expect(steps.map(({ before, at }) => at - before)).toEqual([100, 200, 100, -100]);
    expect(released).toEqual([180]);
  });
  test("Shift and fractional pixels preserve distance", () => {
    expect(turn([[0, 100], [40, 100]], { shift: true }).last).toBe(200);
    expect(turn([[0, 90.909], [40, 90.908], [80, 181.818]]).last).toBeCloseTo(363.635);
  });
  test("what something else has moved since is left alone", () => {
    const { released, core } = turn([[0, 100], [400, 4]], { between: ({ core, input }) => { input.end(); core.jump(5000); } });
    expect(released).toEqual([520]);
    expect(core.position()).toBe(5004);
  });
  for (const mode of [1, 2]) test(`deltas in mode ${mode} are clicks whatever their size`, () => {
    const { clicks, released } = turn([[0, 3], [40, 3], [60, 1]], { mode });
    expect(clicks.length).toBe(3);
    expect(released).toEqual([]);
  });
});
