// test/styles/shape-logical-corners.test.ts
//
// Drawer docking, corner shapes, slide and overshoot guard hang on one
// direction source: [dir=rtl] on the drawer or an ancestor, and the runtime's
// mtrl-rtl class (on the drawer, an ancestor or the element host), with
// physical sides (#2095).
// https://m3.material.io/styles/shape/corner-radius-scale (read 2026-12-22).
import { describe, expect, test } from "bun:test";
import { compileString } from "sass";

const css = compileString(`@use "components/drawer";`, {
  loadPaths: ["src/styles"],
  style: "expanded",
  logger: { warn: () => {} },
}).css;

const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((match) => ({
  prelude: match[1]!.trim(),
  body: match[2]!,
}));
const exact = (prelude: string): string => rules.find((rule) => rule.prelude === prelude)?.body ?? "";

describe("drawer direction source", () => {
  test("docking and corners are physical, with no logical inset or radius in the position rules", () => {
    const start = exact(".mtrl-drawer--start .mtrl-drawer__sheet");
    const end = exact(".mtrl-drawer--end .mtrl-drawer__sheet");
    expect(start).toContain("left: 0;");
    expect(start).toContain("right: auto;");
    expect(start).toContain("border-top-right-radius: var(--mtrl-sys-shape-corner-large, 16px);");
    expect(start).toContain("border-bottom-right-radius: var(--mtrl-sys-shape-corner-large, 16px);");
    expect(start).toContain("border-top-left-radius: 0;");
    expect(start).toContain("border-bottom-left-radius: 0;");
    expect(start).toContain("transform: translateX(-100%);");
    expect(end).toContain("left: auto;");
    expect(end).toContain("right: 0;");
    expect(end).toContain("border-top-left-radius: var(--mtrl-sys-shape-corner-large, 16px);");
    expect(end).toContain("border-bottom-left-radius: var(--mtrl-sys-shape-corner-large, 16px);");
    expect(end).toContain("border-top-right-radius: 0;");
    expect(end).toContain("border-bottom-right-radius: 0;");
    expect(end).toContain("transform: translateX(100%);");
    for (const rule of rules.filter((entry) => entry.prelude.includes(".mtrl-drawer__sheet"))) {
      expect(rule.body, rule.prelude).not.toMatch(/inset-inline-(?:start|end):/);
      expect(rule.body, rule.prelude).not.toMatch(/border-(?:start|end)-(?:start|end)-radius/);
      expect(rule.body, rule.prelude).not.toContain("--mtrl-dir-sign");
    }
  });

  test("RTL mirroring matches the drawer itself and an ancestor, by dir attribute or runtime class", () => {
    const startRtl = rules.find((rule) => rule.prelude.startsWith(".mtrl-drawer--start:where(.mtrl-rtl, [dir=rtl]) .mtrl-drawer__sheet,"));
    expect(startRtl).toBeDefined();
    for (const needle of [":where(.mtrl-rtl) .mtrl-drawer--start", ":where(:host(.mtrl-rtl)) .mtrl-drawer--start", "[dir=rtl] .mtrl-drawer--start"]) {
      expect(startRtl!.prelude).toContain(needle);
    }
    expect(startRtl!.body).toContain("left: auto;");
    expect(startRtl!.body).toContain("right: 0;");
    expect(startRtl!.body).toContain("border-top-left-radius: var(--mtrl-sys-shape-corner-large, 16px);");
    expect(startRtl!.body).toContain("transform: translateX(100%);");

    const endRtl = rules.find((rule) => rule.prelude.startsWith(".mtrl-drawer--end:where(.mtrl-rtl, [dir=rtl]) .mtrl-drawer__sheet,"));
    expect(endRtl).toBeDefined();
    for (const needle of [":where(.mtrl-rtl) .mtrl-drawer--end", ":where(:host(.mtrl-rtl)) .mtrl-drawer--end", "[dir=rtl] .mtrl-drawer--end"]) {
      expect(endRtl!.prelude).toContain(needle);
    }
    expect(endRtl!.body).toContain("left: 0;");
    expect(endRtl!.body).toContain("right: auto;");
    expect(endRtl!.body).toContain("border-top-right-radius: var(--mtrl-sys-shape-corner-large, 16px);");
    expect(endRtl!.body).toContain("transform: translateX(-100%);");
  });

  test("the modal overshoot guard follows the same self and ancestor RTL selectors", () => {
    const startRtl = rules.find((rule) => rule.prelude.startsWith(".mtrl-drawer--modal:where(.mtrl-rtl, [dir=rtl]).mtrl-drawer--start .mtrl-drawer__sheet,"));
    expect(startRtl).toBeDefined();
    expect(startRtl!.prelude).toContain(":where(:host(.mtrl-rtl)) .mtrl-drawer--modal");
    expect(startRtl!.body).toContain("box-shadow: 32px 0 0 0 var(--mtrl-sys-color-surface-container-low)");
    const endRtl = rules.find((rule) => rule.prelude.startsWith(".mtrl-drawer--modal:where(.mtrl-rtl, [dir=rtl]).mtrl-drawer--end .mtrl-drawer__sheet,"));
    expect(endRtl).toBeDefined();
    expect(endRtl!.body).toContain("box-shadow: -32px 0 0 0 var(--mtrl-sys-color-surface-container-low)");
    expect(exact(".mtrl-drawer--modal.mtrl-drawer--start .mtrl-drawer__sheet")).toContain("box-shadow: -32px 0 0 0 var(--mtrl-sys-color-surface-container-low)");
    expect(exact(".mtrl-drawer--modal.mtrl-drawer--end .mtrl-drawer__sheet")).toContain("box-shadow: 32px 0 0 0 var(--mtrl-sys-color-surface-container-low)");
  });
});
