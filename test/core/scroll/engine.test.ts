import { describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { attachScrollInput, createScrollEngine, type Snap, type Track } from "../../../src/core/scroll/engine";

const finite: Track = { kind: "finite", bounds: [0, 100] };
const loop: Track = { kind: "loop", period: 100 };
const create = (track: Track, snap: Snap, reduced = true) => {
  const frames: number[] = [];
  const rests: number[] = [];
  let cancelled = 0;
  const engine = createScrollEngine({
    axis: "y", track, snap,
    wheel: { quietMs: 100 },
    connected: () => true, reducedMotion: () => reduced,
    onFrame: px => frames.push(px), onRest: px => rests.push(px), onCancel: () => cancelled++,
  });
  return { engine, frames, rests, cancelled: () => cancelled };
};

describe("synthetic scroll engine", () => {
  test("finite positions clamp, loop coordinates keep their signed lap", () => {
    const { engine, frames, rests } = create(finite, () => null);
    engine.scrollTo(-1);
    engine.scrollTo(120, "jump");
    engine.rebase(loop, -215);
    engine.scrollTo(312);
    engine.rebase(finite, 312);
    expect(frames).toEqual([0, 100, -215, 312, 100]);
    expect(rests).toEqual([0, 100, 312]);
    expect(engine.position()).toBe(100);
    engine.destroy();
  });

  test("finish snaps the destination, cancel freezes the current frame and detaches input", () => {
    const dom = new JSDOM("<div></div>", { pretendToBeVisual: true });
    const target = dom.window.document.querySelector("div")!;
    const causes: string[] = [];
    const { engine, rests, cancelled } = create(finite, (px, speed, intent) => {
      causes.push(intent.cause);
      return Math.round(px / 10) * 10;
    }, false);
    const detach = attachScrollInput(engine, target);
    try {
      engine.scrollTo(63);
      expect(engine.moving()).toBe(true);
      engine.rebase(finite, 12);
      expect(engine.destination()).toBe(75);
      engine.stop("finish");
      expect(causes).toEqual(["api"]);
      expect(rests).toEqual([80]);
      engine.scrollTo(15);
      engine.stop("cancel");
      expect(cancelled()).toBe(1);
      expect(engine.position()).toBe(80);
      expect(engine.moving()).toBe(false);
      expect(rests).toEqual([80]);
      detach();
      const wheel = new dom.window.WheelEvent("wheel", { deltaY: 40, cancelable: true });
      target.dispatchEvent(wheel);
      expect(wheel.defaultPrevented).toBe(false);
      expect(engine.position()).toBe(80);
    } finally {
      engine.destroy();
      dom.window.close();
    }
  });

  test("an item tap freezes on contact and retargets with exactly the running spring speed", () => {
    const dom = new JSDOM("<div></div>", { pretendToBeVisual: true });
    const target = dom.window.document.querySelector("div")!;
    const win = dom.window;
    let id = 0;
    const queue = new Map<number, FrameRequestCallback>();
    win.requestAnimationFrame = callback => { queue.set(++id, callback); return id; };
    win.cancelAnimationFrame = handle => { queue.delete(handle); };
    const step = (ms: number) => {
      const callbacks = [...queue.values()];
      queue.clear();
      callbacks.forEach(callback => callback(ms));
    };
    const send = (type: string, clientY = 50, time = 10) => {
      const event = new win.MouseEvent(type, { bubbles: true, clientY, buttons: type === "pointerup" ? 0 : 1 });
      Object.defineProperty(event, "timeStamp", { value: time });
      target.dispatchEvent(Object.assign(event, { pointerId: 7, pointerType: "mouse", isPrimary: true }));
    };
    const { engine, rests } = create(loop, px => px, false);
    const reference = create(loop, px => px, false).engine;
    const taps: boolean[] = [];
    attachScrollInput(reference, win.document.createElement("div"));
    attachScrollInput(engine, target, {
      onTap: (_, retarget) => {
        taps.push(retarget);
        engine.scrollTo(taps.length * 100, "tap");
      },
    });
    try {
      send("pointerdown");
      send("pointerup");
      reference.scrollTo(100);
      for (let ms = 0; ms <= 96; ms += 16) step(ms);
      // Measuring the strip between taps must keep the original gesture.
      engine.rebase(loop, engine.position() + 8);
      reference.rebase(loop, reference.position() + 8);
      const frozen = engine.position();
      send("pointerdown");
      expect(engine.moving()).toBe(false);
      expect(engine.position()).toBe(frozen);
      send("pointerup");
      reference.scrollTo(200);
      for (let ms = 112; ms <= 240; ms += 16) {
        step(ms);
        expect(engine.position()).toBe(reference.position());
      }
      expect(engine.position()).toBeGreaterThan(100);
      expect(rests).toEqual([]);
      expect(taps).toEqual([false, true]);
      send("pointerdown");
      send("pointermove", 20);
      send("pointercancel");
      send("pointerdown");
      send("pointerup");
      expect(taps).toEqual([false, true, false]);
      send("pointerdown");
      send("pointerup", 50, 2010);
      expect(taps).toEqual([false, true, false, false]);
    } finally {
      engine.destroy();
      reference.destroy();
      win.close();
    }
  });

  test("an unmeasured viewport leaves a projected wheel event to the page", () => {
    const dom = new JSDOM("<div></div>");
    const target = dom.window.document.querySelector("div")!;
    let measured = false;
    const engine = createScrollEngine({
      axis: "x", track: loop, connected: () => true, reducedMotion: () => true,
      wheel: { quietMs: 120, turn: { threshold: 3, carryMs: 250 } },
      snap: () => measured ? 100 : 0, onFrame: () => {}, onRest: () => {},
    });
    let enabled = false;
    attachScrollInput(engine, target, { onWheel: () => measured = enabled });
    try {
      const turn = (deltaX: number) => {
        const event = new dom.window.WheelEvent("wheel", { deltaX, cancelable: true });
        target.dispatchEvent(event);
        return event.defaultPrevented;
      };
      expect(turn(1)).toBe(false);
      expect(turn(50)).toBe(false);
      enabled = true;
      expect(turn(50)).toBe(true);
      expect(engine.position()).toBe(100);
    } finally {
      engine.destroy();
      dom.window.close();
    }
  });

  test("a field maps wheel notches before axis reversal and can defer pixels to the engine", async () => {
    const dom = new JSDOM("<div></div>");
    const target = dom.window.document.querySelector("div")!;
    const notches: boolean[] = [];
    const engine = createScrollEngine({
      axis: "y", track: loop, connected: () => true, reducedMotion: () => true,
      wheel: {
        quietMs: 0, pitch: () => 12,
        step: (event, pitch) => event.deltaMode === 1 ? { delta: pitch!, notched: true } : null,
      },
      snap: (px, _, intent) => { notches.push(!!intent.notch); return intent.projected; },
      onFrame: () => {}, onRest: () => {},
    });
    attachScrollInput(engine, target, { sign: () => -1 });
    try {
      for (const deltaMode of [1, 0]) {
        target.dispatchEvent(new dom.window.WheelEvent("wheel", { deltaMode, deltaY: 3 }));
        await new Promise(resolve => dom.window.setTimeout(resolve, 0));
      }
      expect(engine.position()).toBe(-15);
      expect(notches).toEqual([true, false]);
    } finally {
      engine.destroy();
      dom.window.close();
    }
  });

  test("notches arriving before a frame add to the destination without jumping", () => {
    const dom = new JSDOM("<div></div>", { pretendToBeVisual: true });
    const target = dom.window.document.querySelector("div")!;
    const engine = createScrollEngine({
      axis: "y", track: loop, connected: () => true, reducedMotion: () => false,
      wheel: { quietMs: 110, step: () => ({ delta: 52, notched: true }) },
      snap: (_, __, intent) => intent.projected,
      onFrame: () => {}, onRest: () => {},
    });
    attachScrollInput(engine, target);
    try {
      for (let i = 0; i < 10; i++) target.dispatchEvent(new dom.window.WheelEvent("wheel", { deltaY: 100 }));
      expect(engine.position()).toBe(0);
      expect(engine.destination()).toBe(520);
      engine.stop("finish");
      expect(engine.position()).toBe(520);
    } finally {
      engine.destroy();
      dom.window.close();
    }
  });

  for (const end of ["pointerup", "pointercancel"]) {
    test(`${end} accepts an empty type but ignores a pen sharing the mouse ID`, () => {
      const dom = new JSDOM("<div></div>", { pretendToBeVisual: true });
      const target = dom.window.document.querySelector("div")!;
      const { engine } = create(loop, px => px);
      const drags: boolean[] = [];
      attachScrollInput(engine, target, { onDrag: active => drags.push(active) });
      const send = (name: string, pointerId: number, pointerType: string, clientY: number, buttons: number) => {
        const event = new dom.window.MouseEvent(name, { bubbles: true, clientY, button: 0, buttons });
        target.dispatchEvent(Object.assign(event, { pointerId, pointerType, isPrimary: true }));
      };
      try {
        send("pointerdown", 5, "mouse", 100, 1);
        send("pointermove", 5, "mouse", 60, 1);
        send(end, 6, "", 60, 0);
        expect(engine.tracking()).toBe(true);
        send(end, 5, "pen", 60, 0);
        expect(engine.tracking()).toBe(true);
        expect(drags).toEqual([true]);
        send(end, 5, "", 60, 0);
        expect(engine.pressed()).toBe(false);
        expect(drags).toEqual([true, false]);
      } finally {
        engine.destroy();
        dom.window.close();
      }
    });

    test(`a touch outside the viewport cannot move or end a mouse drag with ${end}`, () => {
      const dom = new JSDOM("<div></div>", { pretendToBeVisual: true });
      const { document } = dom.window;
      const target = document.querySelector("div")!;
      const { engine } = create(loop, px => px);
      attachScrollInput(engine, target);
      const send = (el: HTMLElement, name: string, pointerType: string, clientY: number) => {
        const event = new dom.window.MouseEvent(name, {
          bubbles: true, clientY, button: 0, buttons: name === end ? 0 : 1,
        });
        el.dispatchEvent(Object.assign(event, { pointerId: 5, pointerType, isPrimary: true }));
      };
      try {
        send(target, "pointerdown", "mouse", 100);
        send(target, "pointermove", "mouse", 60);
        const held = engine.position();
        send(document.body, "pointerdown", "touch", 30);
        send(document.body, "pointermove", "touch", 5);
        send(document.body, end, "touch", 5);
        expect(engine.tracking()).toBe(true);
        expect(engine.position()).toBe(held);
        send(document.body, "pointermove", "mouse", 50);
        expect(engine.position()).toBe(held + 10);
        send(document.body, end, "mouse", 50);
        expect(engine.pressed()).toBe(false);
      } finally {
        engine.destroy();
        dom.window.close();
      }
    });
  }

  test("a primary touch sharing the mouse ID cannot steal or end an active mouse drag", () => {
    const dom = new JSDOM("<div></div>", { pretendToBeVisual: true });
    const target = dom.window.document.querySelector("div")!;
    const { engine } = create(loop, px => px);
    const drags: boolean[] = [];
    attachScrollInput(engine, target, { capture: false, onDrag: active => drags.push(active) });
    const send = (type: string, pointerType: string, clientY: number) => {
      const event = new dom.window.MouseEvent(type, {
        bubbles: true, clientY, button: 0, buttons: type === "pointerup" ? 0 : 1,
      });
      target.dispatchEvent(Object.assign(event, { pointerId: 5, pointerType, isPrimary: true }));
    };
    try {
      send("pointerdown", "mouse", 100);
      send("pointermove", "mouse", 60);
      expect(engine.tracking()).toBe(true);
      const held = engine.position();
      send("pointerdown", "touch", 30);
      send("pointermove", "touch", 5);
      send("pointerup", "touch", 5);
      expect(engine.tracking()).toBe(true);
      expect(engine.position()).toBe(held);
      expect(drags).toEqual([true]);
      send("pointermove", "mouse", 50);
      expect(engine.position()).toBe(held + 10);
      send("pointerup", "mouse", 50);
      expect(engine.pressed()).toBe(false);
      expect(drags).toEqual([true, false]);
    } finally {
      engine.destroy();
      dom.window.close();
    }
  });

  test("null snap permits a free finish between rows and destroy prevents further motion", () => {
    const { engine, rests } = create(loop, () => null);
    engine.rebase(loop, 137.5);
    engine.stop("finish");
    engine.destroy();
    engine.scrollTo(0);
    expect(engine.position()).toBe(137.5);
    expect(rests).toEqual([137.5]);
  });
});
