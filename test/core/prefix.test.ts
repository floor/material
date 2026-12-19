import { describe, expect, test } from "bun:test";
import { join, resolve } from "node:path";
import { DEFAULT_CLASS_PREFIX, setPrefix } from "../../src/core/config";
import { rewriteStylePrefix } from "../../src/elements/styles";
import { findPrefixViolations } from "../../scripts/check-prefix";

const root = resolve(import.meta.dir, "../..");

// These tests run in a fresh process: other files in the shared bun test process
// have already created components and locked setPrefix. [process.execPath, "-e"]
// imports the TypeScript source directly and leaves this process untouched.
const runIsolated = (body: string): void => {
  const script = [
    `const c = await import(${JSON.stringify(join(root, "src/core/config.ts"))});`,
    `const { createBase } = await import(${JSON.stringify(join(root, "src/core/compose/component.ts"))});`,
    `const assert = (await import("node:assert/strict")).default;`,
    body,
  ].join("\n");
  const child = Bun.spawnSync([process.execPath, "-e", script], { stdout: "pipe", stderr: "pipe" });
  expect(child.exitCode, `${child.stdout.toString()}${child.stderr.toString()}`).toBe(0);
};

describe("prefix configuration (#1950)", () => {
  test("setPrefix updates the live PREFIX binding and getComponentClass before first component", () => {
    expect(DEFAULT_CLASS_PREFIX).toBe("mtrl");
    runIsolated(`
      assert.equal(c.PREFIX, "mtrl");
      assert.equal(c.getPrefix(), "mtrl");
      assert.equal(c.getComponentClass("button"), "mtrl-button");
      c.setPrefix("m");
      assert.equal(c.PREFIX, "m");
      assert.equal(c.getPrefix(), "m");
      assert.equal(c.getComponentClass("button"), "m-button");
      c.setPrefix("m");
      assert.equal(c.PREFIX, "m");
      c.setPrefix("mtrl");
      assert.equal(c.PREFIX, "mtrl");
    `);
  });

  test("setPrefix rejects invalid CSS identifier prefixes", () => {
    expect(() => setPrefix("")).toThrow(RangeError);
    expect(() => setPrefix("1bad")).toThrow(RangeError);
    expect(() => setPrefix("m bad")).toThrow(RangeError);
  });

  test("rewriteStylePrefix is identity on default prefix and preserves url(), strings, comments, and data-mtrl-*", () => {
    const css = `.mtrl-button[data-mtrl-ssr]{background:url(mtrl-bg.png);content:"mtrl-ok";--mtrl-x:var(--mtrl-y)}`;
    expect(rewriteStylePrefix(css, DEFAULT_CLASS_PREFIX)).toBe(css);
    expect(rewriteStylePrefix(css, "m")).toBe(
      `.m-button[data-mtrl-ssr]{background:url(mtrl-bg.png);content:"mtrl-ok";--m-x:var(--m-y)}`,
    );
    const commented = `/* role's .mtrl-button */ .mtrl-button{--mtrl-x:1;content:"mtrl-ok"}`;
    expect(rewriteStylePrefix(commented, "m")).toBe(`/* role's .mtrl-button */ .m-button{--m-x:1;content:"mtrl-ok"}`);
    expect(rewriteStylePrefix(commented, DEFAULT_CLASS_PREFIX)).toBe(commented);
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
    runIsolated(`
      assert.doesNotThrow(() => c.setPrefix("mtrl"));
      createBase({ componentName: "button" });
      assert.doesNotThrow(() => c.setPrefix("mtrl"));
      assert.throws(() => c.setPrefix("m"), /must be called before creating any component or element/);
    `);
  });

  test("progress first-frame colours read the active prefix when drawn", () => {
    runIsolated(`
      const { JSDOM } = await import("jsdom");
      const { linearFirstFrame, circularFirstFrame } = await import(${JSON.stringify(join(root, "src/components/progress/features/first-frame.ts"))});
      c.setPrefix("m");
      const document = new JSDOM("<!doctype html><body></body>").window.document;
      const linear = linearFirstFrame(document, { strokeWidth: 4, height: 4, progress: 0.4, buffer: 0.2, indeterminate: false, wavy: true, showStop: true });
      const circular = circularFirstFrame(document, { size: 48, strokeWidth: 4, progress: 0.4, indeterminate: false, wavy: false });
      for (const [name, html] of [["linear", linear.outerHTML], ["circular", circular.outerHTML]]) {
        assert(!html.includes("--mtrl-"), name + " kept --mtrl- under setPrefix(m): " + html);
        assert(html.includes("--m-sys-color-"), name + " has no --m- colour token");
      }
    `);
  });

  test("preupgradeSheet rewrites the class prefix before retagging element tags", () => {
    runIsolated(`
      const { preupgradeSheet } = await import(${JSON.stringify(join(root, "src/elements/styles.ts"))});
      c.setPrefix("m");
      const sheet = preupgradeSheet("m-button:not(:defined){color:red}.mtrl-button{color:blue}", ["mtrl"]);
      assert(sheet.includes("mtrl-button:not(:defined)"), sheet);
      assert(sheet.includes(".m-button{"), sheet);
      assert(!sheet.includes(".mtrl-button{"), sheet);
    `);
  });

  test("SSR styles: link refuses a non-default class prefix", () => {
    runIsolated(`
      const ssr = await import(${JSON.stringify(join(root, "src/ssr/index.ts"))});
      c.setPrefix("m");
      assert.throws(() => ssr.renderElement("m-button", {}, "", { styles: "link", cssBase: "/css" }),
        /styles: "link" serves the default mtrl- stylesheets/);
    `);
  });
});
