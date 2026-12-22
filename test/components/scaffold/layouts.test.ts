// test/components/scaffold/layouts.test.ts
//
// Scaffold layouts as data (#2101, step 1; design note §13a):
// strict validation (no coercion), frozen keys, derived internal helpers,
// identity-only resolveLayout, and single wire form serializeLayout().
import { describe, expect, test } from "bun:test";
import {
  createScaffold,
  defineLayout,
  feed,
  listDetail,
  serializeLayout,
  singlePane,
  splitPane,
  supportingPane,
  type ScaffoldLayout,
} from "../../../src/components/scaffold";
import type { ScaffoldElement } from "../../../src/components/scaffold/element";
import {
  breakpointPx,
  controlledPaneOfDef,
  isFlippableLayout,
  isPresetLayout,
  isSplitLayout,
  isUnnamedDefaultLayout,
  normalizeLayout,
  PRESET_LAYOUTS,
  presetNameOf,
  resolveLayout,
} from "../../../src/components/scaffold/layouts";
import { PANES } from "../../../src/components/scaffold/controller";
import { controlledPaneOf } from "../../../src/components/scaffold/drag-handle";
import { mediumTwoPaneThreshold } from "../../../src/components/scaffold/pane-widths";
import { renderScaffold } from "../../../src/components/scaffold/server";
import { registerStyles } from "../../../src/elements/styles";

