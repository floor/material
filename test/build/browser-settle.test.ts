import { describe, expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
import type { Page } from "playwright";
import { settle } from "../../scripts/browser-settle";

// Run the actual page callback against a clock that fires the deadline before
// the next frame. The scroll and paint steps after it are already settled.
function lateFrame(atDeadline: "finished" | "captured" | "replacement" | "infinite" | "confirmation") {
  let now = 0;
  let step = 0;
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
            return [];
          },
        },
        performance: { now: () => now },
        requestAnimationFrame: () => 1,
        setTimeout(fire: () => void, delay: number) {
          now += delay;
          if (atDeadline !== "captured") captured.playState = "finished";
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

  test("rejects a still-running captured animation missing from the fresh scan", async () => {
    await expect(lateFrame("captured")).rejects.toThrow(/2000 ms .*running animations: ripple/);
  });

  test("rejects a new animation that started after the captured one ended", async () => {
    await expect(lateFrame("replacement")).rejects.toThrow(/2000 ms .*running animations: child/);
  });
});
