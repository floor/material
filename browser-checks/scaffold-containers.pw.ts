import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import type { ScaffoldComponent } from "../src/core/layout/scaffold/types";

import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

const root = resolve(import.meta.dir, "..");
let css: string;
let js: string;

test.beforeAll(async () => {
  const scaffoldCss = sass.compileString('@use "components/scaffold";', {
    loadPaths: [resolve(root, "src/styles")],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;

  // Probe CSS compiled through m.breakpoint() using named containers and
  // M3 size class names (reads $breakpoints; no copied widths).
  const probeCss = sass.compileString(
    `
@use "abstract/mixins" as m;

.probe-pane {
  --probe-pane-mode: compact;
  display: grid;
  grid-template-columns: 1fr;
  @include m.breakpoint(medium) {
    --probe-pane-mode: medium;
    grid-template-columns: 1fr 1fr;
  }
}

.probe-panes {
  --probe-panes-mode: compact;
  @include m.breakpoint(expanded, $of: panes) {
    --probe-panes-mode: expanded;
  }
}

.probe-frame {
  --probe-frame-mode: compact;
  @include m.breakpoint(expanded, $of: frame) {
    --probe-frame-mode: expanded;
  }
}

.probe-viewport {
  --probe-viewport-mode: compact;
  @include m.breakpoint(medium, $of: viewport) {
    --probe-viewport-mode: medium;
  }
}
`,
    {
      loadPaths: [resolve(root, "src/styles")],
      style: "compressed",
      logger: sass.Logger.silent,
    },
  ).css;

  css = `${scaffoldCss}\n${probeCss}`;

  const build = await Bun.build({
    entrypoints: ["scaffold-containers-fixture.ts"],
    target: "browser",
    format: "iife",
    plugins: [
      {
        name: "scaffold-containers-fixture",
        setup(plugin) {
          plugin.onResolve({ filter: /^scaffold-containers-fixture\.ts$/ }, () => ({
            path: resolve(root, "scaffold-containers-fixture.ts"),
          }));
          plugin.onLoad({ filter: /scaffold-containers-fixture\.ts$/ }, () => ({
            contents: `
import { createScaffold } from "./src/components/scaffold";
window.createContainerScaffold = createScaffold;
`,
            loader: "ts",
          }));
        },
      },
    ],
  });
  assert(build.success, String(build.logs));
  js = await build.outputs[0]!.text();
});

declare global {
  interface Window {
    createContainerScaffold: typeof import("../src/components/scaffold").createScaffold;
  }
}

test("scaffold named containers and breakpoint mixin", async ({ launchBrowser }) => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce" });
    try {
      await page.setContent(`<!doctype html>
<style>
  html, body { margin: 0; padding: 0; height: 100%; }
  #host { width: 900px; height: 500px; }
  #narrow-host { width: 360px; height: 200px; }
  .enclosing-frame {
    container-type: inline-size;
    container-name: mtrl-scaffold-frame;
    width: 600px;
    height: 300px;
  }
  .enclosing-frame > .mtrl-scaffold {
    --mtrl-scaffold-frame-container-type: normal;
  }
</style>
<style>${css}</style>
<div id="host"></div>
<div id="narrow-host"></div>
<div id="bare-unnamed" style="width: 900px; container-type: inline-size;">
  <div id="bare-probe" class="probe-pane probe-viewport"><span>A</span><span>B</span></div>
</div>
<div id="enclosing-stock" class="enclosing-frame"></div>
<div id="enclosing-custom" class="enclosing-frame"></div>`);
      await page.addScriptTag({ content: js });

      const result = await page.evaluate(() => {
        const makeProbe = (id: string) => {
          const wrap = document.createElement("div");
          wrap.id = id;
          wrap.className = "probe-pane probe-panes probe-frame probe-viewport";
          wrap.innerHTML = "<span>A</span><span>B</span>";
          return wrap;
        };

        const host = document.querySelector<HTMLElement>("#host")!;
        const listProbe = makeProbe("list-probe");
        const detailProbe = makeProbe("detail-probe");
        const innerWrap = document.createElement("div");
        innerWrap.style.width = "400px";
        innerWrap.style.height = "200px";
        const detailContainer = document.createElement("div");
        detailContainer.append(detailProbe, innerWrap);

        const outer = window.createContainerScaffold({
          layout: "list-detail",
          panes: { list: listProbe, detail: detailContainer },
          container: host,
        });

        const innerProbe = makeProbe("inner-probe");
        const inner = window.createContainerScaffold({
          layout: "single-pane",
          panes: { main: innerProbe },
          container: innerWrap,
        });

        // Narrow scaffold (360px) inside a 1280px viewport to distinguish
        // named container queries from $of: viewport (@media).
        const narrowHost = document.querySelector<HTMLElement>("#narrow-host")!;
        const narrowProbe = makeProbe("narrow-probe");
        const narrow = window.createContainerScaffold({
          layout: "single-pane",
          panes: { main: narrowProbe },
          container: narrowHost,
        });

        const readProbe = (el: HTMLElement) => {
          const s = getComputedStyle(el);
          const cols = s.gridTemplateColumns.trim().split(/\s+/).length;
          return {
            paneMode: s.getPropertyValue("--probe-pane-mode").trim(),
            panesMode: s.getPropertyValue("--probe-panes-mode").trim(),
            frameMode: s.getPropertyValue("--probe-frame-mode").trim(),
            viewportMode: s.getPropertyValue("--probe-viewport-mode").trim(),
            cols,
          };
        };

        const readContainer = (el: Element) => {
          const s = getComputedStyle(el);
          return {
            name: s.containerName,
            type: s.containerType,
          };
        };

        const outerPanes = outer.element.querySelector(":scope > .mtrl-scaffold__area > .mtrl-scaffold__panes")!;
        const outerListPane = outer.element.querySelector(".mtrl-scaffold__pane--list")!;
        const outerDetailPane = outer.element.querySelector(".mtrl-scaffold__pane--detail")!;
        const innerPanes = inner.element.querySelector(":scope > .mtrl-scaffold__area > .mtrl-scaffold__panes")!;
        const innerMainPane = inner.element.querySelector(".mtrl-scaffold__pane--main")!;

        const containers = {
          outerFrame: readContainer(outer.element),
          outerPanes: readContainer(outerPanes),
          outerListPane: readContainer(outerListPane),
          outerDetailPane: readContainer(outerDetailPane),
          innerFrame: readContainer(inner.element),
          innerPanes: readContainer(innerPanes),
          innerMainPane: readContainer(innerMainPane),
        };

        // At 900px (expanded): frame is 900px (>= 840px), pane area is 852px (>= 840px),
        // list is 360px (< 600px), detail is ~468px (< 600px).
        // #bare-probe sits inside a 900px unnamed container with no scaffold pane above,
        // so default m.breakpoint(medium) stays compact while $of: viewport is medium.
        const bareProbe = document.querySelector<HTMLElement>("#bare-probe")!;
        const at900 = {
          list: readProbe(listProbe),
          detail: readProbe(detailProbe),
          narrow: readProbe(narrowProbe),
          bare: readProbe(bareProbe),
        };

        // At 1200px (large): list is 412px (< 600px), detail is ~716px (>= 600px);
        // inner scaffold in 400px box has pane < 600px even though outer detail pane is ~716px.
        host.style.width = "1200px";
        void host.offsetWidth;
        const at1200 = {
          list: readProbe(listProbe),
          detail: readProbe(detailProbe),
          inner: readProbe(innerProbe),
        };

        // Enclosing named frame (--mtrl-scaffold-frame-container-type: normal):
        // both stock list-detail and custom-width list-detail (generated
        // paneWidthRules eligibility queries) respond to the enclosing
        // mtrl-scaffold-frame at 600px and 840px.
        const enclosingStockHost = document.querySelector<HTMLElement>("#enclosing-stock")!;
        const stockList = document.createElement("div");
        stockList.textContent = "Stock list";
        const stockDetail = document.createElement("div");
        stockDetail.textContent = "Stock detail";
        const enclosingStock = window.createContainerScaffold({
          layout: "list-detail",
          panes: { list: stockList, detail: stockDetail },
          container: enclosingStockHost,
        });

        const enclosingCustomHost = document.querySelector<HTMLElement>("#enclosing-custom")!;
        const customList = document.createElement("div");
        customList.textContent = "Custom list";
        const customDetail = document.createElement("div");
        customDetail.textContent = "Custom detail";
        const enclosingCustom = window.createContainerScaffold({
          layout: "list-detail",
          twoPaneMinWidth: 600,
          fixedPaneWidth: 200,
          panes: { list: customList, detail: customDetail },
          container: enclosingCustomHost,
        });

        const sampleEnclosing = (sc: ScaffoldComponent) => {
          const area = getComputedStyle(sc.element.querySelector(":scope > .mtrl-scaffold__area")!);
          return {
            size: sc.getSize(),
            marginStart: area.paddingInlineStart,
            marginEnd: area.paddingInlineEnd,
            visible: sc.getVisible(),
          };
        };

        void enclosingStockHost.offsetWidth;
        void enclosingCustomHost.offsetWidth;
        const enclosingAt600 = {
          stock: sampleEnclosing(enclosingStock),
          custom: sampleEnclosing(enclosingCustom),
        };

        enclosingStockHost.style.width = "840px";
        enclosingCustomHost.style.width = "840px";
        void enclosingStockHost.offsetWidth;
        void enclosingCustomHost.offsetWidth;
        const enclosingAt840 = {
          stock: sampleEnclosing(enclosingStock),
          custom: sampleEnclosing(enclosingCustom),
        };

        enclosingStock.destroy();
        enclosingCustom.destroy();
        outer.destroy();
        inner.destroy();
        narrow.destroy();

        return { containers, at900, at1200, enclosingAt600, enclosingAt840 };
      });

      // 1. All three named containers at both outer and inner depths.
      assert.equal(result.containers.outerFrame.name, "mtrl-scaffold-frame");
      assert.equal(result.containers.outerFrame.type, "inline-size");
      assert.equal(result.containers.outerPanes.name, "mtrl-scaffold-panes");
      assert.equal(result.containers.outerPanes.type, "inline-size");
      assert.equal(result.containers.outerListPane.name, "mtrl-scaffold-pane");
      assert.equal(result.containers.outerListPane.type, "inline-size");
      assert.equal(result.containers.outerDetailPane.name, "mtrl-scaffold-pane");
      assert.equal(result.containers.outerDetailPane.type, "inline-size");
      assert.equal(result.containers.innerFrame.name, "mtrl-scaffold-frame");
      assert.equal(result.containers.innerFrame.type, "inline-size");
      assert.equal(result.containers.innerPanes.name, "mtrl-scaffold-panes");
      assert.equal(result.containers.innerPanes.type, "inline-size");
      assert.equal(result.containers.innerMainPane.name, "mtrl-scaffold-pane");
      assert.equal(result.containers.innerMainPane.type, "inline-size");

      // 2. At 900px: both panes < 600px -> compact (1 col), while frame & panes area >= 840px -> expanded.
      assert.equal(result.at900.list.paneMode, "compact");
      assert.equal(result.at900.list.cols, 1);
      assert.equal(result.at900.list.panesMode, "expanded");
      assert.equal(result.at900.list.frameMode, "expanded");

      assert.equal(result.at900.detail.paneMode, "compact");
      assert.equal(result.at900.detail.cols, 1);
      assert.equal(result.at900.detail.panesMode, "expanded");
      assert.equal(result.at900.detail.frameMode, "expanded");

      // 3. Narrow 360px scaffold inside 1280px viewport: containers are compact, $of: viewport is medium.
      assert.equal(result.at900.narrow.paneMode, "compact");
      assert.equal(result.at900.narrow.panesMode, "compact");
      assert.equal(result.at900.narrow.frameMode, "compact");
      assert.equal(result.at900.narrow.viewportMode, "medium");

      // 3b. Unnamed 900px container with no scaffold pane above: default m.breakpoint(medium) stays compact.
      assert.equal(result.at900.bare.paneMode, "compact");
      assert.equal(result.at900.bare.cols, 1);
      assert.equal(result.at900.bare.viewportMode, "medium");

      // 4. At 1200px: list pane (412px) stays compact, detail pane (~716px) switches to medium (2 cols).
      assert.equal(result.at1200.list.paneMode, "compact");
      assert.equal(result.at1200.list.cols, 1);

      assert.equal(result.at1200.detail.paneMode, "medium");
      assert.equal(result.at1200.detail.cols, 2);

      // 5. Nested scaffold inside 400px box in the 716px detail pane queries its own inner containers (< 600px).
      assert.equal(result.at1200.inner.paneMode, "compact");
      assert.equal(result.at1200.inner.panesMode, "compact");
      assert.equal(result.at1200.inner.frameMode, "compact");
      assert.equal(result.at1200.inner.cols, 1);

      // 6. Enclosing named frame (container-name: mtrl-scaffold-frame,
      // --mtrl-scaffold-frame-container-type: normal) drives both stock and
      // custom-width (paneWidthRules) eligibility at 600px and 840px.
      assert.deepEqual(result.enclosingAt600.stock, {
        size: "medium",
        marginStart: "24px",
        marginEnd: "24px",
        visible: ["list"],
      });
      assert.deepEqual(result.enclosingAt600.custom, {
        size: "medium",
        marginStart: "24px",
        marginEnd: "24px",
        visible: ["list", "detail"],
      });
      assert.deepEqual(result.enclosingAt840.stock, {
        size: "expanded",
        marginStart: "24px",
        marginEnd: "24px",
        visible: ["list", "detail"],
      });
      assert.deepEqual(result.enclosingAt840.custom, {
        size: "expanded",
        marginStart: "24px",
        marginEnd: "24px",
        visible: ["list", "detail"],
      });
    } finally {
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

test("fixed pane widths stay isolated by breakpoint profile", async ({ launchBrowser }) => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" });
    await page.setContent(`<!doctype html>
<style>${css}</style>
<style>
  .host { width: 870px; height: 300px; }
  #a > .mtrl-scaffold { --mtrl-breakpoint-expanded: 900px; }
  #b > .mtrl-scaffold { --mtrl-breakpoint-expanded: 840px; }
</style>
<div id="a" class="host"></div>
<div id="b" class="host"></div>`);
    await page.addScriptTag({ content: js });

    const widths = await page.evaluate(() => {
      const mount = (id: string) => window.createContainerScaffold({
        layout: "list-detail",
        fixedPaneWidth: 248,
        panes: { list: document.createElement("div"), detail: document.createElement("div") },
        container: document.getElementById(id)!,
      });
      const measure = (scaffold: ScaffoldComponent) => ["list", "detail"].map(pane =>
        scaffold.element.querySelector(`.mtrl-scaffold__pane--${pane}`)!.getBoundingClientRect().width,
      );

      const a = mount("a");
      const alone = measure(a);
      const b = mount("b");
      const together = [measure(a), measure(b)];
      b.destroy();
      const afterDestroy = measure(a);
      a.destroy();

      return { alone, together, afterDestroy };
    });

    assert.deepEqual(widths, {
      alone: [822, 0],
      together: [[822, 0], [248, 550]],
      afterDestroy: [822, 0],
    });
  } finally {
    await browser.close();
  }
});
