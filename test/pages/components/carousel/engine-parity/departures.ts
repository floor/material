// test/pages/components/carousel/engine-parity/departures.ts
//
// Where the engine is not the base, on purpose: one row for each rule
// of the port plan, with what the base does and what the engine does, both held.
// A row fails when either side changes. The base's side is in recorded.json.
import { type Step, type Stream, flick, lateEnd } from "./streams";

export interface Decided { kind: string; hand: number; landing: number; position: number }
export interface Seen {
  decisions: Decided[];
  positions: number[];
  /** The step at which the pointer was captured first, or -1 */
  captured: number;
  /** For each step that can be refused, whether it was */
  prevented: Record<number, boolean>;
}
export interface Departure extends Stream {
  /** The plan's row, and the switch that will choose */
  row: number;
  /** The base's side, then the engine's: what each does */
  says: [base: string, engine: string];
  holds: [base: (run: Seen) => boolean, engine: (run: Seen) => boolean];
}

const PITCH = 286.9428571428572;
const START = 100 * PITCH;
const near = (a: number | undefined, b: number, by = 0.02): boolean => a !== undefined && Math.abs(a - b) <= by;
const one = (run: Seen): Decided | undefined => run.decisions.length === 1 ? run.decisions[0] : undefined;
const still = (run: Seen): boolean => Math.max(...run.positions) - Math.min(...run.positions) < 0.01;
const rested = (run: Seen): number => run.positions[run.positions.length - 1]!;
const onStop = (at: number): boolean => Math.abs(at / PITCH - Math.round(at / PITCH)) < 1e-4;
const throws = (run: Seen, hand: number): boolean => near(one(run)?.hand, hand, 1) && one(run)!.landing !== one(run)!.position;
const none = (run: Seen): boolean => run.decisions.length === 0 && still(run);

const row = (number: number, name: string, steps: Step[], says: Departure["says"], holds: Departure["holds"], more: Partial<Stream> = {}): Departure =>
  ({ row: number, name, steps, ref: "ruled", compare: "decisions", says, holds, ...more });
const all = (steps: Step[], more: Partial<Step>): Step[] => steps.map((step) => ({ ...step, ...more }));
const fast = flick({ speed: 2500 });
const lifted = fast.slice(0, -1);
const end = lifted[lifted.length - 1]!;
const DRAGGED = 250;
const mouseAngle = (angle: number, speed: number): Departure => {
  const dragged = speed * 0.1;
  return row(3, `mouse at ${angle} degrees, ${speed}`, flick({ speed, angle }),
    ["frozen under the hand, then throws from the press", "follows the hand, then throws from there at the same speed"],
    [(run) => throws(run, speed) && near(one(run)!.position, START), (run) => throws(run, speed) && near(one(run)!.position, START + dragged)]);
};

