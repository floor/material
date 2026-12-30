import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  FACTORY_SUB_DELTA_MAX_B, factorySubIdleDelta, factorySubIdleOverLimit, splitHeapBytes,
} from "../../scripts/heap-subidle";

const perInstance = (before: { jsDataBytes: number; codeBytes: number }, mounted: { jsDataBytes: number; codeBytes: number }, n: number) =>
  (splitHeapBytes(mounted) - splitHeapBytes(before)) / n;

test("a usedSize jump with steady JS data and code stays inside the factory sub-idle limit", () => {
  // usedSize jumped by about 181 B per instance; JS data and code stayed put.
  // The usedSize delta is 271 B against the 160 B limit. Data plus code is 92 B.
  const usedIdle = [4_900, 5_081, 4_902];
  const usedSub = [5_173, 5_175, 5_171];
  expect(factorySubIdleDelta(usedIdle, usedSub)).toBe(271);
  expect(factorySubIdleOverLimit(factorySubIdleDelta(usedIdle, usedSub))).toBe(true);

  const n = 1000;
  const idle = [
    perInstance({ jsDataBytes: 0, codeBytes: 0 }, { jsDataBytes: 4_000_000, codeBytes: 900_000 }, n),
    perInstance({ jsDataBytes: 0, codeBytes: 0 }, { jsDataBytes: 4_002_000, codeBytes: 901_000 }, n),
    perInstance({ jsDataBytes: 0, codeBytes: 0 }, { jsDataBytes: 3_998_000, codeBytes: 900_000 }, n),
  ];
  const sub = [
    perInstance({ jsDataBytes: 0, codeBytes: 0 }, { jsDataBytes: 4_090_000, codeBytes: 902_000 }, n),
    perInstance({ jsDataBytes: 0, codeBytes: 0 }, { jsDataBytes: 4_092_000, codeBytes: 903_000 }, n),
    perInstance({ jsDataBytes: 0, codeBytes: 0 }, { jsDataBytes: 4_088_000, codeBytes: 902_000 }, n),
  ];
  const delta = factorySubIdleDelta(idle, sub);
  expect(delta).toBeCloseTo(92, 5);
  expect(factorySubIdleOverLimit(delta)).toBe(false);
});

test("a real 200 B growth in JS data fails the factory sub-idle limit", () => {
  const n = 1000;
  const idle = [
    perInstance({ jsDataBytes: 100, codeBytes: 50 }, { jsDataBytes: 4_000_100, codeBytes: 900_050 }, n),
    perInstance({ jsDataBytes: 100, codeBytes: 50 }, { jsDataBytes: 4_000_100, codeBytes: 900_050 }, n),
    perInstance({ jsDataBytes: 100, codeBytes: 50 }, { jsDataBytes: 4_000_100, codeBytes: 900_050 }, n),
  ];
  const sub = [
    perInstance({ jsDataBytes: 100, codeBytes: 50 }, { jsDataBytes: 4_200_100, codeBytes: 900_050 }, n),
    perInstance({ jsDataBytes: 100, codeBytes: 50 }, { jsDataBytes: 4_200_100, codeBytes: 900_050 }, n),
    perInstance({ jsDataBytes: 100, codeBytes: 50 }, { jsDataBytes: 4_200_100, codeBytes: 900_050 }, n),
  ];
  const delta = factorySubIdleDelta(idle, sub);
  expect(delta).toBe(200);
  expect(factorySubIdleOverLimit(delta)).toBe(true);
});

test("a real 200 B growth in code fails the factory sub-idle limit", () => {
  const n = 1000;
  const idle = [
    perInstance({ jsDataBytes: 100, codeBytes: 50 }, { jsDataBytes: 4_000_100, codeBytes: 900_050 }, n),
    perInstance({ jsDataBytes: 100, codeBytes: 50 }, { jsDataBytes: 4_000_100, codeBytes: 900_050 }, n),
    perInstance({ jsDataBytes: 100, codeBytes: 50 }, { jsDataBytes: 4_000_100, codeBytes: 900_050 }, n),
  ];
  const sub = [
    perInstance({ jsDataBytes: 100, codeBytes: 50 }, { jsDataBytes: 4_000_100, codeBytes: 1_100_050 }, n),
    perInstance({ jsDataBytes: 100, codeBytes: 50 }, { jsDataBytes: 4_000_100, codeBytes: 1_100_050 }, n),
    perInstance({ jsDataBytes: 100, codeBytes: 50 }, { jsDataBytes: 4_000_100, codeBytes: 1_100_050 }, n),
  ];
  const delta = factorySubIdleDelta(idle, sub);
  expect(delta).toBe(200);
  expect(factorySubIdleOverLimit(delta)).toBe(true);
});

test("the heap check reads factory sub-idle from JS data plus code", () => {
  const check = readFileSync(new URL("../../scripts/check-heap-budgets.ts", import.meta.url), "utf8");
  expect(check).toContain("[sub-idle] factory sub-idle is subscribed minus idle, JS data plus code");
  expect(check).toContain("facIdleSplit.push((splitHeapBytes(mounted.split) - splitHeapBytes(before.split)) / n)");
  expect(check).toContain("facSubSplit.push((splitHeapBytes(mounted.split) - splitHeapBytes(before.split)) / n)");
  expect(check).toContain("factorySubIdleDelta(facIdleSplit, facSubSplit)");
  expect(check).not.toContain("facSubLive");
});
