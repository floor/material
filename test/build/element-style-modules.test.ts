import { describe, expect, test } from "bun:test";
import {
  elementStyleModule,
  preupgradeCssModule,
  styleTextModule,
  styleTextModulePath,
} from "../../scripts/build-styles";

describe("element CSS text modules", () => {
  test("each element gets its own module holding one CSS string", () => {
    expect(styleTextModulePath("toggle-button")).toBe("elements/styles/toggle-button.js");
    expect(styleTextModule("toggle-button", ".a{color:red}")).toBe(
      'export const s_toggle_button = ".a{color:red}";\n',
    );
  });

  test("the combined pre-upgrade CSS has its own module", () => {
    expect(preupgradeCssModule(".a{}")).toBe('export const preupgradeCss = ".a{}";\n');
  });

  test("an element CSS module imports registerStyles and its own text module only", () => {
    expect(elementStyleModule("toggle-button", ".a{}", ["ripple", "button"])).toBe(
      'import "./ripple.js";\nimport "./button.js";\n'
      + 'import { registerStyles } from "../styles.js";\n'
      + 'import { s_toggle_button } from "../styles/toggle-button.js";\n'
      + 'registerStyles({ "toggle-button": s_toggle_button });\n',
    );
  });

  test("styles.js is not in the CSS text imports", () => {
    const source = elementStyleModule("badge", ".a{}", ["ripple"]);
    expect(source).not.toContain('registerStyles, s_badge } from "../styles.js"');
    expect(source).toContain('import { s_badge } from "../styles/badge.js";');
  });
});
