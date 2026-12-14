import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: text-field autocomplete gaps (#1306)", () => {
  test("autocomplete-divergent field tokens remain tracked under #1306", () => {
    for (const token of [
      "md.comp.filled-autocomplete.text-field.focus.active-indicator.height",
      "md.comp.filled-autocomplete.text-field.leading-icon.size",
      "md.comp.outlined-autocomplete.text-field.container.color",
      "md.comp.outlined-autocomplete.text-field.focus.outline.width",
      "md.comp.outlined-autocomplete.text-field.hover.label-text.color",
      "md.comp.outlined-autocomplete.text-field.hover.state-layer.color",
      "md.comp.outlined-autocomplete.text-field.hover.state-layer.opacity",
      "md.comp.outlined-autocomplete.text-field.error.hover.state-layer.color",
      "md.comp.outlined-autocomplete.text-field.error.hover.state-layer.opacity",
    ]) {
      expect(resolveToken(token)).toMatchObject({
        state: "not-implemented",
        inDenominator: true,
        issue: 1306,
      });
    }
  });
});
