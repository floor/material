// test/core/icons.test.ts
//
// The icon registry: process state merged by name, cleared by null, undefined
// or "", and read as a fallback by the components that draw a glyph. And the
// property that lets it sit at the package root: importing `setIcons` alone
// keeps every component, and every glyph, out of the bundle.

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { JSDOM } from "jsdom";
import { getIcon, setIcons } from "../../src/core/icons";
import { getIcon as getIconFromCore, setIcons as setIconsFromCore } from "../../src/core";

import * as material from "../../src";
import * as coreIcons from "../../src/core/icons";

const CLEAR = { menu: null, "menu-open": null, close: null, "expand-more": null } as const;

afterEach(() => setIcons(CLEAR));

describe("the icon registry", () => {
  test("all four registry keys snapshot artwork from a second realm", () => {
    const dom = new JSDOM('<svg viewBox="0 0 24 24"><path d="M0 0"/></svg>');
    try {
      const source = dom.window.document.querySelector("svg")!;
      const expected = source.outerHTML;
      const names = ["menu", "menu-open", "close", "expand-more"] as const;
      Reflect.apply(setIcons, undefined, [Object.fromEntries(names.map(name => [name, source]))]);
      source.setAttribute("data-later", "true");
      for (const name of names) expect(getIcon(name, "")).toBe(expected);
      Reflect.apply(setIcons, undefined, [{ close: source }]);
      expect(getIcon("close", "")).toBe(source.outerHTML);
      expect(getIcon("menu", "")).toBe(expected);
    } finally { dom.window.close(); }
  });

  test("exports the exact expand-more fallback from the root and icons entry", () => {
    const expected = '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.59 8.59 12 13.17 7.41 8.59 6 10l6 6 6-6z"/></svg>';
    expect(Reflect.get(material, "EXPAND_MORE_ICON")).toBe(expected);
    expect(Reflect.get(coreIcons, "EXPAND_MORE_ICON")).toBe(expected);
  });

  test("the exported expand-more fallback respects overrides and reset", () => {
    const fallback = Reflect.get(coreIcons, "EXPAND_MORE_ICON");
    expect(typeof fallback).toBe("string");
    expect(getIcon("expand-more", fallback)).toBe(fallback);
    setIcons({ "expand-more": "<app-chevron>" });
    expect(getIcon("expand-more", fallback)).toBe("<app-chevron>");
    setIcons({ "expand-more": null });
    expect(getIcon("expand-more", fallback)).toBe(fallback);
  });

  test("returns the component's own fallback while nothing is set", () => {
    expect(getIcon("menu", "<built-in>")).toBe("<built-in>");
    expect(getIcon("close", "<built-in-close>")).toBe("<built-in-close>");
    expect(getIcon("expand-more", "<built-in-more>")).toBe("<built-in-more>");
  });

  test("setIcons touches only the names it is given", () => {
    setIcons({ menu: "<app-menu>" });
    expect(getIcon("menu", "fallback")).toBe("<app-menu>");
    expect(getIcon("close", "fallback-close")).toBe("fallback-close");

    setIcons({ close: "<app-close>" });
    expect(getIcon("menu", "fallback")).toBe("<app-menu>");
    expect(getIcon("close", "fallback-close")).toBe("<app-close>");
  });

  test("null, undefined and the empty string each restore the built-in", () => {
    setIcons({ menu: "<app-menu>", "menu-open": "<app-open>", close: "<app-close>" });

    setIcons({ menu: null });
    expect(getIcon("menu", "fallback")).toBe("fallback");
    expect(getIcon("menu-open", "fallback")).toBe("<app-open>");

    setIcons({ "menu-open": undefined });
    expect(getIcon("menu-open", "fallback")).toBe("fallback");
    expect(getIcon("close", "fallback")).toBe("<app-close>");

    setIcons({ close: "" });
    expect(getIcon("close", "fallback")).toBe("fallback");
  });

  test("an unknown name changes nothing for a JavaScript caller", () => {
    setIcons({ nope: "<app-nope>" } as never);
    expect(getIcon("menu", "fallback")).toBe("fallback");
    expect(getIcon("close", "fallback")).toBe("fallback");
  });

  test("material/core exports the same registry as material/core/icons", () => {
    setIconsFromCore({ menu: "<app-menu>" });
    expect(getIcon("menu", "fallback")).toBe("<app-menu>");
    expect(getIconFromCore("menu", "fallback")).toBe("<app-menu>");
  });
});

describe("the registry's tree-shaking cost", () => {
  const root = join(import.meta.dir, "../..");
  const scratch = join(root, "tmp", "icons-probe");

  const build = async (name: string, source: string): Promise<string> => {
    mkdirSync(scratch, { recursive: true });
    const entry = join(scratch, `${name}.ts`);
    await Bun.write(entry, source);
    const result = await Bun.build({
      entrypoints: [entry],
      minify: true,
      target: "browser",
      format: "esm",
      define: { "process.env.NODE_ENV": '"production"' },
    });
    expect(result.success, String(result.logs)).toBe(true);
    const chunks = result.outputs.filter((output) => output.path.endsWith(".js"));
    return (await Promise.all(chunks.map((chunk) => chunk.text()))).join("\n");
  };

  test("importing setIcons alone carries no component and no glyph", async () => {
    rmSync(scratch, { recursive: true, force: true });
    const text = await build("set-icons", `import { setIcons } from ${JSON.stringify(join(root, "src/index.ts"))}; globalThis.__v = setIcons;`);
    expect(text).not.toContain("<svg");
    expect(text).not.toContain("m256-200");
    expect(text).not.toContain("mtrl-");
  }, 30000);

  test("the probe sees the glyph when a component is imported", async () => {
    const text = await build("side-sheet", `import { createSideSheet } from ${JSON.stringify(join(root, "src/components/side-sheet/index.ts"))}; globalThis.__v = createSideSheet;`);
    expect(text).toContain("m256-200");
  }, 30000);
});