describe("scaffold layouts as data (§13a)", () => {
  test("the five presets carry only the frozen public keys (panes, home, shows) and absent adapt stays absent", () => {
    expect(listDetail).toEqual({
      panes: [
        { name: "list", width: "fixed" },
        { name: "detail", width: "flex" },
      ],
      home: "list",
      shows: { two: "expanded" },
    });

    expect(supportingPane).toEqual({
      panes: [
        { name: "main", width: "flex" },
        { name: "supporting", width: "fixed" },
      ],
      home: "main",
      shows: { two: "expanded" },
    });

    expect(splitPane).toEqual({
      panes: [
        { name: "primary", width: "flex" },
        { name: "secondary", width: "flex" },
      ],
      home: "primary",
      shows: { two: "medium" },
    });

    expect(feed).toEqual({
      panes: [{ name: "feed", width: "flex" }],
      home: "feed",
      shows: {},
    });

    expect(singlePane).toEqual({
      panes: [{ name: "main", width: "flex" }],
      home: "main",
      shows: {},
    });

    for (const def of Object.values(PRESET_LAYOUTS)) {
      expect(Object.keys(def).sort()).toEqual(["home", "panes", "shows"]);
      expect("name" in def).toBe(false);
      expect("split" in def).toBe(false);
      expect("flippable" in def).toBe(false);
      expect("unnamedDefault" in def).toBe(false);
      expect("controlledPane" in def).toBe(false);
      for (const pane of def.panes) {
        expect("adapt" in pane).toBe(false);
      }
    }
  });

  test("derived helpers and preset identity replace public flags", () => {
    expect(presetNameOf(listDetail)).toBe("list-detail");
    expect(presetNameOf(supportingPane)).toBe("supporting-pane");
    expect(presetNameOf(splitPane)).toBe("split-pane");
    expect(presetNameOf(feed)).toBe("feed");
    expect(presetNameOf(singlePane)).toBe("single-pane");

    expect(isSplitLayout(splitPane)).toBe(true);
    expect(isSplitLayout(listDetail)).toBe(false);
    expect(isSplitLayout(supportingPane)).toBe(false);
    expect(isSplitLayout(feed)).toBe(false);

    expect(isFlippableLayout(supportingPane)).toBe(true);
    expect(isFlippableLayout(listDetail)).toBe(false);

    expect(isUnnamedDefaultLayout(singlePane)).toBe(true);
    expect(isUnnamedDefaultLayout(feed)).toBe(false);

    expect(controlledPaneOfDef(listDetail)).toBe("list");
    expect(controlledPaneOfDef(supportingPane)).toBe("supporting");
    expect(controlledPaneOfDef(splitPane)).toBe("primary");
    expect(controlledPaneOfDef(feed)).toBeNull();
    expect(controlledPaneOfDef(singlePane)).toBeNull();

    // A custom definition with identical panes to supportingPane is NOT the preset (identity check).
    const customSupporting = normalizeLayout({
      panes: [
        { name: "main", width: "flex" },
        { name: "supporting", width: "fixed" },
      ],
      home: "main",
      shows: { two: "expanded" },
    });
    expect(presetNameOf(customSupporting)).toBeUndefined();
    expect(isFlippableLayout(customSupporting)).toBe(false);
  });

  test("PANES, controlledPaneOf, and mediumTwoPaneThreshold derive directly from the presets", () => {
    for (const [name, def] of Object.entries(PRESET_LAYOUTS)) {
      expect(isPresetLayout(name)).toBe(true);
      expect(resolveLayout(name)).toBe(def);
      expect(PANES[name as keyof typeof PANES]).toEqual(def.panes.map((p) => p.name));
      expect(controlledPaneOf(name as keyof typeof PANES)).toBe(controlledPaneOfDef(def));
    }

    expect(isPresetLayout("unknown")).toBe(false);
    expect(isPresetLayout("constructor")).toBe(false);
    expect(resolveLayout("unknown")).toBe(listDetail);
    expect(resolveLayout("constructor")).toBe(listDetail);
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

  test("normalizer builds a typed, frozen custom definition without coercing absent adapt", () => {
    const mail = normalizeLayout({
      panes: [
        { name: "folders", width: 240, priority: 0 },
        { name: "detail", width: "flex", priority: 2, adapt: "reflow", label: "Message" },
      ],
      home: "folders",
    });

    expect(mail.home).toBe("folders");
    expect("adapt" in mail.panes[0]!).toBe(false);
    expect(mail.panes[1]!.adapt).toBe("reflow");
    expect(mail.panes[1]!.label).toBe("Message");
    expect(mail.shows).toEqual({ two: "expanded" });
    expect(Object.isFrozen(mail)).toBe(true);
    expect(Object.isFrozen(mail.panes)).toBe(true);
    expect(Object.isFrozen(mail.shows)).toBe(true);

    // Own-key lookup: "constructor" is a legal pane name and home.
    const ownKey = normalizeLayout({
      panes: [
        { name: "constructor", width: 280 },
        { name: "to-string", width: "flex" },
      ],
      home: "constructor",
    });
    expect(ownKey.home).toBe("constructor");
    expect(ownKey.panes[0]!.name).toBe("constructor");
  });

  test("defineLayout validates strictly without coercion and refuses unknown keys", () => {
    // Non-object input
    expect(() => defineLayout(null as unknown as Parameters<typeof defineLayout>[0])).toThrow(TypeError);
    expect(() => defineLayout([] as unknown as Parameters<typeof defineLayout>[0])).toThrow(TypeError);

    // Unknown keys refused at top-level (including removed `split`), per-pane, and in `shows`
    expect(() => defineLayout({
      panes: [{ name: "a", width: "flex" }],
      split: true,
    } as unknown as Parameters<typeof defineLayout>[0])).toThrow(TypeError);
    expect(() => defineLayout({
      panes: [{ name: "a", width: "flex", extra: 1 }],
    } as unknown as Parameters<typeof defineLayout>[0])).toThrow(TypeError);
    expect(() => defineLayout({
      panes: [{ name: "a", width: 240 }, { name: "b", width: "flex" }],
      shows: { two: "expanded", four: 2000 },
    } as unknown as Parameters<typeof defineLayout>[0])).toThrow(TypeError);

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

    // Name must be a present lowercase string and not a reserved region/slot/suffix (§12)
    expect(() => defineLayout({ panes: [{ name: undefined as unknown as string, width: "flex" }] })).toThrow(TypeError);
    expect(() => defineLayout({ panes: [{ name: 123 as unknown as string, width: "flex" }] })).toThrow(TypeError);
    expect(() => defineLayout({ panes: [{ name: "Main", width: "flex" }] })).toThrow(TypeError);
    expect(() => defineLayout({ panes: [{ name: "a b", width: "flex" }] })).toThrow(TypeError);
    for (const reserved of ["top", "bottom", "leading", "trailing", "top-rail", "bottom-rail", "extra", "main-top", "detail-bottom"]) {
      expect(() => defineLayout({ panes: [{ name: reserved, width: "flex" }] })).toThrow(TypeError);
    }
    expect(() => defineLayout({
      panes: [
        { name: "main", width: "flex" },
        { name: "main", width: "fixed" },
      ],
    })).toThrow(TypeError);

    // Width must be "flex", "fixed", or integer 1..10000 (no coercion)
    expect(() => defineLayout({ panes: [{ name: "side", width: 0 }, { name: "main", width: "flex" }] })).toThrow(RangeError);
    expect(() => defineLayout({ panes: [{ name: "side", width: 240.5 }, { name: "main", width: "flex" }] })).toThrow(RangeError);
    expect(() => defineLayout({ panes: [{ name: "side", width: "240" as unknown as number }, { name: "main", width: "flex" }] })).toThrow(RangeError);

    // Priority must be a whole number (no floats, NaN, Infinity, strings)
    expect(() => defineLayout({ panes: [{ name: "a", width: "flex", priority: 1.5 }] })).toThrow(TypeError);
    expect(() => defineLayout({ panes: [{ name: "a", width: "flex", priority: Number.NaN }] })).toThrow(TypeError);
    expect(() => defineLayout({ panes: [{ name: "a", width: "flex", priority: Number.POSITIVE_INFINITY }] })).toThrow(TypeError);
    expect(() => defineLayout({ panes: [{ name: "a", width: "flex", priority: "1" as unknown as number }] })).toThrow(TypeError);

    // Label must be a string (no coercion)
    expect(() => defineLayout({ panes: [{ name: "a", width: "flex", label: 42 as unknown as string }] })).toThrow(TypeError);
    expect(() => defineLayout({ panes: [{ name: "a", width: "flex", label: null as unknown as string }] })).toThrow(TypeError);

    // Adapt must be "hide" | "reflow"
    expect(() => defineLayout({ panes: [{ name: "a", width: "flex", adapt: "levitate" as "hide" }] })).toThrow(TypeError);

    // Home must be a string naming one of the panes (compile-time inferred from panes alone)
    expect(() => defineLayout({
      panes: [{ name: "main", width: "flex" }],
      // @ts-expect-error home is inferred from panes alone and cannot widen the union
      home: "other",
    })).toThrow(TypeError);
    expect(() => defineLayout({
      panes: [{ name: "main", width: "flex" }],
      home: 0 as unknown as "main",
    })).toThrow(TypeError);

    // shows checked against pane count, prototype keys, and order after defaults
    expect(() => defineLayout({
      panes: [{ name: "main", width: "flex" }],
      shows: { two: "expanded" },
    })).toThrow(RangeError);
    expect(() => defineLayout({
      panes: [{ name: "a", width: "fixed" }, { name: "b", width: "flex" }],
      shows: { three: "extra-large" },
    })).toThrow(RangeError);
    expect(() => defineLayout({
      panes: [{ name: "a", width: "fixed" }, { name: "b", width: "flex" }],
      shows: { two: "constructor" as "expanded" },
    })).toThrow(RangeError);
    expect(() => defineLayout({
      panes: [{ name: "a", width: "fixed" }, { name: "b", width: "flex" }],
      shows: { two: 0 },
    })).toThrow(RangeError);
    // 3 panes with two > default three ("extra-large" = 1600) fails order check
    expect(() => defineLayout({
      panes: [
        { name: "a", width: 240 },
        { name: "b", width: "fixed" },
        { name: "c", width: "flex" },
      ],
      shows: { two: 1800 },
    })).toThrow(RangeError);
  });

  test("defineLayout returns known presets unchanged by identity and refuses custom layouts until step 2 lands", () => {
    // All five stock presets round-trip by identity
    expect(defineLayout(listDetail)).toBe(listDetail);
    expect(defineLayout(supportingPane)).toBe(supportingPane);
    expect(defineLayout(splitPane)).toBe(splitPane);
    expect(defineLayout(feed)).toBe(feed);
    expect(defineLayout(singlePane)).toBe(singlePane);

    // 1-pane custom layout
    expect(() => defineLayout({
      panes: [{ name: "custom", width: "flex" }],
    })).toThrow(RangeError);

    // 2-pane fixed + flex custom layout (step 2 widens this)
    expect(() => defineLayout({
      panes: [
        { name: "nav", width: 280 },
        { name: "content", width: "flex" },
      ],
    })).toThrow(RangeError);

    // 3-pane custom layout
    expect(() => defineLayout({
      panes: [
        { name: "folders", width: 240 },
        { name: "list", width: "fixed" },
        { name: "detail", width: "flex" },
      ],
    })).toThrow(RangeError);

    // Custom 2 flexible panes (needs split-pane + rail rules, deferred past step 2)
    expect(() => defineLayout({
      panes: [
        { name: "left", width: "flex" },
        { name: "right", width: "flex" },
      ],
    })).toThrow(RangeError);
  });

  test("resolveLayout accepts only defineLayout / preset output for object inputs", () => {
    const custom = normalizeLayout({
      panes: [
        { name: "nav", width: 280 },
        { name: "content", width: "flex" },
      ],
    });
    expect(resolveLayout(custom as unknown as Parameters<typeof resolveLayout>[0])).toBe(custom);
    expect(resolveLayout(listDetail as unknown as Parameters<typeof resolveLayout>[0])).toBe(listDetail);

    const forged = {
      panes: [{ name: "list", width: "fixed" }, { name: "detail", width: "flex" }],
      home: "list",
      shows: { two: "expanded" },
    };
    expect(() => resolveLayout(forged as unknown as Parameters<typeof resolveLayout>[0])).toThrow(TypeError);
  });

  test("serializeLayout produces preset names for presets and fixed-key normalised JSON for custom definitions", () => {
    expect(serializeLayout(undefined)).toBeUndefined();
    expect(serializeLayout(null)).toBeUndefined();
    expect(serializeLayout("list-detail")).toBe("list-detail");

    // Presets serialize to their preset name (preserving supportingPane flip)
    expect(serializeLayout(listDetail)).toBe("list-detail");
    expect(serializeLayout(supportingPane)).toBe("supporting-pane");
    expect(serializeLayout(splitPane)).toBe("split-pane");
    expect(serializeLayout(feed)).toBe("feed");
    expect(serializeLayout(singlePane)).toBe("single-pane");

    // Different input key orders serialize to the exact same JSON string
    const a = normalizeLayout({
      shows: { two: 900 },
      home: "content",
      panes: [
        { label: "Nav", width: 280, name: "nav", priority: 0 },
        { adapt: "reflow", name: "content", width: "flex" },
      ],
    });
    const b = normalizeLayout({
      panes: [
        { name: "nav", width: 280, priority: 0, label: "Nav" },
        { name: "content", width: "flex", adapt: "reflow" },
      ],
      home: "content",
      shows: { two: 900 },
    });
    expect(serializeLayout(a)).toBe(
      '{"panes":[{"name":"nav","width":280,"priority":0,"label":"Nav"},{"name":"content","width":"flex","adapt":"reflow"}],"home":"content","shows":{"two":900}}',
    );
    expect(serializeLayout(a)).toBe(serializeLayout(b));

    // Forged plain objects are refused
    expect(() => serializeLayout({ panes: [{ name: "a", width: "flex" }], home: "a", shows: {} } as unknown as Parameters<typeof serializeLayout>[0])).toThrow(TypeError);

    // Server writer calls serializeLayout() for definitions (escaped once) and preserves 3.x scalar handling
    registerStyles({ scaffold: "" });
    const presetHtml = renderScaffold({ layout: supportingPane });
    expect(presetHtml).toContain('layout="supporting-pane"');
    expect(presetHtml).toContain('data-supporting="trailing"');
    const customHtml = renderScaffold({ layout: a });
    expect(customHtml).toContain('layout="{&quot;panes&quot;:');
    expect(renderScaffold({ layout: true })).toContain('layout=""');
    expect(renderScaffold({ layout: 123 })).toContain('layout="123"');
  });

  test("TS consumer calls accept preset LayoutDefinition values without casts", () => {
    // Factory, element, and server consumer calls type-check with a preset LayoutDefinition (no casts)
    const checkFactoryTyping = () => createScaffold({ layout: supportingPane });
    const checkElementTyping = (el: ScaffoldElement): ScaffoldLayout => {
      el.layout = supportingPane;
      el.layout = "list-detail";
      return el.layout;
    };
    expect(typeof checkFactoryTyping).toBe("function");
    expect(typeof checkElementTyping).toBe("function");
    expect(renderScaffold({ layout: supportingPane })).toContain('layout="supporting-pane"');
  });
});
