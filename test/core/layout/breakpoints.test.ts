// test/core/layout/breakpoints.test.ts
//
// The resolved profile read from read-only `--<prefix>-breakpoint-*` values:
// parse, validate, fall back to the generated defaults, and report the root
// profile for development mismatch diagnostics.
import { describe, expect, test } from "bun:test";
import {
  BREAKPOINT_DEFAULTS,
  DEFAULT_BREAKPOINT_PROFILE,
  DEFAULT_BREAKPOINT_TUPLE,
  isValidBreakpointValues,
  parseBreakpointValue,
  profileFromTuple,
  profileKey,
  readBreakpointProfile,
  tupleOfProfile,
  type BreakpointTuple,
} from "../../../src/core/layout/breakpoints";

const CUSTOM: BreakpointTuple = [0, 640, 900, 1280, 1920];
const NAMES = ["compact", "medium", "expanded", "large", "extra-large"] as const;

const styleOf = (values: Partial<Record<(typeof NAMES)[number], string>>) => ({
  getPropertyValue: (name: string) => {
    const match = /^--mtrl-breakpoint-(.+)$/.exec(name);
    return match ? (values[match[1] as (typeof NAMES)[number]] ?? "") : "";
  },
});

const fakeFrame = (local: Partial<Record<(typeof NAMES)[number], string>>, root?: Partial<Record<(typeof NAMES)[number], string>>) => {
  const frame = { ownerDocument: undefined as unknown };
  const rootElement = { ownerDocument: undefined as unknown };
  const doc = {
    defaultView: {
      getComputedStyle: (element: unknown) => styleOf(element === frame ? local : root ?? {}),
    },
    documentElement: rootElement,
  };
  frame.ownerDocument = doc;
  rootElement.ownerDocument = doc;
  return frame as unknown as Element;
};

const full = (values: readonly number[]): Record<(typeof NAMES)[number], string> =>
  Object.fromEntries(NAMES.map((name, index) => [name, `${values[index]}px`])) as Record<(typeof NAMES)[number], string>;

describe("breakpoint tuple and profile", () => {
  test("defaults are frozen and map compact through extra-large in order", () => {
    expect(Object.isFrozen(BREAKPOINT_DEFAULTS)).toBe(true);
    expect(Object.is(DEFAULT_BREAKPOINT_TUPLE, BREAKPOINT_DEFAULTS)).toBe(true);
    expect([...BREAKPOINT_DEFAULTS]).toEqual([0, 600, 840, 1200, 1600]);
    expect(DEFAULT_BREAKPOINT_PROFILE).toEqual({
      compact: 0, medium: 600, expanded: 840, large: 1200, "extra-large": 1600,
    });
    expect(Object.isFrozen(DEFAULT_BREAKPOINT_PROFILE)).toBe(true);
  });

  test("profileFromTuple, tupleOfProfile and profileKey round-trip a complete profile", () => {
    const profile = profileFromTuple(CUSTOM);
    expect(Object.isFrozen(profile)).toBe(true);
    expect(tupleOfProfile(profile)).toEqual([...CUSTOM]);
    expect(profileKey(profile)).toBe("0,640,900,1280,1920");
    expect(profileKey(DEFAULT_BREAKPOINT_PROFILE)).not.toBe(profileKey(profile));
  });

  test("validates ascending finite non-negative values", () => {
    expect(isValidBreakpointValues([0, 600, 840, 1200, 1600])).toBe(true);
    expect(isValidBreakpointValues([1, 2, 3, 4, 5])).toBe(true);
    expect(isValidBreakpointValues([0, 600, 840, 1200])).toBe(false);
    expect(isValidBreakpointValues([0, 600, 600, 1200, 1600])).toBe(false);
    expect(isValidBreakpointValues([0, 600, 840, 1200, 1600, 2000])).toBe(false);
    expect(isValidBreakpointValues([-1, 600, 840, 1200, 1600])).toBe(false);
    expect(isValidBreakpointValues([0, 600, Infinity, 1200, 1600])).toBe(false);
    expect(isValidBreakpointValues([0, 600, NaN, 1200, 1600])).toBe(false);
  });

  test("parses unitless 0 and finite px lengths", () => {
    expect(parseBreakpointValue("0")).toBe(0);
    expect(parseBreakpointValue("0px")).toBe(0);
    expect(parseBreakpointValue(" 600px ")).toBe(600);
    expect(parseBreakpointValue("840.5px")).toBe(840.5);
    for (const raw of ["", "600", "-600px", "1e3px", "auto", "600rem", "NaNpx", "calc(600px)"]) {
      expect(parseBreakpointValue(raw)).toBeNull();
    }
  });
});

describe("readBreakpointProfile", () => {
  test("falls back to generated defaults without CSS", () => {
    const read = readBreakpointProfile(fakeFrame({}), "mtrl");
    expect(read.present).toBe(false);
    expect(read.profile).toBe(DEFAULT_BREAKPOINT_PROFILE);
    expect(read.error).toBeUndefined();
  });

  test("requires all five local values together", () => {
    const read = readBreakpointProfile(fakeFrame({ compact: "0", medium: "640px" }), "mtrl");
    expect(read.present).toBe(true);
    expect(read.profile).toBe(DEFAULT_BREAKPOINT_PROFILE);
    expect(read.error).toMatch(/all five/);
  });

  test("refuses non-px and non-ascending values in favour of the defaults", () => {
    const unpix = readBreakpointProfile(fakeFrame({ ...full(CUSTOM), large: "1280" }), "mtrl");
    expect(unpix.profile).toBe(DEFAULT_BREAKPOINT_PROFILE);
    expect(unpix.error).toMatch(/ascending finite px/);
    const descending = readBreakpointProfile(fakeFrame(full([0, 900, 640, 1280, 1920])), "mtrl");
    expect(descending.profile).toBe(DEFAULT_BREAKPOINT_PROFILE);
    expect(descending.error).toMatch(/ascending finite px/);
  });

  test("returns a complete valid local profile and reports the root profile alongside", () => {
    const local = readBreakpointProfile(fakeFrame(full(CUSTOM)), "mtrl");
    expect(local.present).toBe(true);
    expect(local.profile).toEqual(profileFromTuple(CUSTOM));
    expect(local.root).toBeUndefined();
    expect(local.error).toBeUndefined();

    const both = readBreakpointProfile(fakeFrame(full(CUSTOM), full([0, 600, 840, 1200, 1600])), "mtrl");
    expect(both.profile).toEqual(profileFromTuple(CUSTOM));
    expect(both.root).toEqual(DEFAULT_BREAKPOINT_PROFILE);
    expect(both.rootPresent).toBe(true);
    expect(both.error).toBeUndefined();
  });

  test("reports an invalid root profile without discarding a valid local one", () => {
    const read = readBreakpointProfile(
      fakeFrame(full(CUSTOM), { ...full([0, 600, 840, 1200, 1600]), medium: "840px" }),
      "mtrl",
    );
    expect(read.profile).toEqual(profileFromTuple(CUSTOM));
    expect(read.rootPresent).toBe(true);
    expect(read.root).toBeUndefined();
    expect(read.rootError).toMatch(/ascending finite px/);
  });
});