export const departures: Departure[] = [
  row(1, "pointer capture", fast, ["at the press", "at the first move past the slop"], [(run) => run.captured === 0, (run) => run.captured === 1]),
  row(2, "5 px in 10 ms", flick({ speed: 500, dt: 5, n: 2, up: 2 }), ["a throw of one slide", "a click: nothing moves"],
    [(run) => throws(run, 500) && near(one(run)!.landing, START + PITCH), (run) => still(run)]),
  ...[1000, 2500, 8000].flatMap((speed) => [60, 75].map((angle) => mouseAngle(angle, speed))),
  row(4, "a finger across, 60 degrees", flick({ speed: 2500, angle: 60, pointerType: "touch" }), ["throws if a lift comes", "the page's pan: rests"],
    [(run) => throws(run, 2500), (run) => one(run)?.hand === 0 && still(run)]),
  row(4, "a pen along the strip", flick({ speed: 2500, pointerType: "pen" }), ["does not follow it, and throws at its lift", "follows it and throws"],
    [(run) => throws(run, 2500) && near(one(run)!.position, START), (run) => throws(run, 2500) && near(one(run)!.position, START + DRAGGED)]),
  // The copy has 2,000, 2,500 and 8,000 here: it does not take the event as a sample.
  ...[2000, 2500, 8000].map((speed) => {
    const steps = flick({ speed }).slice(0, -1);
    const held = steps[steps.length - 1]!;
    // The press, 108 ms before the event, is out of the 100 ms window: five steps of 1/60 s, and 8 ms of stillness.
    const hand = (speed * 5) / 60 / (5 / 60 + 0.008);
    return row(5, `the capture lost and no lift, ${speed}`, [...steps, { ...held, t: held.t + 8, type: "lostpointercapture", buttons: 0 }],
      ["hangs on the hand", "throws, with the event's place and time as the last sample"],
      [(run) => run.decisions.length === 0 && near(rested(run), START + speed * 0.1), (run) => throws(run, hand)]);
  }),
  // An unseen end that is late: up to the slop of 6 px from the last pressed move, or more than 250 ms after it, it says nothing of the hand.
  ...([["moved on 5 px, 105 ms after", 105, 5], ["moved on 400 px, 260 ms after", 260, 400]] as const).flatMap(([name, late, by]) =>
    ([undefined, "lostpointercapture"] as const).map((first) => row(5, `${name}${first ? ", the capture lost first" : ""}`, lateEnd(late, by, first),
      ["follows it, and throws at the lift", "does not follow it: rests on the stop nearest to the last pressed position"],
      [(run) => near(one(run)?.position, START + DRAGGED + by) && one(run)!.hand > 400,
        (run) => one(run)?.hand === 0 && near(one(run)!.position, START + DRAGGED) && near(one(run)!.landing, START + PITCH) && Math.max(...run.positions) <= START + PITCH + 0.01]))),
  row(6, "a cancel", [...lifted, { ...end, t: end.t + 8, type: "pointercancel" }], ["decays on from the hand, with no decision", "rests on the nearest stop"],
    [(run) => run.decisions.length === 0 && Math.max(...run.positions) > START + DRAGGED + 1, (run) => one(run)?.hand === 0 && onStop(rested(run))]),
  row(7, "the right button", all(fast, { button: 2, buttons: 2 }), ["drags and throws", "nothing"], [(run) => throws(run, 2500), none]),
  row(7, "a second finger", all(flick({ speed: 2500, pointerType: "touch" }), { isPrimary: false }), ["drags and throws", "nothing"], [(run) => throws(run, 2500), none]),
  row(7, "another pointer's lift", [...lifted, { ...end, t: end.t + 4, type: "pointerup", buttons: 0, id: 8 }], ["ends the drag with a throw", "is not this drag's"],
    [(run) => throws(run, 2500), (run) => run.decisions.length === 0 && near(rested(run), START + DRAGGED)]),
  row(7, "a press in a text field", all(fast, { on: "field" }), ["drags and throws", "is the field's"], [(run) => throws(run, 2500), none]),
  row(8, "a native drag while the hand is down", [...lifted, { t: end.t + 2, type: "dragstart", x: end.x }], ["let through", "refused"],
    [(run) => run.prevented[lifted.length] === false, (run) => run.prevented[lifted.length] === true]),
  row(8, "the click after a drag", [...fast, { ...end, t: end.t + 6, type: "click" }], ["let through", "refused"],
    [(run) => run.prevented[fast.length] === false, (run) => run.prevented[fast.length] === true]),
  row(8, "the click after a catch", [...fast, ...flick({ speed: 0, n: 0, at: 260, up: 60 }), { t: 322, type: "click", x: 525 }], ["let through", "refused"],
    [(run) => run.prevented[fast.length + 2] === false, (run) => run.prevented[fast.length + 2] === true]),
  row(11, "41 slides in a loop, at the clamp", flick({ speed: 8000 }), ["the shortest way: turns back", "goes on in the hand's direction"],
    [(run) => one(run)!.hand === 8000 && one(run)!.landing < one(run)!.position, (run) => one(run)!.hand === 8000 && one(run)!.landing > one(run)!.position + 6000],
    { count: 41, start: 5 }),
  row(12, "8 slides with ends, forward from slide 4", fast, ["a strip of 40: the throw is not cut", "ends at the last slide's stop"],
    [(run) => one(run)!.landing > 5 * PITCH, (run) => one(run)!.landing < 4.4 * PITCH && near(rested(run), one(run)!.landing)],
    { count: 8, loop: false, start: 3 }),
  row(13, "outward at the first slide", flick({ speed: -2000 }), ["springs past it and back", "nothing moves"],
    [(run) => Math.min(...run.positions) < -1 && near(rested(run), 0), (run) => Math.min(...run.positions) >= 0 && near(rested(run), 0)],
    { loop: false, start: 0 }),
  row(14, "a wheel mostly across", [{ t: 10, type: "wheel", x: 525, dx: 8, dy: 60 }], ["taken from the page", "the page's"],
    [(run) => run.prevented[0] === true && !still(run), (run) => run.prevented[0] === false && still(run)]),
  row(14, "fine wheel deltas, then silence", Array.from({ length: 6 }, (_, i): Step => ({ t: 10 + i * 16, type: "wheel", x: 525, dx: 18, dy: 0 })), ["stays off a stop", "rests on the nearest"],
    [(run) => near(rested(run), START + 108), (run) => onStop(rested(run))]),
  row(15, "Next, right to left", [{ t: 10, type: "next", x: 0 }], ["goes back a slide", "goes on a slide"],
    [(run) => near(rested(run), START - PITCH, 0.6), (run) => near(rested(run), START + PITCH, 0.6)], { rtl: true }),
  row(15, "Next during a throw", [...fast, { t: 220, type: "next", x: 0 }], ["from the slot it is at", "from the slide it was going to"],
    [(run) => rested(run) <= one(run)!.landing + 0.6, (run) => near(rested(run), one(run)!.landing + PITCH, 0.6)]),
  row(16, "uncontained", fast, ["no such layout: multi-browse's stops", "coasts, with no stop"],
    [(run) => onStop(one(run)!.landing), (run) => one(run)!.kind === "free" && one(run)!.landing === null],
    { variant: "uncontained" }),
];
