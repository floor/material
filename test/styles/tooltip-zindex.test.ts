import { describe, expect, test } from "bun:test";
import { compileString } from "sass";

describe("tooltip z-index scale (#1611)", () => {
  test("tooltip uses the z-index scale token (1100) above modal (1000) and menu (700)", () => {
    const css = compileString(
      '@use "components/tooltip";\n@use "components/dialog";\n@use "components/menu";\n',
      { loadPaths: ["src/styles"] },
    ).css;
    const tip = /\.mtrl-tooltip\s*\{[^}]*z-index:\s*(\d+)/.exec(css);
    const modal = /\.mtrl-dialog__overlay\s*\{[^}]*z-index:\s*(\d+)/.exec(css);
    const menu = /\.mtrl-menu\s*\{[^}]*z-index:\s*(\d+)/.exec(css);
    expect(tip).not.toBeNull();
    expect(modal).not.toBeNull();
    expect(menu).not.toBeNull();
    expect(Number(tip![1])).toBe(1100);
    expect(Number(tip![1])).toBeGreaterThan(Number(modal![1]));
    expect(Number(tip![1])).toBeGreaterThan(Number(menu![1]));
  });
});
