// test/pages/components/carousel/engine-parity/streams.ts
//
// Presses as events on one clock, for the base, the switch copy
// and the windowed engine to be driven by. `ref` is what the engine
// is held to: the base, or the copy that was tried. A departure that was ruled is
// in departures.ts, with both sides.

export interface Step {
  t: number;
  type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel" | "lostpointercapture" | "blur" | "hidden" | "click" | "dragstart" | "wheel" | "next";
  x: number;
  y?: number;
  buttons?: number;
  pointerType?: string;
  button?: number;
  isPrimary?: boolean;
  id?: number;
  on?: "field";
  /** When the handler runs; the event's own time without it */
  handled?: number;
  dx?: number;
  dy?: number;
}
export interface Stream {
  name: string;
  steps: Step[];
  ref: "base" | "copy" | "ruled";
  /** What is compared: every position, or the decisions alone, when the release starts at another event */
  compare: "positions" | "decisions";
  variant?: string;
  count?: number;
  loop?: boolean;
  rtl?: boolean;
  zoom?: number;
  /** Where the strip is at the press: pitches, or px */
  start?: number;
  startPx?: number;
}

const X = 525;
const Y = 100;
interface Flick { speed: number; angle?: number; dt?: number; n?: number; burst?: number; up?: number; from?: number; at?: number; pointerType?: string }
/** A press, samples `dt` apart at a speed (positive moves the strip forward), and a lift. */
export const flick = ({ speed, angle = 0, dt = 1000 / 60, n = 6, burst = 1, up = 4, from = X, at = 10, pointerType = "mouse" }: Flick): Step[] => {
  const tan = Math.tan(angle * Math.PI / 180);
  const steps: Step[] = [{ t: at, type: "pointerdown", x: from, y: Y, buttons: 1, pointerType }];
  let last = steps[0]!;
  for (let i = 1; i <= n; i++) for (let b = 1; b <= burst; b++) {
    // A burst is one frame's samples, delivered together.
    const share = (i - 1) + b / burst;
    const along = (speed * share * dt) / 1000;
    last = { t: at + i * dt + (b - burst) * 0.1, type: "pointermove", x: from - along, y: Y + Math.abs(along) * tan, buttons: 1, pointerType };
    steps.push(last);
  }
  return [...steps, { ...last, t: last.t + up, type: "pointerup", buttons: 0 }];
};
const shift = (steps: Step[], by: number): Step[] => steps.map((step) => ({ ...step, t: step.t + by }));
const lift = (steps: Step[]): Step[] => steps.slice(0, -1);
const last = (steps: Step[]): Step => steps[steps.length - 1]!;
const held = (speed: number): Step[] => lift(flick({ speed }));

const base = (name: string, steps: Step[], more: Partial<Stream> = {}): Stream => ({ name, steps, ref: "base", compare: "positions", ...more });

