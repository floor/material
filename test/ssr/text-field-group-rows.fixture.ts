// test/ssr/text-field-group-rows.fixture.ts
//
// SSR parity for two-axis rows (#2064): <m-text-field-group rows="1,2"> with
// flat children must server-render the same rows attribute, the same slot
// assignment, and the same corner custom properties the client would set.
import { expect, test } from "bun:test";
import "./css.fixture";
import { parseHTML } from "linkedom";
import { textFieldGroupElement, textFieldElement } from "../../src/elements";
import { registerStyles } from "../../src/elements/styles";
import { renderElement } from "../../src/ssr";

registerStyles({ ripple: "", "text-field": "" });
void textFieldElement;
void textFieldGroupElement;

const html = renderElement(
  "m-text-field-group",
  { rows: "1,2", "aria-label": "Card" },
  '<m-text-field label="Credit card number"></m-text-field>' +
    '<m-text-field label="MM / YY"></m-text-field>' +
    '<m-text-field label="CVC"></m-text-field>',
);

test("SSR emits rows=\"1,2\", flat children with row slots, and card-form corner styles", () => {
  const host = parseHTML(`<html><body>${html}</body></html>`).document.body.firstElementChild!;
  expect(host.localName).toBe("m-text-field-group");
  expect(host.getAttribute("rows")).toBe("1,2");
  const fields = Array.from(host.children).filter((c) => c.localName === "m-text-field") as Element[];
  expect(fields).toHaveLength(3);
  // Same slot assignment the client makes in setup().
  expect(fields[0]!.getAttribute("slot")).toBe("row-0");
  expect(fields[1]!.getAttribute("slot")).toBe("row-1");
  expect(fields[2]!.getAttribute("slot")).toBe("row-1");
  // Same corner custom properties the client computes (card number bottom 4dp).
  const cardStyle = fields[0]!.getAttribute("style") ?? "";
  expect(cardStyle).toContain("--mtrl-text-field-corner-es");
  expect(cardStyle).toContain("--mtrl-text-field-corner-ee");
  expect(cardStyle).not.toContain("--mtrl-text-field-corner-ss");
  const mmStyle = fields[1]!.getAttribute("style") ?? "";
  expect(mmStyle).toContain("--mtrl-text-field-corner-ss");
  expect(mmStyle).not.toContain("--mtrl-text-field-corner-es");
});
