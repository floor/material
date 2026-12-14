import { describe, expect, test } from "bun:test";
import { resolveCatalogue } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: button", () => {
  test("measurement evidence stays with its page when Button and Split button share a token", () => {
    const token = "md.comp.button.filled.container.color";
    const rows = resolveCatalogue(new Map([["buttons", new Set([token])]])).filter(row => row.token === token);
    expect(rows.map(row => [row.cataloguePage, row.state])).toEqual([
      ["buttons", "measured"], ["split-button", "not-yet-measured"],
    ]);
  });
});
