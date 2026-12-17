#!/usr/bin/env bun
/**
 * Browser accessibility check for #1476:
 * - A menu exposes exactly one `menu` role with an accessible name (derived
 *   from explicit `ariaLabel` / `aria-label`, else the opener's label/text,
 *   else "Menu") across both Chromium (CDP AX tree) and WebKit (ARIA snapshot).
 * - A listbox menu (`listbox: true`) exposes zero `menu` roles and one
 *   `listbox` role, unchanged.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, webkit } from "playwright";
import * as sass from "sass";
import { componentStyles, resolveStyleDependencies } from "./style-manifest";

interface RawAXNode {
  ignored?: boolean;
  role?: { value?: unknown };
  name?: { value?: unknown };
}

const repoRoot = resolve(import.meta.dir, "..");
const compile = (source: string): string =>
  sass.compileString(`@use "${source}";`, {
    loadPaths: [resolve(repoRoot, "src/styles"), repoRoot],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;

const mainCss = compile("main");
const styleNames = resolveStyleDependencies(["menu"]);
const registry: Record<string, string> = {
  ripple: compile("utilities/ripple"),
  ...Object.fromEntries(styleNames.map((name) => [name, compile(componentStyles[name]!.source)])),
};

const entrySource = `
import { createMenu } from ${JSON.stringify(resolve(repoRoot, "src/components/menu/index.ts"))};
import { menuElement } from ${JSON.stringify(resolve(repoRoot, "src/elements/menu.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(repoRoot, "src/elements/index.ts"))};
registerStyles(${JSON.stringify(registry)});
menuElement.define();
window.__createMenu = createMenu;
`;

const built = await Bun.build({
  entrypoints: ["data-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [
    {
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^data-entry\.ts$/ }, () => ({
          path: resolve(repoRoot, "data-entry.ts"),
        }));
        build.onLoad({ filter: /data-entry\.ts$/ }, () => ({
          contents: entrySource,
          loader: "ts",
        }));
      },
    },
  ],
});
assert(built.success, String(built.logs));
const bundleJs = await built.outputs[0]!.text();

const parseAriaLines = (snapshot: string, role: "menu" | "listbox"): string[] => {
  const names: string[] = [];
  const re = new RegExp(`^\\s*-\\s+${role}(?:\\s+"([^"]*)")?:?\\s*$`);
  for (const line of snapshot.split("\n")) {
    const match = re.exec(line);
    if (match) names.push(match[1] ?? "");
  }
  return names;
};

for (const [engine, browserType] of [
  ["chromium", chromium],
  ["webkit", webkit],
] as const) {
  const browser = await browserType.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1024, height: 768 } });
    const page = await context.newPage();
    await page.setContent(
      `<!DOCTYPE html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"></head><body><main id="stage"></main></body></html>`
    );
    await page.addStyleTag({ content: mainCss });
    await page.addScriptTag({ content: bundleJs });

    const cdp = engine === "chromium" ? await context.newCDPSession(page) : null;
    if (cdp) await cdp.send("Accessibility.enable");

    const readNames = async (role: "menu" | "listbox", selector = "body"): Promise<string[]> => {
      if (cdp) {
        const { nodes } = (await cdp.send("Accessibility.getFullAXTree")) as { nodes: RawAXNode[] };
        return nodes
          .filter((n) => !n.ignored && String(n.role?.value ?? "") === role)
          .map((n) => String(n.name?.value ?? ""));
      }
      const snap = await page.locator(selector).ariaSnapshot();
      return parseAriaLines(snap, role);
    };

    // 1. Default createMenu without ariaLabel -> 1 menu role named from opener
    await page.evaluate(async () => {
      const stage = document.getElementById("stage")!;
      stage.innerHTML = `<button id="op1">Actions</button>`;
      const w = window as unknown as {
        __createMenu: (cfg: Record<string, unknown>) => { open: () => void; destroy: () => void };
        __m?: { destroy: () => void };
      };
      const m = w.__createMenu({
        opener: "#op1",
        items: [
          { id: "cut", text: "Cut" },
          { id: "copy", text: "Copy" },
        ],
      });
      w.__m = m;
      m.open();
      await new Promise((r) => setTimeout(r, 120));
    });
    assert.deepEqual(
      await readNames("menu"),
      ["Actions"],
      `${engine}: default createMenu should expose one menu role named "Actions"`
    );

    // 2. Explicit ariaLabel -> 1 menu role with explicit name
    await page.evaluate(async () => {
      const w = window as unknown as {
        __createMenu: (cfg: Record<string, unknown>) => { open: () => void; destroy: () => void };
        __m?: { destroy: () => void };
      };
      w.__m?.destroy();
      const stage = document.getElementById("stage")!;
      stage.innerHTML = `<button id="op2">Actions</button>`;
      const m = w.__createMenu({
        opener: "#op2",
        ariaLabel: "Edit actions",
        items: [{ id: "cut", text: "Cut" }],
      });
      w.__m = m;
      m.open();
      await new Promise((r) => setTimeout(r, 120));
    });
    assert.deepEqual(
      await readNames("menu"),
      ["Edit actions"],
      `${engine}: explicit ariaLabel should expose one menu role named "Edit actions"`
    );

    // 3. Unlabelled opener -> 1 menu role with fallback name "Menu"
    await page.evaluate(async () => {
      const w = window as unknown as {
        __createMenu: (cfg: Record<string, unknown>) => { open: () => void; destroy: () => void };
        __m?: { destroy: () => void };
      };
      w.__m?.destroy();
      const stage = document.getElementById("stage")!;
      stage.innerHTML = `<button id="op-bare"></button>`;
      const m = w.__createMenu({
        opener: "#op-bare",
        items: [{ id: "cut", text: "Cut" }],
      });
      w.__m = m;
      m.open();
      await new Promise((r) => setTimeout(r, 120));
    });
    assert.deepEqual(
      await readNames("menu"),
      ["Menu"],
      `${engine}: unlabelled opener should expose one menu role named "Menu"`
    );

    // 4. <m-menu> custom element without aria-label -> 1 menu role named from anchor
    await page.evaluate(async () => {
      const w = window as unknown as { __m?: { destroy: () => void } };
      w.__m?.destroy();
      const stage = document.getElementById("stage")!;
      stage.innerHTML = `
        <button id="op3">File</button>
        <m-menu anchor="op3" open>
          <m-menu-item value="new">New</m-menu-item>
          <m-menu-item value="save">Save</m-menu-item>
        </m-menu>
      `;
      await new Promise((r) => setTimeout(r, 150));
    });
    assert.deepEqual(
      await readNames("menu", "m-menu >> .mtrl-menu"),
      ["File"],
      `${engine}: <m-menu> without aria-label should expose one menu role named "File"`
    );

    // 5. Listbox menu -> 0 menu roles, 1 listbox role (unchanged)
    await page.evaluate(async () => {
      const w = window as unknown as {
        __createMenu: (cfg: Record<string, unknown>) => { open: () => void; destroy: () => void };
        __m?: { destroy: () => void };
      };
      const stage = document.getElementById("stage")!;
      stage.innerHTML = `<button id="op4">Fruit</button>`;
      const m = w.__createMenu({
        opener: "#op4",
        listbox: true,
        items: [{ id: "apple", text: "Apple" }],
      });
      w.__m = m;
      m.open();
      await new Promise((r) => setTimeout(r, 120));
    });
    assert.deepEqual(await readNames("menu"), [], `${engine}: listbox menu should expose zero menu roles`);
    assert.equal((await readNames("listbox")).length, 1, `${engine}: listbox menu should expose one listbox role`);

    console.log(`check-menu-role-name: ${engine} pass`);
  } finally {
    await browser.close();
  }
}
