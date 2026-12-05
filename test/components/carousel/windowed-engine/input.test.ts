// test/components/carousel/windowed-engine/input.test.ts
//
// How a press ends. Chrome on macOS takes a mouse's capture and moves it with
// its button up before it sends the pointerup: recorded ends, by their own clock.
import { describe, test, expect, beforeEach, afterEach, spyOn } from "bun:test";
import { JSDOM } from "jsdom";
import { snapshotGlobals, restoreGlobals } from "../../../dom-globals";
import { createCore } from "../../../../src/components/carousel/engine/core";
import { endlessStops } from "../../../../src/components/carousel/engine/geometry";
import { createInput } from "../../../../src/components/carousel/engine/input";
import { FLING_SPEED, flingDistance } from "../../../../src/components/carousel/engine/release";

let dom: JSDOM;
// bun test shares one global object across files: put the swapped realm back
// exactly as found, even if close() throws.
const GLOBALS = ["window", "document"] as const;
let saved: ReturnType<typeof snapshotGlobals>;

beforeEach(() => {
  saved = snapshotGlobals(GLOBALS);
  dom = new JSDOM("<!DOCTYPE html><div id=strip><p>A slide</p></div>");
  Object.assign(globalThis, { window: dom.window, document: dom.window.document });
  dom.window.requestAnimationFrame = () => 1;
  dom.window.cancelAnimationFrame = () => {};
});
afterEach(() => {
  try {
    dom.window.close();
  } finally {
    restoreGlobals(saved);
  }
});

interface Init { buttons?: number; pointerType?: string; y?: number; button?: number }
type Sample = readonly [time: number, x: number];

const PITCH = 286.94;
/** A strip without ends, 200 slides, and what its input tells */
const strip = (sign = 1, axis: "x" | "y" = "x") => {
  const viewport = dom.window.document.querySelector("#strip") as unknown as HTMLElement;
  const item = viewport.firstElementChild!;
  const told: string[] = [];
  const released: number[] = [];
  const core = createCore({ bounds: () => null, reducedMotion: () => false, connected: () => true, onFrame: () => {}, onRest: () => {} });
  const input = createInput({
    viewport, core, axis, sign: () => sign, takes: () => true, onPress: () => {}, onCatch: () => {},
    onDrag: (dragging) => told.push(dragging ? "drag" : "end"),
    onRelease: (speed) => { told.push("release"); released.push(speed); },
    onWheel: () => false, fine: false, onTurn: () => {}, onClicks: () => {}, onCross: () => {},
  });
  const stamp = (event: Event, time: number, more = {}) => {
    for (const [key, value] of Object.entries({ timeStamp: time, ...more })) Object.defineProperty(event, key, { value });
    return event;
  };
  const fire = (type: string, [time, x]: Sample, init: Init = {}, target: EventTarget = item) => {
    const [clientX, clientY] = axis === "x" ? [x, init.y ?? 50] : [init.y ?? 50, x];
    const event = new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, composed: true, clientX, clientY, button: init.button ?? 0, buttons: init.buttons ?? 1 });
    target.dispatchEvent(stamp(event, time, { pointerId: 1, isPrimary: true, pointerType: init.pointerType ?? "mouse" }));
  };
  return {
    viewport, item, core, input, told, released, fire,
    /** A press held still, and the samples of the drag after it */
    drag(samples: readonly Sample[], init: Init = {}) {
      const [time, x] = samples[0]!;
      fire("pointerdown", [time - 500, x], init);
      for (const sample of samples) fire("pointermove", sample, init);
    },
    /** The end Chrome on macOS sends */
    lost(at: Sample, up: number) {
      fire("lostpointercapture", at, { buttons: 0 }, viewport);
      fire("pointermove", at, { buttons: 0 });
      fire("pointerup", [up, at[1]], { buttons: 0 });
    },
    blur: (time: number) => dom.window.dispatchEvent(stamp(new dom.window.Event("blur"), time)),
    hide: (time: number) => {
      Object.defineProperty(dom.window.document, "visibilityState", { value: "hidden", configurable: true });
      dom.window.document.dispatchEvent(stamp(new dom.window.Event("visibilitychange"), time));
    },
    /** Whether a click reaches the slide */
    click(): boolean {
      let reached = false;
      item.addEventListener("click", () => { reached = true; }, { once: true });
      item.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
      return reached;
    },
    /** Where the strip lands: the product's rule */
    landing(): number {
      const stops = endlessStops(200, PITCH);
      const speed = released[0]!;
      return Math.abs(speed) < FLING_SPEED ? stops.nearest(core.position()) : stops.ahead(core.position(), speed, flingDistance(speed));
    },
  };
};

