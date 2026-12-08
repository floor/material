import { expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { markServerDocument } from "../../../src/core/dom/server-document";
import { observeMotion, startFrameMotion, type MotionObservation } from "../../../src/core/motion/observe";
import { isReducedMotion, readMotionDuration, readMotionSpring } from "../../../src/core/motion/reader";

test("the owning window supplies style and preference; server realms short-circuit independently", () => {
  const view = new JSDOM("<div></div>").window;
  const target = view.document.querySelector("div")!;
  target.style.setProperty("--custom-sys-motion-duration-short4", ".35s");
  target.style.setProperty("--custom-carousel-settle-spring-stiffness", "880");
  let reads = 0;
  let mediaQueries = 0;
  const computed = view.getComputedStyle.bind(view);
  const ownStyle = (element: Element) => {
    reads += 1;
    return computed(element);
  };
  Object.defineProperties(view, {
    matchMedia: { value: () => { mediaQueries += 1; return { matches: true }; } },
    getComputedStyle: { value: ownStyle, configurable: true },
  });
  expect(readMotionDuration("short4", target, "custom")).toBe(350);
  expect(readMotionSpring("carousel-settle", target, "custom")).toMatchObject({
    damping: 1, stiffness: 880, reduced: true,
  });
  target.style.setProperty("--custom-carousel-settle-spring-stiffness", "Infinity");
  expect(readMotionSpring("carousel-settle", target, "custom").stiffness).toBe(400);
  expect(reads).toBe(3);
  expect(mediaQueries).toBe(2);

  Object.defineProperty(view, "getComputedStyle", { value: undefined });
  expect(readMotionDuration("short4", target, "custom")).toBe(200);
  expect(isReducedMotion(target)).toBe(false);

  Object.defineProperty(view, "getComputedStyle", { value: ownStyle });
  markServerDocument(view.document);
  expect(readMotionDuration("short4", target, "custom")).toBe(200);
  expect(isReducedMotion(target)).toBe(false);
  expect(reads).toBe(3);
  expect(mediaQueries).toBe(2);
  view.close();
});

test("observers see independent run and segment clocks and ignore stale completion", () => {
  const view = new JSDOM("<div></div>").window;
  const details = {
    element: view.document.querySelector("div")!,
    property: "opacity",
    token: "fast-effects",
    kind: "spring",
    expectedDurationMs: 175,
    reduced: false,
  } as const;
  const observations: MotionObservation[] = [];
  let now = 10;
  expect(startFrameMotion(details, () => now)).toBeUndefined();
  const offThrow = observeMotion(() => { throw new Error("observer failure"); });
  const offRecord = observeMotion((event) => { observations.push(event); });
  try {
    const a = startFrameMotion(details, () => now)!;
    now = 12;
    const b = startFrameMotion(details, () => now)!;
    now = 30;
    const segment = a.retarget(details);
    now = 47;
    b.finish(b.segmentId);
    now = 55;
    a.finish(segment);
    a.finish(a.segmentId);

    const [aStart, bStart] = observations;
    expect(aStart.runId).not.toBe(bStart.runId);
    expect(observations.map(({ phase, runId, segmentId, timestamp, actualDurationMs }) =>
      [phase, runId === aStart.runId ? "A" : "B", segmentId, timestamp, actualDurationMs],
    )).toEqual([
      ["start", "A", 1, 10, undefined],
      ["start", "B", 1, 12, undefined],
      ["cancel", "A", 1, 30, 20],
      ["retarget", "A", 2, 30, undefined],
      ["finish", "B", 1, 47, 35],
      ["finish", "A", 2, 55, 25],
    ]);
  } finally {
    offRecord();
    offThrow();
    view.close();
  }
});