const speeds = [300, 500, 1000, 1500, 2500, 5000, 8000];
const straight = [1, -1].flatMap((way) => speeds.map((speed) => base(`straight ${way * speed}`, flick({ speed: way * speed }))));
const rates = [1000, 2500, 8000].flatMap((speed) => [
  base(`120 Hz ${speed}`, flick({ speed, dt: 1000 / 120, n: 10 })),
  base(`30 ms samples ${speed}`, flick({ speed, dt: 30, n: 4 })),
  base(`coalesced ${speed}`, flick({ speed, burst: 4, n: 4 })),
]);
const angles = [1000, 2500, 8000].flatMap((speed) => [
  ...[30, 45].map((angle) => base(`${angle} degrees ${speed}`, flick({ speed, angle }))),
]);
const touch = [
  ...[1000, 2500, 8000].map((speed) => base(`touch ${speed}`, flick({ speed, pointerType: "touch" }))),
];
const slow = [
  base("slow 100", flick({ speed: 100, n: 60 })),
  base("slow past half a slide", flick({ speed: 190, n: 60 })),
  base("held 150 ms before the lift", flick({ speed: 2500, up: 150 })),
  base("held 90 ms before the lift", flick({ speed: 2500, up: 90 })),
  base("turned back", [...lift(flick({ speed: 1500 })), ...flick({ speed: -1500, from: X - 150, at: 120, n: 8 }).slice(1)]),
];
const again = [
  base("caught in a throw and lifted", [...flick({ speed: 2500 }), ...flick({ speed: 0, n: 0, at: 260, up: 60 })]),
  base("caught in a throw and thrown on", [...flick({ speed: 2500 }), ...flick({ speed: 5000, at: 260 })]),
  base("caught in a throw and thrown back", [...flick({ speed: 2500 }), ...flick({ speed: -2500, at: 260 })]),
  base("pressed again with no lift", [...held(1000), ...flick({ speed: 2500, at: 260 })]),
  base("a lift that never comes, and nothing after", held(2500)),
];
const ends: Stream[] = [2000, 8000].flatMap((speed): Stream[] => {
  const steps = held(speed);
  const end = last(steps);
  const moved = { ...end, t: end.t + 20, x: end.x - speed * 0.02, buttons: 0 };
  return [
    { name: `a move with no button, then the lift, ${speed}`, steps: [...steps, { ...moved, type: "pointermove" }, { ...moved, t: moved.t + 7, type: "pointerup" }], ref: "base", compare: "decisions" },
    { name: `a move with no button where it was, then the lift, ${speed}`, steps: [...steps, { ...end, t: end.t + 6, buttons: 0 }, { ...end, t: end.t + 9, buttons: 0, type: "pointerup" }], ref: "base", compare: "decisions" },
    { name: `the capture lost first, ${speed}`, steps: [...steps, { ...moved, type: "lostpointercapture" }, { ...moved, type: "pointermove" }, { ...moved, t: moved.t + 7, type: "pointerup" }], ref: "base", compare: "decisions" },
    { name: `a blur, ${speed}`, steps: [...steps, { ...end, t: end.t + 8, type: "blur" }], ref: "copy", compare: "positions" },
    { name: `a hidden page, ${speed}`, steps: [...steps, { ...end, t: end.t + 8, type: "hidden" }], ref: "copy", compare: "positions" },
    { name: `a cancel, ${speed}`, steps: [...steps, { ...end, t: end.t + 8, type: "pointercancel" }], ref: "copy", compare: "positions" },
    { name: `no button 400 ms after, ${speed}`, steps: [...steps, { ...end, t: end.t + 400, buttons: 0 }], ref: "copy", compare: "positions" },
    { name: `a blur 400 ms after, ${speed}`, steps: [...steps, { ...end, t: end.t + 400, type: "blur" }], ref: "copy", compare: "positions" },
  ];
});
/** A drag, and an end that comes late and further on: its time after the last pressed move, and how far on. */
export const lateEnd = (late: number, by: number, first?: Step["type"]): Step[] => {
  const steps = held(2500);
  const end = last(steps);
  const moved = { ...end, t: end.t + late, x: end.x - by, buttons: 0 };
  return [...steps, ...(first ? [{ ...moved, type: first }] : []), { ...moved, type: "pointermove" }, { ...moved, t: moved.t + 7, type: "pointerup" }];
};
const late: Stream[] = [
  base("moved on 400 px, 240 ms after", lateEnd(240, 400), { compare: "decisions" }),
  base("moved on 7 px, 105 ms after", lateEnd(105, 7), { compare: "decisions" }),
  base("moved on 400 px, 240 ms after, the capture lost first", lateEnd(240, 400, "lostpointercapture"), { compare: "decisions" }),
];
const places = [
  ...[1000, 2500].flatMap((speed) => [
    base(`rtl ${speed}`, flick({ speed: -speed }), { rtl: true }),
    base(`zoom 0.5 ${speed}`, flick({ speed: speed / 2 }), { zoom: 0.5 }),
    base(`finite, inside, ${speed}`, flick({ speed }), { loop: false, start: 60 }),
    base(`across 0, ${speed}`, flick({ speed: -speed }), { start: 0 }),
  ]),
];

/**
 * Six recorded throws, whole: each event's own time and place, and when its handler
 * ran. `from` is where the strip was at the press, which the reports give at the end.
 */
