import { describe, expect, test } from "bun:test";
import { DEFAULT_CLASS_PREFIX, PREFIX, getComponentClass, getPrefix, setPrefix } from "../../src/core/config";
import { createBase } from "../../src/core/compose/component";
import { rewriteStylePrefix } from "../../src/elements/styles";
import { findPrefixViolations } from "../../scripts/check-prefix";

describe("prefix configuration (#1950)", () => {
  test("setPrefix updates the live PREFIX binding and getComponentClass before first component", () => {
    expect(PREFIX).toBe("mtrl");
    expect(getPrefix()).toBe("mtrl");
    expect(getComponentClass("button")).toBe("mtrl-button");

    setPrefix("m");
    expect(PREFIX).toBe("m");
    expect(getPrefix()).toBe("m");
    expect(getComponentClass("button")).toBe("m-button");

    // Calling setPrefix with the already-active prefix is a no-op
    setPrefix("m");
    expect(PREFIX).toBe("m");

    // Restore default before locking
    setPrefix("mtrl");
    expect(PREFIX).toBe("mtrl");
  });

  test("setPrefix rejects invalid CSS identifier prefixes", () => {
    expect(() => setPrefix("")).toThrow(RangeError);
    expect(() => setPrefix("1bad")).toThrow(RangeError);
    expect(() => setPrefix("m bad")).toThrow(RangeError);
  });

  test("rewriteStylePrefix is identity on default prefix and preserves url(), strings, and data-mtrl-*", () => {
    const css = `.mtrl-button[data-mtrl-ssr]{background:url(mtrl-bg.png);content:"mtrl-ok";--mtrl-x:var(--mtrl-y)}`;
    expect(rewriteStylePrefix(css, DEFAULT_CLASS_PREFIX)).toBe(css);
    expect(rewriteStylePrefix(css, "m")).toBe(
      `.m-button[data-mtrl-ssr]{background:url(mtrl-bg.png);content:"mtrl-ok";--m-x:var(--m-y)}`,
    );
  });

  test("findPrefixViolations catches all 7 hard-coded forms and ignores comments/data-mtrl-*", () => {
    const planted = [
      `"mtrl-button"`,
      "`mtrl-${type}`",
      `".mtrl-" + name`,
      "`--mtrl-${name}`",
      "`mtrl`",
      `.mtrl-#{$n}`,
      `*:not(.mtrl-button) { color: red; }`,
    ];
    for (const sample of planted) {
      expect(findPrefixViolations(sample, "src/example.ts").length).toBeGreaterThan(0);
    }
    expect(findPrefixViolations(`/* .mtrl-button */\n// mtrl-button\nconst a = "data-mtrl-ssr";`, "src/example.ts")).toEqual([]);
  });

  test("setPrefix throws after a component has been created", () => {
    createBase({ componentName: "button" });
    // Same prefix remains a no-op
    expect(() => setPrefix("mtrl")).not.toThrow();
    // Switching prefix after mount throws to prevent mixed-prefix DOM
    expect(() => setPrefix("m")).toThrow(/must be called before creating any component or element/);
  });
});
