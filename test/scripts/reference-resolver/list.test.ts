import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: list", () => {
  test("a deprecated list divider token leaves the denominator and names its replacement", () => {
    const row = resolveToken("md.comp.list.divider.color");
    expect(row.state).toBe("not-applicable");
    expect(row.inDenominator).toBe(false);
    expect(row.reasonCode).toBe("superseded");
    expect(row.replacement).toBe("md.comp.divider.color");
    expect(row.reason).toContain("https://m3.material.io/components/lists/specs");
    expect(row.reason).toContain("2026-11-19");
  });

  test("the disabled action state-layer opacity can be measured", () => {
    const token = "md.comp.list.list-item.disabled.state-layer.opacity";
    const row = resolveToken(token, { cataloguePage: "lists", measured: new Set([token]) });
    expect(row).toMatchObject({ state: "measured", inDenominator: true });
    expect(row.issue).toBeUndefined();
  });

  test("List behaviour gaps keep their own issues without masking available parts", () => {
    const list = (token: string) => resolveToken(`md.comp.list.${token}`, { cataloguePage: "lists" });
    for (const [token, issue] of [
      ["list-item.selected.dragged.container.expressive.shape", 1141],
      ["reorder.list-item.trailing-supporting-text.color", 1142],
      ["reveal.list-item.icon-button.focused.state-layer.color", 1143],
      ["expand.container.shape", 1144],
    ] as const) {
      expect(list(token)).toMatchObject({ state: "not-implemented", inDenominator: true, issue });
    }
    for (const token of ["list-item.overline.weight", "list-item.disabled.state-layer.color",
      "list-item.container.expressive.shape"]) {
      expect(list(token)).toMatchObject({ state: "not-yet-measured", inDenominator: true });
    }
  });
});
