import { describe, expect, test } from "bun:test";
import compose from "../../../conformance/compose-tokens-1.5.0.json";
import { catalogueEntry, resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: search", () => {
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
});
