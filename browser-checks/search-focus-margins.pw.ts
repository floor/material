// scripts/check-search-focus-margins.ts
// Verifies the M3 Expressive contained search bar horizontal margins on focus:
// 24dp (SearchBarTokens.ContainedLeadingMargin / ContainedTrailingMargin =
// Space300) at rest, changing to 12dp (SearchViewTokens.ContainedLeadingMargin
// / ContainedTrailingMargin = Space150) when focused, so the bar grows and
// never shrinks.
//
//   bun run scripts/check-search-focus-margins.ts
//
// Matrix:
// - Engines: Chromium and WebKit
// - Viewports: compact (412x800) and wide (900x800)
// - Modes: default (contained, default viewMode), docked (contained,
//   viewMode: "docked"), and expandOnFocus: false (bar stays collapsed)
// - Directions: LTR, RTL (dir="rtl"), and CSS-inherited direction: rtl with no
//   dir attribute
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";

import type { Browser, Page } from "./fixtures";
import { engines, test } from "./fixtures";

engines("chromium", "webkit");

const repoRoot = resolve(import.meta.dir, "..");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, { loadPaths: [resolve(repoRoot, "src/styles")], style: "expanded" }).css;
let css: string;

const at = (path: string): string => JSON.stringify(resolve(repoRoot, path));
let js: string;
test.beforeAll(async () => {
css = [compile("themes/baseline"), compile("components/search")].join("\n");
const bundle = await Bun.build({
  entrypoints: ["search-focus-margins-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^search-focus-margins-entry\.ts$/ }, () => ({
        path: resolve(repoRoot, "search-focus-margins-entry.ts"),
      }));
      build.onLoad({ filter: /search-focus-margins-entry\.ts$/ }, () => ({
        contents: [
          `import createSearch from ${at("src/components/search/index.ts")};`,
          `(window as unknown as { createSearch: typeof createSearch }).createSearch = createSearch;`,
        ].join("\n"),
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
js = await bundle.outputs[0]!.text();
assert(js.length > 0, "the search bundle is empty");
});

type DirMode = "ltr" | "rtl-attr" | "rtl-css";
type Mode = "default" | "docked" | "no-expand";
type Measurement = {
  expanded: boolean;
  leading: number;
  trailing: number;
  width: number;
  surfaceWidth: number;
};

const mount = (page: Page, dirMode: DirMode, mode: Mode) =>
  page.evaluate(({ dirMode, mode }) => {
    const win = window as unknown as {
      createSearch: (config: Record<string, unknown>) => { element: HTMLElement; destroy: () => void };
      current?: { element: HTMLElement; destroy: () => void };
    };
    win.current?.destroy();
    win.current = undefined;
    document.documentElement.removeAttribute("dir");
    document.body.removeAttribute("dir");
    document.body.replaceChildren();

    const host = document.createElement("div");
    host.id = "stage";
    host.style.width = "100%";
    if (dirMode === "rtl-attr") host.setAttribute("dir", "rtl");
    else if (dirMode === "rtl-css") host.style.direction = "rtl";
    document.body.append(host);

    const config: Record<string, unknown> = {
      placeholder: "Search records",
      suggestions: [{ text: "Alpha" }, { text: "Beta" }],
      ...(mode === "docked" ? { variant: "contained", viewMode: "docked" } : {}),
      ...(mode === "no-expand" ? { expandOnFocus: false, collapseOnBlur: false } : {}),
    };
    const search = win.createSearch(config);
    win.current = search;
    host.append(search.element);
  }, { dirMode, mode });

const read = (page: Page, rtl: boolean): Promise<Measurement> =>
  page.evaluate((rtl) => {
    const root = document.querySelector<HTMLElement>("#stage .mtrl-search")!;
    const surface = root.querySelector<HTMLElement>(".mtrl-search__surface")!;
    const container = root.querySelector<HTMLElement>(".mtrl-search__container")!;
    const s = surface.getBoundingClientRect();
    const c = container.getBoundingClientRect();
    const leftGap = Math.round(c.left - s.left);
    const rightGap = Math.round(s.right - c.right);
    return {
      expanded: root.classList.contains("mtrl-search--view"),
      leading: rtl ? rightGap : leftGap,
      trailing: rtl ? leftGap : rightGap,
      width: Math.round(c.width),
      surfaceWidth: Math.round(s.width),
    };
  }, rtl);

const frame = (page: Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

const viewports = [
  { label: "compact-412", width: 412, height: 800 },
  { label: "wide-900", width: 900, height: 800 },
] as const;
const dirModes: readonly DirMode[] = ["ltr", "rtl-attr", "rtl-css"];
const modes: readonly Mode[] = ["default", "docked", "no-expand"];

test("search focus margins", async ({ launchBrowser, browserName: engine }) => {
const rows: string[] = [];
const failures: string[] = [];
const check = (id: string, condition: boolean, detail: string) => {
  rows.push(`${id}: ${detail}`);
  if (!condition) failures.push(`${id}: ${detail}`);
};
  const browser: Browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 412, height: 800 }, reducedMotion: "reduce" });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setContent(`<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;width:100%;height:100%;}</style></head><body></body></html>`);
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: js });

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const dirMode of dirModes) {
        const rtl = dirMode !== "ltr";
        for (const mode of modes) {
          const id = `${engine}/${vp.label}/${dirMode}/${mode}`;
          await mount(page, dirMode, mode);
          await frame(page);
          const rest = await read(page, rtl);

          await page.locator("#stage .mtrl-search__input").focus();
          await frame(page);
          await page.waitForTimeout(50);
          await frame(page);
          const focused = await read(page, rtl);

          const expectedExpanded = mode !== "no-expand";
          check(
            `${id}/rest`,
            rest.leading === 24 && rest.trailing === 24 && !rest.expanded,
            `rest leading=${rest.leading} trailing=${rest.trailing} width=${rest.width} (want 24/24)`,
          );
          check(
            `${id}/focused`,
            focused.leading === 12 && focused.trailing === 12 && focused.expanded === expectedExpanded && focused.width === rest.width + 24,
            `focused leading=${focused.leading} trailing=${focused.trailing} width=${focused.width} delta=${focused.width - rest.width} expanded=${focused.expanded} (want 12/12, delta=+24, expanded=${expectedExpanded})`,
          );
        }
      }
    }

    // Verify motion token transition on .mtrl-search__surface when motion is not reduced.
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width: 900, height: 800 });
    await mount(page, "ltr", "default");
    await frame(page);
    const motion = await page.evaluate(() => {
      const surface = document.querySelector<HTMLElement>("#stage .mtrl-search__surface")!;
      const style = getComputedStyle(surface);
      return { property: style.transitionProperty, duration: style.transitionDuration };
    });
    check(
      `${engine}/motion`,
      motion.property.includes("padding") && motion.duration === "0.425s",
      `transition=${motion.property} ${motion.duration} (want padding-inline 0.425s from FastSpatial)`,
    );

    if (errors.length) failures.push(`${engine}: pageerror ${errors.join("; ")}`);
  } finally {
    await browser.close();
  }

console.log(rows.join("\n"));
if (failures.length) {
  console.error(`\n${failures.length} failure(s):\n${failures.join("\n")}`);
  throw new Error(`\n${failures.length} failure(s):\n${failures.join("\n")}`);
}
console.log(`\nPassed search focus margins (${rows.length} checks across Chromium and WebKit).`);
});