/** The recorded throws: the last samples, the end, and where the strip was at the last sample. */
const RECORDED: Array<{ name: string; samples: Sample[]; end: Sample; up: number; usual?: true; from: number }> = [
  { name: "A1", samples: [[3420.2, 886.18], [3457.5, 551.82], [3487.6, 229.10]], end: [3510, 7.73], up: 3517.5, from: 778.22 },
  { name: "A2", samples: [[5355.0, 276.04], [5392.6, 718.97], [5422.9, 1129.16]], end: [5431.6, 1129.16], up: 5431.6, usual: true, from: 6710.96 },
  { name: "A3", samples: [[7860.0, 756.91], [7889.7, 1113.04], [7920.1, 1346.04]], end: [7930, 1369.996], up: 7935.1, from: -1598.10 },
  { name: "B1", samples: [[1502.7, 758.33], [1540.1, 409.89], [1570.2, 117.07]], end: [1600.1, -71.97], up: 1611.5, from: 834.64 },
  { name: "B2", samples: [[3437.8, 273.36], [3468.1, 411.39], [3505.1, 793.22]], end: [3528.5, 993.875], up: 3535.6, from: 7486.52 },
  { name: "B3", samples: [[5200.1, 379.81], [5237.6, 923.98], [5267.8, 1361.54]], end: [5290.1, 1607.6], up: 5297.5, from: -1008.06 },
];
const A1 = RECORDED[0]!;

test("input teardown removes its idle listeners once", () => {
  const { viewport, input } = strip();
  const viewportRemove = spyOn(viewport, "removeEventListener");
  const windowRemove = spyOn(dom.window, "removeEventListener");
  try {
    input.destroy();
    expect(viewportRemove.mock.calls.map(([type]) => type)).toEqual(["pointerdown", "click", "dragstart", "wheel"]);
    expect(windowRemove.mock.calls.map(([type]) => type)).toEqual(["keydown"]);
    input.destroy();
    expect(viewportRemove).toHaveBeenCalledTimes(4);
    expect(windowRemove).toHaveBeenCalledTimes(1);
  } finally {
    viewportRemove.mockRestore();
    windowRemove.mockRestore();
  }
});

describe("the recorded ends of a mouse's throw", () => {
  for (const { name, samples, end, up, usual, from } of RECORDED) test(`${name} is thrown from its last position, once, and is not a click`, () => {
    const at = strip();
    const last = samples.at(-1)!;
    at.core.jump(from - (samples[0]![1] - last[1]));
    at.drag(samples);
    expect(at.core.position()).toBeCloseTo(from, 6);
    if (usual) {
      at.fire("pointerup", end, { buttons: 0 });
      at.fire("lostpointercapture", end, { buttons: 0 }, at.viewport);
    } else at.lost(end, up);
    expect(at.core.position()).toBeCloseTo(from + last[1] - end[1], 6);
    // The trail's speed: its samples of the last 100 ms, the end's own included.
    const tail = usual ? samples : [...samples, end];
    const first = tail.find(([time]) => end[0] - time <= 100)!;
    const latest = tail.at(-1)!;
    const speed = Math.max(-8000, Math.min(8000, ((first[1] - latest[1]) / (latest[0] - first[0])) * 1000));
    expect(at.released.length).toBe(1);
    expect(at.released[0]).toBeCloseTo(speed, 6);
    expect(Math.abs(speed)).toBeGreaterThan(7000);
    expect(at.told).toEqual(["drag", "end", "release"]);
    expect(at.core.pressed()).toBe(false);
    expect(Math.abs(at.landing() - at.core.position())).toBeGreaterThan(5000);
    expect(at.click()).toBe(false);
    // The next press, at rest, is a click.
    at.fire("pointerdown", [up + 2000, 400]);
    at.fire("pointerup", [up + 2060, 400], { buttons: 0 });
    expect(at.click()).toBe(true);
  });
});

