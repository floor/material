import { describe, expect, test } from "bun:test";
import { meetsBoundLimit, parseBoundLimit } from "../../scripts/conformance/matrix";

describe("bound limit citations in the conformance matrix (#1341)", () => {
  test("parses parenthesised and unparenthesised minimum/maximum citations", () => {
    expect(parseBoundLimit("4dp (minimum)")).toEqual({ limit: 4, kind: "minimum" });
    expect(parseBoundLimit("32dp (maximum)")).toEqual({ limit: 32, kind: "maximum" });
    expect(parseBoundLimit("48dp minimum")).toEqual({ limit: 48, kind: "minimum" });
    expect(parseBoundLimit("16.5dp maximum")).toEqual({ limit: 16.5, kind: "maximum" });
    expect(parseBoundLimit("4dp (minimum")).toBeUndefined();
    expect(parseBoundLimit("4dp minimum)")).toBeUndefined();
    expect(parseBoundLimit("4dp")).toBeUndefined();
  });

  test("parenthesised minimum citation matches at or above the bound and drifts below it", () => {
    expect(meetsBoundLimit("4dp (minimum)", "4px")).toBe(true);
    expect(meetsBoundLimit("4dp (minimum)", "8px")).toBe(true);
    expect(meetsBoundLimit("4dp (minimum)", "3.9px")).toBe(false);
    expect(meetsBoundLimit("4dp (minimum)", "0px")).toBe(false);
  });

  test("parenthesised maximum citation matches at or below the bound and drifts above it", () => {
    expect(meetsBoundLimit("32dp (maximum)", "32px")).toBe(true);
    expect(meetsBoundLimit("32dp (maximum)", "16px")).toBe(true);
    expect(meetsBoundLimit("32dp (maximum)", "32.1px")).toBe(false);
    expect(meetsBoundLimit("32dp (maximum)", "40px")).toBe(false);
  });

  test("unparenthesised bound citations keep working on both sides of the bound", () => {
    expect(meetsBoundLimit("48dp minimum", "48px")).toBe(true);
    expect(meetsBoundLimit("48dp minimum", "52px")).toBe(true);
    expect(meetsBoundLimit("48dp minimum", "34px")).toBe(false);
    expect(meetsBoundLimit("32dp maximum", "32px")).toBe(true);
    expect(meetsBoundLimit("32dp maximum", "33px")).toBe(false);
  });

  test("non-bound references and non-pixel readings return undefined", () => {
    expect(meetsBoundLimit("4dp", "4px")).toBeUndefined();
    expect(meetsBoundLimit("4dp (minimum)", "auto")).toBeUndefined();
    expect(meetsBoundLimit("4dp (minimum)", "4")).toBeUndefined();
  });
});
