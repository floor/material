// test/styles/forced-colors-filled-states.test.ts
//
// #1469: a filled button, chip and text field keep their hover and pressed
// states inside the forced-colors media query, where the shared mixin strips
// the gradient state layers, and the light and dark themes are unchanged —
// the sheets outside the forced-colors block are byte-identical to the base
// release's. The states page gives every state two visual indicators
// (m3.material.io/foundations/interaction/states/states, read 2026-12-28);
// the forced-colours ladder keeps rest, hover, focus and press distinct.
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

/** The declarations inside every `@media (forced-colors: active)` block, keyed by selector. */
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
    const block = css.slice(open + 1, end);
    for (const rule of block.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const [, selectors, declarations] = rule;
      for (const selector of splitSelectors(selectors)) {
        found.set(selector, (found.get(selector) ?? "") + declarations);
      }
    }
    at = css.indexOf(marker, end);
  }
  return found;
};

/** The sheet with every forced-colors block removed: what light and dark paint. */
const withoutForcedColors = (css: string): string => {
  const marker = "@media (forced-colors: active)";
  let out = "";
  let at = 0;
  let found = css.indexOf(marker);
  while (found !== -1) {
    out += css.slice(at, found);
    const open = css.indexOf("{", found + marker.length);
    let depth = 0;
    let end = open;
    for (; end < css.length; end++) {
      if (css[end] === "{") depth++;
      else if (css[end] === "}") {
        depth--;
        if (depth === 0) break;
      }
    }
    at = end + 1;
    found = css.indexOf(marker, at);
  }
  return (out + css.slice(at)).replace(/\n{2,}/g, "\n");
};

const buttonCss = compile("components/button");
const chipsCss = compile("components/chips");
const textFieldCss = compile("components/text-field");

describe("filled controls keep hover and press in forced colours (#1469)", () => {
  test("the filled button paints hover and press outlines inside forced colours", () => {
    const rules = forcedColorsRules(buttonCss);
    const hover = [...rules.entries()].find(([selector]) => selector.includes(".mtrl-button") && selector.endsWith(":hover"));
    expect(hover, "the filled button needs a hover rule inside forced colours").toBeDefined();
    expect(hover![1]).toContain("outline: 2px solid Highlight");
    const pressed = [...rules.entries()].find(([selector]) => selector.includes(".mtrl-button") && /:active$/.test(selector));
    expect(pressed, "the filled button needs a pressed rule inside forced colours").toBeDefined();
    expect(pressed![1]).toContain("outline: 3px solid Highlight");
  });

  test("the chip paints hover and press outlines and keeps its selected edge", () => {
    const rules = forcedColorsRules(chipsCss);
    const scoped = [...rules.entries()].filter(([selector]) =>
      selector.includes(".mtrl-chip") && selector.includes(":not(.mtrl-chip--disabled)"));
    const joined = scoped.map(([, declarations]) => declarations).join("\n");
    expect(joined, "the chip needs hover and press rules inside forced colours").toContain("outline: 2px solid Highlight");
    expect(joined).toContain("outline: 3px solid Highlight");
    expect(joined).toContain("outline: 1px solid CanvasText");
  });

  test("the filled text field paints hover and press underlines inside forced colours", () => {
    const rules = forcedColorsRules(textFieldCss);
    const hover = [...rules.keys()].find(selector =>
      selector.includes(".mtrl-text-field--filled:hover") && selector.includes(".mtrl-text-field__field::before"));
    expect(hover, "the filled text field needs a hover underline inside forced colours").toBeDefined();
    expect(rules.get(hover!)).toContain("border-top: 1px solid CanvasText");
    const pressed = [...rules.keys()].find(selector =>
      selector.includes(".mtrl-text-field--filled:active") && selector.includes(".mtrl-text-field__field::before"));
    expect(pressed, "the filled text field needs a pressed underline inside forced colours").toBeDefined();
    expect(rules.get(pressed!)).toContain("border-top: 4px solid Highlight");
  });

  test("light and dark are unchanged: the sheets outside forced colours are the base release's", () => {
    // The fix must touch nothing outside the forced-colours blocks. Compile
    // each sheet as the base release has it, strip the forced-colours blocks
    // from both, and require the rest byte-identical.
    const baseRef = "f6badfa6a";
    for (const [name, sheet] of [
      ["button", "components/button"],
      ["chips", "components/chips"],
      ["text-field", "components/text-field"],
    ] as const) {
      const head = withoutForcedColors(compile(sheet));
      const path = `src/styles/${sheet.replace("components/", "components/_")}.scss`;
      const raw = Bun.spawnSync({ cmd: ["git", "-C", root, "show", `${baseRef}:${path}`] });
      expect(raw.exitCode, `${name}: the base sheet must be readable`).toBe(0);
      // The sheet imports its siblings by relative path, so give the compile
      // the file's own URL to resolve against.
      const base = withoutForcedColors(compileString(new TextDecoder().decode(raw.stdout), {
        loadPaths, url: new URL(`file://${resolve(root, path)}`), logger: Logger.silent,
      }).css);
      expect(base, `${name}: the sheet outside forced colours changed`).toBe(head);
    }
  });
});
