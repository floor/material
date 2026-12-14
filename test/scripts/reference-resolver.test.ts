// test/scripts/reference-resolver.test.ts
//
// Generic mechanics and global catalogue invariants for the one reference
// resolver (conformance mechanism v2, section 1). Component-specific
// disposition and issue assertions live under test/scripts/reference-resolver/,
// together with each component's missing rows in <component>.missing.json.
import { describe, expect, test } from "bun:test";
import pins from "../../conformance/reference-pins.json";
import compose from "../../conformance/compose-tokens-1.5.0.json";
import {
  composeTypescaleValue, librarySetFor, m3Snapshot,
  resolveCatalogue, resolveReference, resolveToken, supersededBy,
} from "../../scripts/conformance/reference-resolver";
import { issueKeyPrefix, loadMissingFixtures } from "./reference-resolver/missing-fixtures";

describe("the reference resolver keeps M3 first and labels Compose falls back", () => {
  test("an M3 colour resolves from the dated snapshot", () => {
    const token = "md.comp.nav-rail.item.inactive.hovered.state-layer.color";
    const resolved = resolveToken(token);
    expect(resolved.value).toBe("OnSecondaryContainer");
    expect(resolved.reference).toBe("md.sys.color.on-secondary-container");
    expect(resolved.role).toBe("on-secondary-container");
    expect(resolved.source.kind).toBe("m3");
    expect(resolved.set).toBe("md.comp.nav-rail");
    expect(resolved.state).toBe("not-yet-measured");
    expect(resolveToken(token, { measured: new Set([token]) }).state).toBe("measured");
  });

  test("the expressive rail's inactive foreground is on-surface-variant", () => {
    expect(resolveToken("md.comp.nav-rail.item.inactive.icon.color").value).toBe("OnSurfaceVariant");
  });

  test("a pinned M3 value wins over Compose, including an explicit zero", () => {
    const small = resolveToken("md.comp.badge.large.label-text.tracking");
    expect(small.value).toBe("0.1pt");
    expect(small.source.kind).toBe("m3");
    expect(small.role).toBe("label-small");
    expect(small.property).toBe("tracking");
    const large = resolveToken("md.comp.suggestion-chip.label-text.tracking");
    expect(large.value).toBe("0pt");
    expect(large.source.kind).toBe("m3");
    expect(large.role).toBe("label-large");
  });

  test("a sparse M3 typescale leaf falls back to the labelled Compose pin", () => {
    const resolved = resolveReference("md.sys.typescale.headline-medium.tracking");
    expect(resolved.value).toBe("0.0sp");
    expect(resolved.source).toEqual({ kind: "compose", version: compose.compose.version, commit: compose.compose.commit });
    expect(resolveReference("md.sys.typescale.label-medium.weight.prominent")).toMatchObject({
      value: "700", role: "label-medium", property: "weight.prominent",
    });
  });

  test("the Compose weight values resolve through the typeface tokens", () => {
    expect(composeTypescaleValue("md.sys.typescale.label-medium.weight")).toBe("500");
    expect(composeTypescaleValue("md.sys.typescale.label-large.weight")).toBe("500");
  });

  test("a superseded baseline set is not applicable, with its replacement", () => {
    const baseline = resolveToken("md.comp.navigation-rail.inactive.hover.state-layer.color");
    expect(baseline.state).toBe("not-applicable");
    expect(baseline.inDenominator).toBe(false);
    expect(baseline.replacement).toBe("md.comp.nav-rail");
    expect(supersededBy("md.comp.navigation-bar.container.color")).toBe("md.comp.nav-bar");
    expect(supersededBy("md.comp.nav-rail.item.icon.size")).toBeUndefined();
  });

  test("the alias chain resolves shapes and elevations to their M3 roles", () => {
    expect(resolveToken("md.comp.badge.large.shape").value).toBe("CornerFull");
    expect(resolveToken("md.comp.app-bar.on-scroll.container.elevation").value).toBe("Level2");
    expect(resolveReference("md.sys.state.hover.state-layer-opacity")).toMatchObject({
      reference: "md.sys.state.hover.state-layer-opacity", role: "hover", property: "state-layer-opacity", value: "0.08",
    });
    expect(resolveReference("md.sys.typescale.unknown.size").value).toBeNull();
    expect(resolveReference("Font").value).toBeNull();
  });

  test("the library set map names the Expressive set for the rail and the short bar", () => {
    expect(librarySetFor("navigation-rail")).toBe("md.comp.nav-rail");
    expect(librarySetFor("navigation-bar")).toBe("md.comp.nav-bar");
    expect(librarySetFor("button")).toBeUndefined();
  });

  test("the snapshot the resolver reads is the pinned one (snapshot-drift gate)", () => {
    const snapshot = m3Snapshot();
    expect(snapshot.file).toBe(pins.pins.m3AllComponents.file);
    expect(snapshot.sha256).toBe(pins.pins.m3AllComponents.sha256);
    expect(snapshot.carbon).toBe((pins.pins.m3AllComponents as { carbon?: string }).carbon);
    expect(snapshot.read).toBe(pins.pins.m3AllComponents.read);
    const resolved = resolveToken("md.comp.nav-rail.item.inactive.icon.color");
    expect(resolved.source.kind).toBe("m3");
    if (resolved.source.kind === "m3") {
      expect(resolved.source.snapshot).toBe(snapshot.file);
      expect(resolved.source.sha256).toBe(snapshot.sha256);
    }
  });

  test("the missing variants remain in the denominator and each shares one issue", () => {
    const rows = resolveCatalogue();
    const missing = rows.filter(row => row.state === "not-implemented");
    const counts = new Map<number | undefined, typeof missing>();
    for (const row of missing) {
      const group = counts.get(row.issue) ?? [];
      group.push(row);
      counts.set(row.issue, group);
    }
    expect(rows).toHaveLength(4933);
    expect(rows.filter(row => row.inDenominator)).toHaveLength(4620);
    expect(rows.filter(row => row.state === "not-applicable")).toHaveLength(242);
    expect(rows.filter(row => row.state === "no-value")).toHaveLength(71);
    // An unbound token whose committed M3 value is null yields no-value (outside denominator);
    // once measured (bound), it stays measured in the denominator.
    expect(resolveToken("md.comp.dialog.headline.type")).toMatchObject({
      state: "no-value", inDenominator: false, reasonCode: "no-value",
    });
    expect(resolveToken("md.comp.dialog.headline.type", { measured: new Set(["md.comp.dialog.headline.type"]) })).toMatchObject({
      state: "measured", inDenominator: true,
    });
    for (const token of [
      "md.comp.rich-tooltip.supporting-text.type",
      "md.comp.rich-tooltip.subhead.type",
      "md.comp.rich-tooltip.action.label-text.type",
    ]) {
      expect(resolveToken(token)).toMatchObject({
        state: "no-value", inDenominator: false, reasonCode: "no-value",
      });
    }
    // Non-null palette references stay in the denominator, not no-value.
    expect(resolveToken("md.comp.navigation-drawer.scrim.color")).toMatchObject({
      state: "not-yet-measured", inDenominator: true,
    });
    expect(missing.every(row => row.inDenominator && row.reasonCode === "unimplemented-variant"
      && typeof row.issue === "number" && typeof row.issueKey === "string")).toBe(true);
    // The expected missing rows live in per-component fixtures
    // (test/scripts/reference-resolver/<component>.missing.json). The global
    // total is their sum: a change in one component edits only its own fixture.
    const fixtures = loadMissingFixtures();
    const declared = fixtures.flatMap(fixture => fixture.rows).sort((a, b) => a.token.localeCompare(b.token));
    const actual = missing.map(row => ({ token: row.token, issue: row.issue!, issueKey: row.issueKey! }))
      .sort((a, b) => a.token.localeCompare(b.token));
    expect(new Set(declared.map(row => row.token)).size).toBe(declared.length);
    expect(missing).toHaveLength(declared.length);
    expect(actual).toEqual(declared);
    // Each fixture owns its issueKey prefixes: its rows stay in its component,
    // and every prefix a resolver row uses belongs to exactly one fixture.
    const prefixes = fixtures.flatMap(fixture => fixture.issueKeyPrefixes);
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const fixture of fixtures) {
      const owned = new Set(fixture.issueKeyPrefixes);
      for (const row of fixture.rows) {
        expect(owned.has(issueKeyPrefix(row.issueKey)), `${fixture.component}: ${row.token} is outside its issueKey prefixes`).toBe(true);
      }
      expect(actual.filter(row => owned.has(issueKeyPrefix(row.issueKey))), `${fixture.component}: rows differ from ${fixture.component}.missing.json`).toEqual(fixture.rows);
    }
    expect([...new Set(actual.map(row => issueKeyPrefix(row.issueKey)))].sort()).toEqual([...prefixes].sort());
    // The per-issue counts are derived from the fixtures too.
    const issueCounts = (list: { issue: number }[]): [number, number][] => {
      const counts = new Map<number, number>();
      for (const row of list) counts.set(row.issue, (counts.get(row.issue) ?? 0) + 1);
      return [...counts].sort((a, b) => a[0] - b[0]);
    };
    expect(issueCounts(actual)).toEqual(issueCounts(declared));
    expect(resolveToken("md.comp.fab.small.container.height")).toMatchObject({
      state: "not-implemented", inDenominator: true, issue: 1662, issueKey: "fab/small", reasonCode: "unimplemented-variant",
    });
    expect(resolveToken("md.comp.extended-fab.surface.container.color")).toMatchObject({
      state: "not-implemented", inDenominator: true, issue: 1154, issueKey: "fab/surface", reasonCode: "unimplemented-variant",
    });
    expect(resolveToken("md.comp.extended-fab.surface.lowered.container.color")).toMatchObject({
      state: "not-implemented", inDenominator: true, issue: 1154, issueKey: "fab/surface", reasonCode: "unimplemented-variant",
    });
    // One issue per gap; #1238 tracks two distinct dialog gaps, each with its own key.
    for (const [issue, tokens] of counts) {
      expect(new Set(tokens.map(row => row.issueKey)).size).toBe(issue === 1238 ? 2 : 1);
    }
    const available = resolveToken("md.comp.fab.primary.container.color");
    expect(available.state).toBe("not-yet-measured");
    expect(available.issue).toBeUndefined();
  });

  test("the accepted deviations stay in the denominator and never measure", () => {
    const rows = resolveCatalogue();
    const tints = rows.filter(row => /\.surface-tint-layer\.color$/.test(row.token));
    const deviations = rows.filter(row => row.state === "accepted-deviation");
    expect(tints).toHaveLength(31);
    expect(deviations).toHaveLength(32);
    expect(deviations.every(row => row.inDenominator && row.reasonCode === "accepted-deviation")).toBe(true);
    // The 30 live surface-tint rows, the modal height (#1069) and the range band (#1074).
    expect(new Set(deviations.map(row => row.issueKey))).toEqual(new Set(["surface-tint-layer", "datepicker/modal-height", "datepicker/range-band"]));
    expect(new Set(deviations.map(row => row.issue))).toEqual(new Set([1239, 1069, 1074]));
    const sample = deviations.find(row => row.issueKey === "surface-tint-layer")!;
    expect(sample.reason).toContain("surface-container roles");
    expect(resolveToken("md.comp.date-picker.modal.container.height")).toMatchObject({
      state: "accepted-deviation", inDenominator: true, issue: 1069, issueKey: "datepicker/modal-height",
    });
    expect(resolveToken("md.comp.date-picker.modal.range-selection.active-indicator.container.shape")).toMatchObject({
      state: "accepted-deviation", inDenominator: true, issue: 1074, issueKey: "datepicker/range-band",
    });
    // The superseded baseline set leaves the denominator under its own rule.
    const legacy = resolveToken("md.comp.navigation-bar.container.surface-tint-layer.color");
    expect(legacy).toMatchObject({ state: "not-applicable", inDenominator: false, reasonCode: "superseded" });
    expect(rows.filter(row => row.inDenominator)).toHaveLength(4620);
  });

  test("motion tokens and unknown tokens stay outside the denominator", () => {
    expect(resolveToken("md.comp.scroll-field.selection.transition").reasonCode).toBe("motion");
    expect(resolveToken("md.comp.unknown.example").inDenominator).toBe(false);
  });
});
