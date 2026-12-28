// test/styles/forced-colors-filled-states.test.ts
//
// #1469: every filled control keeps its hover and pressed states inside the
// forced-colours media query, where the shared rules strip the gradient state
// layers. One mixin paints the ladder — 2px Highlight on hover, inside
// `@media (hover: hover) and (pointer: fine)` so a tap leaves no hover
// behind, and 3px on press, ungated and written after hover so it wins the
// specificity tie. The states page gives every state two visual indicators
// (m3.material.io/foundations/interaction/states/states, read 2026-12-28).
import { describe, expect, test } from "bun:test";
import { compileString, Logger } from "sass";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const loadPaths = [resolve(root, "src/styles")];
const compile = (source: string) =>
  compileString(`@use "${source}";`, { loadPaths, logger: Logger.silent }).css;

/** Split a selector list on commas that are not inside parentheses. */
const splitSelectors = (selectors: string): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i <= selectors.length; i++) {
    const ch = selectors[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if ((ch === "," || i === selectors.length) && depth === 0) {
      parts.push(selectors.slice(start, i).trim());
      start = i + 1;
    }
  }
  return parts.filter(Boolean);
};

/** Every rule a sheet paints inside `@media (forced-colors: active)`, at any nesting depth, as selector → declarations. */
const forcedColorsRules = (css: string): Map<string, string> => {
  const found = new Map<string, string>();
  const marker = "@media (forced-colors: active)";
  let at = css.indexOf(marker);
  while (at !== -1) {
    const open = css.indexOf("{", at + marker.length);
    let depth = 0;
    let end = open;
    for (; end < css.length; end++) {
      if (css[end] === "{") depth++;
      else if (css[end] === "}") {
        depth--;
        if (depth === 0) break;
      }
    }
    const walk = (text: string): void => {
      for (const chunk of text.matchAll(/(^|[{}])\s*([^{}]*)\{([^{}]*)\}/g)) {
        const prelude = chunk[2].trim();
        if (prelude.startsWith("@media") || prelude.startsWith("@supports")) {
          walk(chunk[3]);
          continue;
        }
        if (prelude) {
          for (const selector of splitSelectors(prelude)) {
            found.set(selector, (found.get(selector) ?? "") + chunk[3]);
          }
        }
      }
    };
    walk(css.slice(open + 1, end));
    at = css.indexOf(marker, end);
  }
  return found;
};

