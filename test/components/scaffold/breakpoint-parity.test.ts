// Ties src/core/layout/scaffold/pane-widths.ts to the single-source Sass layout
// maps in src/styles/abstract/_variables.scss (#1896) so the script's numbers
// and the stylesheet's M3 breakpoints, margins, spacer, and fixed pane widths
// cannot drift apart.
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import * as sass from "sass";
import { mediumTwoPaneThreshold, paneWidthRules } from "../../../src/core/layout/scaffold/pane-widths";

const stylesDir = resolve(import.meta.dir, "../../../src/styles");

const readSassTokens = (): Record<string, number> => {
  const css = sass.compileString(
    `
@use "abstract/variables" as v;
:root {
  --bp-compact: #{v.breakpoint("compact")};
  --bp-medium: #{v.breakpoint("medium")};
  --bp-expanded: #{v.breakpoint("expanded")};
  --bp-large: #{v.breakpoint("large")};
  --bp-extra-large: #{v.breakpoint("extra-large")};
  --bp-xs: #{v.breakpoint("xs")};
  --bp-sm: #{v.breakpoint("sm")};
  --bp-md: #{v.breakpoint("md")};
  --bp-lg: #{v.breakpoint("lg")};
  --bp-xl: #{v.breakpoint("xl")};
  --margin-compact: #{v.layout-margin("compact")};
  --margin-medium: #{v.layout-margin("medium")};
  --margin-expanded: #{v.layout-margin("expanded")};
  --margin-large: #{v.layout-margin("large")};
  --margin-extra-large: #{v.layout-margin("extra-large")};
  --pane-spacer: #{v.$pane-spacer};
  --pane-fixed-expanded: #{v.pane-fixed-width("expanded")};
  --pane-fixed-large: #{v.pane-fixed-width("large")};
  --pane-fixed-extra-large: #{v.pane-fixed-width("extra-large")};
}
`,
    { loadPaths: [stylesDir], style: "expanded", logger: sass.Logger.silent },
  ).css;

  const out: Record<string, number> = {};
  for (const [, name, value] of css.matchAll(/--([a-z-]+):\s*(\d+)(?:px)?;/g)) {
    out[name!] = Number(value);
  }
  return out;
};

describe("M3 breakpoints and scaffold layout parity (#1896)", () => {
  const tokens = readSassTokens();

  test("Sass $breakpoints holds M3 window size classes and matching xs/sm/md/lg/xl aliases", () => {
    expect(tokens["bp-compact"]).toBe(0);
    expect(tokens["bp-medium"]).toBe(600);
    expect(tokens["bp-expanded"]).toBe(840);
    expect(tokens["bp-large"]).toBe(1200);
    expect(tokens["bp-extra-large"]).toBe(1600);

    expect(tokens["bp-xs"]).toBe(tokens["bp-compact"]);
    expect(tokens["bp-sm"]).toBe(tokens["bp-medium"]);
    expect(tokens["bp-md"]).toBe(tokens["bp-expanded"]);
    expect(tokens["bp-lg"]).toBe(tokens["bp-large"]);
    expect(tokens["bp-xl"]).toBe(tokens["bp-extra-large"]);
  });

  test("Sass layout margins, pane spacer, and fixed pane widths match M3", () => {
    expect(tokens["margin-compact"]).toBe(16);
    expect(tokens["margin-medium"]).toBe(24);
    expect(tokens["margin-expanded"]).toBe(24);
    expect(tokens["margin-large"]).toBe(24);
    expect(tokens["margin-extra-large"]).toBe(24);
    expect(tokens["pane-spacer"]).toBe(24);
    expect(tokens["pane-fixed-expanded"]).toBe(360);
    expect(tokens["pane-fixed-large"]).toBe(412);
    expect(tokens["pane-fixed-extra-large"]).toBe(412);
  });

  test("pane-widths.ts thresholds and generated container rules match the Sass map", () => {
    // mediumTwoPaneThreshold defaults: split-pane uses medium (600),
    // fixed-pane layouts use max(expanded, fixedExpanded + 392) = max(840, 752) = 840.
    expect(mediumTwoPaneThreshold("split-pane")).toBe(tokens["bp-medium"]);
    expect(mediumTwoPaneThreshold("list-detail")).toBe(tokens["bp-expanded"]);
    // When min is lowered below expanded, fixed-pane threshold still uses expanded fixed width (360) + 392.
    expect(mediumTwoPaneThreshold("list-detail", { min: 500 })).toBe(tokens["pane-fixed-expanded"]! + 392);

    // paneWidthRules emits container queries at medium/expanded/large/extra-large,
    // spacer (24px), and fixed pane widths (360px / 412px).
    const rules = paneWidthRules({ min: 700 });
    expect(rules).toContain(`width>=${tokens["bp-large"]}px`);
    expect(rules).toContain(`width>=${tokens["bp-extra-large"]}px`);
    expect(rules).toContain(`${tokens["pane-fixed-expanded"]! + 392}px<=width<${tokens["bp-expanded"]}px`);
    expect(rules).toContain(`${tokens["bp-medium"]}px<=width<700px`);
    expect(rules).toContain(`) ${tokens["pane-spacer"]}px minmax(0,1fr)`);
    expect(rules).toContain(`-fixed-360:${tokens["pane-fixed-expanded"]}px`);
    expect(rules).toContain(`-fixed-412:${tokens["pane-fixed-large"]}px`);
  });
});
