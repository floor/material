import { describe, expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
import type { Page } from "playwright";
import { settle } from "../../scripts/browser-settle";

// Run the actual page callback against a virtual clock where the deadline
// fires before the next frame. The scroll and paint steps after it are settled.
function lateFrame(atDeadline: "finished" | "captured" | "replacement" | "infinite" | "confirmation" | "late" | "no-frame" | "no-frame-confirmation" | "pending" | "pending-stuck" | "pending-no-frame") {
  let now = 0;
  let step = 0;
  let frameRan = false;
  let nextId = 1;
  const pendingMode = atDeadline === "pending" || atDeadline === "pending-stuck" || atDeadline === "pending-no-frame";
  const captured: { id: string; playState: string; startTime?: number | null; effect?: { getComputedTiming: () => { iterations: number; progress: number } } } = pendingMode
    ? { id: "ripple", playState: "running", startTime: null, effect: { getComputedTiming: () => ({ iterations: 1, progress: 0 }) } }
    : { id: "ripple", playState: "running" };
  const noFrame = atDeadline === "no-frame" || atDeadline === "no-frame-confirmation" || atDeadline === "pending-no-frame";
  const page = {
    async evaluate(callback: Function, args: unknown) {
      if (step++ > 0) return "settled";
      type Task = { at: number; id: number; cancelled: boolean; run: () => void };
      const tasks: Task[] = [];
      const schedule = (at: number, run: () => void): number => {
        const id = nextId++;
        tasks.push({ at, id, cancelled: false, run });
        return id;
      };
      const cancel = (id: number): void => {
        const task = tasks.find(item => item.id === id);
        if (task) task.cancelled = true;
      };
      const context = {
        args,
        Element: class {},
        KeyframeEffect: class {},
        CSSAnimation: class {},
        CSSTransition: class {},
        document: {
          visibilityState: noFrame ? "hidden" : "visible",
          hidden: noFrame,
          querySelectorAll: () => [],
          getAnimations() {
            if (!now) return atDeadline === "confirmation" || atDeadline === "no-frame-confirmation" ? [] : [captured];
            if (atDeadline === "replacement") return [{ id: "child", playState: "running" }];
            if (atDeadline === "infinite") return [{
              id: "spinner", playState: "running", effect: { getComputedTiming: () => ({ iterations: Infinity }) },
            }];
            if (atDeadline === "pending-stuck") return [captured];
            if (atDeadline === "pending") return captured.playState === "running" ? [captured] : [];
            if ((atDeadline === "late" || atDeadline === "no-frame") && !frameRan) return [captured];
            return [];
          },
        },
        performance: { now: () => now },
        setTimeout(run: () => void, delay: number) {
          return schedule(now + Math.max(0, delay), run);
        },
        clearTimeout(id: number) { cancel(id); },
        cancelAnimationFrame(id: number) { cancel(id); },
        requestAnimationFrame(run: () => void) {
          if (noFrame) return nextId++;
          const at = now === 0 ? (pendingMode ? 3000 : 2016) : now + 16;
          return schedule(at, () => {
            frameRan = true;
            now = at;
            if (atDeadline === "late") captured.playState = "finished";
            if (atDeadline === "pending") {
              if (now === 3000) captured.startTime = 0;
              if (now >= 3400) captured.playState = "finished";
            }
            run();
          });
        },
      };
      let done = false;
      let value: unknown;
      let failure: unknown;
      const result = runInNewContext(`(${callback})(args)`, context) as Promise<unknown>;
      result.then(
        (resolved) => { done = true; value = resolved; },
        (error) => { done = true; failure = error; },
      );
      const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));
      while (!done) {
        const pending = tasks
          .filter(item => !item.cancelled)
          .sort((left, right) => left.at - right.at || left.id - right.id);
        if (pending.length === 0) {
          throw new Error("settle left its wait pending with no scheduled timer or frame");
        }
        const next = pending[0]!;
        next.cancelled = true;
        if (next.at > now) now = next.at;
        if (next.at === 2000 && atDeadline !== "captured" && atDeadline !== "late" && atDeadline !== "no-frame" && !pendingMode) {
          captured.playState = "finished";
        }
        next.run();
        await flush();
      }
      if (failure !== undefined) throw failure;
      return value;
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

  test("accepts a pending animation whose first frame arrives after the grace timer", async () => {
    await lateFrame("pending");
  });

  test("rejects a pending animation that never starts while frames are delivered", async () => {
    await expect(lateFrame("pending-stuck")).rejects.toThrow(/2000 ms .*running animations: ripple/);
  });

  test("rejects a pending animation on a hidden document that never frames", async () => {
    await expect(lateFrame("pending-no-frame")).rejects.toThrow(/2000 ms .*running animations: ripple/);
  });

  test("rejects a still-running captured animation missing from the fresh scan", async () => {
    await expect(lateFrame("captured")).rejects.toThrow(/2000 ms .*running animations: ripple/);
  });

  test("rejects a new animation that started after the captured one ended", async () => {
    await expect(lateFrame("replacement")).rejects.toThrow(/2000 ms .*running animations: child/);
  });

  test("rejects with the deadline error when no frame ever arrives", async () => {
    await expect(lateFrame("no-frame")).rejects.toThrow(/2000 ms .*running animations: ripple/);
  });

  test("settles an empty document when the confirmation frame never arrives", async () => {
    await lateFrame("no-frame-confirmation");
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

// Exercise both Step 1 and Step 2 together against a virtual DOM and clock,
// testing the idle fast path as well as planted late animations and planted late scrolls.
async function runIdleScenario(scenario:
  | "idle-no-overflow"
  | "idle-with-overflow"
  | "planted-late-animation"
  | "planted-late-scroll-overflow"
  | "planted-late-scroll-dynamic",
) {
  let now = 0;
  let nextId = 1;
  let evaluateCalls = 0;
  let animFrames = 0;
  let scrollFramesCount = 0;
  let scrollTop = 0;
  let scrollHeight = scenario === "idle-with-overflow" || scenario === "planted-late-scroll-overflow" ? 1600 : 600;
  const clientHeight = 600;
  let lateAnimActive = false;
  const lateAnim = { id: "planted-late", playState: "running" };
  let onScroll: (() => void) | undefined;

  const page = {
    async evaluate(callback: Function, args: unknown) {
      evaluateCalls++;
      const callIndex = evaluateCalls;
      type Task = { at: number; id: number; cancelled: boolean; run: () => void };
      const tasks: Task[] = [];
      const schedule = (at: number, run: () => void): number => {
        const id = nextId++;
        tasks.push({ at, id, cancelled: false, run });
        return id;
      };
      const cancel = (id: number): void => {
        const task = tasks.find(item => item.id === id);
        if (task) task.cancelled = true;
      };
      const context = {
        args,
        Element: class {},
        HTMLElement: class {},
        KeyframeEffect: class {},
        CSSAnimation: class {},
        CSSTransition: class {},
        getComputedStyle: () => ({ overflowX: "visible", overflowY: "visible" }),
        Date: { now: () => now },
        performance: { now: () => now },
        document: {
          visibilityState: "visible",
          hidden: false,
          scrollingElement: {
            scrollLeft: 0,
            get scrollTop() { return scrollTop; },
            scrollWidth: 800,
            clientWidth: 800,
            get scrollHeight() { return scrollHeight; },
            clientHeight,
          },
          querySelectorAll: () => [],
          addEventListener(_type: string, handler: () => void) { onScroll = handler; },
          removeEventListener() { onScroll = undefined; },
          getAnimations() {
            return lateAnimActive ? [lateAnim] : [];
          },
        },
        setTimeout(run: () => void, delay: number) {
          return schedule(now + Math.max(0, delay), run);
        },
        clearTimeout(id: number) { cancel(id); },
        cancelAnimationFrame(id: number) { cancel(id); },
        requestAnimationFrame(run: () => void) {
          return schedule(now + 16, () => {
            if (callIndex === 1) {
              animFrames++;
              if (scenario === "planted-late-animation" && animFrames === 1) {
                lateAnimActive = true;
              }
              if (scenario === "planted-late-scroll-dynamic" && animFrames === 1) {
                scrollHeight = 1800;
                scrollTop += 20;
                onScroll?.();
              }
            } else {
              scrollFramesCount++;
              if (scenario === "planted-late-scroll-overflow" && scrollFramesCount >= 2) {
                scrollTop += 12;
                onScroll?.();
              }
              if (scenario === "planted-late-scroll-dynamic") {
                scrollTop += 12;
                onScroll?.();
              }
            }
            run();
          });
        },
      };
      let done = false;
      let value: unknown;
      let failure: unknown;
      const result = runInNewContext(`(${callback})(args)`, context) as Promise<unknown>;
      result.then(
        (resolved) => { done = true; value = resolved; },
        (error) => { done = true; failure = error; },
      );
      const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));
      while (!done) {
        const pending = tasks
          .filter(item => !item.cancelled)
          .sort((left, right) => left.at - right.at || left.id - right.id);
        if (pending.length === 0) throw new Error("virtual clock stalled");
        const next = pending[0]!;
        next.cancelled = true;
        if (next.at > now) now = next.at;
        next.run();
        await flush();
      }
      if (failure !== undefined) throw failure;
      return value;
    },
  } as unknown as Page;

  await settle(page, { animationCapMs: 120 });
  return { evaluateCalls, animFrames, scrollFramesCount };
}

describe("idle fast path and planted late motion", () => {
  test("skips Step 2 on an idle page with no scrollable overflow (1 frame total)", async () => {
    const res = await runIdleScenario("idle-no-overflow");
    expect(res).toEqual({ evaluateCalls: 1, animFrames: 1, scrollFramesCount: 0 });
  });

  test("counts Step 1's quiet interval on an idle scrollable page (3 total quiet frames)", async () => {
    const res = await runIdleScenario("idle-with-overflow");
    expect(res).toEqual({ evaluateCalls: 2, animFrames: 1, scrollFramesCount: 3 });
  });

  test("planted late animation starting on the confirmation frame still goes red", async () => {
    await expect(runIdleScenario("planted-late-animation")).rejects.toThrow(
      /timed out waiting for animation completion after 120 ms \(running animations: planted-late\)/,
    );
  });

  test("planted late scroll starting on Frame 2 of a scrollable page still goes red", async () => {
    await expect(runIdleScenario("planted-late-scroll-overflow")).rejects.toThrow(
      /was still scrolling after 120 ms/,
    );
  });

  test("planted late scroll that dynamically adds overflow on Frame 1 still goes red", async () => {
    await expect(runIdleScenario("planted-late-scroll-dynamic")).rejects.toThrow(
      /was still scrolling after 120 ms/,
    );
  });
});
