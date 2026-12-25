// test/styles/shape-logical-corners.test.ts
//
// Drawer docking and corner shapes use logical properties, and its slide and
// overshoot guard are signed by the same direction variable (#2095).
// https://m3.material.io/styles/shape/corner-radius-scale (read 2026-12-22).
import { describe, expect, test } from "bun:test";
import { compileString } from "sass";

const css = compileString(`@use "components/drawer";`, {
  loadPaths: ["src/styles"],
  style: "expanded",
  logger: { warn: () => {} },
}).css;

const block = (selector: string): string => {
  const start = css.indexOf(`${selector} {`);
  return start < 0 ? "" : css.slice(start, css.indexOf("}", start) + 1);
};

describe("drawer logical docking and corners", () => {
  test("drawer compiles with logical corner properties and no physical left/right radii", () => {
    expect(css).not.toMatch(/border-(?:top|bottom)-(?:left|right)-radius/);
    expect(css).toContain("border-start-end-radius: var(--mtrl-sys-shape-corner-large, 16px)");
    expect(css).toContain("border-start-start-radius: var(--mtrl-sys-shape-corner-large, 16px)");
  });

  test("the sheet docks to the inline start or end edge", () => {
    const start = block(".mtrl-drawer--start .mtrl-drawer__sheet");
    const end = block(".mtrl-drawer--end .mtrl-drawer__sheet");
    expect(start).toContain("inset-inline-start: 0;");
    expect(start).toContain("inset-inline-end: auto;");
    expect(start).not.toMatch(/(^|[^-\w])(?:left|right):/);
    expect(start).toContain("border-start-end-radius: var(--mtrl-sys-shape-corner-large, 16px);");
    expect(start).toContain("border-end-end-radius: var(--mtrl-sys-shape-corner-large, 16px);");
    expect(start).toContain("border-start-start-radius: 0;");
    expect(start).toContain("border-end-start-radius: 0;");
    expect(end).toContain("inset-inline-start: auto;");
    expect(end).toContain("inset-inline-end: 0;");
    expect(end).not.toMatch(/(^|[^-\w])(?:left|right):/);
    expect(end).toContain("border-start-start-radius: var(--mtrl-sys-shape-corner-large, 16px);");
    expect(end).toContain("border-end-start-radius: var(--mtrl-sys-shape-corner-large, 16px);");
    expect(end).toContain("border-start-end-radius: 0;");
    expect(end).toContain("border-end-end-radius: 0;");
  });

  test("the slide and the overshoot guard carry the direction sign", () => {
    expect(block(".mtrl-drawer--start .mtrl-drawer__sheet")).toContain("transform: translateX(calc(-100% * var(--mtrl-dir-sign, 1)));");
    expect(block(".mtrl-drawer--end .mtrl-drawer__sheet")).toContain("transform: translateX(calc(100% * var(--mtrl-dir-sign, 1)));");
    expect(block(".mtrl-drawer--modal.mtrl-drawer--start .mtrl-drawer__sheet")).toContain("box-shadow: calc(-1 * 32px * var(--mtrl-dir-sign, 1)) 0 0 0 var(--mtrl-sys-color-surface-container-low)");
    expect(block(".mtrl-drawer--modal.mtrl-drawer--end .mtrl-drawer__sheet")).toContain("box-shadow: calc(32px * var(--mtrl-dir-sign, 1)) 0 0 0 var(--mtrl-sys-color-surface-container-low)");
    // No direction override moves the sheet or its guard separately.
    expect(css).not.toMatch(/mtrl-rtl[^}]*mtrl-drawer__(?:sheet)/);
  });
});
