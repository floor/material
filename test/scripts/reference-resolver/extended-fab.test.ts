import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";
import catalogue from "../../../conformance/m3-tokens-all-components-2026-12-08.json";

describe("reference-resolver: fab and extended-fab baseline options", () => {
  test("the 15 baseline extended FAB tokens (#1671) and 4 small FAB tokens (#1662) resolve as measurable", () => {
    for (const token of [
      "md.comp.fab.small.container.height",
      "md.comp.fab.small.container.shape",
      "md.comp.fab.small.container.width",
      "md.comp.fab.small.icon.size",
      "md.comp.extended-fab.label-text",
      "md.comp.extended-fab.icon-label-space",
      "md.comp.extended-fab.trailing-space",
      "md.comp.extended-fab.primary.label-text.font",
      "md.comp.extended-fab.primary.label-text.size",
      "md.comp.extended-fab.primary.label-text.line-height",
      "md.comp.extended-fab.primary.label-text.tracking",
      "md.comp.extended-fab.secondary.label-text.font",
      "md.comp.extended-fab.secondary.label-text.size",
      "md.comp.extended-fab.secondary.label-text.line-height",
      "md.comp.extended-fab.secondary.label-text.tracking",
      "md.comp.extended-fab.tertiary.label-text.font",
      "md.comp.extended-fab.tertiary.label-text.size",
      "md.comp.extended-fab.tertiary.label-text.line-height",
      "md.comp.extended-fab.tertiary.label-text.tracking",
    ]) {
      expect(resolveToken(token)).toMatchObject({
        state: "not-yet-measured",
        inDenominator: true,
      });
      expect(resolveToken(token, { measured: new Set([token]) })).toMatchObject({
        state: "measured",
        inDenominator: true,
      });
    }
  });

  test("the Surface FAB and Extended FAB tokens (#1154) resolve as measurable, with the null type value no-value", () => {
    const components = (catalogue as { components: Record<string, { tokens: { token: string; value: string | null }[] }> }).components;
    const surface = ["floating-action-button", "extended-fab"].flatMap(page =>
      components[page]!.tokens.filter(entry => /^md\.comp\.(?:extended-)?fab\.surface\./.test(entry.token)));
    expect(surface).toHaveLength(67);
    const measurable: string[] = [];
    for (const entry of surface) {
      const resolved = resolveToken(entry.token);
      if (/\.surface-tint-layer\.color$/.test(entry.token)) {
        expect(resolved, entry.token).toMatchObject({ state: "accepted-deviation", inDenominator: true, issue: 1239 });
        continue;
      }
      if (entry.value === null) {
        expect(resolved, entry.token).toMatchObject({ state: "no-value", inDenominator: false, reasonCode: "no-value" });
        continue;
      }
      expect(resolved, entry.token).toMatchObject({ state: "not-yet-measured", inDenominator: true });
      expect(resolved.issue, entry.token).toBeUndefined();
      expect(resolved.value, entry.token).not.toBeNull();
      measurable.push(entry.token);
    }
    expect(measurable).toHaveLength(64);
    for (const token of measurable) {
      expect(resolveToken(token, { measured: new Set([token]) }), token).toMatchObject({ state: "measured", inDenominator: true });
    }
  });

  test("the 24 Branded FAB tokens (#1125) resolve as measurable, with the surface-tint deviation staying classified", () => {
    const components = (catalogue as { components: Record<string, { tokens: { token: string; value: string | null }[] }> }).components;
    const branded = components["floating-action-button"]!.tokens
      .filter(entry => /^md\.comp\.fab\.branded\./.test(entry.token));
    expect(branded).toHaveLength(25);
    const measurable: string[] = [];
    for (const entry of branded) {
      const resolved = resolveToken(entry.token);
      if (/\.surface-tint-layer\.color$/.test(entry.token)) {
        expect(resolved, entry.token).toMatchObject({ state: "accepted-deviation", inDenominator: true, issue: 1239 });
        continue;
      }
      expect(resolved, entry.token).toMatchObject({ state: "not-yet-measured", inDenominator: true });
      expect(resolved.issue, entry.token).toBeUndefined();
      expect(resolved.value, entry.token).not.toBeNull();
      measurable.push(entry.token);
    }
    expect(measurable).toHaveLength(24);
    for (const token of measurable) {
      expect(resolveToken(token, { measured: new Set([token]) }), token).toMatchObject({ state: "measured", inDenominator: true });
    }
  });

  test("the Branded Extended FAB tokens (#1126) resolve as measurable, with the tint deviation and null type classified", () => {
    const components = (catalogue as { components: Record<string, { tokens: { token: string; value: string | null }[] }> }).components;
    const branded = components["extended-fab"]!.tokens
      .filter(entry => /^md\.comp\.extended-fab\.branded\./.test(entry.token));
    expect(branded).toHaveLength(34);
    const measurable: string[] = [];
    for (const entry of branded) {
      const resolved = resolveToken(entry.token);
      if (/\.surface-tint-layer\.color$/.test(entry.token)) {
        expect(resolved, entry.token).toMatchObject({ state: "accepted-deviation", inDenominator: true, issue: 1239 });
        continue;
      }
      if (entry.value === null) {
        expect(resolved, entry.token).toMatchObject({ state: "no-value", inDenominator: false, reasonCode: "no-value" });
        continue;
      }
      expect(resolved, entry.token).toMatchObject({ state: "not-yet-measured", inDenominator: true });
      expect(resolved.issue, entry.token).toBeUndefined();
      expect(resolved.value, entry.token).not.toBeNull();
      measurable.push(entry.token);
    }
    expect(measurable).toHaveLength(32);
    for (const token of measurable) {
      expect(resolveToken(token, { measured: new Set([token]) }), token).toMatchObject({ state: "measured", inDenominator: true });
    }
  });
});
