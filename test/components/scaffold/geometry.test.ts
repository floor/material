import { describe, expect, test } from "bun:test";
import { planLayout } from "../../../src/core/layout/scaffold/geometry";

describe("scaffold geometry", () => {
  test("separates pane-area fit from the frame threshold and navigation cutoff", () => {
    const panes = [{ name: "constructor", width: "fixed" }, { name: "results", width: "flex" }] as const;
    const plan = planLayout({ panes, home: "results", shows: { two: "medium" } });
    expect(plan.ordinals.get("constructor")).toBe(0);
    expect(plan.ordinals.get("results")).toBe(1);
    expect(plan.home).toBe("results");
    expect(plan.twoPaneMin).toBe(600);
    expect(plan.navigationCutoff).toBe(752);
    expect(plan.rows[1]?.[0]).toEqual({ panes: [1], stacked: [{ ordinal: 0, requiresReflow: true }], fit: { standard: 320, large: 320 } });
    expect(plan.rows[1]?.[1]).toEqual({ panes: [0, 1], stacked: [], fit: { standard: 704, large: 756 } });
    expect(plan.resize).toEqual({ kind: "fixed", controlled: 0 });

    const custom = planLayout({ panes: [{ name: "results", width: "flex" }, { name: "detail", width: 270 }], home: "results", shows: { two: 710 } });
    expect(custom.rows[0]?.[1]?.fit).toEqual({ standard: 614, large: 614 });
    expect(custom.navigationCutoff).toBe(710);
    expect(custom.resize).toEqual({ kind: "fixed", controlled: 1 });
  });

  test("uses the combined floor and leading control for a split pair", () => {
    const plan = planLayout({
      panes: [{ name: "first", width: "flex" }, { name: "second", width: "flex" }],
      home: "first",
      shows: { two: 440 },
    });
    expect(plan.rows[0]?.[1]?.fit).toEqual({ standard: 440, large: 440 });
    expect(plan.navigationCutoff).toBe(488);
    expect(plan.resize).toEqual({ kind: "split", controlled: 0 });
  });

  test.each(["hide", "reflow"] as const)("keeps each pane's adaptation independent when the first is %s", (first) => {
    for (const second of ["hide", "reflow"] as const) {
      const plan = planLayout({
        panes: [{ name: "a", width: 240, adapt: first }, { name: "b", width: "flex", adapt: second }],
        home: "a",
        shows: { two: 600 },
      });
      expect(plan.rows[0]?.[0]?.stacked).toEqual(second === "reflow" ? [{ ordinal: 1, requiresReflow: false }] : []);
      expect(plan.rows[1]?.[0]?.stacked).toEqual(first === "reflow" ? [{ ordinal: 0, requiresReflow: false }] : []);
      expect(plan.rows.map(rows => rows[1]?.stacked)).toEqual([[], []]);
    }
  });

  test("gives a single pane no two-pane cutoff or handle", () => {
    const plan = planLayout({ panes: [{ name: "feed", width: "flex" }], home: "feed", shows: {} });
    expect(plan.rows).toHaveLength(1);
    expect(plan.rows[0]).toHaveLength(1);
    expect(plan.twoPaneMin).toBeNull();
    expect(plan.navigationCutoff).toBe(Infinity);
    expect(plan.resize).toBeNull();
  });
});
