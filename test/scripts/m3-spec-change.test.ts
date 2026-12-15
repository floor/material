import { describe, expect, test } from "bun:test";
import {
  COMPONENT_TABLE_IDS,
  canonicalizeValues,
  diffAgainstPinned,
  extractLiveTokens,
  formatIssueBody,
  formatIssueTitle,
  hasMatchingOpenIssue,
  resolveDefaultValue,
  type DsdbSystem,
} from "../../scripts/conformance/m3-spec-change";

describe("m3-spec-change canonicalizer and differ", () => {
  test("covers all 37 M3 components with unique table IDs", () => {
    expect(Object.keys(COMPONENT_TABLE_IDS)).toHaveLength(37);
    expect(new Set(Object.values(COMPONENT_TABLE_IDS)).size).toBe(37);
  });

  test("strips volatile metadata and sorts value arrays canonically (array-order shuffle produces empty diff)", () => {
    const sysA: DsdbSystem = {
      tokens: [
        {
          name: "designSystems/1/tokenSets/1/tokens/t1",
          tokenName: "md.comp.demo.container.color",
          state: "ACTIVE",
        },
      ],
      values: [
        {
          name: "designSystems/1/tokenSets/1/tokens/t1/values/v1",
          revisionId: "aaa",
          revisionCreateTime: "2026-12-01T00:00:00Z",
          contextTags: ["tag/b", "tag/a"],
          tokenName: "md.sys.color.surface-dim",
        },
        {
          name: "designSystems/1/tokenSets/1/tokens/t1/values/v2",
          revisionId: "bbb",
          createTime: "2026-12-01T00:00:00Z",
          tokenName: "md.sys.color.surface",
        },
      ],
    };
    const sysB: DsdbSystem = {
      tokens: sysA.tokens,
      values: [
        {
          name: "designSystems/1/tokenSets/1/tokens/t1/values/v2",
          revisionId: "zzz",
          specificityScore: 99,
          tokenName: "md.sys.color.surface",
        },
        {
          name: "designSystems/1/tokenSets/1/tokens/t1/values/v1",
          revisionId: "yyy",
          contextualReferenceTrees: [{ ignored: true }],
          contextTags: ["tag/a", "tag/b"],
          tokenName: "md.sys.color.surface-dim",
        },
      ],
    };

    const liveA = extractLiveTokens(sysA);
    const liveB = extractLiveTokens(sysB);
    expect(liveA.get("md.comp.demo.container.color")?.canonicalValues).toBe(
      liveB.get("md.comp.demo.container.color")?.canonicalValues,
    );
    expect(resolveDefaultValue(canonicalizeValues(sysA.values!))).toBe("md.sys.color.surface");

    const pinned = { demo: [{ token: "md.comp.demo.container.color", value: "md.sys.color.surface" }] };
    const report = diffAgainstPinned("2026-12-08_15-50-10", pinned, { demo: liveB });
    expect(report.components).toEqual([]);
    expect(report.totals).toEqual({ added: 0, removed: 0, changed: 0 });
  });

  test("null comparisons report values appearing or disappearing and keep unit-only lengths equal", () => {
    const live = extractLiveTokens({
      tokens: [
        { name: "s/tokens/1", tokenName: "md.comp.chips.filter.elevated.unselected.container.color", state: "ACTIVE" },
        { name: "s/tokens/2", tokenName: "md.comp.checkbox.selected.outline.width", state: "ACTIVE" },
        { name: "s/tokens/3", tokenName: "md.comp.tooltip.max-width", state: "ACTIVE" },
      ],
      values: [
        { name: "s/tokens/1/values/1", colorAndOpacity: { baseTokenName: "md.sys.color.surface-container-low" } },
        { name: "s/tokens/2/values/1", length: { unit: "DIPS" } },
        // Token 3 is active with no value: live null.
      ],
    });
    const pinned = {
      chips: [
        { token: "md.comp.chips.filter.elevated.unselected.container.color", value: null },
        { token: "md.comp.checkbox.selected.outline.width", value: "{'unit': 'DIPS'}" },
        { token: "md.comp.tooltip.max-width", value: "444dp" },
      ],
    };
    const report = diffAgainstPinned("2026-12-08_15-50-10", pinned, { chips: live });
    expect(report.totals).toEqual({ added: 0, removed: 0, changed: 2 });
    expect(report.components[0]!.changed).toEqual([
      {
        token: "md.comp.chips.filter.elevated.unselected.container.color",
        before: null,
        after: "md.sys.color.surface-container-low",
      },
      { token: "md.comp.tooltip.max-width", before: "444dp", after: null },
    ]);
  });

  test("keeps the percent unit on percentage DSDB length values so 100% matches the matrix", () => {
    expect(resolveDefaultValue(canonicalizeValues([{ length: { value: 100, unit: "PERCENT" } }]))).toBe("100%");
    expect(resolveDefaultValue(canonicalizeValues([{ length: { value: 50, unit: "PERCENT" } }]))).toBe("50%");
    expect(resolveDefaultValue(canonicalizeValues([{ length: { value: 15, unit: "PERCENT" } }]))).toBe("15%");
    const live = extractLiveTokens({
      tokens: [{ name: "s/tokens/1", tokenName: "md.comp.navigation-drawer.container.height", state: "ACTIVE" }],
      values: [{ name: "s/tokens/1/values/1", length: { value: 100, unit: "PERCENT" } }],
    });
    const report = diffAgainstPinned(
      "2026-12-08_15-50-10",
      { "navigation-drawer": [{ token: "md.comp.navigation-drawer.container.height", value: "100%" }] },
      { "navigation-drawer": live },
    );
    expect(report.components).toEqual([]);
  });

  test("detects added, removed, and value-changed tokens per component with a deterministic digest", () => {
    const live = extractLiveTokens({
      tokens: [
        { name: "s/tokens/1", tokenName: "md.comp.tf.same", state: "ACTIVE" },
        { name: "s/tokens/2", tokenName: "md.comp.tf.changed", state: "ACTIVE" },
        { name: "s/tokens/3", tokenName: "md.comp.tf.added", state: "ACTIVE" },
        {
          name: "s/tokens/4",
          tokenName: "md.comp.tf.deprecated-ignored",
          state: "ACTIVE",
          deprecationMessage: { message: "Deprecated" },
        },
        { name: "s/tokens/5", tokenName: "md.sys.color.primary", state: "ACTIVE" },
      ],
      values: [
        { name: "s/tokens/1/values/1", tokenName: "md.sys.color.surface" },
        { name: "s/tokens/2/values/1", length: { value: 48, unit: "DIPS" } },
        { name: "s/tokens/3/values/1", colorAndOpacity: { baseTokenName: "md.sys.color.primary" } },
      ],
    });

    const pinned = {
      "text-fields": [
        { token: "md.comp.tf.same", value: "md.sys.color.surface" },
        { token: "md.comp.tf.changed", value: "56dp" },
        { token: "md.comp.tf.removed", value: "1dp" },
      ],
    };

    const report = diffAgainstPinned("2026-12-08_15-50-10", pinned, { "text-fields": live });
    expect(report.totals).toEqual({ added: 1, removed: 1, changed: 1 });
    expect(report.components).toEqual([
      {
        component: "text-fields",
        added: [{ token: "md.comp.tf.added", value: "md.sys.color.primary" }],
        removed: [{ token: "md.comp.tf.removed", value: "1dp" }],
        changed: [{ token: "md.comp.tf.changed", before: "56dp", after: "48dp" }],
      },
    ]);

    const title = formatIssueTitle(report);
    const body = formatIssueBody(report);
    expect(title).toBe("M3 spec change (2026-12-08_15-50-10): +1 / -1 / ~1");
    expect(body).toContain(`<!-- m3-spec-change-digest:${report.digest} -->`);
    expect(body).toContain("`md.comp.tf.added`");
    expect(body).toContain("`md.comp.tf.removed`");
    expect(body).toContain("`md.comp.tf.changed`: `56dp` → `48dp`");
    expect(hasMatchingOpenIssue([{ body }], report.digest)).toBe(true);
    expect(hasMatchingOpenIssue([{ body: "unrelated issue" }], report.digest)).toBe(false);
  });
});
