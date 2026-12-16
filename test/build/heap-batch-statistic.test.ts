// test/build/heap-batch-statistic.test.ts
import { describe, expect, test } from "bun:test";
import {
  clampedLateIncrements,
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
});