type Sample = [t: number, x: number, handled: number];
const recordedThrow = (name: string, press: [t: number, x: number], moves: Sample[], end: Array<[type: Step["type"], t: number, x: number, handled: number]>, position: number): Stream => {
  const by = 10 - press[0];
  const steps: Step[] = [
    { t: press[0], type: "pointerdown", x: press[1], buttons: 1 },
    ...moves.map(([t, x, handled]): Step => ({ t, type: "pointermove", x, buttons: 1, handled })),
    ...end.map(([type, t, x, handled]): Step => ({ t, type, x, buttons: 0, handled })),
  ];
  return {
    name: `recorded ${name}`, ref: "base", compare: "decisions",
    steps: steps.map((step) => ({ ...step, t: step.t + by, handled: (step.handled ?? step.t) + by, y: Y })),
    startPx: position - (press[1] - moves[moves.length - 1]![1]),
  };
};
const lost = (t: number, x: number, handled: number, up: number, upHandled: number): Array<[Step["type"], number, number, number]> =>
  [["lostpointercapture", t, x, handled], ["pointermove", t, x, handled], ["pointerup", up, x, upHandled]];
export const recordedThrows = [
  recordedThrow("A1", [3299.2, 1007.32], [[3323, 1007.09, 3343.8], [3359.3, 1006.86, 3377.3], [3390.1, 992.64, 3410.5], [3420.2, 886.18, 3443.6], [3457.5, 551.82, 3476.7], [3487.6, 229.1, 3511]], lost(3510, 7.73, 3530.3, 3517.5, 3531), 778.22),
  recordedThrow("A2", [5219.3, 92.66], [[5249.2, 92.66, 5277.3], [5286.6, 94.29, 5311.2], [5325, 122.3, 5344.7], [5355, 276.04, 5377.3], [5392.6, 718.97, 5410.1], [5422.9, 1129.16, 5444.2]], [["pointerup", 5431.6, 1129.16, 5461.3], ["lostpointercapture", 5431.6, 1129.16, 5461.4]], 6710.96),
  recordedThrow("A3", [7697, 34.89], [[7719.2, 35.11, 7744.9], [7756.3, 36.89, 7778.3], [7792.4, 80.05, 7811.4], [7822.8, 291.95, 7843.9], [7860, 756.91, 7877.9], [7889.7, 1113.04, 7911.3], [7920.1, 1346.04, 7943.7]], lost(7930, 1369.996, 7965.4, 7935.1, 7966.2), -1598.1),
  recordedThrow("B1", [1321.6, 951.72], [[1449.8, 951.26, 1458.2], [1465.4, 937.36, 1492.4], [1502.7, 758.33, 1524.8], [1540.1, 409.89, 1558.3], [1570.2, 117.07, 1591.5]], lost(1600.1, -71.97, 1624.9, 1611.5, 1641.5), 834.64),
  recordedThrow("B2", [3339.6, 245.34], [[3406.7, 245.56, 3425.4], [3437.8, 273.36, 3458.6], [3468.1, 411.39, 3491.2], [3505.1, 793.22, 3524.8]], lost(3528.5, 993.875, 3546.3, 3535.6, 3546.7), 7486.52),
  recordedThrow("B3", [5088.2, 66.53], [[5102.8, 66.53, 5125.5], [5140, 83, 5158.4], [5171.7, 136.26, 5192.4], [5200.1, 379.81, 5225.2], [5237.6, 923.98, 5258.9], [5267.8, 1361.54, 5291.9]], lost(5290.1, 1607.6, 5310.6, 5297.5, 5311.3), -1008.06),
];
/** What the copy decided in the recorded throws, as they were reported. */
export const reported: Record<string, [landing: "A" | "B", hand: number, position: number, landing: number]> = {
  "recorded A1": ["A", 8000, 778.22, 7747.46], "recorded A2": ["A", -8000, 6710.96, -286.94], "recorded A3": ["A", -7664.6, -1598.1, -8034.4],
  "recorded B1": ["B", 8000, 834.64, 8034.4], "recorded B2": ["B", -8000, 7486.52, 286.94], "recorded B3": ["B", -8000, -1008.06, -8321.34],
};

export const streams: Stream[] = [...straight, ...rates, ...angles, ...touch, ...slow, ...again, ...ends, ...late, ...places, ...recordedThrows];