describe("a press that ends without its pointerup", () => {
  const ends: Array<[string, (at: ReturnType<typeof strip>, sample: Sample) => void]> = [
    ["a lost capture", (at, sample) => at.fire("lostpointercapture", sample, { buttons: 0 }, at.viewport)],
    ["a move with the button up", (at, sample) => at.fire("pointermove", sample, { buttons: 0 })],
    ["a move with another button down", (at, sample) => at.fire("pointermove", sample, { buttons: 2 })],
  ];
  for (const [label, finish] of ends) {
    for (const sign of [1, -1]) for (const axis of ["x", "y"] as const) test(`${label}: the strip follows it and is thrown, ${axis} ${sign}`, () => {
      const at = strip(sign, axis);
      at.drag(A1.samples);
      const before = at.core.position();
      finish(at, A1.end);
      expect(at.core.position()).toBeCloseTo(before + sign * (229.10 - 7.73), 6);
      expect(at.released).toEqual([sign * 8000]);
      at.fire("pointerup", [A1.up, 7.73], { buttons: 0 });
      at.fire("pointermove", [A1.up + 8, 300], { buttons: 0 });
      expect(at.released.length).toBe(1);
      expect(at.click()).toBe(false);
    });
    test(`${label}: a hand held still rests where it is`, () => {
      const at = strip();
      at.drag(A1.samples);
      const before = at.core.position();
      finish(at, [3487.6 + 101, 229.10 - 5]);
      expect(at.released).toEqual([0]);
      expect(at.core.position()).toBe(before);
      // It was a drag: one click is not a choice, and the next is.
      expect(at.click()).toBe(false);
      expect(at.click()).toBe(true);
    });
  }

  // Within the slop of the last pressed move the end is no movement, and its own
  // sample must not make an old trail look recent: with it, these are thrown.
  for (const hold of [115, 235]) for (const [label, finish] of [
    ...ends,
    ["a blur", (at, [time]) => { at.blur(time); }],
    ["a hidden page", (at, [time]) => { at.hide(time); }],
  ] as typeof ends) for (const last of [0, 5, -5.9]) test(`${label}: held still for ${hold} ms, then ${last} px away, rests`, () => {
    const at = strip();
    at.drag([[1000, 700], [1030, 600], [1060, 500]]);
    const before = at.core.position();
    finish(at, [1060 + hold, 500 - last]);
    expect(at.released).toEqual([0]);
    expect(at.core.position()).toBe(before);
    at.fire("pointerup", [1065 + hold, 500 - last], { buttons: 0 });
    expect(at.released).toEqual([0]);
  });

  for (const [label, finish] of ends) {
    test(`${label}: late and a slop or more away, it is the hand's last movement`, () => {
      for (const last of [6, -6, 115, 230]) {
        const at = strip();
        at.drag([[1000, 700], [1030, 600], [1060, 500]]);
        const before = at.core.position();
        finish(at, [1060 + 115, 500 - last]);
        expect(at.core.position()).toBeCloseTo(before + last, 6);
        // Nothing else in the window: the last samples, the press's too.
        expect(at.released[0]).toBeCloseTo((200 + last) / 675 * 1000, 6);
        expect(at.click()).toBe(false);
        at.input.destroy();
      }
    });
    for (const late of [240, 250]) test(`${label}: 400 px away after ${late} ms is followed and thrown`, () => {
      const at = strip();
      at.drag([[1000, 700], [1030, 600], [1060, 500]]);
      const before = at.core.position();
      finish(at, [1060 + late, 100]);
      expect(at.core.position()).toBeCloseTo(before + 400, 6);
      expect(at.released.length).toBe(1);
      expect(Math.abs(at.released[0]!)).toBeGreaterThan(400);
      expect(at.click()).toBe(false);
    });
    for (const late of [251, 260, 10_000]) test(`${label}: 400 px away after ${late} ms, it rests where the hand last pressed`, () => {
      const at = strip();
      at.drag([[1000, 700], [1030, 600], [1060, 500]]);
      const before = at.core.position();
      finish(at, [1060 + late, 100]);
      expect(at.core.position()).toBe(before);
      expect(at.released).toEqual([0]);
      // Nor does what follows it move the strip.
      at.fire("pointermove", [1070 + late, 50], { buttons: 0 });
      at.fire("pointerup", [1080 + late, 50], { buttons: 0 });
      expect(at.core.position()).toBe(before);
      expect(at.released).toEqual([0]);
      expect(at.click()).toBe(false);
    });
    test(`${label}: late and away, a press that did not drag is still a click`, () => {
      const at = strip();
      at.fire("pointerdown", [1000, 300]);
      finish(at, [1300, 100]);
      expect(at.released).toEqual([0]);
      expect(at.core.position()).toBe(0);
      expect(at.click()).toBe(true);
    });
  }

  // Replays of the recorded throws whose end came more than the window after the last pressed move.
  const LATE: Array<[name: string, press: Sample, moves: Sample[], end: Sample, up: number, landing: number]> = [
    ["A1 7", [0, 902], [[148.7, 902], [183.6, 568], [214.8, 245]], [315.2, 24], 334.9, 7],
    ["A1 52", [0, 902], [[150.7, 902], [182.5, 568], [210.6, 245]], [324.3, 24], 334, 6],
    ["A3 1", [0, 773], [[162.6, 773], [185.9, 1129], [218.3, 1362]], [322.9, 1386], 334.2, -4],
    ["B2 46", [0, 289], [[143.5, 289], [171.4, 427], [207.9, 809]], [320.4, 1010], 336.2, -4],
    ["B3 43", [0, 396], [[145.8, 396], [181, 940], [211.3, 1378]], [313, 1624], 330.8, -11],
  ];
  for (const [name, press, moves, end, up, landing] of LATE) test(`late: ${name} is thrown ${landing} slides`, () => {
    const at = strip();
    at.fire("pointerdown", press);
    for (const move of moves) at.fire("pointermove", move);
    at.lost(end, up);
    expect(at.core.position()).toBeCloseTo(press[1] - end[1], 6);
    expect(at.released.length).toBe(1);
    expect(at.landing() / PITCH).toBeCloseTo(landing, 6);
    expect(at.click()).toBe(false);
  });

  test("a lost capture without a position, as WebKit's: the trail's speed, from where it is", () => {
    const at = strip();
    at.drag(A1.samples);
    const before = at.core.position();
    at.fire("lostpointercapture", [3500, 0], { buttons: 0, y: 0 }, at.viewport);
    expect(at.core.position()).toBe(before);
    expect(at.released).toEqual([8000]);
    expect(at.click()).toBe(false);
  });

  for (const how of ["blur", "hide"] as const) {
    test(`${how}: the trail's speed, from where it is`, () => {
      const at = strip();
      at.drag(A1.samples);
      const before = at.core.position();
      at[how](3500);
      at.fire("pointerup", [3600, 7.73], { buttons: 0 });
      expect(at.core.position()).toBe(before);
      expect(at.released).toEqual([8000]);
    });
    test(`${how}: a hand held still rests where it is`, () => {
      const at = strip();
      at.drag(A1.samples);
      at[how](3487.6 + 101);
      expect(at.released).toEqual([0]);
      expect(at.click()).toBe(false);
      at.fire("pointerdown", [9000, 400]);
      at.fire("pointerup", [9060, 400], { buttons: 0 });
      expect(at.click()).toBe(true);
    });
    test(`${how}: a press that did not drag is still a click, held or not`, () => {
      for (const hold of [40, 300]) {
        const at = strip();
        at.fire("pointerdown", [1000, 300]);
        at[how](1000 + hold);
        expect(at.released).toEqual([0]);
        expect(at.click()).toBe(true);
        at.input.destroy();
      }
    });
  }

  test("a cancelled press rests where it is, however fast", () => {
    const at = strip();
    at.drag(A1.samples);
    const before = at.core.position();
    at.fire("pointercancel", A1.end, { buttons: 0 });
    at.fire("lostpointercapture", A1.end, { buttons: 0 }, at.viewport);
    expect(at.core.position()).toBe(before);
    expect(at.released).toEqual([0]);
    expect(at.click()).toBe(true);
  });

  test("a finger that loses the capture of what it pressed drags on", () => {
    const at = strip();
    at.drag(A1.samples, { pointerType: "touch" });
    at.fire("lostpointercapture", [3490, 200], { pointerType: "touch" });
    expect(at.released).toEqual([]);
    at.fire("pointermove", [3500, 100], { pointerType: "touch" });
    at.fire("pointerup", [3510, 100], { pointerType: "touch", buttons: 0 });
    expect(at.told).toEqual(["drag", "end", "release"]);
  });

  test("another pointer's ends nothing", () => {
    const at = strip();
    at.drag(A1.samples);
    for (const type of ["lostpointercapture", "pointermove"]) {
      const event = new dom.window.MouseEvent(type, { bubbles: true, buttons: 0 });
      Object.defineProperty(event, "pointerId", { value: 2 });
      at.viewport.dispatchEvent(event);
    }
    expect(at.released).toEqual([]);
    expect(at.core.pressed()).toBe(true);
  });

  test("a press short of a drag is still a click, and one that caught a moving strip is not", () => {
    const at = strip();
    const press = () => {
      at.fire("pointerdown", [1000, 300]);
      at.fire("pointermove", [1050, 298], { buttons: 0 });
      at.fire("pointerup", [1055, 298], { buttons: 0 });
    };
    press();
    expect(at.released).toEqual([0]);
    expect(at.click()).toBe(true);
    at.core.moveTo(at.core.position() + 1000);
    press();
    expect(at.click()).toBe(false);
  });

  test("an outside pointerup whose page handler stops propagation still releases the drag", () => {
    const at = strip();
    const outside = dom.window.document.createElement("div");
    dom.window.document.body.append(outside);
    outside.addEventListener("pointerup", (event) => event.stopPropagation());
    at.drag(A1.samples);
    at.fire("pointerup", A1.end, { buttons: 0 }, outside);
    expect(at.core.pressed()).toBe(false);
    expect(at.told).toEqual(["drag", "end", "release"]);
  });

  test("an outside pointercancel whose page handler stops propagation still cancels the drag", () => {
    const at = strip();
    const outside = dom.window.document.createElement("div");
    dom.window.document.body.append(outside);
    outside.addEventListener("pointercancel", (event) => event.stopPropagation());
    at.drag(A1.samples);
    at.fire("pointercancel", A1.end, { buttons: 0 }, outside);
    expect(at.core.pressed()).toBe(false);
    expect(at.released).toEqual([0]);
    expect(at.told).toEqual(["drag", "end", "release"]);
  });

  test("onDrag(false) runs before releasePointerCapture on teardown", () => {
    const at = strip();
    const order: string[] = [];
    let captured = false;
    at.viewport.setPointerCapture = () => { captured = true; };
    at.viewport.hasPointerCapture = () => captured;
    at.viewport.releasePointerCapture = () => { captured = false; order.push("releasePointerCapture"); };
    const wrapped = createInput({
      viewport: at.viewport, core: at.core, axis: "x", sign: () => 1, takes: () => true,
      onPress: () => {}, onCatch: () => {},
      onDrag: (dragging) => order.push(dragging ? "onDrag(true)" : "onDrag(false)"),
      onRelease: () => order.push("onRelease"),
      onWheel: () => false, fine: false, onTurn: () => {}, onClicks: () => {}, onCross: () => {},
    });
    at.input.destroy();
    at.drag(A1.samples);
    at.fire("pointerup", A1.end, { buttons: 0 });
    expect(order).toEqual(["onDrag(true)", "onDrag(false)", "releasePointerCapture", "onRelease"]);
    wrapped.destroy();
  });

  test("a touch pointermove with buttons=0 leaves like a mouse move with buttons=0", () => {
    const at = strip();
    at.drag(A1.samples, { pointerType: "touch" });
    at.fire("pointermove", A1.end, { pointerType: "touch", buttons: 0 });
    expect(at.core.pressed()).toBe(false);
    expect(at.told).toEqual(["drag", "end", "release"]);
  });
});
