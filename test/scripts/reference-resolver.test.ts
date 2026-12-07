// test/scripts/reference-resolver.test.ts
//
// Pinned values for the one reference resolver (conformance mechanism v2, section 1).
// Each value here was settled by hand during the 2026-12-07 hand checks; the
// snapshot-drift gate fails when the M3 snapshot moves without a re-read.
import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pins from "../../conformance/reference-pins.json";
import compose from "../../conformance/compose-tokens-1.5.0.json";
import {
  catalogueEntry, composeTypescaleValue, librarySetFor, m3Snapshot,
  exportReferenceCatalogue, resolveCatalogue, resolveReference, resolveToken, supersededBy, type ReferenceCatalogue,
} from "../../scripts/conformance/reference-resolver";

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

  test("search bar and view elevation pin Level3 in both references, with no tonal or shadow flag", () => {
    for (const token of ["md.comp.search-bar.container.elevation", "md.comp.search-view.container.elevation"]) {
      expect(catalogueEntry(token)?.value).toBe("md.sys.elevation.level3");
      const resolved = resolveToken(token);
      expect(resolved.value).toBe("Level3");
      expect(resolved.source.kind).toBe("m3");
    }
    const tokens = compose.files["SearchBarTokens.kt"] as unknown as Record<string, { value?: string }>;
    const view = compose.files["SearchViewTokens.kt"] as unknown as Record<string, { value?: string }>;
    expect(tokens.ContainerElevation?.value).toBe("Level3");
    expect(view.ContainerElevation?.value).toBe("Level3");
    // SearchBarDefaults' TonalElevation/ShadowElevation are UI code, not tokens; the
    // pinned artifact carries no such symbol.
    const symbols = Object.keys(compose.files).flatMap(name =>
      (/SearchBarDefaults/.test(name) ? Object.keys((compose.files as Record<string, object>)[name]!) : []));
    expect(symbols.some(symbol => /TonalElevation|ShadowElevation/.test(symbol))).toBe(false);
  });

  test("the snapshot the resolver reads is the pinned one (snapshot-drift gate)", () => {
    const snapshot = m3Snapshot();
    expect(snapshot.file).toBe(pins.pins.m3AllComponents.file);
    expect(snapshot.sha256).toBe(pins.pins.m3AllComponents.sha256);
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
    const counts = Map.groupBy(missing, row => row.issue);
    expect(rows).toHaveLength(4722);
    expect(rows.filter(row => row.inDenominator)).toHaveLength(4599);
    expect(rows.filter(row => row.state === "not-applicable")).toHaveLength(123);
    expect(missing.every(row => row.inDenominator && row.reasonCode === "unimplemented-variant")).toBe(true);
    expect([...counts].map(([issue, tokens]) => [issue, tokens.length]).sort()).toEqual([[1125, 24], [1126, 33], [981, 16]]);
    for (const tokens of counts.values()) expect(new Set(tokens.map(row => row.issueKey)).size).toBe(1);
    const available = resolveToken("md.comp.fab.primary.container.color");
    expect(available.state).toBe("not-yet-measured");
    expect(available.issue).toBeUndefined();
  });

  test("measurement evidence stays with its page when Button and Split button share a token", () => {
    const token = "md.comp.button.filled.container.color";
    const rows = resolveCatalogue(new Map([["buttons", new Set([token])]])).filter(row => row.token === token);
    expect(rows.map(row => [row.cataloguePage, row.state])).toEqual([
      ["buttons", "measured"], ["split-button", "not-yet-measured"],
    ]);
    expect(resolveToken("md.comp.scroll-field.selection.transition").reasonCode).toBe("motion");
    expect(resolveToken("md.comp.unknown.example").inDenominator).toBe(false);
  });
});

test("the exported catalogue covers every pinned page entry and preserves denominators and evidence", async () => {
  const directory = await mkdtemp(join(tmpdir(), "reference-catalogue-"));
  const out = join(directory, "analysis", "reference-resolver.json");
  const measured = join(directory, "measured.json");
  const token = "md.comp.button.filled.container.color";
  try {
    await Bun.write(measured, JSON.stringify([{ cataloguePage: "buttons", token }]));
    const proc = Bun.spawnSync([
      process.execPath, "run", "scripts/conformance/export-reference-catalogue.ts", "--out", out, "--measured", measured,
    ], { cwd: join(import.meta.dir, "../..") });
    expect(proc.stderr.toString()).toBe("");
    expect(proc.exitCode).toBe(0);
    const exported: ReferenceCatalogue = await Bun.file(out).json();
    expect(exported.schema).toBe(1);
    expect(exported.snapshot).toEqual(m3Snapshot());
    expect(exported.counts).toEqual({
      total: 4722,
      denominator: 4599,
      states: { measured: 1, "not-yet-measured": 4486, "not-measurable": 39, "not-applicable": 123, "not-implemented": 73 },
    });
    const pages = Object.values(exported.tokens).flatMap(byPage => Object.values(byPage));
    expect(pages).toHaveLength(4722);
    expect(pages.filter(row => row.inDenominator)).toHaveLength(4599);
    expect(exported.tokens[token]?.buttons).toMatchObject({
      state: "measured", value: "Primary", source: { kind: "m3" }, set: "md.comp.button",
      reference: "md.sys.color.primary", role: "primary", property: null, issueKey: null,
    });
    expect(exported.tokens[token]?.["split-button"]?.state).toBe("not-yet-measured");
    expect(pages.filter(row => row.issueKey === "fab/branded")).toHaveLength(24);
    expect(pages.filter(row => row.issueKey === "extended-fab/branded")).toHaveLength(33);
    expect(pages.filter(row => row.issueKey === "dialog/fullscreen-header-action")).toHaveLength(16);
    expect(() => exportReferenceCatalogue([{ token, cataloguePage: "icon-buttons" }])).toThrow("outside the pinned catalogue");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
