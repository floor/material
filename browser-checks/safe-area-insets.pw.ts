import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { baseStyles, componentStyles, resolveStyleDependencies } from "../scripts/style-manifest";
import { engines, test, type Page } from "./fixtures";

// App bars, FAB corners and sheets keep content out of the system safe area
// (#1897). The M3 layout overview defines the safety region as the "zones
// reserved for system UI elements outside the application space, such as
// status bar or gesture bar" (read 2026-12-27). env(safe-area-inset-*) cannot
// be emulated in any of the three engines, so the check asserts the applied
// rules themselves — each edge attachment grows by its env() inset — and the
// computed fallback when there is no inset: the FAB sits at 16px, the bars at
// their spec heights.
engines("chromium", "firefox", "webkit");
test.describe.configure({ timeout: 20_000 });

type Lab = Window & { ready: boolean; mounts: () => void };

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  const entry = resolve("safe-area-insets-fixture.ts");
  const script = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    plugins: [{
      name: "safe-area-insets-fixture",
      setup(build) {
        build.onResolve({ filter: /safe-area-insets-fixture\.ts$/ }, () => ({ path: entry }));
        build.onLoad({ filter: /safe-area-insets-fixture\.ts$/ }, () => ({
          loader: "ts",
          contents: `
            import { createTopAppBar } from "./src/components/top-app-bar";
            import { createBottomAppBar } from "./src/components/bottom-app-bar";
            import createFab from "./src/components/fab";
            import { createBottomSheet } from "./src/components/bottom-sheet";
            import { createSideSheet } from "./src/components/side-sheet";
            (window as typeof Lab).mounts = () => {
              const bar = createTopAppBar({ title: "Top" });
              bar.element.classList.add("mtrl-top-app-bar--top-fixed");
              document.body.append(bar.element);
              document.body.append(createBottomAppBar({ ariaLabel: "Bottom" }).element);
              const fab = createFab({ variant: "primary", placement: "bottom-end", icon: "<svg viewBox=\\"0 0 24 24\\"><path d=\\"M4 4h16v16H4z\\"/></svg>", ariaLabel: "Add" });
              document.body.append(fab.element);
              const sheet = createBottomSheet({ title: "Sheet", content: "<p>Task</p>" });
              document.body.append(sheet.element);
              sheet.open();
              const side = createSideSheet({ title: "Side", content: "<p>Task</p>" });
              document.body.append(side.element);
              side.open();
            };
            (window as typeof Lab).ready = true;
          `,
        }));
      },
    }],
  });
  assert(script.success, String(script.logs));
  const module = await script.outputs[0]!.text();
  const components = resolveStyleDependencies(["top-app-bar", "bottom-app-bar", "fab", "bottom-sheet", "side-sheet"]);
  const sheets = [...baseStyles, ...components.map(name => componentStyles[name]!.source)];
  const css = compileString(sheets.map(path => `@use "${path}";`).join("\n"), {
    loadPaths: [resolve("src/styles")], logger: Logger.silent,
  }).css;
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/fixture.js") return new Response(module, { headers: { "content-type": "text/javascript" } });
    if (path === "/fixture.css") return new Response(css, { headers: { "content-type": "text/css" } });
    return new Response(`<!doctype html><html lang="en" data-theme="baseline"><head>
      <link rel="stylesheet" href="/fixture.css"></head>
      <body><script type="module" src="/fixture.js"></script></body></html>`, { headers: { "content-type": "text/html" } });
  } });
});
test.afterAll(() => server?.stop());

const visit = async (page: Page) => {
  await page.goto(server.url.href);
  await page.waitForFunction(() => (window as unknown as Lab).ready);
  await page.evaluate(() => (window as unknown as Lab).mounts());
  await page.waitForTimeout(300);
};

