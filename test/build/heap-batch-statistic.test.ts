// test/build/heap-batch-statistic.test.ts
import { describe, expect, test } from "bun:test";
import {
  batchCodeGate,
  clampedLateIncrements,
  lateCodeNet,
  lateCodeSaturation,
  secondLowestLateIncrement,
} from "../../scripts/heap-batch-statistic";

describe("heap batch code saturation statistic", () => {
  test("clamps negative increments and takes the second-lowest", () => {
    expect(clampedLateIncrements([-228, 0, 292, 2108])).toEqual([0, 0, 292, 2108]);
    expect(secondLowestLateIncrement([-228, 0, 292, 2108])).toBe(0);
    expect(secondLowestLateIncrement([512, 512, 512, 0])).toBe(512);
    expect(secondLowestLateIncrement([0, 0, 0, 2108])).toBe(0);
    expect(() => secondLowestLateIncrement([512])).toThrow("At least two late increments");
  });

  test("three growing intervals with one flat interval fail the 1024 B allowance", () => {
    const saturation = lateCodeSaturation([[512, 512, 512, 0]]);
    expect(saturation).toBe(2048);
    expect(saturation).toBeGreaterThan(1024);
  });

  test("one late spike with flat intervals passes the 1024 B allowance", () => {
    const saturation = lateCodeSaturation([[0, 0, 0, 2108]]);
    expect(saturation).toBe(0);
    expect(saturation).toBeLessThanOrEqual(1024);
  });

  test("uses the median trial and scales a 10k increment to the 40k span", () => {
    expect(lateCodeSaturation([[512, 512, 512, 0], [512, 512, 512, 0], [0, 0, 0, 0]])).toBe(2048);
    expect(lateCodeSaturation([[0, 0, 0, 2108], [512, 512, 512, 0], [0, 0, 0, 0]])).toBe(0);
    expect(lateCodeSaturation([[0, 0, 0, 2108]])).toBe(0);
  });

  test("median net bound catches a steady leak that the second-lowest statistic misses", () => {
    const steady = batchCodeGate([[512, 512, 512, 0]], 1024);
    expect(steady.saturation).toBe(2048);
    expect(steady.net).toBe(1536);
    expect(steady.pass).toBe(false);
  });

  // Published trial rows from the final verification runs 1, 8 and 10.
  const published = {
    1: [[-7680, 112, 8196, -8312], [-7680, 112, 8196, -8312], [-8200, 632, 8196, -8312]],
    8: [[-7680, 632, 9936, -8312], [-7680, 112, 9272, -8252], [-8200, 632, 8196, -8312]],
    10: [[-8200, 632, 8196, -8312], [-6228, 112, 8196, -8312], [-6544, 632, 8196, -8312]],
  } as const;

  test("published runs 1, 8 and 10 pass unmodified with negative net medians and sat 0", () => {
    expect(lateCodeNet(published[1])).toBe(-7684);
    expect(lateCodeNet(published[8])).toBe(-6548);
    expect(lateCodeNet(published[10])).toBe(-6232);
    for (const run of [published[1], published[8], published[10]]) {
      const gate = batchCodeGate(run, 1024);
      expect(gate.saturation).toBe(0);
      expect(gate.net).toBeLessThan(0);
      expect(gate.pass).toBe(true);
    }
  });

  test("published runs with +2560 B per 10k interval in every trial fail via the net bound", () => {
    const expected = { 1: 2556, 8: 3692, 10: 4008 } as const;
    for (const id of [1, 8, 10] as const) {
      const leaked = published[id].map((trial) => trial.map((value) => value + 2560));
      const gate = batchCodeGate(leaked, 1024);
      // The second-lowest statistic alone still passes; the restored net bound fails.
      expect(gate.saturation).toBe(0);
      expect(gate.net).toBe(expected[id]);
      expect(gate.net).toBeGreaterThan(1024);
      expect(gate.pass).toBe(false);
    }
  });
});
