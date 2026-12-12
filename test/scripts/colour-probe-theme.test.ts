// Every colour role the resolver can name has one probe hex, and no two roles share it.
import { describe, expect, test } from "bun:test";
import catalogue from "../../conformance/m3-tokens-all-components-2026-12-07.json";
import { resolveToken } from "../../scripts/conformance/reference-resolver";
import {
  COLOUR_PROBE_ROLES,
  colourProbeTheme,
  probeHexFor,
  roleForProbeColour,
} from "../../scripts/conformance/colour-probe-theme";

describe("the runtime colour probe", () => {
  test("gives every role a distinct hex", () => {
    const hexes = Object.values(colourProbeTheme.hexByRole);
    expect(new Set(hexes).size).toBe(hexes.length);
    expect(hexes.length).toBe(COLOUR_PROBE_ROLES.length);
    expect(colourProbeTheme.hexByResolverRole.Primary).toBe(colourProbeTheme.hexByRole.primary);
    expect(colourProbeTheme.hexByResolverRole.SurfaceTint).toBe(colourProbeTheme.hexByRole["surface-tint"]);
  });

  test("decodes a computed colour and a transparent mix of the same role", () => {
    const primary = colourProbeTheme.hexByRole.primary!;
    expect(roleForProbeColour(primary)?.resolverRole).toBe("Primary");
    expect(roleForProbeColour("rgba(0, 0, 0, 0)")).toBeUndefined();
    const [r, g, b] = [primary.slice(1, 3), primary.slice(3, 5), primary.slice(5, 7)].map(channel => parseInt(channel, 16));
    const mixed = roleForProbeColour(`rgba(${r}, ${g}, ${b}, 0.12)`);
    expect(mixed).toEqual({ role: "primary", resolverRole: "Primary", opacity: 0.12 });
  });

  test("covers every applicable catalogue colour the resolver names", () => {
    const missing = new Set<string>();
    let applicable = 0;
    for (const component of Object.values(catalogue.components)) {
      for (const entry of component.tokens) {
        if (typeof entry.value !== "string" || !entry.value.startsWith("md.sys.color.")) continue;
        const resolved = resolveToken(entry.token);
        if (resolved.state === "not-applicable") continue;
        applicable += 1;
        if (!probeHexFor(resolved.value ?? "")) missing.add(String(resolved.value));
      }
    }
    expect(missing).toEqual(new Set());
    expect(applicable).toBeGreaterThan(900);
  });
});
