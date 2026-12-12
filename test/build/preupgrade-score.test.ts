import { expect, test } from "bun:test";
import { THRESHOLD } from "../../scripts/preupgrade-moves";
import { score, type Box, type Snapshot } from "../../scripts/preupgrade-score";

const viewport = { x: 0, y: 0, w: 400, h: 800 };
const stage = { ...viewport, w: 360, h: 130 };
const state = (hosts: Box[], siblings: Box[] = []): Snapshot => ({
  frame: stage,
  hosts,
  siblings,
  labels: hosts.map(() => null),
});

test("a previously empty host contributes neither impact nor distance", () => {
  const appeared = { x: 4, y: 16, w: 400, h: 64 };
  for (const previous of [
    { x: 0, y: 0, w: 0, h: 0 },
    { x: 0, y: 0, w: 0, h: 64 },
    { x: 0, y: 0, w: 360, h: 0 },
  ]) {
    expect(score(state([previous]), state([appeared]))).toBe(0);
  }
});

test("a visible host resizing at the same origin does not shift", () => {
  expect(score(
    state([{ x: 0, y: 0, w: 80, h: 40 }]),
    state([{ x: 0, y: 0, w: 400, h: 64 }]),
  )).toBe(0);
});

test("the 90 px following-block control agrees with the viewport score and clears the stage threshold", () => {
  const host = { x: 0, y: 0, w: 360, h: 0 };
  const following = { x: 0, y: 20, w: 360, h: 20 };
  const before = state([host], [following]);
  const after = state([{ ...host, w: 400, h: 64 }], [{ ...following, y: 110 }]);
  expect(score(before, after, viewport)).toBe(0.0050625);
  expect(score(before, after)).toBeCloseTo(0.0769230769, 10);
  expect(score(before, after)).toBeGreaterThan(THRESHOLD);
});

test("a moving and resizing source uses its displacement and the union of both boxes", () => {
  const bounds = { x: 0, y: 0, w: 100, h: 100 };
  const before = { x: 0, y: 0, w: 20, h: 20 };
  const after = { x: 5, y: 10, w: 50, h: 30 };
  // The boxes overlap by 15 × 10. The maximum displacement is 10 px.
  expect(score(state([before]), state([after]), bounds)).toBeCloseTo(0.0175, 10);
});
