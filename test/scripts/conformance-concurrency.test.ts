import { describe, expect, test } from "bun:test";
import {
  DEFAULT_FIXTURE_CONCURRENCY, FIXTURE_CONCURRENCY_ENV, concurrencyLine, resolveFixtureConcurrency,
} from "../../scripts/conformance/concurrency";

describe("conformance fixture concurrency", () => {
  test("defaults to four fixtures in parallel", () => {
    expect(DEFAULT_FIXTURE_CONCURRENCY).toBe(4);
    expect(resolveFixtureConcurrency({}, [])).toBe(4);
  });

  test("the environment variable changes the cap", () => {
    expect(resolveFixtureConcurrency({ [FIXTURE_CONCURRENCY_ENV]: "7" }, [])).toBe(7);
    expect(resolveFixtureConcurrency({ [FIXTURE_CONCURRENCY_ENV]: " 2 " }, [])).toBe(2);
    expect(resolveFixtureConcurrency({ [FIXTURE_CONCURRENCY_ENV]: "1" }, [])).toBe(1);
  });

  test("--jobs overrides the environment variable", () => {
    expect(resolveFixtureConcurrency({ [FIXTURE_CONCURRENCY_ENV]: "7" }, ["--jobs=3"])).toBe(3);
    expect(resolveFixtureConcurrency({}, ["--check", "--jobs=12"])).toBe(12);
  });

  test("a value that is not a positive integer is an error, not a fallback", () => {
    expect(() => resolveFixtureConcurrency({ [FIXTURE_CONCURRENCY_ENV]: "0" }, [])).toThrow(/positive integer/);
    expect(() => resolveFixtureConcurrency({ [FIXTURE_CONCURRENCY_ENV]: "many" }, [])).toThrow(/positive integer/);
    expect(() => resolveFixtureConcurrency({}, ["--jobs=0"])).toThrow(/positive integer/);
    expect(() => resolveFixtureConcurrency({}, ["--jobs=2.5"])).toThrow(/positive integer/);
    expect(() => resolveFixtureConcurrency({}, ["--jobs="])).toThrow(/positive integer/);
  });

  test("the run prints the cap it used", () => {
    expect(concurrencyLine(4)).toBe("conformance: at most 4 fixture scripts run in parallel");
    expect(concurrencyLine(1)).toBe("conformance: at most 1 fixture script run in parallel");
  });
});
