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
    wheel: { quietMs: 100, notchMs: 120 },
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
