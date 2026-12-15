import { describe, expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
import type { Page } from "playwright";
import { settle } from "../../scripts/browser-settle";

// Run the actual page callback against a clock that fires the deadline before
// the next frame. The scroll and paint steps after it are already settled.
function lateFrame(atDeadline: "finished" | "captured" | "replacement" | "infinite" | "confirmation" | "late") {
  let now = 0;
  let step = 0;
  let frameRan = false;
  const queueFrame = (callback: () => void) => setTimeout(callback, 0);
  const captured = { id: "ripple", playState: "running" };
  const page = {
    async evaluate(callback: Function, args: unknown) {
      if (step++ > 0) return "settled";
      return runInNewContext(`(${callback})(args)`, {
        args,
        Element: class {},
        KeyframeEffect: class {},
        CSSAnimation: class {},
        CSSTransition: class {},
        document: {
          querySelectorAll: () => [],
          getAnimations() {
            if (!now) return atDeadline === "confirmation" ? [] : [captured];
            if (atDeadline === "replacement") return [{ id: "child", playState: "running" }];
            if (atDeadline === "infinite") return [{
              id: "spinner", playState: "running", effect: { getComputedTiming: () => ({ iterations: Infinity }) },
            }];
            if (atDeadline === "late" && !frameRan) return [captured];
            return [];
          },
        },
        performance: { now: () => now },
        clearTimeout() {},
        requestAnimationFrame(callback: () => void) {
          queueFrame(() => {
            frameRan = true;
            if (atDeadline === "late") {
              captured.playState = "finished";
              now += 16;
            }
            callback();
          });
          return 1;
        },
        setTimeout(fire: () => void, delay: number) {
          now += delay;
          if (atDeadline !== "captured" && atDeadline !== "late") captured.playState = "finished";
          fire();
          return 1;
        },
      });
    },
  } as unknown as Page;
  return settle(page);
}

describe("animation deadline before the next frame", () => {
  test("accepts a completed animation and an empty confirmation scan", async () => {
    await lateFrame("finished");
    await lateFrame("confirmation");
    await lateFrame("infinite");
  });

  test("accepts animations that finish on the late frame after the deadline", async () => {
    await lateFrame("late");
  });

  test("rejects a still-running captured animation missing from the fresh scan", async () => {
    await expect(lateFrame("captured")).rejects.toThrow(/2000 ms .*running animations: ripple/);
  });

  test("rejects a new animation that started after the captured one ended", async () => {
    await expect(lateFrame("replacement")).rejects.toThrow(/2000 ms .*running animations: child/);
  });
});

// Exercise only the scroll callback. The first frame supplies the baseline.
// A later frame can miss the whole budget even on a stationary document.
async function scrollFrames(frames: number[], movement?: "position" | "event" | "last-read" | "earlier") {
  let step = 0;
  let now = 0;
  let index = 0;
  let reads = 0;
  let onScroll: (() => void) | undefined;
  const page = {
    async evaluate(callback: Function, args: unknown) {
      if (step++ !== 1) return "settled";
      return runInNewContext(`(${callback})(args)`, {
        args,
        Element: class {},
        Date: { now: () => now },
        document: {
          scrollingElement: {
            scrollLeft: 0,
            get scrollTop() {
              reads++;
              if (movement === "earlier" && index >= 2) return 7;
              if (now < 2000) return 0;
              return movement === "position" || (movement === "last-read" && reads > 1) ? 8 : 0;
            },
          },
          querySelectorAll: () => [],
          addEventListener(_type: string, handler: () => void) { onScroll = handler; },
          removeEventListener() { onScroll = undefined; },
        },
        requestAnimationFrame(frame: () => void) {
          if (index >= frames.length) throw new Error("unexpected extra frame");
          now = frames[index++]!;
          reads = 0;
          if (movement === "event" && now >= 2000) onScroll?.();
          frame();
        },
      });
    },
  } as unknown as Page;
  try {
    await settle(page);
    return index;
  } finally {
    expect(onScroll).toBeUndefined();
  }
}

describe("scroll deadline with delayed frames", () => {
  test("a quiet document still needs three quiet intervals before the deadline", async () => {
    expect(await scrollFrames([16, 32, 48, 64])).toBe(4);
  });

  test("a late frame can confirm an idle document without extending the deadline", async () => {
    expect(await scrollFrames([16, 2017])).toBe(2);
  });

  for (const movement of ["position", "event", "last-read"] as const) {
    test(`rejects motion at the deadline (${movement})`, async () => {
      await expect(scrollFrames([16, 2017], movement)).rejects.toThrow(
        movement === "event" ? /still scrolling after 2000 ms \(0,0\)/ : /still scrolling after 2000 ms \(0,8\)/,
      );
    });
  }

  test("one quiet interval after movement cannot end a scroll", async () => {
    await expect(scrollFrames([16, 32, 2017], "earlier")).rejects.toThrow(/still scrolling after 2000 ms \(0,7\)/);
  });
});