/** The declarations the stylesheet applies to every selector matching `selector`. */
const appliedRules = (page: Page, selector: string) => page.evaluate(target => {
  const found: Record<string, string> = {};
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList;
    try { rules = sheet.cssRules; } catch { continue; }
    for (const rule of [...rules]) {
      if (!(rule instanceof CSSStyleRule)) continue;
      let matches = false;
      try { matches = rule.selectorText.split(",").some(s => s.trim() === target); } catch { continue; }
      if (!matches) continue;
      for (const property of ["height", "padding-top", "padding-bottom", "top", "bottom"]) {
        const value = rule.style.getPropertyValue(property);
        if (value) found[property] = value;
      }
    }
  }
  return found;
}, selector);

test("the bars, FAB corners and sheets grow by their edge's safe-area inset", async ({ page }) => {
  await visit(page);

  const topBar = await appliedRules(page, ".mtrl-top-app-bar");
  assert.ok(
    /env\(safe-area-inset-top/.test(topBar.height ?? ""), `the top app bar height must grow by the top inset, got ${topBar.height}`
  );
  assert.ok(
    /env\(safe-area-inset-top/.test(topBar["padding-top"] ?? ""), `the top app bar content must clear the top inset, got ${topBar["padding-top"]}`
  );
  const topBarMedium = await appliedRules(page, ".mtrl-top-app-bar--medium");
  assert.ok(
    /env\(safe-area-inset-top/.test(topBarMedium.height ?? ""), `the medium top app bar height must grow by the top inset, got ${topBarMedium.height}`
  );

  const bottomBar = await appliedRules(page, ".mtrl-bottom-app-bar");
  assert.ok(
    /env\(safe-area-inset-bottom/.test(bottomBar.height ?? ""), `the bottom app bar height must grow by the bottom inset, got ${bottomBar.height}`
  );
  assert.ok(
    /env\(safe-area-inset-bottom/.test(bottomBar["padding-bottom"] ?? ""), `the bottom app bar content must clear the bottom inset, got ${bottomBar["padding-bottom"]}`
  );

  for (const corner of [".mtrl-fab--top-right", ".mtrl-fab--top-left", ".mtrl-fab--top-start", ".mtrl-fab--top-end"]) {
    const fab = await appliedRules(page, corner);
    assert.ok(
      /env\(safe-area-inset-top/.test(fab.top ?? ""), `the FAB corner ${corner} must clear the top inset, got ${fab.top}`
    );
  }
  for (const corner of [".mtrl-fab--bottom-right", ".mtrl-fab--bottom-left", ".mtrl-fab--bottom-start", ".mtrl-fab--bottom-end"]) {
    const fab = await appliedRules(page, corner);
    assert.ok(
      /env\(safe-area-inset-bottom/.test(fab.bottom ?? ""), `the FAB corner ${corner} must clear the bottom inset, got ${fab.bottom}`
    );
  }

  const bottomSheet = await appliedRules(page, ".mtrl-bottom-sheet__container");
  assert.ok(
    /env\(safe-area-inset-bottom/.test(bottomSheet["padding-bottom"] ?? ""), `the bottom sheet container must clear the bottom inset, got ${bottomSheet["padding-bottom"]}`
  );
  const sideSheet = await appliedRules(page, ".mtrl-side-sheet__container");
  assert.ok(
    /env\(safe-area-inset-bottom/.test(sideSheet["padding-bottom"] ?? ""), `the side sheet container must clear the bottom inset, got ${sideSheet["padding-bottom"]}`
  );

  // With no inset the computed values are the spec values: the fallback keeps
  // every layout unchanged.
  const computed = await page.evaluate(() => {
    const fab = document.querySelector<HTMLElement>(".mtrl-fab--bottom-end")!;
    const bar = document.querySelector<HTMLElement>(".mtrl-top-app-bar")!;
    return { fabBottom: getComputedStyle(fab).bottom, barHeight: getComputedStyle(bar).height };
  });
  assert.equal(computed.fabBottom, "16px", `with no inset the FAB sits at 16px, got ${computed.fabBottom}`);
  assert.equal(computed.barHeight, "64px", `with no inset the bar is 64px, got ${computed.barHeight}`);
});
