// test/styles/forced-colors-filled-states.test.ts
//
// #1469: filled buttons (filled, tonal, elevated), chips, and filled/baseline
// text fields keep hover, focus, and press distinct in forced colours without
// replacing or covering the focus ring:
// - hover (2px solid Highlight) and press (3px solid Highlight) paint as inset
//   borders on the state-layer pseudo-element (never `outline`);
// - hover is gated under `@media (hover: hover) and (pointer: fine)`;
// - press is ungated, written after hover, and applies while focused;
// - disabled controls show nothing; selected chips keep their 1px CanvasText edge;
// - focused filled/baseline text field keeps its CanvasText underline on top
//   (`z-index: 1`) when hovered or pressed.
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";

const root = resolve(import.meta.dir, "../..");
const loadPaths = [resolve(root, "src/styles")];
const compile = (source: string) =>
  compileString(`@use "${source}";`, { loadPaths, logger: Logger.silent }).css;

interface MediaRule {
  media: string;
  selector: string;
  body: string;
}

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

const forcedColorsRules = (css: string): MediaRule[] => {
  const out: MediaRule[] = [];
  const re = /@media\s*(\(forced-colors:\s*active\)[^{]*)\{/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(css)) !== null) {
    const media = match[1]!.trim();
    const open = match.index + match[0].length - 1;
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
    for (const chunk of block.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      for (const selector of splitSelectors(chunk[1]!.trim())) {
        out.push({ media, selector, body: chunk[2]! });
      }
    }
    re.lastIndex = end + 1;
  }
  return out;
};

describe("filled control states in forced colours (#1469)", () => {
  test("filled, tonal, and elevated buttons paint hover and press on ::before without touching outline", () => {
    const rules = forcedColorsRules(compile("components/button"));

    const rest = rules.find(
      (r) =>
        r.selector.includes("--filled")
        && r.selector.includes("--tonal")
        && r.selector.includes("--elevated")
        && r.selector.includes(":not(:focus-visible)")
        && r.body.includes("outline: 1px solid CanvasText"),
    );
    expect(rest, "filled/tonal/elevated rest edge must remain 1px solid CanvasText").toBeDefined();

    const hover = rules.find((r) => r.selector.includes(":hover::before"));
    expect(hover, "button hover must paint on ::before").toBeDefined();
    expect(hover!.media).toContain("(hover: hover)");
    expect(hover!.media).toContain("(pointer: fine)");
    expect(hover!.selector).toContain("--filled");
    expect(hover!.selector).toContain("--tonal");
    expect(hover!.selector).toContain("--elevated");
    expect(hover!.selector).toContain(":not(:disabled");
    expect(hover!.selector).toMatch(/\[aria-disabled="?true"?\]/);
    expect(hover!.selector).not.toContain(":not(:focus-visible)");
    expect(hover!.body).toContain("border: 2px solid Highlight");
    expect(hover!.body).not.toContain("outline");

    const pressed = rules.find((r) => r.selector.includes(":active::before"));
    expect(pressed, "button press must paint on ::before").toBeDefined();
    expect(pressed!.media).not.toContain("hover: hover");
    expect(pressed!.selector).not.toContain(":not(:focus-visible)");
    expect(pressed!.selector).toContain(":not(:disabled");
    expect(pressed!.body).toContain("border: 3px solid Highlight");
    expect(pressed!.body).not.toContain("outline");

    const activeClass = rules.find((r) => r.selector.includes("--active::before"));
    expect(activeClass, "button --active class must keep the 3px Highlight press border").toBeDefined();
    expect(activeClass!.body).toContain("border: 3px solid Highlight");

    // Outlined and text buttons are out of scope for the rest edge and filled state ladder.
    expect(rules.some((r) => r.selector.includes("--outlined") || r.selector.includes("--text"))).toBe(false);
  });

  test("chips keep selected rest edge and paint hover and press on ::after without touching focus outline", () => {
    const rules = forcedColorsRules(compile("components/chips"));

    const selected = rules.find((r) => r.selector.includes("--selected"));
    expect(selected, "selected chip must keep its 1px CanvasText rest edge").toBeDefined();
    expect(selected!.selector).toContain(":not(.mtrl-chip--disabled)");
    expect(selected!.body).toContain("outline: 1px solid CanvasText");

    const hover = rules.find((r) => r.selector.includes(":hover::after"));
    expect(hover, "chip hover must paint on ::after").toBeDefined();
    expect(hover!.media).toContain("(hover: hover)");
    expect(hover!.media).toContain("(pointer: fine)");
    expect(hover!.selector).toContain(":not(.mtrl-chip--disabled)");
    expect(hover!.selector).not.toContain(":not(:focus-visible)");
    expect(hover!.body).toContain("border: 2px solid Highlight");
    expect(hover!.body).not.toContain("outline");

    const pressed = rules.find((r) => r.selector.includes(":active::after"));
    expect(pressed, "chip press must paint on ::after").toBeDefined();
    expect(pressed!.media).not.toContain("hover: hover");
    expect(pressed!.selector).toContain(":not(.mtrl-chip--disabled)");
    expect(pressed!.selector).not.toContain(":not(:focus-visible)");
    expect(pressed!.body).toContain("border: 3px solid Highlight");
    expect(pressed!.body).not.toContain("outline");

    const actionPressed = rules.find((r) => r.selector.includes(":has(> .mtrl-chip__action:active)::after"));
    expect(actionPressed, "chip press must also match :has(> .mtrl-chip__action:active)::after for Space").toBeDefined();
    expect(actionPressed!.media).not.toContain("hover: hover");
    expect(actionPressed!.body).toContain("border: 3px solid Highlight");
    expect(actionPressed!.body).not.toContain("outline");
  });

  test("filled and baseline text fields paint hover and press on __field::after and keep focus __field::before on top", () => {
    const rules = forcedColorsRules(compile("components/text-field"));

    const focus = rules.find((r) => r.selector.includes("--focused") && r.selector.includes("__field::before"));
    expect(focus, "focused filled/baseline text field keeps its CanvasText underline on __field::before").toBeDefined();
    expect(focus!.selector).toContain("--filled");
    expect(focus!.selector).toContain("--baseline");
    expect(focus!.selector).not.toContain("--outlined");
    expect(focus!.body).toContain("z-index: 1");
    expect(focus!.body).toContain("CanvasText");

    const hover = rules.find((r) => r.selector.includes("__field:hover::after"));
    expect(hover, "text-field hover must paint on __field::after").toBeDefined();
    expect(hover!.media).toContain("(hover: hover)");
    expect(hover!.media).toContain("(pointer: fine)");
    expect(hover!.selector).toContain("--filled");
    expect(hover!.selector).toContain("--baseline");
    expect(hover!.selector).not.toContain("--outlined");
    expect(hover!.selector).toContain(":not(.mtrl-text-field--disabled)");
    expect(hover!.body).toContain("border: 2px solid Highlight");
    expect(hover!.body).not.toContain("outline");

    const pressed = rules.find((r) => r.selector.includes("__field:active::after"));
    expect(pressed, "text-field press must paint on __field::after").toBeDefined();
    expect(pressed!.media).not.toContain("hover: hover");
    expect(pressed!.selector).not.toContain("--outlined");
    expect(pressed!.selector).toContain(":not(.mtrl-text-field--disabled)");
    expect(pressed!.body).toContain("border: 3px solid Highlight");
    expect(pressed!.body).not.toContain("outline");
  });
});
