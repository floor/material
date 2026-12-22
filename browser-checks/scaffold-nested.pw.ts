// Three-engine browser check for nested scaffolds (#2097):
// an outer list-detail scaffold at 1280px with safe areas (20px overrides) and
// an inner list-detail scaffold in its detail pane.
// Verifies: inner getSize() matches its pane's width (not large); inner frame
// has 0px insets and 0px outer margins while outer has both (factory & server
// first paint); outer detail pane scrollHeight === clientHeight; inner
// panechange does not reach the outer React adapter handler; no main or
// navigation roles emitted by the scaffold.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { engines, test, type Browser, type BrowserContext, type Page } from "./fixtures";
import { renderScaffold } from "../src/components/scaffold/server";
import { registerStyles } from "../src/elements/styles";

engines("chromium", "firefox", "webkit");

const repoRoot = resolve(import.meta.dir, "..");
let css = "";
let js = "";

const settle = async (page: Page): Promise<void> => {
  await page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30)))),
  );
};

test.beforeAll(async () => {
  css = sass.compileString(`@use "components/scaffold";`, {
    loadPaths: [resolve(repoRoot, "src/styles")],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;

  const bundle = await Bun.build({
    entrypoints: ["scaffold-nested-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^material\/elements\/css\/scaffold$/ }, () => ({
          path: resolve(repoRoot, "virtual-scaffold-css.ts"),
        }));
        build.onLoad({ filter: /virtual-scaffold-css\.ts$/ }, () => ({
          contents: `import { registerStyles } from ${JSON.stringify(resolve(repoRoot, "src/elements/styles.ts"))}; registerStyles({ scaffold: ${JSON.stringify(css)} });`,
          loader: "ts",
        }));
        build.onResolve({ filter: /^scaffold-nested-entry\.ts$/ }, () => ({
          path: resolve(repoRoot, "scaffold-nested-entry.ts"),
        }));
        build.onLoad({ filter: /scaffold-nested-entry\.ts$/ }, () => ({
          contents: `
import * as React from "react";
import { createRoot } from "react-dom/client";
import createScaffold from ${JSON.stringify(resolve(repoRoot, "src/components/scaffold/scaffold.ts"))};
import { defineScaffold } from ${JSON.stringify(resolve(repoRoot, "src/components/scaffold/element.ts"))};
import { Scaffold } from ${JSON.stringify(resolve(repoRoot, "src/react/scaffold.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(repoRoot, "src/elements/styles.ts"))};
(window as any).__nested = { React, createRoot, createScaffold, defineScaffold, Scaffold, registerStyles };
`,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, bundle.logs.join("\n"));
  js = await bundle.outputs[0]!.text();
});

async function runInBrowser(browser: Browser) {
  const context: BrowserContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  try {
    const page = await context.newPage();

    // 1. Factory nested scaffold at 1280px with 20px safe-area overrides
    await page.setContent(`<!doctype html>
<html>
<head><style>
  html, body { margin: 0; padding: 0; width: 1280px; height: 720px; }
  ${css}
</style></head>
<body>
  <div id="host" style="width: 1280px; height: 720px;"></div>
</body>
</html>`);
    await page.addScriptTag({ content: js });

    const factoryResult = await page.evaluate(async () => {
      const { createScaffold } = (window as any).__nested;
      const host = document.getElementById("host")!;

      const innerList = document.createElement("div");
      innerList.textContent = "Inner list";
      const innerDetail = document.createElement("div");
      innerDetail.style.height = "1600px";
      innerDetail.textContent = "Tall inner detail";

      const inner = createScaffold({
        layout: "list-detail",
        safeAreas: true,
        panes: { list: innerList, detail: innerDetail },
      });

      const outerList = document.createElement("div");
      outerList.textContent = "Outer list";

      const outer = createScaffold({
        layout: "list-detail",
        safeAreas: true,
        panes: { list: outerList, detail: inner.element },
        container: host,
      });

      outer.element.style.setProperty("--mtrl-scaffold-safe-area-top", "20px");
      outer.element.style.setProperty("--mtrl-scaffold-safe-area-bottom", "20px");
      outer.element.style.setProperty("--mtrl-scaffold-safe-area-left", "20px");
      outer.element.style.setProperty("--mtrl-scaffold-safe-area-right", "20px");

      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 40))));

      const outerStyle = getComputedStyle(outer.element);
      const outerAreaStyle = getComputedStyle(outer.element.querySelector(":scope > .mtrl-scaffold__area")!);
      const innerStyle = getComputedStyle(inner.element);
      const innerAreaStyle = getComputedStyle(inner.element.querySelector(":scope > .mtrl-scaffold__area")!);
      const outerDetailPane = outer.element.querySelector<HTMLElement>(":scope > .mtrl-scaffold__area .mtrl-scaffold__pane--detail")!;
      const landmarks = [...outer.element.querySelectorAll('[role="main"], [role="navigation"]')].length;

      return {
        outerSize: outer.getSize(),
        innerSize: inner.getSize(),
        outerInsets: [outerStyle.paddingTop, outerStyle.paddingBottom, outerStyle.paddingLeft, outerStyle.paddingRight],
        outerMargins: [outerAreaStyle.paddingInlineStart, outerAreaStyle.paddingInlineEnd],
        innerInsets: [innerStyle.paddingTop, innerStyle.paddingBottom, innerStyle.paddingLeft, innerStyle.paddingRight],
        innerMargins: [innerAreaStyle.paddingInlineStart, innerAreaStyle.paddingInlineEnd],
        outerDetailScrollHeight: outerDetailPane.scrollHeight,
        outerDetailClientHeight: outerDetailPane.clientHeight,
        landmarks,
      };
    });

    assert.equal(factoryResult.outerSize, "large", "outer scaffold at 1280px should be large");
    assert.equal(factoryResult.innerSize, "medium", `inner scaffold should be medium (not large), got ${factoryResult.innerSize}`);
    assert.deepEqual(factoryResult.outerInsets, ["20px", "20px", "20px", "20px"], "outer frame must keep 20px insets");
    assert.deepEqual(factoryResult.outerMargins, ["24px", "24px"], "outer area must keep 24px margins");
    assert.deepEqual(factoryResult.innerInsets, ["0px", "0px", "0px", "0px"], "inner frame must have 0px insets");
    assert.deepEqual(factoryResult.innerMargins, ["0px", "0px"], "inner area must have 0px outer margins");
    assert.equal(
      factoryResult.outerDetailScrollHeight,
      factoryResult.outerDetailClientHeight,
      `outer detail pane should not scroll (${factoryResult.outerDetailScrollHeight} !== ${factoryResult.outerDetailClientHeight})`,
    );
    assert.equal(factoryResult.landmarks, 0, "scaffold must not emit main or navigation roles");

    // 2. Server-rendered nested <m-scaffold>: insets and margins suppressed at first paint before upgrade
    registerStyles({ scaffold: css });
    const innerHtml = renderScaffold(
      { layout: "list-detail", "safe-areas": true, slot: "detail" },
      '<div slot="list">Inner SSR list</div><div slot="detail">Inner SSR detail</div>',
    );
    const outerHtml = renderScaffold(
      {
        layout: "list-detail",
        "safe-areas": true,
        style: "width:1280px;height:720px;--mtrl-scaffold-safe-area-top:20px;--mtrl-scaffold-safe-area-bottom:20px;--mtrl-scaffold-safe-area-left:20px;--mtrl-scaffold-safe-area-right:20px",
      },
      `<div slot="list">Outer SSR list</div>${innerHtml}`,
    );

    await page.setContent(`<!doctype html><html><head><style>html,body{margin:0;padding:0;}</style></head><body>${outerHtml}</body></html>`);
    await settle(page);

    const ssrResult = await page.evaluate(() => {
      const outerEl = document.querySelector("m-scaffold")!;
      const innerEl = outerEl.querySelector("m-scaffold")!;
      const outerFrame = outerEl.shadowRoot!.querySelector(".mtrl-scaffold")!;
      const outerArea = outerFrame.querySelector(":scope > .mtrl-scaffold__area")!;
      const innerFrame = innerEl.shadowRoot!.querySelector(".mtrl-scaffold")!;
      const innerArea = innerFrame.querySelector(":scope > .mtrl-scaffold__area")!;
      const os = getComputedStyle(outerFrame);
      const oa = getComputedStyle(outerArea);
      const is = getComputedStyle(innerFrame);
      const ia = getComputedStyle(innerArea);
      return {
        outerInsets: [os.paddingTop, os.paddingBottom, os.paddingLeft, os.paddingRight],
        outerMargins: [oa.paddingInlineStart, oa.paddingInlineEnd],
        innerInsets: [is.paddingTop, is.paddingBottom, is.paddingLeft, is.paddingRight],
        innerMargins: [ia.paddingInlineStart, ia.paddingInlineEnd],
      };
    });

    assert.deepEqual(ssrResult.outerInsets, ["20px", "20px", "20px", "20px"], "SSR outer frame must keep 20px insets");
    assert.deepEqual(ssrResult.outerMargins, ["24px", "24px"], "SSR outer area must keep 24px margins");
    assert.deepEqual(ssrResult.innerInsets, ["0px", "0px", "0px", "0px"], "SSR inner frame must have 0px insets at first paint");
    assert.deepEqual(ssrResult.innerMargins, ["0px", "0px"], "SSR inner area must have 0px outer margins at first paint");

    // 3. React adapter event isolation: inner panechange must not reach outer onPanechange
    await page.setContent(`<!doctype html>
<html>
<head><style>html, body { margin: 0; padding: 0; width: 1280px; height: 720px; }</style></head>
<body>
  <div id="react-root" style="width: 1280px; height: 720px;"></div>
</body>
</html>`);
    await page.addScriptTag({ content: js });

    const reactResult = await page.evaluate(async (sheet) => {
      const { React, createRoot, Scaffold, registerStyles } = (window as any).__nested;
      registerStyles({ scaffold: sheet });

      let outerHits = 0;
      let innerHits = 0;
      const innerRef = React.createRef<any>();

      const app = React.createElement(
        Scaffold,
        {
          layout: "list-detail",
          style: { width: "1280px", height: "720px" },
          onPanechange: () => { outerHits++; },
        },
        React.createElement("div", { slot: "list" }, "Outer list"),
        React.createElement(
          Scaffold,
          {
            ref: innerRef,
            slot: "detail",
            layout: "list-detail",
            onPanechange: () => { innerHits++; },
          },
          React.createElement("div", { slot: "list" }, "Inner list"),
          React.createElement("div", { slot: "detail" }, "Inner detail"),
        ),
      );

      const root = createRoot(document.getElementById("react-root")!);
      root.render(app);
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 60))));

      innerRef.current.show("detail");
      await new Promise<void>((r) => setTimeout(r, 40));
      root.unmount();

      return { outerHits, innerHits };
    }, css);

    assert.equal(reactResult.innerHits, 1, `expected inner onPanechange to fire once, got ${reactResult.innerHits}`);
    assert.equal(reactResult.outerHits, 0, `outer onPanechange must ignore inner panechange, got ${reactResult.outerHits}`);
  } finally {
    await context.close();
  }
}

test("nested scaffold applies insets and margins once and isolates adapter events", async ({ browser }) => {
  await runInBrowser(browser);
});