describe("every filled control keeps hover and press in forced colours (#1469)", () => {
  test("the button paints the ladder on every variant and the rest edge on the filled three", () => {
    const rules = forcedColorsRules(compile("components/button"));
    const hover = [...rules.keys()].find(selector => selector.includes(".mtrl-button") && selector.endsWith(":hover"));
    expect(hover, "the button needs a hover rule inside forced colours").toBeDefined();
    expect(rules.get(hover!)).toContain("outline: 2px solid Highlight");
    const pressed = [...rules.keys()].find(selector => selector.includes(".mtrl-button") && /:active$/.test(selector));
    expect(pressed, "the button needs a pressed rule inside forced colours").toBeDefined();
    expect(rules.get(pressed!)).toContain("outline: 3px solid Highlight");
    // The rest edge is the filled three's alone: outlined has its border and
    // a text button stays bare.
    const edged = [...rules.keys()].filter(selector =>
      selector.includes(".mtrl-button") && /--(filled|tonal|elevated)$/.test(selector) &&
      rules.get(selector)?.includes("1px solid CanvasText"));
    expect(edged.length, "the filled, tonal and elevated buttons keep their rest edge").toBe(3);
    const flat = [...rules.keys()].filter(selector => selector.includes(".mtrl-button--outlined") || selector.includes(".mtrl-button--text"));
    expect(flat.filter(selector => rules.get(selector)?.includes("1px solid CanvasText")), "outlined and text buttons carry no rest edge").toEqual([]);
  });

  test("the chip keeps its selected edge and paints hover and press above it", () => {
    const rules = forcedColorsRules(compile("components/chips"));
    const selected = [...rules.keys()].find(selector => selector.includes(".mtrl-chip--selected"));
    expect(selected, "the selected chip needs its edge inside forced colours").toBeDefined();
    expect(rules.get(selected!)).toContain("outline: 1px solid CanvasText");
    const hover = [...rules.keys()].find(selector => selector.includes(".mtrl-chip") && selector.endsWith(":hover"));
    expect(hover, "the chip needs a hover rule inside forced colours").toBeDefined();
    expect(rules.get(hover!)).toContain("outline: 2px solid Highlight");
    const pressed = [...rules.keys()].find(selector => selector.includes(".mtrl-chip") && /:active$/.test(selector));
    expect(pressed, "the chip needs a pressed rule inside forced colours").toBeDefined();
    expect(rules.get(pressed!)).toContain("outline: 3px solid Highlight");
  });

  test("the filled, baseline and outlined text fields paint hover and press on the field", () => {
    const rules = forcedColorsRules(compile("components/text-field"));
    for (const variant of ["--filled", "--baseline", "--outlined"]) {
      const hover = [...rules.keys()].find(selector => selector.includes(`.mtrl-text-field${variant}`) && selector.endsWith(":hover"));
      expect(hover, `the ${variant} text field needs a hover rule inside forced colours`).toBeDefined();
      expect(rules.get(hover!)).toContain("outline: 2px solid Highlight");
      const pressed = [...rules.keys()].find(selector => selector.includes(`.mtrl-text-field${variant}`) && /:active$/.test(selector));
      expect(pressed, `the ${variant} text field needs a pressed rule inside forced colours`).toBeDefined();
      expect(rules.get(pressed!)).toContain("outline: 3px solid Highlight");
    }
  });

  test("the FAB, extended FAB, icon button, segmented button, card and list paint the same ladder", () => {
    const expectations: ReadonlyArray<[string, string]> = [
      ["components/fab", ".mtrl-fab"],
      ["components/extended-fab", ".mtrl-extended-fab"],
      ["components/icon-button", ".mtrl-icon-button"],
      ["components/segmented-button", ".mtrl-segmented-button"],
      ["components/card", ".mtrl-card"],
      ["components/list", ".mtrl-list__action"],
    ];
    for (const [sheet, fragment] of expectations) {
      const rules = forcedColorsRules(compile(sheet));
      const hover = [...rules.keys()].find(selector => selector.includes(fragment) && selector.endsWith(":hover"));
      expect(hover, `${sheet} needs a hover rule inside forced colours`).toBeDefined();
      expect(rules.get(hover!), `${sheet} hover must be 2px Highlight`).toContain("outline: 2px solid Highlight");
      const pressed = [...rules.keys()].find(selector => selector.includes(fragment) && /:active$/.test(selector));
      expect(pressed, `${sheet} needs a pressed rule inside forced colours`).toBeDefined();
      expect(rules.get(pressed!), `${sheet} press must be 3px Highlight`).toContain("outline: 3px solid Highlight");
    }
  });

  test("hover sits under the hover-and-fine-pointer media, press does not", () => {
    for (const sheet of ["components/button", "components/chips", "components/text-field"]) {
      const css = compile(sheet);
      const hoverMedia = "@media (forced-colors: active) and (hover: hover) and (pointer: fine)";
      const hoverRule = css.slice(css.indexOf(hoverMedia));
      expect(hoverRule.slice(0, 400), `${sheet}: the hover ladder must sit under the pointer media`).toContain(":hover");
      const plain = css.slice(css.indexOf("@media (forced-colors: active)"));
      expect(plain, `${sheet}: the press ladder must be ungated`).toMatch(/:active[^{]*\{[^}]*outline: 3px solid Highlight/);
    }
  });
});
