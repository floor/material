// test/scripts/reference-resolver.test.ts
//
// Pinned values for the one reference resolver (conformance mechanism v2, section 1).
// Each value here was settled by hand during the 2026-12-07 hand checks; the
// snapshot-drift gate fails when the M3 snapshot moves without a re-read.
import { describe, expect, test } from "bun:test";
import pins from "../../conformance/reference-pins.json";
import compose from "../../conformance/compose-tokens-1.5.0.json";
import { catalogueEntry, composeTypescaleValue, librarySetFor, m3Snapshot, resolveToken, supersededBy } from "../../scripts/conformance/reference-resolver";

describe("the reference resolver keeps M3 first and labels Compose falls back", () => {
  test("an M3 colour resolves from the dated snapshot", () => {
    const resolved = resolveToken("md.comp.nav-rail.item.inactive.hovered.state-layer.color");
    expect(resolved.value).toBe("OnSecondaryContainer");
    expect(resolved.source.kind).toBe("m3");
    expect(resolved.set).toBe("md.comp.nav-rail");
    expect(resolved.state).toBe("measured");
  });

  test("the expressive rail's inactive foreground is on-surface-variant", () => {
    expect(resolveToken("md.comp.nav-rail.item.inactive.icon.color").value).toBe("OnSurfaceVariant");
  });

  test("a sparse M3 typescale leaf falls back to Compose, labelled", () => {
    const small = resolveToken("md.comp.badge.large.label-text.tracking");
    expect(small.value).toBe("0.5sp");
    expect(small.source.kind).toBe("compose");
    expect(small.role).toBe("label-small");
    expect(small.property).toBe("tracking");
    const large = resolveToken("md.comp.suggestion-chip.label-text.tracking");
    expect(large.value).toBe("0.1sp");
    expect(large.source.kind).toBe("compose");
    expect(large.role).toBe("label-large");
  });

  test("the Compose weight values resolve through the typeface tokens", () => {
    expect(composeTypescaleValue("md.sys.typescale.label-medium.weight")).toBe("500");
    expect(composeTypescaleValue("md.sys.typescale.label-large.weight")).toBe("500");
  });

  test("a superseded baseline set is not applicable, with its replacement", () => {
    const baseline = resolveToken("md.comp.navigation-rail.inactive.hover.state-layer.color");
    expect(baseline.state).toBe("not-applicable");
    expect(baseline.reason).toContain("superseded by md.comp.nav-rail");
    expect(supersededBy("md.comp.navigation-bar.container.color")).toBe("md.comp.nav-bar");
    expect(supersededBy("md.comp.nav-rail.item.icon.size")).toBeUndefined();
  });

  test("the alias chain resolves shapes and elevations to their M3 roles", () => {
    expect(resolveToken("md.comp.badge.large.shape").value).toBe("CornerFull");
    expect(resolveToken("md.comp.app-bar.on-scroll.container.elevation").value).toBe("Level2");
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
    expect(snapshot.carbon).toBe((pins.pins.m3AllComponents as { carbon?: string }).carbon);
    const resolved = resolveToken("md.comp.nav-rail.item.inactive.icon.color");
    expect(resolved.source.kind).toBe("m3");
    if (resolved.source.kind === "m3") {
      expect(resolved.source.snapshot).toBe(snapshot.file);
      expect(resolved.source.sha256).toBe(snapshot.sha256);
    }
  });
});
