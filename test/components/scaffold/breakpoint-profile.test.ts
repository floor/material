// test/components/scaffold/breakpoint-profile.test.ts
//
// O6: thresholds resolved from the active breakpoint profile reach geometry,
// generated layout rules, served pane-width rules and navigation cutoffs.
import { describe, expect, test } from "bun:test";
import { profileFromTuple, profileKey, type BreakpointProfile } from "../../../src/core/layout/breakpoints";
import { planLayout } from "../../../src/core/layout/scaffold/geometry";
import { layoutRules } from "../../../src/core/layout/scaffold/layout-rules";
import { defineLayout, resolveLayout } from "../../../src/core/layout/scaffold/layouts";
import { mediumTwoPaneThreshold, paneWidthRules } from "../../../src/core/layout/scaffold/pane-widths";

const CUSTOM: BreakpointProfile = profileFromTuple([0, 640, 900, 1280, 1920]);

describe("scaffold geometry uses the resolved profile", () => {
  test("preset and named thresholds resolve through the profile; numeric values still win", () => {
    const list = planLayout(resolveLayout("list-detail"), {}, CUSTOM);
    expect(list.breakpoints).toBe(CUSTOM);
    expect(list.twoPaneMin).toBe(900);
    expect(list.navigationCutoff).toBe(900);

    const split = planLayout(resolveLayout("split-pane"), {}, CUSTOM);
    expect(split.twoPaneMin).toBe(640);
    expect(split.navigationCutoff).toBe(640);

    const named = defineLayout({
      panes: [{ name: "detail", width: 300 }, { name: "results", width: "flex" }],
      home: "results",
      shows: { two: "large" },
    });
    expect(planLayout(named, {}, CUSTOM).twoPaneMin).toBe(1280);

    const numeric = defineLayout({
      panes: [{ name: "detail", width: 300 }, { name: "results", width: "flex" }],
      home: "results",
      shows: { two: 850 },
    });
    expect(planLayout(numeric, {}, CUSTOM).twoPaneMin).toBe(850);
  });

  test("mediumTwoPaneThreshold follows the profile and keeps explicit numeric widths first", () => {
    expect(mediumTwoPaneThreshold("list-detail", undefined, CUSTOM)).toBe(900);
    expect(mediumTwoPaneThreshold("split-pane", undefined, CUSTOM)).toBe(640);
    expect(mediumTwoPaneThreshold("list-detail", { min: 500 }, CUSTOM)).toBe(752);
    expect(mediumTwoPaneThreshold("list-detail", { min: 950 }, CUSTOM)).toBe(950);
  });
});

describe("generated rules use the resolved profile", () => {
  test("custom layout bands and navigation range carry the profile", () => {
    const expanded = defineLayout({
      panes: [{ name: "detail", width: 300 }, { name: "results", width: "flex" }],
      home: "results",
      shows: { two: "expanded" },
    });
    const plan = planLayout(expanded, {}, CUSTOM);
    const rules = layoutRules(plan);
    expect(rules.key).toContain(profileKey(CUSTOM));
    expect(rules.css).toContain("@container mtrl-scaffold-frame (900px<=width<1280px)");
    expect(rules.css).toContain("@container mtrl-scaffold-frame (width>=1280px)");
    const defaults = layoutRules(planLayout(expanded));
    expect(defaults.key).not.toBe(rules.key);
    expect(defaults.css).toContain("@container mtrl-scaffold-frame (840px<=width<1200px)");

    const medium = defineLayout({
      panes: [{ name: "inbox", width: 216 }, { name: "message", width: "flex" }],
      home: "message",
      shows: { two: 620 },
    });
    const mediumRules = layoutRules(planLayout(medium, {}, CUSTOM));
    expect(mediumRules.css).toContain("@container mtrl-scaffold-frame (640px<=width<900px)");
    expect(layoutRules(planLayout(medium)).css)
      .toContain("@container mtrl-scaffold-frame (620px<=width<840px)");
  });

  test("served pane-width rules compile every band from the profile", () => {
    const rules = paneWidthRules({}, true, CUSTOM);
    expect(rules).toContain("width>=900px");
    expect(rules).toContain("width>=1280px");
    expect(rules).toContain("width>=1920px");
    expect(rules).toContain("@container mtrl-scaffold-frame (width>=1920px)");
    expect(rules).not.toContain("width>=840px");
    expect(rules).not.toContain("width>=1200px");

    const explicit = paneWidthRules({ min: 700, fixed: 216 }, true, CUSTOM);
    expect(explicit).toContain("700px<=width<900px");
    expect(explicit).toContain("640px<=width<700px");
    expect(paneWidthRules({ min: 700, fixed: 216 })).toContain("600px<=width<700px");
  });
});
