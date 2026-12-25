/**
 * Built-package browser check for app bars and bottom app bars placed in
 * `createScaffold` (`top`, `bottom`, and `paneBars`) when the page loads
 * `dist/styles.css` (unlayered) together with `dist/styles/scaffold.css`
 * (`@layer mtrl.scaffold`).
 *
 * Verifies:
 * - `createAppBar` in `top` (small, medium, large, medium-flexible,
 *   large-flexible, scrollable: false and scrollable: true) has
 *   `position: static`, gives `.mtrl-scaffold__top` non-zero height, and
 *   places the main pane below the bar with no overlap.
 * - `createBottomAppBar` in `bottom` has `position: static`, gives
 *   `.mtrl-scaffold__bottom` its 80px height, and does not cover the pane.
 * - Top and bottom bars in `paneBars` (`__pane-bar--top` / `__pane-bar--bottom`)
 *   participate in flow with `position: static`.
 * - `<m-app-bar slot="top">` inside `<m-scaffold>` keeps working.
 * - `createAppBar` and `createBottomAppBar` outside a scaffold keep
 *   `position: absolute`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");

const root = resolve(import.meta.dir, "..");
const dist = resolve(root, "dist");

let stylesCss = "";
let scaffoldCss = "";
let bundleJs = "";

interface CaseReport {
  position: string;
  regionHeight: number;
  barHeight: number;
  barBottom: number;
  barTop: number;
  paneTop: number;
  paneBottom: number;
}

interface FlowWindow extends Window {
  mountTopCase(opts: { type?: string; scrollable?: boolean }): CaseReport;
  mountBottomCase(): CaseReport;
  mountPaneBarCase(): { top: CaseReport; bottom: CaseReport };
  mountElementCase(): CaseReport;
  mountOutsideCase(): { topPosition: string; bottomPosition: string };
}

test.beforeAll(async () => {
  const stylesPath = resolve(dist, "styles.css");
  const scaffoldPath = resolve(dist, "styles/scaffold.css");
  assert(existsSync(stylesPath) && existsSync(scaffoldPath), "Run `bun run build` before scaffold-app-bar-flow.pw.ts");
  stylesCss = readFileSync(stylesPath, "utf8");
  scaffoldCss = readFileSync(scaffoldPath, "utf8");

  const entry = "scaffold-app-bar-flow-entry.ts";
  const bundle = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "scaffold-app-bar-flow-fixture",
      setup(build) {
        build.onResolve({ filter: /^scaffold-app-bar-flow-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
        build.onLoad({ filter: /scaffold-app-bar-flow-entry\.ts$/ }, () => ({
          contents: `
            import { createScaffold } from ${JSON.stringify(resolve(dist, "components/scaffold/index.js"))};
            import { createAppBar } from ${JSON.stringify(resolve(dist, "components/top-app-bar/index.js"))};
            import { createBottomAppBar } from ${JSON.stringify(resolve(dist, "components/bottom-app-bar/index.js"))};
            import { defineScaffold } from ${JSON.stringify(resolve(dist, "components/scaffold/element.js"))};
            import { defineAppBar } from ${JSON.stringify(resolve(dist, "elements/app-bar.js"))};
            import { registerStyles } from ${JSON.stringify(resolve(dist, "elements/styles.js"))};
            import ${JSON.stringify(resolve(dist, "elements/css/scaffold.js"))};
            import ${JSON.stringify(resolve(dist, "elements/css/top-app-bar.js"))};

            defineScaffold();
            defineAppBar();

            const makePage = () => {
              const page = document.createElement("div");
              page.id = "page";
              page.style.minHeight = "200px";
              page.textContent = "Inbox content";
              return page;
            };

            const measure = (region: Element | null, bar: Element, pane: Element) => {
              const r = region?.getBoundingClientRect();
              const b = bar.getBoundingClientRect();
              const p = pane.getBoundingClientRect();
              return {
                position: getComputedStyle(bar).position,
                regionHeight: Math.round(r?.height ?? 0),
                barHeight: Math.round(b.height),
                barBottom: Math.round(b.bottom),
                barTop: Math.round(b.top),
                paneTop: Math.round(p.top),
                paneBottom: Math.round(p.bottom),
              };
            };

            const w = window as unknown as Record<string, unknown>;
            w.mountTopCase = (opts: { type?: string; scrollable?: boolean }) => {
              const page = makePage();
              const bar = createAppBar({
                title: "Inbox",
                ...(opts.type ? { type: opts.type as never } : {}),
                scrollable: opts.scrollable ?? false,
              });
              const scaffold = createScaffold({
                layout: "single-pane",
                top: bar.element,
                panes: { main: page },
              });
              scaffold.element.style.height = "600px";
              document.body.replaceChildren(scaffold.element);
              return measure(scaffold.element.querySelector(".mtrl-scaffold__top"), bar.element, page);
            };

            w.mountBottomCase = () => {
              const page = makePage();
              const bar = createBottomAppBar({});
              const scaffold = createScaffold({
                layout: "single-pane",
                bottom: bar.element,
                panes: { main: page },
              });
              scaffold.element.style.height = "600px";
              document.body.replaceChildren(scaffold.element);
              return measure(scaffold.element.querySelector(".mtrl-scaffold__bottom"), bar.element, page);
            };

            w.mountPaneBarCase = () => {
              const page = makePage();
              const topBar = createAppBar({ title: "Pane", scrollable: false });
              const bottomBar = createBottomAppBar({});
              const scaffold = createScaffold({
                layout: "single-pane",
                panes: { main: page },
                paneBars: { main: { top: topBar.element, bottom: bottomBar.element } },
              });
              scaffold.element.style.height = "600px";
              document.body.replaceChildren(scaffold.element);
              return {
                top: measure(scaffold.element.querySelector(".mtrl-scaffold__pane-bar--top"), topBar.element, page),
                bottom: measure(scaffold.element.querySelector(".mtrl-scaffold__pane-bar--bottom"), bottomBar.element, page),
              };
            };

            w.mountElementCase = () => {
              const host = document.createElement("m-scaffold");
              host.setAttribute("layout", "single-pane");
              host.style.height = "600px";
              const bar = document.createElement("m-app-bar");
              bar.setAttribute("slot", "top");
              bar.setAttribute("headline", "Inbox");
              const page = makePage();
              page.setAttribute("slot", "main");
              host.append(bar, page);
              document.body.replaceChildren(host);
              const region = host.shadowRoot?.querySelector(".mtrl-scaffold__top") ?? null;
              const innerBar = bar.shadowRoot?.querySelector(".mtrl-top-app-bar") ?? bar;
              return measure(region, innerBar, page);
            };

            w.mountOutsideCase = () => {
              const wrap = document.createElement("div");
              wrap.style.position = "relative";
              wrap.style.height = "300px";
              const topBar = createAppBar({ title: "Standalone", scrollable: false });
              const bottomBar = createBottomAppBar({});
              wrap.append(topBar.element, bottomBar.element);
              document.body.replaceChildren(wrap);
              return {
                topPosition: getComputedStyle(topBar.element).position,
                bottomPosition: getComputedStyle(bottomBar.element).position,
              };
            };
            void registerStyles;
          `,
          loader: "ts",
        }));
      },
    }],
  });
  assert.ok(bundle.success, String(bundle.logs));
  bundleJs = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
});

async function preparePage(page: Page) {
  await page.setViewportSize({ width: 412, height: 700 });
  await page.setContent('<!doctype html><html data-theme="baseline"><body style="margin:0"></body></html>');
  await page.addStyleTag({ content: stylesCss });
  await page.addStyleTag({ content: scaffoldCss });
  await page.addScriptTag({ content: bundleJs });
}

test("scaffold app bars take room in flow with dist/styles.css + dist/styles/scaffold.css", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await preparePage(page);

  // 1. Reported case + all top bar variants & scrollable: true
  const topCases: Array<{ label: string; opts: { type?: string; scrollable?: boolean }; minHeight: number }> = [
    { label: "default small (scrollable: false)", opts: { scrollable: false }, minHeight: 64 },
    { label: "small (scrollable: true)", opts: { type: "small", scrollable: true }, minHeight: 64 },
    { label: "medium", opts: { type: "medium", scrollable: false }, minHeight: 112 },
    { label: "large", opts: { type: "large", scrollable: false }, minHeight: 152 },
    { label: "medium-flexible", opts: { type: "medium-flexible", scrollable: false }, minHeight: 112 },
    { label: "large-flexible", opts: { type: "large-flexible", scrollable: false }, minHeight: 120 },
  ];
  for (const { label, opts, minHeight } of topCases) {
    const r = await page.evaluate((o) => (window as unknown as FlowWindow).mountTopCase(o), opts);
    assert.equal(r.position, "static", `${label}: bar position must be static (got ${JSON.stringify(r)})`);
    assert(r.regionHeight >= minHeight, `${label}: .mtrl-scaffold__top height ${r.regionHeight} < ${minHeight}`);
    assert(r.paneTop >= r.barBottom, `${label}: pane top ${r.paneTop} overlaps bar bottom ${r.barBottom}`);
  }

  // 2. Bottom app bar in scaffold bottom region
  const bottom = await page.evaluate(() => (window as unknown as FlowWindow).mountBottomCase());
  assert.equal(bottom.position, "static", `bottom app bar position must be static (got ${JSON.stringify(bottom)})`);
  assert(bottom.regionHeight >= 80, `bottom region height ${bottom.regionHeight} < 80`);
  assert(bottom.paneBottom <= bottom.barTop, `pane bottom ${bottom.paneBottom} overlaps bottom bar top ${bottom.barTop}`);

  // 3. Top and bottom bars inside a pane (paneBars)
  const paneBars = await page.evaluate(() => (window as unknown as FlowWindow).mountPaneBarCase());
  assert.equal(paneBars.top.position, "static", `pane top bar position must be static (got ${JSON.stringify(paneBars.top)})`);
  assert(paneBars.top.regionHeight >= 64, `pane top bar region height ${paneBars.top.regionHeight} < 64`);
  assert(paneBars.top.paneTop >= paneBars.top.barBottom, `pane top ${paneBars.top.paneTop} overlaps pane top bar ${paneBars.top.barBottom}`);
  assert.equal(paneBars.bottom.position, "static", `pane bottom bar position must be static (got ${JSON.stringify(paneBars.bottom)})`);
  assert(paneBars.bottom.regionHeight >= 80, `pane bottom bar region height ${paneBars.bottom.regionHeight} < 80`);
  assert(paneBars.bottom.paneBottom <= paneBars.bottom.barTop, `pane bottom ${paneBars.bottom.paneBottom} overlaps pane bottom bar ${paneBars.bottom.barTop}`);

  // 4. <m-app-bar slot="top"> inside <m-scaffold> remains in flow
  const elCase = await page.evaluate(() => (window as unknown as FlowWindow).mountElementCase());
  assert.equal(elCase.position, "static", `<m-app-bar slot="top"> must stay static (got ${JSON.stringify(elCase)})`);
  assert(elCase.regionHeight >= 64, `<m-app-bar slot="top"> region height ${elCase.regionHeight} < 64`);
  assert(elCase.paneTop >= elCase.barBottom, `<m-app-bar slot="top"> pane top ${elCase.paneTop} overlaps bar bottom ${elCase.barBottom}`);

  // 5. Bars outside a scaffold remain position: absolute
  const outside = await page.evaluate(() => (window as unknown as FlowWindow).mountOutsideCase());
  assert.equal(outside.topPosition, "absolute", "standalone createAppBar must stay position: absolute");
  assert.equal(outside.bottomPosition, "absolute", "standalone createBottomAppBar must stay position: absolute");

  assert.deepEqual(errors, [], `unexpected page errors: ${errors.join("; ")}`);
});
