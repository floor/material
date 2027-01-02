import { expect, test } from "bun:test";
import { hostHasSelector } from "../../scripts/shadow-selectors";

test("shadow sheets reject :has() anywhere inside :host()", () => {
  for (const selector of [
    ":host([navigation=auto]:has(> [slot=bottom]))",
    ":host(:not(:defined):has(> slot))",
    ".other, :host(:is(.wide, :has(> slot)))",
  ]) {
    expect(hostHasSelector(selector + "{display:block}")).toBe(selector);
  }
});

test("a later :has() and a quoted attribute value are allowed", () => {
  const css = ':host(:not(:defined)) .rail:has(> .header), :host([title=":has("]){display:block}';
  expect(hostHasSelector(css)).toBeUndefined();
});
