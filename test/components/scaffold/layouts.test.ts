// test/components/scaffold/layouts.test.ts
//
// Scaffold layouts as data (#2101, step 1): definition type, validation, and the
// five built-in presets.
import { describe, expect, test } from "bun:test";
import {
  defineLayout,
  feed,
  listDetail,
  singlePane,
  splitPane,
  supportingPane,
} from "../../../src/components/scaffold";
import {
  breakpointPx,
  isPresetLayout,
  PRESET_LAYOUTS,
  resolveLayout,
} from "../../../src/components/scaffold/layouts";
import { PANES } from "../../../src/components/scaffold/controller";
import { controlledPaneOf } from "../../../src/components/scaffold/drag-handle";
import { mediumTwoPaneThreshold } from "../../../src/components/scaffold/pane-widths";

describe("scaffold layouts as data", () => {
  test("the five presets carry the exact structure of the stock layouts", () => {
    expect(listDetail).toEqual({
      name: "list-detail",
      panes: [
        { name: "list", width: "fixed", adapt: "hide" },
        { name: "detail", width: "flex", adapt: "hide" },
      ],
      home: "list",
      shows: { two: "expanded" },
      split: false,
      flippable: false,
      unnamedDefault: false,
      controlledPane: "list",
    });

    expect(supportingPane).toEqual({
      name: "supporting-pane",
      panes: [
        { name: "main", width: "flex", adapt: "hide" },
        { name: "supporting", width: "fixed", adapt: "hide" },
      ],
      home: "main",
      shows: { two: "expanded" },
      split: false,
      flippable: true,
      unnamedDefault: false,
      controlledPane: "supporting",
    });

    expect(splitPane).toEqual({
      name: "split-pane",
      panes: [
        { name: "primary", width: "flex", adapt: "hide" },
        { name: "secondary", width: "flex", adapt: "hide" },
      ],
      home: "primary",
      shows: { two: "medium" },
      split: true,
      flippable: false,
      unnamedDefault: false,
      controlledPane: "primary",
    });

    expect(feed).toEqual({
      name: "feed",
      panes: [{ name: "feed", width: "flex", adapt: "hide" }],
      home: "feed",
      shows: {},
      split: false,
      flippable: false,
      unnamedDefault: false,
      controlledPane: null,
    });

    expect(singlePane).toEqual({
      name: "single-pane",
      panes: [{ name: "main", width: "flex", adapt: "hide" }],
      home: "main",
      shows: {},
      split: false,
      flippable: false,
      unnamedDefault: true,
      controlledPane: null,
    });
  });

  test("PANES, controlledPaneOf, and mediumTwoPaneThreshold derive directly from the presets", () => {
    for (const [name, def] of Object.entries(PRESET_LAYOUTS)) {
      expect(isPresetLayout(name)).toBe(true);
      expect(resolveLayout(name)).toBe(def);
      expect(PANES[name as keyof typeof PANES]).toEqual(def.panes.map((p) => p.name));
      expect(controlledPaneOf(name as keyof typeof PANES)).toBe(def.controlledPane);
    }

    expect(isPresetLayout("unknown")).toBe(false);
    expect(resolveLayout("unknown")).toBe(listDetail);
    expect(resolveLayout(undefined)).toBe(listDetail);

    expect(mediumTwoPaneThreshold("list-detail")).toBe(840);
    expect(mediumTwoPaneThreshold("supporting-pane")).toBe(840);
    expect(mediumTwoPaneThreshold("split-pane")).toBe(600);
    expect(mediumTwoPaneThreshold("feed")).toBe(Infinity);
    expect(mediumTwoPaneThreshold("single-pane")).toBe(Infinity);
    expect(breakpointPx("expanded", 0)).toBe(840);
    expect(breakpointPx(900, 0)).toBe(900);
    expect(breakpointPx(undefined, 840)).toBe(840);
  });

  test("defineLayout builds a typed, frozen custom definition with M3 defaults", () => {
    const mail = defineLayout({
      panes: [
        { name: "folders", width: 240, priority: 0 },
        { name: "list", width: "fixed", priority: 1, adapt: "reflow" },
        { name: "detail", width: "flex", priority: 2, label: "Message" },
      ],
      home: "list",
      shows: { two: "expanded" },
    });

    expect(mail.name).toBeUndefined();
    expect(mail.home).toBe("list");
    expect(mail.panes[0]!.adapt).toBe("hide");
    expect(mail.panes[1]!.adapt).toBe("reflow");
    expect(mail.panes[2]!.adapt).toBe("hide");
    expect(mail.shows).toEqual({ two: "expanded", three: "extra-large" });
    expect(mail.controlledPane).toBe("folders");
    expect(mail.split).toBe(false);
    expect(mail.flippable).toBe(false);
    expect(mail.unnamedDefault).toBe(false);
    expect(Object.isFrozen(mail)).toBe(true);
    expect(Object.isFrozen(mail.panes)).toBe(true);
  });

  test("defineLayout enforces M3 limits at creation time", () => {
    // 0 or >3 panes
    expect(() => defineLayout({ panes: [] })).toThrow(RangeError);
    expect(() => defineLayout({
      panes: [
        { name: "a", width: "fixed" },
        { name: "b", width: "fixed" },
        { name: "c", width: "fixed" },
        { name: "d", width: "flex" },
      ],
    })).toThrow(RangeError);

    // At least one flexible pane
    expect(() => defineLayout({
      panes: [
        { name: "a", width: "fixed" },
        { name: "b", width: 300 },
      ],
    })).toThrow(TypeError);

    // Lower-case word pane names and uniqueness
    expect(() => defineLayout({ panes: [{ name: "Main", width: "flex" }] })).toThrow(TypeError);
    expect(() => defineLayout({ panes: [{ name: "a b", width: "flex" }] })).toThrow(TypeError);
    expect(() => defineLayout({
      panes: [
        { name: "main", width: "flex" },
        { name: "main", width: "fixed" },
      ],
    })).toThrow(TypeError);

    // Bounded whole-pixel widths (1..10000)
    expect(() => defineLayout({
      panes: [
        { name: "side", width: 0 },
        { name: "main", width: "flex" },
      ],
    })).toThrow(RangeError);
    expect(() => defineLayout({
      panes: [
        { name: "side", width: 240.5 },
        { name: "main", width: "flex" },
      ],
    })).toThrow(RangeError);

    // Home must be one of the panes
    expect(() => defineLayout({
      panes: [{ name: "main", width: "flex" }],
      home: "other" as "main",
    })).toThrow(TypeError);

    // Invalid adapt mode
    expect(() => defineLayout({
      panes: [{ name: "main", width: "flex", adapt: "levitate" as "hide" }],
    })).toThrow(TypeError);

    // Breakpoint validation
    expect(() => defineLayout({
      panes: [
        { name: "a", width: "fixed" },
        { name: "b", width: "flex" },
      ],
      shows: { two: 0 },
    })).toThrow(RangeError);
  });
});
