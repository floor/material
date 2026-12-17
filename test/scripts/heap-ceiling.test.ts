import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  applyIdleCeilingEdits, CEILING_BLIND_SPOT, commitIdleCeiling, heapWarmupCount, idleCeilingBytes,
  idleRowIsNamedNoisy, readIdleCeilingRuns, replaceIdleCeiling, reviewIdleCeiling, WARMUP_SETTLED_TEXT,
} from "../../scripts/heap-ceiling";

const checkbox = [5854.6, 5853.3, 5911.9, 5855.2, 5854.4];

test("five checkbox gate runs compute the idle ceiling", () => {
  expect(idleCeilingBytes(checkbox)).toBe(6062);
  const review = reviewIdleCeiling(5970, checkbox, false);
  expect(review.max).toBe(5911.9);
  expect(review.margin).toBe(150);
  expect(review.next).toBe(6062);
  expect(review.spread).toBeLessThan(0.05);
  expect(review.noisy).toBe(false);
  expect(review.stale).toBe(false);
  expect(review.action).toBe("raise");
  expect(commitIdleCeiling(review, undefined)).toEqual({
    ceiling: 5970,
    failure: "raise to 6062 needs a stated reason",
  });
  expect(commitIdleCeiling(review, "the 5,911.9 run is inside the new margin")).toEqual({ ceiling: 6062 });
  // The settled n=1,000 reading is 5,911.6. One 56 B step stays in the max.
  const step = [5855.6, 5855.6, 5911.6, 5855.6, 5855.6];
  expect(Math.max(...step) - Math.min(...step)).toBeCloseTo(56, 5);
  expect(reviewIdleCeiling(5970, step).noisy).toBe(false);
  expect(idleCeilingBytes(step)).toBe(6062);
  expect(idleCeilingBytes([5911.6, 5911.6, 5911.6, 5911.6, 5911.6])).toBe(6062);
});

test("two percent replaces the 150 B floor once the max is large enough", () => {
  const runs = [8000, 8000, 8000, 8000, 8000];
  expect(idleCeilingBytes(runs)).toBe(8160);
  expect(reviewIdleCeiling(8160, runs).action).toBe("keep");
});

test("a stale ceiling lowers in the commit and a small drop does too", () => {
  const stale = reviewIdleCeiling(7000, checkbox, false);
  expect(stale.stale).toBe(true);
  expect(stale.action).toBe("lower");
  expect(commitIdleCeiling(stale, undefined).ceiling).toBe(6062);
  const withinTwice = reviewIdleCeiling(6200, checkbox, false);
  expect(withinTwice.stale).toBe(false);
  expect(withinTwice.action).toBe("lower");
  expect(commitIdleCeiling(withinTwice, undefined).ceiling).toBe(6062);
});

test("a spread over 5% or a named row stays noisy and is not rewritten", () => {
  const spread = reviewIdleCeiling(100, [100, 100, 100, 100, 110], false);
  expect(spread.noisy).toBe(true);
  expect(spread.action).toBe("keep");
  expect(commitIdleCeiling(spread, "ignored because noisy").ceiling).toBe(100);
  const edge = reviewIdleCeiling(100, [95, 100, 100, 100, 100], false);
  expect(edge.spread).toBeCloseTo(0.05);
  expect(edge.noisy).toBe(false);
  expect(idleRowIsNamedNoisy("timepicker", "element")).toBe(true);
  expect(idleRowIsNamedNoisy("divider", "element")).toBe(true);
  expect(idleRowIsNamedNoisy("checkbox", "element")).toBe(false);
  const named = reviewIdleCeiling(5970, checkbox, true);
  expect(named.noisy).toBe(true);
  expect(named.action).toBe("keep");
  expect(commitIdleCeiling(named, undefined).ceiling).toBe(5970);
});

test("the warm-up count stays at most 200", () => {
  expect(heapWarmupCount(1000, false)).toBe(200);
  expect(heapWarmupCount(200, false)).toBe(40);
  expect(heapWarmupCount(50, false)).toBe(20);
  expect(heapWarmupCount(1000, true)).toBe(5);
  expect(WARMUP_SETTLED_TEXT).toContain("warm-up 20");
  expect(WARMUP_SETTLED_TEXT).toContain("56 B");
});

test("ceiling runs are five numbers and a rewrite stays inside its row", () => {
  expect(readIdleCeilingRuns(JSON.stringify({ rows: [{ id: "checkbox", kind: "element", runs: checkbox }] }))).toHaveLength(1);
  expect(() => readIdleCeilingRuns('{"rows":[{"id":"checkbox","kind":"element","runs":[1,2,3]}]}')).toThrow("5 finite");
  const source = [
    '  { id: "button", factoryIdleMaxB: 5989, elementIdleMaxB: 7031 },',
    '  { id: "checkbox", factoryIdleMaxB: 5030, elementIdleMaxB: 5970 },',
  ].join("\n");
  const next = replaceIdleCeiling(source, "checkbox", "element", 6062);
  expect(next).toContain('id: "checkbox", factoryIdleMaxB: 5030, elementIdleMaxB: 6062');
  expect(next).toContain("elementIdleMaxB: 7031");
  expect(CEILING_BLIND_SPOT).toContain("150-300 B");
  const check = readFileSync(new URL("../../scripts/check-heap-budgets.ts", import.meta.url), "utf8");
  const checkboxRow = (text: string) => {
    const start = text.indexOf('id: "checkbox"');
    const nextRow = text.indexOf("\n  {\n", start);
    return text.slice(start, nextRow < 0 ? text.length : nextRow);
  };
  const before = checkboxRow(check);
  const current = Number(/elementIdleMaxB:\s*(\d+)/.exec(before)?.[1]);
  const raised = current + 1;
  const rewritten = replaceIdleCeiling(check, "checkbox", "element", raised);
  const after = checkboxRow(rewritten);
  expect(Number.isInteger(current)).toBe(true);
  expect(rewritten).not.toBe(check);
  expect(after).toBe(before.replace(/elementIdleMaxB:\s*\d+/, `elementIdleMaxB: ${raised}`));
  expect(rewritten.replace(after, before)).toBe(check);
});

test("a failing run writes no ceiling edit", () => {
  const source = '  { id: "checkbox", factoryIdleMaxB: 5030, elementIdleMaxB: 5970 },';
  const edit = [{ id: "checkbox", kind: "element" as const, ceiling: 6062 }];
  expect(applyIdleCeilingEdits(source, ["checkbox element idle over"], edit)).toBeUndefined();
  expect(applyIdleCeilingEdits(source, [], [])).toBeUndefined();
  const clean = applyIdleCeilingEdits(source, [], edit);
  expect(clean).toContain("elementIdleMaxB: 6062");
  expect(source).toContain("elementIdleMaxB: 5970");
});
