// Browser check for scaffold single-pane bars (#990):
//   - Layouts: list-detail, supporting-pane (trailing & leading), split-pane
//   - Widths: one-pane (500px) and two-pane (900px, 1000px, 1200px)
//   - Modes: factory (createScaffold), element (<m-scaffold> shadow DOM),
//     declarative SSR (renderScaffold), and hand-written pre-upgrade CSS
//   - Directions: LTR, dir="rtl", and CSS-inherited direction: rtl
//   - Asymmetric bars (bar-less pane spans bar row) vs align-pane-bars
//   - Hidden pane hides its bars and removes them from tab order
//   - Combined with full-width top/bottom bars, custom fixed-pane-width,
//     dynamic add/remove, and default scaffold byte-identity
//   - Engines: Chromium, Firefox, WebKit
//
//   bun run scripts/check-scaffold-pane-bars.ts
//   bun run scripts/check-scaffold-pane-bars.ts --engine=chromium
//   bun run scripts/check-scaffold-pane-bars.ts --engine=chromium --report-all
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import * as sass from "sass";
import { registerStyles } from "../src/elements/styles";
import { renderScaffold } from "../src/components/scaffold/server";
import { renderElement } from "../src/ssr/render-element";
import { installGlobals } from "../test/dom-globals";

const root = resolve(import.meta.dir, "..");
const engines = { chromium, firefox, webkit };
const named = process.argv.find((arg) => arg.startsWith("--engine="))?.split("=")[1];
const reportAll = process.argv.includes("--report-all");

if (!named) {
  for (const engine of Object.keys(engines)) {
    const args = ["bun", "run", "scripts/check-scaffold-pane-bars.ts", `--engine=${engine}`];
    if (reportAll) args.push("--report-all");
    const rowArg = process.argv.find((arg) => arg.startsWith("--row="));
    if (rowArg) args.push(rowArg);
    const run = Bun.spawnSync(args, { cwd: root, stdio: ["ignore", "inherit", "inherit"] });
    if (run.exitCode !== 0) process.exit(run.exitCode ?? 1);
  }
  console.log("Scaffold pane-bars check passed in all three engines.");
  process.exit(0);
}
assert(named in engines, `Unknown engine: ${named}`);
const engineName = named as keyof typeof engines;
const onlyRow = process.argv.find((arg) => arg.startsWith("--row="))?.slice("--row=".length);

const css = sass.compileString('@use "components/scaffold";', {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
registerStyles({ scaffold: css });

const bundle = await Bun.build({
  entrypoints: ["pane-bars-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "pane-bars-check",
    setup(plugin) {
      plugin.onResolve({ filter: /^pane-bars-entry\.ts$/ }, () => ({ path: "pane-bars-entry.ts", namespace: "virtual" }));
      plugin.onLoad({ filter: /^pane-bars-entry\.ts$/, namespace: "virtual" }, () => ({
        contents: `
          import createScaffold from ${JSON.stringify(resolve(root, "src/core/layout/scaffold/scaffold.ts"))};
          import { defineScaffold } from ${JSON.stringify(resolve(root, "src/components/scaffold/element.ts"))};
          import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
          import createTopAppBar from ${JSON.stringify(resolve(root, "src/components/top-app-bar/index.ts"))};
          import { defineAppBar } from ${JSON.stringify(resolve(root, "src/elements/app-bar.ts"))};
          window.__scaffoldTest = { createScaffold, defineScaffold, registerStyles, createTopAppBar, defineAppBar };
        `,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, bundle.logs.map(String).join("\n"));
const scriptText = await bundle.outputs[0]!.text();

type PaneBarSetter = (pane: string, edge: "top" | "bottom", node: HTMLElement | null) => void;
type Direction = "ltr" | "dir-rtl" | "css-rtl";
type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number };

const DIRECTIONS: readonly Direction[] = ["ltr", "dir-rtl", "css-rtl"];
const BAR_H = 56;
const BOTTOM_H = 48;
const FULL_TOP_H = 64;
const TOL = 0.5;
const TAB_KEY = process.platform === "darwin" && engineName === "webkit" ? "Alt+Tab" : "Tab";

const wrapHtml = (direction: Direction, body: string, includeScript = true): string => {
  const htmlDir = direction === "dir-rtl" ? ' dir="rtl"' : "";
  const wrapStyle = direction === "css-rtl" ? "direction:rtl;" : "";
  return `<!doctype html><html${htmlDir}><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;height:100%}
    #host{${wrapStyle}height:480px}
    .bar{height:${BAR_H}px;background:#dde;display:flex;align-items:center}
    .bar-bottom{height:${BOTTOM_H}px;background:#edd;display:flex;align-items:center}
    .full-top{height:${FULL_TOP_H}px;background:#cde}
    .full-bottom{height:${BOTTOM_H}px;background:#dec}
    .mtrl-top-app-bar{position:fixed;top:0;left:0;right:0;height:${BAR_H}px;background:#cce}
    m-app-bar:not(:defined){display:block;position:fixed;top:0;left:0;right:0;height:${BAR_H}px;background:#cce}
    .pane-content{height:100%;min-height:100%}
    .tall-content{height:1200px}
  </style><style id="scaffold-css">${css}</style></head><body><div id="host">${body}</div>${includeScript ? `<script src="/bundle.js"></script>` : ""}</body></html>`;
};

const close = (a: number, b: number, label: string): void => {
  assert(Math.abs(a - b) <= TOL, `${label}: expected ${b.toFixed(2)}, got ${a.toFixed(2)} (delta ${(a - b).toFixed(2)}px)`);
};

const sameInlineBox = (bar: Box | null, pane: Box | null, label: string): void => {
  assert(bar !== null && bar.width > 0, `${label}: bar box missing or zero width`);
  assert(pane !== null && pane.width > 0, `${label}: pane box missing or zero width`);
  close(bar.left, pane.left, `${label} left`);
  close(bar.right, pane.right, `${label} right`);
  close(bar.width, pane.width, `${label} width`);
};

const server = Bun.serve({
  port: 0,
  fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/bundle.js") {
      return new Response(scriptText, { headers: { "content-type": "application/javascript" } });
    }
    return new Response("ok");
  },
});
const origin = `http://127.0.0.1:${server.port}`;

const browser = await engines[engineName].launch();
const context = await browser.newContext({ viewport: { width: 1200, height: 600 } });
const page = await context.newPage();

let passed = 0;
const failures: string[] = [];
let maxUpgradeDelta = 0;
let maxUpgradeCase = "none";

const recordDelta = (delta: number, label: string): void => {
  if (delta > maxUpgradeDelta) {
    maxUpgradeDelta = delta;
    maxUpgradeCase = label;
  }
};

const runRow = async (name: string, fn: () => Promise<void>): Promise<void> => {
  if (onlyRow && !name.includes(onlyRow)) return;
  try {
    await fn();
    passed++;
  } catch (err) {
    const msg = `${engineName} | ${name}: ${err instanceof Error ? err.message : String(err)}`;
    if (reportAll) {
      failures.push(msg);
      console.error(`FAIL: ${msg}`);
    } else {
      throw new Error(msg);
    }
  }
};

const loadPage = async (p: Page, html: string, width: number): Promise<void> => {
  await p.setViewportSize({ width, height: 600 });
  await p.route(`${origin}/test`, (route) => route.fulfill({ body: html, contentType: "text/html" }));
  await p.goto(`${origin}/test`, { waitUntil: "load" });
  await p.unroute(`${origin}/test`);
};

// Two frames start what a change starts: a pane that enters after a selection
// change springs in from outside its box (@starting-style), its bars with it.
// Settled is then no finite animation left running; the fit queries' paused
// animation never finishes and is not waited for. The element's panes spring
// in its shadow tree, which document.getAnimations() is not specified to
// include, so its shadow root is asked too (a Set, should an engine give both).
const settle = async (p: Page): Promise<void> => {
  await p.evaluate(async () => {
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const running = () => [...new Set([
      ...document.getAnimations(),
      ...(document.querySelector("m-scaffold")?.shadowRoot?.getAnimations() ?? []),
    ])]
      .filter((animation) => animation.playState === "running" && animation.effect?.getComputedTiming().endTime !== Infinity);
    for (let animations = running(); animations.length; animations = running()) {
      await Promise.allSettled(animations.map((animation) => animation.finished));
    }
  });
};

// Helper to measure boxes inside factory or element scaffold
const measureFactory = async (p: Page, panes: readonly string[]): Promise<Record<string, Box | null>> => {
  return p.evaluate((names) => {
    const box = (el: Element | null): Box | null => {
      if (!el || el.getClientRects().length === 0) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    const out: Record<string, Box | null> = {
      root: box(document.querySelector(".mtrl-scaffold")),
      grid: box(document.querySelector(".mtrl-scaffold__grid")),
      top: box(document.querySelector(".mtrl-scaffold__top")),
      bottom: box(document.querySelector(".mtrl-scaffold__bottom")),
    };
    for (const name of names) {
      out[name] = box(document.querySelector(`.mtrl-scaffold__pane--${name}`));
      out[`${name}-top`] = box(document.querySelector(`.mtrl-scaffold__pane-bar--top.mtrl-scaffold__pane-bar--${name}`));
      out[`${name}-bottom`] = box(document.querySelector(`.mtrl-scaffold__pane-bar--bottom.mtrl-scaffold__pane-bar--${name}`));
    }
    return out;
  }, panes);
};

const measureElement = async (p: Page, panes: readonly string[]): Promise<Record<string, Box | null>> => {
  return p.evaluate((names) => {
    const host = document.querySelector("m-scaffold") as HTMLElement;
    const sr = host.shadowRoot;
    const box = (el: Element | null): Box | null => {
      if (!el || el.getClientRects().length === 0) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    const out: Record<string, Box | null> = {
      root: box(host),
      grid: box(sr?.querySelector(".mtrl-scaffold__grid") ?? null),
      top: box(host.querySelector('[slot="top"]')),
      bottom: box(host.querySelector('[slot="bottom"]')),
    };
    for (const name of names) {
      out[name] = box(sr ? sr.querySelector(`.mtrl-scaffold__pane--${name}`) : host.querySelector(`[slot="${name}"]`));
      out[`${name}-top`] = box(host.querySelector(`[slot="${name}-top"]`));
      out[`${name}-bottom`] = box(host.querySelector(`[slot="${name}-bottom"]`));
    }
    return out;
  }, panes);
};

try {
  // 1. list-detail: two-pane (1000px) and one-pane (500px), factory + element, LTR / dir="rtl" / css-rtl
  for (const dir of DIRECTIONS) {
    await runRow(`list-detail factory 2-pane + 1-pane (${dir})`, async () => {
      await loadPage(page, wrapHtml(dir, ""), 1000);
      await page.evaluate(() => {
        const { createScaffold } = (window as unknown as { __scaffoldTest: { createScaffold: (c: Record<string, unknown>) => { show: (p: string) => boolean; setPaneBar: PaneBarSetter } } }).__scaffoldTest;
        const makeBar = (cls: string, id: string) => {
          const el = document.createElement("div");
          el.className = cls;
          const btn = document.createElement("button");
          btn.id = id;
          btn.textContent = id;
          el.append(btn);
          return el;
        };
        const makePane = (text: string) => {
          const el = document.createElement("div");
          el.className = "pane-content";
          el.textContent = text;
          return el;
        };
        const scaffold = createScaffold({
          layout: "list-detail",
          container: document.getElementById("host"),
          panes: { list: makePane("List"), detail: makePane("Detail") },
          paneBars: ["list-top", "list-bottom", "detail-top", "detail-bottom"],
        });
        (window as unknown as { __sc: unknown }).__sc = scaffold;
        scaffold.setPaneBar("list", "top", makeBar("bar", "btn-list-top"));
        scaffold.setPaneBar("list", "bottom", makeBar("bar-bottom", "btn-list-bottom"));
        scaffold.setPaneBar("detail", "top", makeBar("bar", "btn-detail-top"));
        scaffold.setPaneBar("detail", "bottom", makeBar("bar-bottom", "btn-detail-bottom"));
      });
      await settle(page);
      const two = await measureFactory(page, ["list", "detail"]);
      sameInlineBox(two["list-top"]!, two.list!, "list-top 2-pane");
      sameInlineBox(two["list-bottom"]!, two.list!, "list-bottom 2-pane");
      sameInlineBox(two["detail-top"]!, two.detail!, "detail-top 2-pane");
      sameInlineBox(two["detail-bottom"]!, two.detail!, "detail-bottom 2-pane");
      close(two["list-top"]!.bottom, two.list!.top, "list-top above list");
      close(two["list-bottom"]!.top, two.list!.bottom, "list-bottom below list");
      close(two["detail-top"]!.bottom, two.detail!.top, "detail-top above detail");
      close(two["detail-bottom"]!.top, two.detail!.bottom, "detail-bottom below detail");
      if (dir === "ltr") assert(two["list-top"]!.right < two["detail-top"]!.left, "LTR: list-top left of detail-top");
      else assert(two["list-top"]!.left > two["detail-top"]!.right, "RTL: list-top right of detail-top");

      // One-pane width (500px): list visible, detail + its bars hidden & out of tab order
      await page.setViewportSize({ width: 500, height: 600 });
      await settle(page);
      const oneList = await measureFactory(page, ["list", "detail"]);
      sameInlineBox(oneList["list-top"]!, oneList.list!, "list-top 1-pane");
      sameInlineBox(oneList["list-bottom"]!, oneList.list!, "list-bottom 1-pane");
      assert.equal(oneList.detail, null, "detail hidden at 500px");
      assert.equal(oneList["detail-top"], null, "detail-top hidden at 500px");
      assert.equal(oneList["detail-bottom"], null, "detail-bottom hidden at 500px");

      // Tab order check: focusable buttons in hidden pane's bars must not be tabbed to
      await page.evaluate(() => { (document.body as HTMLElement).focus(); });
      const tabbed: string[] = [];
      for (let i = 0; i < 4; i++) {
        await page.keyboard.press(TAB_KEY);
        const id = await page.evaluate(() => document.activeElement?.id ?? "");
        if (id) tabbed.push(id);
      }
      assert(tabbed.includes("btn-list-top"), `expected btn-list-top in tab order, got ${JSON.stringify(tabbed)}`);
      assert(!tabbed.includes("btn-detail-top"), `hidden btn-detail-top must leave tab order, got ${JSON.stringify(tabbed)}`);
      assert(!tabbed.includes("btn-detail-bottom"), `hidden btn-detail-bottom must leave tab order, got ${JSON.stringify(tabbed)}`);

      // Switch to detail pane in one-pane mode
      await page.evaluate(() => { (window as unknown as { __sc: { show: (p: string) => void } }).__sc.show("detail"); });
      await settle(page);
      const oneDetail = await measureFactory(page, ["list", "detail"]);
      sameInlineBox(oneDetail["detail-top"]!, oneDetail.detail!, "detail-top 1-pane");
      sameInlineBox(oneDetail["detail-bottom"]!, oneDetail.detail!, "detail-bottom 1-pane");
      assert.equal(oneDetail.list, null, "list hidden when detail selected");
      assert.equal(oneDetail["list-top"], null, "list-top hidden when detail selected");
      assert.equal(oneDetail["list-bottom"], null, "list-bottom hidden when detail selected");
    });

    await runRow(`list-detail element 2-pane + 1-pane (${dir})`, async () => {
      const markup = `<m-scaffold layout="list-detail">
        <div slot="list-top" class="bar"><button id="el-list-top">LT</button></div>
        <div slot="list" class="pane-content">List</div>
        <div slot="list-bottom" class="bar-bottom"><button id="el-list-bottom">LB</button></div>
        <div slot="detail-top" class="bar"><button id="el-detail-top">DT</button></div>
        <div slot="detail" class="pane-content">Detail</div>
        <div slot="detail-bottom" class="bar-bottom"><button id="el-detail-bottom">DB</button></div>
      </m-scaffold>`;
      await loadPage(page, wrapHtml(dir, markup), 1000);
      await page.evaluate(() => {
        const { defineScaffold, registerStyles } = (window as unknown as { __scaffoldTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void } }).__scaffoldTest;
        registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent! });
        defineScaffold();
      });
      await settle(page);
      const two = await measureElement(page, ["list", "detail"]);
      sameInlineBox(two["list-top"]!, two.list!, "el list-top 2-pane");
      sameInlineBox(two["list-bottom"]!, two.list!, "el list-bottom 2-pane");
      sameInlineBox(two["detail-top"]!, two.detail!, "el detail-top 2-pane");
      sameInlineBox(two["detail-bottom"]!, two.detail!, "el detail-bottom 2-pane");
      close(two["list-top"]!.bottom, two.list!.top, "el list-top above list");
      close(two["detail-top"]!.bottom, two.detail!.top, "el detail-top above detail");
      if (dir === "ltr") assert(two["list-top"]!.right < two["detail-top"]!.left, "LTR: el list-top left of detail-top");
      else assert(two["list-top"]!.left > two["detail-top"]!.right, "RTL: el list-top right of detail-top");

      await page.setViewportSize({ width: 500, height: 600 });
      await settle(page);
      const oneList = await measureElement(page, ["list", "detail"]);
      sameInlineBox(oneList["list-top"]!, oneList.list!, "el list-top 1-pane");
      assert.equal(oneList["detail-top"], null, "el detail-top hidden at 500px");
      assert.equal(oneList["detail-bottom"], null, "el detail-bottom hidden at 500px");

      await page.evaluate(() => { (document.querySelector("m-scaffold") as HTMLElement & { show: (p: string) => void }).show("detail"); });
      await settle(page);
      const oneDetail = await measureElement(page, ["list", "detail"]);
      sameInlineBox(oneDetail["detail-top"]!, oneDetail.detail!, "el detail-top 1-pane");
      assert.equal(oneDetail["list-top"], null, "el list-top hidden when detail selected");
      assert.equal(oneDetail["list-bottom"], null, "el list-bottom hidden when detail selected");
    });
  }

  // 2. supporting-pane: trailing & leading swap, 2-pane & 1-pane, LTR / dir="rtl" / css-rtl
  for (const dir of DIRECTIONS) {
    await runRow(`supporting-pane element swap sides (${dir})`, async () => {
      const markup = `<m-scaffold layout="supporting-pane" supporting-position="trailing">
        <div slot="main-top" class="bar">Main Top</div>
        <div slot="main" class="pane-content">Main</div>
        <div slot="supporting-top" class="bar">Supporting Top</div>
        <div slot="supporting" class="pane-content">Supporting</div>
      </m-scaffold>`;
      await loadPage(page, wrapHtml(dir, markup), 1000);
      await page.evaluate(() => {
        const { defineScaffold, registerStyles } = (window as unknown as { __scaffoldTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void } }).__scaffoldTest;
        registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent! });
        defineScaffold();
      });
      await settle(page);
      const trailing = await measureElement(page, ["main", "supporting"]);
      sameInlineBox(trailing["main-top"]!, trailing.main!, "main-top trailing");
      sameInlineBox(trailing["supporting-top"]!, trailing.supporting!, "supporting-top trailing");
      if (dir === "ltr") assert(trailing["main-top"]!.right < trailing["supporting-top"]!.left, "LTR trailing: main left of supporting");
      else assert(trailing["main-top"]!.left > trailing["supporting-top"]!.right, "RTL trailing: main right of supporting");

      // Swap supporting-position to leading
      await page.evaluate(() => {
        document.querySelector("m-scaffold")!.setAttribute("supporting-position", "leading");
      });
      await settle(page);
      const leading = await measureElement(page, ["main", "supporting"]);
      sameInlineBox(leading["main-top"]!, leading.main!, "main-top leading");
      sameInlineBox(leading["supporting-top"]!, leading.supporting!, "supporting-top leading");
      if (dir === "ltr") assert(leading["supporting-top"]!.right < leading["main-top"]!.left, "LTR leading: supporting left of main");
      else assert(leading["supporting-top"]!.left > leading["main-top"]!.right, "RTL leading: supporting right of main");

      // One-pane width (500px)
      await page.setViewportSize({ width: 500, height: 600 });
      await settle(page);
      const one = await measureElement(page, ["main", "supporting"]);
      sameInlineBox(one["main-top"]!, one.main!, "main-top 1-pane");
      assert.equal(one["supporting-top"], null, "supporting-top hidden at 500px");
    });
  }

  // 3. split-pane: 2-pane (900px) + 1-pane (500px), LTR / dir="rtl" / css-rtl
  for (const dir of DIRECTIONS) {
    await runRow(`split-pane element 2-pane + 1-pane (${dir})`, async () => {
      const markup = `<m-scaffold layout="split-pane">
        <div slot="primary-top" class="bar">Primary Top</div>
        <div slot="primary" class="pane-content">Primary</div>
        <div slot="secondary-top" class="bar">Secondary Top</div>
        <div slot="secondary" class="pane-content">Secondary</div>
      </m-scaffold>`;
      await loadPage(page, wrapHtml(dir, markup), 900);
      await page.evaluate(() => {
        const { defineScaffold, registerStyles } = (window as unknown as { __scaffoldTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void } }).__scaffoldTest;
        registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent! });
        defineScaffold();
      });
      await settle(page);
      const two = await measureElement(page, ["primary", "secondary"]);
      sameInlineBox(two["primary-top"]!, two.primary!, "primary-top 2-pane");
      sameInlineBox(two["secondary-top"]!, two.secondary!, "secondary-top 2-pane");
      if (dir === "ltr") assert(two["primary-top"]!.right < two["secondary-top"]!.left, "LTR split: primary left of secondary");
      else assert(two["primary-top"]!.left > two["secondary-top"]!.right, "RTL split: primary right of secondary");

      await page.setViewportSize({ width: 500, height: 600 });
      await settle(page);
      const one = await measureElement(page, ["primary", "secondary"]);
      sameInlineBox(one["primary-top"]!, one.primary!, "primary-top 1-pane");
      assert.equal(one["secondary-top"], null, "secondary-top hidden at 500px");
    });
  }

  // 4. Condition 1: asymmetric bars (bar-less pane starts at top) vs align-pane-bars
  await runRow("asymmetric bars: bar-less pane spans bar row (element + factory) and align-pane-bars aligns", async () => {
    // 4a. Element: only list has top bar -> detail starts at grid.top
    const listOnly = `<m-scaffold layout="list-detail">
      <div slot="list-top" class="bar">List Top</div>
      <div slot="list" class="pane-content">List</div>
      <div slot="detail" class="pane-content">Detail</div>
    </m-scaffold>`;
    await loadPage(page, wrapHtml("ltr", listOnly), 1000);
    await page.evaluate(() => {
      const { defineScaffold, registerStyles } = (window as unknown as { __scaffoldTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void } }).__scaffoldTest;
      registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent! });
      defineScaffold();
    });
    await settle(page);
    const m1 = await measureElement(page, ["list", "detail"]);
    close(m1["list-top"]!.top, m1.grid!.top, "list-top at grid top");
    close(m1.list!.top, m1["list-top"]!.bottom, "list starts below list-top");
    close(m1.detail!.top, m1.grid!.top, "bar-less detail starts at grid top (not pushed down)");
    close(m1.detail!.height, m1.grid!.height, "bar-less detail fills full grid height");

    // 4b. Element: opt-in align-pane-bars -> detail aligns below bar row
    await page.evaluate(() => {
      document.querySelector("m-scaffold")!.setAttribute("align-pane-bars", "");
    });
    await settle(page);
    const mAligned = await measureElement(page, ["list", "detail"]);
    close(mAligned.detail!.top, mAligned["list-top"]!.bottom, "align-pane-bars: detail aligns below bar row");

    // 4c. Element: only detail has top bar -> list starts at grid.top
    const detailOnly = `<m-scaffold layout="list-detail">
      <div slot="list" class="pane-content">List</div>
      <div slot="detail-top" class="bar">Detail Top</div>
      <div slot="detail" class="pane-content">Detail</div>
    </m-scaffold>`;
    await loadPage(page, wrapHtml("ltr", detailOnly), 1000);
    await page.evaluate(() => {
      const { defineScaffold, registerStyles } = (window as unknown as { __scaffoldTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void } }).__scaffoldTest;
      registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent! });
      defineScaffold();
    });
    await settle(page);
    const m2 = await measureElement(page, ["list", "detail"]);
    close(m2.list!.top, m2.grid!.top, "bar-less list starts at grid top");
    close(m2.detail!.top, m2["detail-top"]!.bottom, "detail starts below detail-top");

    // 4d. Factory: only list has top+bottom bars -> detail spans full height; dynamic setPaneBar updates
    await loadPage(page, wrapHtml("ltr", ""), 1000);
    await page.evaluate(() => {
      const { createScaffold } = (window as unknown as { __scaffoldTest: { createScaffold: (c: Record<string, unknown>) => { setPaneBar: PaneBarSetter } } }).__scaffoldTest;
      const bar = (cls: string) => Object.assign(document.createElement("div"), { className: cls });
      const pane = (t: string) => Object.assign(document.createElement("div"), { className: "pane-content", textContent: t });
      const sc = createScaffold({
        layout: "list-detail",
        container: document.getElementById("host"),
        panes: { list: pane("List"), detail: pane("Detail") },
        paneBars: ["list-top", "list-bottom"],
      });
      (window as unknown as { __sc: unknown }).__sc = sc;
      sc.setPaneBar("list", "top", bar("bar"));
      sc.setPaneBar("list", "bottom", bar("bar-bottom"));
    });
    await settle(page);
    const mf1 = await measureFactory(page, ["list", "detail"]);
    close(mf1.list!.top, mf1["list-top"]!.bottom, "factory list below list-top");
    close(mf1.list!.bottom, mf1["list-bottom"]!.top, "factory list above list-bottom");
    close(mf1.detail!.top, mf1.grid!.top, "factory bar-less detail at grid top");
    close(mf1.detail!.bottom, mf1.grid!.bottom, "factory bar-less detail at grid bottom");

    // Dynamic setPaneBar: add detail-top then remove it
    await page.evaluate(() => {
      const sc = (window as unknown as { __sc: { setPaneBar: (p: string, e: string, el: HTMLElement | null) => void } }).__sc;
      sc.setPaneBar("detail", "top", Object.assign(document.createElement("div"), { className: "bar" }));
    });
    await settle(page);
    const mf2 = await measureFactory(page, ["list", "detail"]);
    close(mf2.detail!.top, mf2["detail-top"]!.bottom, "factory dynamic setPaneBar pushes detail below bar");

    await page.evaluate(() => {
      const sc = (window as unknown as { __sc: { setPaneBar: (p: string, e: string, el: HTMLElement | null) => void } }).__sc;
      sc.setPaneBar("detail", "top", null);
    });
    await settle(page);
    const mf3 = await measureFactory(page, ["list", "detail"]);
    close(mf3.detail!.top, mf3.grid!.top, "factory setPaneBar(null) restores detail to grid top");
  });

  // 5. Combined with full-width top and bottom bars + app-bar position:static flow rule
  await runRow("combines with full-width top/bottom bars and puts app-bar in flow", async () => {
    const markup = `<m-scaffold layout="list-detail">
      <div slot="top" class="full-top">Full Top</div>
      <div slot="bottom" class="full-bottom">Full Bottom</div>
      <m-app-bar slot="list-top">List App Bar</m-app-bar>
      <div slot="list" class="pane-content">List</div>
      <m-app-bar slot="detail-top">Detail App Bar</m-app-bar>
      <div slot="detail" class="pane-content">Detail</div>
    </m-scaffold>`;
    await loadPage(page, wrapHtml("ltr", markup), 1000);
    await page.evaluate(() => {
      const { defineScaffold, registerStyles } = (window as unknown as { __scaffoldTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void } }).__scaffoldTest;
      registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent! });
      defineScaffold();
    });
    await settle(page);
    const m = await measureElement(page, ["list", "detail"]);
    close(m.top!.width, m.root!.width, "full-width top spans scaffold");
    close(m.bottom!.width, m.root!.width, "full-width bottom spans scaffold");
    sameInlineBox(m["list-top"]!, m.list!, "list-top matches list");
    sameInlineBox(m["detail-top"]!, m.detail!, "detail-top matches detail");
    close(m["list-top"]!.top, m.top!.bottom, "list-top sits below full-width top");
    close(m.list!.top, m["list-top"]!.bottom, "list sits below list-top (position:static)");
    const pos = await page.evaluate(() => getComputedStyle(document.querySelector('[slot="list-top"]')!).position);
    assert.equal(pos, "static", "pane-top m-app-bar must be position:static");
  });

  // 6. Custom fixed-pane-width + pane bars
  await runRow("custom fixed-pane-width keeps pane bars aligned", async () => {
    const markup = `<m-scaffold layout="list-detail" fixed-pane-width="300">
      <div slot="list-top" class="bar">List Top</div>
      <div slot="list" class="pane-content">List</div>
      <div slot="detail-top" class="bar">Detail Top</div>
      <div slot="detail" class="pane-content">Detail</div>
    </m-scaffold>`;
    await loadPage(page, wrapHtml("ltr", markup), 1000);
    await page.evaluate(() => {
      const { defineScaffold, registerStyles } = (window as unknown as { __scaffoldTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void } }).__scaffoldTest;
      registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent! });
      defineScaffold();
    });
    await settle(page);
    const m = await measureElement(page, ["list", "detail"]);
    close(m.list!.width, 300, "list width 300");
    sameInlineBox(m["list-top"]!, m.list!, "list-top 300px");
    sameInlineBox(m["detail-top"]!, m.detail!, "detail-top matches detail");
  });

  // 7. Declarative SSR (renderScaffold) upgrade delta === 0.00px in LTR / dir="rtl" / css-rtl
  for (const dir of DIRECTIONS) {
    for (const layout of ["list-detail", "supporting-pane", "split-pane"] as const) {
      const [p1, p2] = layout === "list-detail" ? ["list", "detail"] : layout === "supporting-pane" ? ["main", "supporting"] : ["primary", "secondary"];
      await runRow(`SSR upgrade delta (${layout}, ${dir})`, async () => {
        const ssr = renderScaffold({ layout, "pane-bars": `${p1}-top ${p2}-top` },
          `<div slot="${p1}-top" class="bar">T1</div><div slot="${p1}" class="pane-content">P1</div>` +
          `<div slot="${p2}-top" class="bar">T2</div><div slot="${p2}" class="pane-content">P2</div>`,
        );
        await loadPage(page, wrapHtml(dir, ssr), 1000);
        await settle(page);
        const before = await measureElement(page, [p1, p2]);
        sameInlineBox(before[`${p1}-top`]!, before[p1]!, `SSR before ${p1}-top`);
        sameInlineBox(before[`${p2}-top`]!, before[p2]!, `SSR before ${p2}-top`);

        await page.evaluate(() => {
          const { defineScaffold, registerStyles } = (window as unknown as { __scaffoldTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void } }).__scaffoldTest;
          registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent! });
          defineScaffold();
        });
        await settle(page);
        const after = await measureElement(page, [p1, p2]);
        for (const k of [p1, p2, `${p1}-top`, `${p2}-top`]) {
          assert(before[k] && after[k], `missing box for ${k}`);
          for (const prop of ["left", "right", "top", "bottom", "width", "height"] as const) {
            const delta = Math.abs(before[k]![prop] - after[k]![prop]);
            recordDelta(delta, `${engineName} ssr ${layout} ${dir} ${k}.${prop}`);
            assert(delta <= TOL, `SSR upgrade shift on ${k}.${prop}: ${delta.toFixed(2)}px`);
          }
        }
      });
    }
  }

  // 8. Hand-written pre-upgrade CSS (no DSD) upgrade delta in LTR / dir="rtl" / css-rtl
  for (const dir of DIRECTIONS) {
    await runRow(`pre-upgrade list-detail upgrade delta (${dir})`, async () => {
      const markup = `<m-scaffold layout="list-detail">
        <div slot="list-top" class="bar">List Top</div>
        <div slot="list" class="pane-content">List</div>
        <div slot="detail-top" class="bar">Detail Top</div>
        <div slot="detail" class="pane-content">Detail</div>
      </m-scaffold>`;
      await loadPage(page, wrapHtml(dir, markup), 1000);
      await settle(page);
      const before = await measureElement(page, ["list", "detail"]);
      sameInlineBox(before["list-top"]!, before.list!, `preupgrade before list-top (${dir})`);
      sameInlineBox(before["detail-top"]!, before.detail!, `preupgrade before detail-top (${dir})`);
      close(before["list-top"]!.bottom, before.list!.top, `preupgrade list-top above list (${dir})`);
      close(before["detail-top"]!.bottom, before.detail!.top, `preupgrade detail-top above detail (${dir})`);

      await page.evaluate(() => {
        const { defineScaffold, registerStyles } = (window as unknown as { __scaffoldTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void } }).__scaffoldTest;
        registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent! });
        defineScaffold();
      });
      await settle(page);
      const after = await measureElement(page, ["list", "detail"]);
      for (const k of ["list", "detail", "list-top", "detail-top"]) {
        assert(before[k] && after[k], `missing pre-upgrade box for ${k}`);
        for (const prop of ["left", "right", "top", "bottom", "width", "height"] as const) {
          const delta = Math.abs(before[k]![prop] - after[k]![prop]);
          recordDelta(delta, `${engineName} preupgrade list-detail ${dir} ${k}.${prop}`);
          assert(delta <= TOL, `pre-upgrade shift on ${k}.${prop}: ${delta.toFixed(2)}px`);
        }
      }
    });
  }

  // 9. Condition 4: default scaffold byte-identity (DOM + geometry + scrollTop)
  await runRow("default scaffold without pane bars is byte-identical in DOM and geometry", async () => {
    await loadPage(page, wrapHtml("ltr", ""), 1000);
    const info = await page.evaluate(() => {
      const { createScaffold } = (window as unknown as { __scaffoldTest: { createScaffold: (c: Record<string, unknown>) => { element: HTMLElement } } }).__scaffoldTest;
      const list = Object.assign(document.createElement("div"), { className: "tall-content", textContent: "L" });
      const detail = Object.assign(document.createElement("div"), { className: "pane-content", textContent: "D" });
      const sc = createScaffold({ layout: "list-detail", container: document.getElementById("host"), panes: { list, detail } });
      const cell = sc.element.querySelector(".mtrl-scaffold__pane--list") as HTMLElement;
      cell.scrollTop = 200;
      const grid = sc.element.querySelector(".mtrl-scaffold__grid") as HTMLElement;
      return {
        paneBarsCount: sc.element.querySelectorAll(".mtrl-scaffold__pane-bar").length,
        gridChildren: [...grid.children].map((c) => c.className),
        scrollTop: Math.round(cell.scrollTop),
        gridRect: grid.getBoundingClientRect().toJSON(),
        listRect: cell.getBoundingClientRect().toJSON(),
        detailRect: sc.element.querySelector(".mtrl-scaffold__pane--detail")!.getBoundingClientRect().toJSON(),
      };
    });
    assert.equal(info.paneBarsCount, 0, "default factory scaffold must have 0 pane-bar nodes");
    assert.deepEqual(info.gridChildren, [
      "mtrl-scaffold__state",
      "mtrl-scaffold__pane mtrl-scaffold__pane--list",
      "mtrl-scaffold__pane mtrl-scaffold__pane--detail",
    ], "default factory grid children unchanged");
    assert.equal(info.scrollTop, 200, "default pane scrollTop works");
    close(info.listRect.top, info.gridRect.top, "default list top === grid top");
    close(info.listRect.height, info.gridRect.height, "default list height === grid height");
    close(info.listRect.width, 360, "default list width 360");
    close(info.detailRect.top, info.gridRect.top, "default detail top === grid top");
    close(info.detailRect.height, info.gridRect.height, "default detail height === grid height");
  });

  // 10. Finding 1: tab order stays grouped (top -> pane -> bottom) after supporting-position swap (both directions, factory + element)
  for (const dir of DIRECTIONS) {
    await runRow(`supporting-pane tab order after side swap (${dir})`, async () => {
      // 10a. Element mode
      const markup = `<m-scaffold layout="supporting-pane" supporting-position="trailing">
        <div slot="main-top" class="bar"><button id="mt">MT</button></div>
        <div slot="main" class="pane-content"><button id="mp">MP</button></div>
        <div slot="main-bottom" class="bar-bottom"><button id="mb">MB</button></div>
        <div slot="supporting-top" class="bar"><button id="st">ST</button></div>
        <div slot="supporting" class="pane-content"><button id="sp">SP</button></div>
        <div slot="supporting-bottom" class="bar-bottom"><button id="sb">SB</button></div>
      </m-scaffold>`;
      await loadPage(page, wrapHtml(dir, markup), 1000);
      await page.evaluate(() => {
        const { defineScaffold, registerStyles } = (window as unknown as { __scaffoldTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void } }).__scaffoldTest;
        registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent! });
        defineScaffold();
      });
      await settle(page);

      const collectTabOrder = async (count: number): Promise<string[]> => {
        await page.evaluate(() => {
          let sentinel = document.getElementById("tab-start") as HTMLButtonElement | null;
          if (!sentinel) {
            sentinel = document.createElement("button");
            sentinel.id = "tab-start";
            sentinel.textContent = "Start";
            document.body.prepend(sentinel);
          }
          sentinel.focus();
        });
        const order: string[] = [];
        for (let i = 0; i < count; i++) {
          await page.keyboard.press(TAB_KEY);
          const id = await page.evaluate(() => document.activeElement?.id ?? "");
          if (id) order.push(id);
        }
        return order;
      };

      // Swap trailing -> leading
      await page.evaluate(() => { document.querySelector("m-scaffold")!.setAttribute("supporting-position", "leading"); });
      await settle(page);
      assert.deepEqual(await collectTabOrder(6), ["st", "sp", "sb", "mt", "mp", "mb"], `element leading tab order (${dir})`);

      // Swap leading -> trailing
      await page.evaluate(() => { document.querySelector("m-scaffold")!.setAttribute("supporting-position", "trailing"); });
      await settle(page);
      assert.deepEqual(await collectTabOrder(6), ["mt", "mp", "mb", "st", "sp", "sb"], `element trailing tab order (${dir})`);

      // 10b. Factory mode
      await loadPage(page, wrapHtml(dir, ""), 1000);
      await page.evaluate(() => {
        const { createScaffold } = (window as unknown as { __scaffoldTest: { createScaffold: (c: Record<string, unknown>) => { setPaneBar: PaneBarSetter } } }).__scaffoldTest;
        const make = (cls: string, id: string) => {
          const d = document.createElement("div");
          d.className = cls;
          const b = document.createElement("button");
          b.id = id;
          b.textContent = id;
          d.append(b);
          return d;
        };
        const scaffold = createScaffold({
          layout: "supporting-pane",
          supportingPosition: "trailing",
          container: document.getElementById("host"),
          panes: { main: make("pane-content", "fmp"), supporting: make("pane-content", "fsp") },
          paneBars: ["main-top", "main-bottom", "supporting-top", "supporting-bottom"],
        });
        (window as unknown as { __sc: unknown }).__sc = scaffold;
        scaffold.setPaneBar("main", "top", make("bar", "fmt"));
        scaffold.setPaneBar("main", "bottom", make("bar-bottom", "fmb"));
        scaffold.setPaneBar("supporting", "top", make("bar", "fst"));
        scaffold.setPaneBar("supporting", "bottom", make("bar-bottom", "fsb"));
      });
      await settle(page);
      await page.evaluate(() => { (window as unknown as { __sc: { setSupportingPosition: (s: string) => void } }).__sc.setSupportingPosition("leading"); });
      await settle(page);
      assert.deepEqual(await collectTabOrder(6), ["fst", "fsp", "fsb", "fmt", "fmp", "fmb"], `factory leading tab order (${dir})`);

      await page.evaluate(() => { (window as unknown as { __sc: { setSupportingPosition: (s: string) => void } }).__sc.setSupportingPosition("trailing"); });
      await settle(page);
      assert.deepEqual(await collectTabOrder(6), ["fmt", "fmp", "fmb", "fst", "fsp", "fsb"], `factory trailing tab order (${dir})`);
    });
  }

  // 11. Finding 2: hand-written pre-upgrade CSS for supporting-pane (trailing & leading) and split-pane (with & without full-width top bar)
  for (const dir of DIRECTIONS) {
    for (const fullTop of [false, true]) {
      const topHtml = fullTop ? `<div slot="top" class="full-top">Full Top</div>` : "";
      for (const side of ["trailing", "leading"] as const) {
        await runRow(`pre-upgrade supporting-pane ${side} fullTop=${fullTop} (${dir})`, async () => {
          const markup = `<m-scaffold layout="supporting-pane" supporting-position="${side}">
            ${topHtml}
            <div slot="main-top" class="bar">MT</div>
            <div slot="main" class="pane-content">M</div>
            <div slot="main-bottom" class="bar-bottom">MB</div>
            <div slot="supporting-top" class="bar">ST</div>
            <div slot="supporting" class="pane-content">S</div>
            <div slot="supporting-bottom" class="bar-bottom">SB</div>
          </m-scaffold>`;
          await loadPage(page, wrapHtml(dir, markup), 1000);
          await settle(page);
          const before = await measureElement(page, ["main", "supporting"]);
          sameInlineBox(before["main-top"]!, before.main!, `pre supporting ${side} main-top`);
          sameInlineBox(before["main-bottom"]!, before.main!, `pre supporting ${side} main-bottom`);
          sameInlineBox(before["supporting-top"]!, before.supporting!, `pre supporting ${side} supporting-top`);
          sameInlineBox(before["supporting-bottom"]!, before.supporting!, `pre supporting ${side} supporting-bottom`);

          await page.evaluate(() => {
            const { defineScaffold, registerStyles } = (window as unknown as { __scaffoldTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void } }).__scaffoldTest;
            registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent! });
            defineScaffold();
          });
          await settle(page);
          const after = await measureElement(page, ["main", "supporting"]);
          for (const k of ["main", "supporting", "main-top", "main-bottom", "supporting-top", "supporting-bottom"]) {
            assert(before[k] && after[k], `missing box for ${k}`);
            for (const prop of ["left", "right", "top", "bottom", "width", "height"] as const) {
              const delta = Math.abs(before[k]![prop] - after[k]![prop]);
              recordDelta(delta, `${engineName} preupgrade supporting-${side} fullTop=${fullTop} ${dir} ${k}.${prop}`);
              assert(delta <= TOL, `pre-upgrade supporting-${side} shift on ${k}.${prop}: ${delta.toFixed(2)}px`);
            }
          }
        });
      }

      await runRow(`pre-upgrade split-pane fullTop=${fullTop} (${dir})`, async () => {
        const markup = `<m-scaffold layout="split-pane">
          ${topHtml}
          <div slot="primary-top" class="bar">PT</div>
          <div slot="primary" class="pane-content">P</div>
          <div slot="primary-bottom" class="bar-bottom">PB</div>
          <div slot="secondary-top" class="bar">ST</div>
          <div slot="secondary" class="pane-content">S</div>
          <div slot="secondary-bottom" class="bar-bottom">SB</div>
        </m-scaffold>`;
        await loadPage(page, wrapHtml(dir, markup), 1000);
        await settle(page);
        const before = await measureElement(page, ["primary", "secondary"]);
        sameInlineBox(before["primary-top"]!, before.primary!, `pre split primary-top`);
        sameInlineBox(before["primary-bottom"]!, before.primary!, `pre split primary-bottom`);
        sameInlineBox(before["secondary-top"]!, before.secondary!, `pre split secondary-top`);
        sameInlineBox(before["secondary-bottom"]!, before.secondary!, `pre split secondary-bottom`);

        await page.evaluate(() => {
          const { defineScaffold, registerStyles } = (window as unknown as { __scaffoldTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void } }).__scaffoldTest;
          registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent! });
          defineScaffold();
        });
        await settle(page);
        const after = await measureElement(page, ["primary", "secondary"]);
        for (const k of ["primary", "secondary", "primary-top", "primary-bottom", "secondary-top", "secondary-bottom"]) {
          assert(before[k] && after[k], `missing box for ${k}`);
          for (const prop of ["left", "right", "top", "bottom", "width", "height"] as const) {
            const delta = Math.abs(before[k]![prop] - after[k]![prop]);
            recordDelta(delta, `${engineName} preupgrade split fullTop=${fullTop} ${dir} ${k}.${prop}`);
            assert(delta <= TOL, `pre-upgrade split shift on ${k}.${prop}: ${delta.toFixed(2)}px`);
          }
        }
      });
    }
  }

  // 12. Finding 3: pane-local top app bars must not create duplicate banner landmarks (factory + element)
  await runRow("pane-local top app bars do not duplicate banner landmarks (factory + element)", async () => {
    // 12a. Factory mode
    await loadPage(page, wrapHtml("ltr", ""), 1000);
    const factoryBanners = await page.evaluate(() => {
      const { createScaffold, createTopAppBar } = (window as unknown as {
        __scaffoldTest: {
          createScaffold: (c: Record<string, unknown>) => { setPaneBar: PaneBarSetter; element: HTMLElement };
          createTopAppBar: (c: Record<string, unknown>) => { element: HTMLElement };
        };
      }).__scaffoldTest;
      const pane = (t: string) => Object.assign(document.createElement("div"), { className: "pane-content", textContent: t });
      const sc = createScaffold({
        layout: "list-detail",
        container: document.getElementById("host"),
        top: createTopAppBar({ title: "Document Bar" }).element,
        panes: { list: pane("List"), detail: pane("Detail") },
        paneBars: ["list-top", "detail-top"],
      });
      sc.setPaneBar("list", "top", createTopAppBar({ title: "List Bar" }).element);
      sc.setPaneBar("detail", "top", createTopAppBar({ title: "Detail Bar" }).element);
      const banners = [...sc.element.querySelectorAll('[role="banner"]')];
      const paneBarRoles = [...sc.element.querySelectorAll(".mtrl-scaffold__pane-bar .mtrl-top-app-bar")].map((el) => el.getAttribute("role"));
      return { bannerCount: banners.length, paneBarRoles };
    });
    assert.equal(factoryBanners.bannerCount, 1, `factory: expected exactly 1 banner landmark, got ${factoryBanners.bannerCount}`);
    assert.deepEqual(factoryBanners.paneBarRoles, ["group", "group"], `factory: pane-local top app bars must have role="group", got ${JSON.stringify(factoryBanners.paneBarRoles)}`);

    // 12b. Element mode
    const markup = `<m-scaffold layout="list-detail">
      <m-app-bar slot="top" title="Document Bar"></m-app-bar>
      <m-app-bar slot="list-top" title="List Bar"></m-app-bar>
      <div slot="list" class="pane-content">List</div>
      <m-app-bar slot="detail-top" title="Detail Bar"></m-app-bar>
      <div slot="detail" class="pane-content">Detail</div>
    </m-scaffold>`;
    await loadPage(page, wrapHtml("ltr", markup), 1000);
    await page.evaluate(() => {
      const { defineScaffold, defineAppBar, registerStyles } = (window as unknown as {
        __scaffoldTest: { defineScaffold: () => void; defineAppBar: () => void; registerStyles: (s: Record<string, string>) => void };
      }).__scaffoldTest;
      registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent!, "top-app-bar": "" });
      defineAppBar();
      defineScaffold();
    });
    await settle(page);
    const elBanners = await page.evaluate(() => {
      const bars = [...document.querySelectorAll("m-app-bar")];
      const roles = bars.map((bar) => ({
        slot: bar.getAttribute("slot"),
        role: bar.shadowRoot?.querySelector(".mtrl-top-app-bar")?.getAttribute("role") ?? null,
      }));
      return {
        bannerCount: roles.filter((r) => r.role === "banner").length,
        roles,
      };
    });
    assert.equal(elBanners.bannerCount, 1, `element: expected exactly 1 banner landmark, got ${JSON.stringify(elBanners.roles)}`);
    assert.equal(elBanners.roles.find((r) => r.slot === "top")?.role, "banner", "full-width top app bar keeps role=banner");
    assert.equal(elBanners.roles.find((r) => r.slot === "list-top")?.role, "group", "list-top app bar demoted to role=group");
    assert.equal(elBanners.roles.find((r) => r.slot === "detail-top")?.role, "group", "detail-top app bar demoted to role=group");
  });

  // 13. Finding 4: default custom element and SSR emit zero unused pane-bar nodes (byte-identical)
  await runRow("default element and SSR emit zero unused pane-bar wrappers or slots", async () => {
    const ssr = renderScaffold({ layout: "list-detail" }, '<div slot="list">List</div><div slot="detail">Detail</div>');
    const ssrTree = ssr.slice(ssr.indexOf("</style>") + "</style>".length, ssr.indexOf("</template>"));
    assert(!ssrTree.includes("mtrl-scaffold__pane-bar"), "default SSR tree must not contain unused pane-bar wrappers");
    assert(!ssrTree.includes('name="list-top"'), "default SSR tree must not contain unused list-top slot");
    assert(!ssrTree.includes('name="detail-top"'), "default SSR tree must not contain unused detail-top slot");

    const markup = `<m-scaffold layout="list-detail">
      <div slot="list" class="pane-content">List</div>
      <div slot="detail" class="pane-content">Detail</div>
    </m-scaffold>`;
    await loadPage(page, wrapHtml("ltr", markup), 1000);
    await page.evaluate(() => {
      const { defineScaffold, registerStyles } = (window as unknown as { __scaffoldTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void } }).__scaffoldTest;
      registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent! });
      defineScaffold();
    });
    await settle(page);
    const elInfo = await page.evaluate(() => {
      const sr = document.querySelector("m-scaffold")!.shadowRoot!;
      const grid = sr.querySelector(".mtrl-scaffold__grid")!;
      return {
        paneBars: sr.querySelectorAll(".mtrl-scaffold__pane-bar").length,
        slots: [...sr.querySelectorAll("slot")].map((s) => s.getAttribute("name")),
        gridChildren: [...grid.children].map((c) => c.className),
      };
    });
    assert.equal(elInfo.paneBars, 0, `default element must have 0 pane-bar nodes, got ${elInfo.paneBars}`);
    assert.deepEqual(elInfo.slots, ["leading", "top", "top-rail", "list", "detail", "trailing", "bottom-rail", "bottom"], `default element slots changed: ${JSON.stringify(elInfo.slots)}`);
    assert.deepEqual(elInfo.gridChildren, [
      "mtrl-scaffold__state",
      "mtrl-scaffold__pane mtrl-scaffold__pane--list",
      "mtrl-scaffold__pane mtrl-scaffold__pane--detail",
    ], "default element grid children unchanged");
  });

  // 14. Round 2, finding 1: a slot attribute change on a direct child is observed, both ways.
  await runRow("slot attribute change moves a connected bar into a pane and back", async () => {
    const markup = `<m-scaffold layout="list-detail">
      <div slot="top" class="bar" role="banner">Bar</div>
      <div slot="list" class="pane-content">List</div>
      <div slot="detail" class="pane-content">Detail</div>
    </m-scaffold>`;
    await loadPage(page, wrapHtml("ltr", markup), 1000);
    await page.evaluate(() => {
      const { defineScaffold, registerStyles } = (window as unknown as { __scaffoldTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void } }).__scaffoldTest;
      registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent! });
      defineScaffold();
    });
    await settle(page);
    const state = (): Promise<{ width: number; toListTop: boolean; toTop: boolean; listTopWrapper: boolean }> => page.evaluate(() => {
      const host = document.querySelector("m-scaffold") as HTMLElement;
      const sr = host.shadowRoot!;
      const bar = document.querySelector(".bar[role]") as HTMLElement;
      const assignedTo = (name: string): boolean => {
        const slot = sr.querySelector(`slot[name="${name}"]`) as HTMLSlotElement | null;
        return !!slot && slot.assignedNodes().includes(bar);
      };
      return {
        width: Math.round(bar.getBoundingClientRect().width),
        toListTop: assignedTo("list-top"),
        toTop: assignedTo("top"),
        listTopWrapper: !!sr.querySelector(".mtrl-scaffold__pane-bar--top.mtrl-scaffold__pane-bar--list"),
      };
    });
    const initial = await state();
    assert(initial.toTop && initial.width > 0, `connected top bar must start assigned and visible in top: ${JSON.stringify(initial)}`);
    await page.evaluate(() => document.querySelector(".bar[role]")!.setAttribute("slot", "list-top"));
    await settle(page);
    const inPane = await state();
    assert.equal(inPane.listTopWrapper, true, `a slot change to list-top must mount its pane wrapper: ${JSON.stringify(inPane)}`);
    assert(inPane.toListTop && inPane.width > 0, `the bar must be assigned and visible in list-top: ${JSON.stringify(inPane)}`);
    await page.evaluate(() => document.querySelector(".bar[role]")!.setAttribute("slot", "top"));
    await settle(page);
    const back = await state();
    assert.equal(back.listTopWrapper, false, `moving back to top must remove the pane wrapper: ${JSON.stringify(back)}`);
    assert(back.toTop && back.width > 0, `the bar must be assigned and visible in top again: ${JSON.stringify(back)}`);
  });

  // 15. Round 2, finding 2: a bar leaving a pane region gets its banner role back, one banner in every state.
  await runRow("a bar moved out of a pane region regains its banner role (factory + element)", async () => {
    const markup = `<m-scaffold layout="list-detail">
      <m-app-bar slot="list-top" title="Bar"></m-app-bar>
      <div slot="list" class="pane-content">List</div>
      <div slot="detail" class="pane-content">Detail</div>
    </m-scaffold>`;
    await loadPage(page, wrapHtml("ltr", markup), 1000);
    await page.evaluate(() => {
      const { defineScaffold, defineAppBar, registerStyles } = (window as unknown as {
        __scaffoldTest: { defineScaffold: () => void; defineAppBar: () => void; registerStyles: (s: Record<string, string>) => void };
      }).__scaffoldTest;
      registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent!, "top-app-bar": "" });
      defineAppBar();
      defineScaffold();
    });
    await settle(page);
    const elementRole = (): Promise<{ role: string | null; banners: number }> => page.evaluate(() => {
      const bar = document.querySelector("m-app-bar")!;
      const role = bar.shadowRoot?.querySelector(".mtrl-top-app-bar")?.getAttribute("role") ?? bar.getAttribute("role");
      const banners = [...document.querySelectorAll("m-app-bar")].filter((item) =>
        (item.shadowRoot?.querySelector(".mtrl-top-app-bar")?.getAttribute("role") ?? item.getAttribute("role")) === "banner").length;
      return { role: role ?? null, banners };
    });
    const demoted = await elementRole();
    assert.equal(demoted.role, "group", `a pane-local bar must start demoted: ${JSON.stringify(demoted)}`);
    await page.evaluate(() => document.querySelector("m-app-bar")!.setAttribute("slot", "top"));
    await settle(page);
    const restored = await elementRole();
    assert.equal(restored.role, "banner", `a bar moved back to top must regain role=banner: ${JSON.stringify(restored)}`);
    assert.equal(restored.banners, 1, `element: exactly one banner after the move, got ${JSON.stringify(restored)}`);
    await page.evaluate(() => document.querySelector("m-app-bar")!.setAttribute("slot", "list-top"));
    await settle(page);
    const again = await elementRole();
    assert.equal(again.role, "group", `moving back into the pane must demote again: ${JSON.stringify(again)}`);
    assert.equal(again.banners, 0, `element: no banner while the only bar is pane-local, got ${JSON.stringify(again)}`);

    await loadPage(page, wrapHtml("ltr", ""), 1000);
    const factory = await page.evaluate(() => {
      const { createScaffold, createTopAppBar } = (window as unknown as {
        __scaffoldTest: {
          createScaffold: (c: Record<string, unknown>) => { element: HTMLElement; setPaneBar: (p: string, e: string, n: HTMLElement | null) => void; setRegion: (r: string, n: HTMLElement) => void };
          createTopAppBar: (c: Record<string, unknown>) => { element: HTMLElement };
        };
      }).__scaffoldTest;
      const pane = (text: string) => Object.assign(document.createElement("div"), { className: "pane-content", textContent: text });
      const bar = createTopAppBar({ title: "Bar" }).element;
      const sc = createScaffold({
        layout: "list-detail",
        container: document.getElementById("host"),
        panes: { list: pane("List"), detail: pane("Detail") },
        paneBars: ["list-top"],
      });
      sc.setPaneBar("list", "top", bar);
      const role = () => (bar as HTMLElement).getAttribute("role");
      const banners = () => [...sc.element.querySelectorAll('[role="banner"]')].length;
      const states: Record<string, { role: string | null; banners: number }> = {};
      states.paneLocal = { role: role(), banners: banners() };
      sc.setPaneBar("list", "top", null);
      sc.setRegion("top", bar);
      states.region = { role: role(), banners: banners() };
      sc.setPaneBar("list", "top", bar);
      states.paneAgain = { role: role(), banners: banners() };
      return states;
    });
    assert.equal(factory.paneLocal.role, "group", `factory: pane-local bar starts demoted: ${JSON.stringify(factory.paneLocal)}`);
    assert.equal(factory.region.role, "banner", `factory: a bar moved to the top region must regain role=banner: ${JSON.stringify(factory.region)}`);
    assert.equal(factory.region.banners, 1, `factory: exactly one banner after the move, got ${JSON.stringify(factory.region)}`);
    assert.equal(factory.paneAgain.role, "group", `factory: moving it back into the pane demotes again: ${JSON.stringify(factory.paneAgain)}`);
    assert.equal(factory.paneAgain.banners, 0, `factory: no banner while the only bar is pane-local, got ${JSON.stringify(factory.paneAgain)}`);
  });

  // 16. Round 2, finding 3: the server scan reads direct children's slot attribute only.
  await runRow("server uses only declared pane-bar slots", async () => {
    const markup = '<div SLOT="list-top">Direct</div><div><span slot="detail-top">Nested</span></div>';
    const slots = (declaration?: string): string[] => {
      const html = renderScaffold({ "pane-bars": declaration }, markup);
      const root = html.slice(html.indexOf("</style>"), html.indexOf("</template>"));
      return [...root.matchAll(/name="([a-z]+-(?:top|bottom))"/g)].map((match) => match[1]!);
    };
    assert.deepEqual(slots(), []);
    assert.deepEqual(slots(" list-top\tlist-top\n detail-bottom feed-top bogus "), ["list-top", "detail-bottom"]);
  });

  // 18. Round 4, finding 1: a bar that leaves the scaffold regains its banner role.
  await runRow("a bar that leaves the scaffold regains its banner role", async () => {
    const markup = `<m-scaffold layout="list-detail">
      <m-app-bar slot="top" title="Bar"></m-app-bar>
      <div slot="list" class="pane-content">List</div>
      <div slot="detail" class="pane-content">Detail</div>
    </m-scaffold>`;
    await loadPage(page, wrapHtml("ltr", markup), 1000);
    await page.evaluate(() => {
      const { defineScaffold, defineAppBar, registerStyles } = (window as unknown as {
        __scaffoldTest: { defineScaffold: () => void; defineAppBar: () => void; registerStyles: (s: Record<string, string>) => void };
      }).__scaffoldTest;
      registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent!, "top-app-bar": "" });
      defineAppBar();
      defineScaffold();
    });
    await settle(page);
    const read = (): Promise<{ role: string | null; banners: number }> => page.evaluate(() => {
      const bar = document.querySelector("m-app-bar")!;
      const role = bar.shadowRoot?.querySelector(".mtrl-top-app-bar")?.getAttribute("role") ?? bar.getAttribute("role");
      const banners = [...document.querySelectorAll("m-app-bar")].filter((item) =>
        (item.shadowRoot?.querySelector(".mtrl-top-app-bar")?.getAttribute("role") ?? item.getAttribute("role")) === "banner").length;
      return { role: role ?? null, banners };
    });
    assert.deepEqual(await read(), { role: "banner", banners: 1 }, "the top bar starts as the page banner");
    await page.evaluate(() => document.querySelector("m-app-bar")!.setAttribute("slot", "list-top"));
    await settle(page);
    assert.deepEqual(await read(), { role: "group", banners: 0 }, "pane-local it is demoted");
    await page.evaluate(() => { document.body.append(document.querySelector("m-app-bar")!); });
    await settle(page);
    assert.deepEqual(await read(), { role: "banner", banners: 1 }, "a bar moved out of the scaffold regains its banner role");

    await loadPage(page, wrapHtml("ltr", ""), 1000);
    const factory = await page.evaluate(() => {
      const { createScaffold, createTopAppBar } = (window as unknown as {
        __scaffoldTest: {
          createScaffold: (c: Record<string, unknown>) => { element: HTMLElement; setPaneBar: (p: string, e: string, n: HTMLElement | null) => void };
          createTopAppBar: (c: Record<string, unknown>) => { element: HTMLElement };
        };
      }).__scaffoldTest;
      const pane = (text: string) => Object.assign(document.createElement("div"), { className: "pane-content", textContent: text });
      const bar = createTopAppBar({ title: "Bar" }).element;
      const sc = createScaffold({
        layout: "list-detail",
        container: document.getElementById("host"),
        panes: { list: pane("List"), detail: pane("Detail") },
        paneBars: ["list-top"],
      });
      sc.setPaneBar("list", "top", bar);
      sc.setPaneBar("list", "top", null);
      document.body.append(bar);
      return { role: bar.getAttribute("role"), banners: [...document.querySelectorAll('[role="banner"]')].length };
    });
    assert.equal(factory.role, "banner", `factory: a removed pane bar regains role=banner: ${JSON.stringify(factory)}`);
    assert.equal(factory.banners >= 1, true, `factory: at least one banner on the page: ${JSON.stringify(factory)}`);
  });

  // 19. Round 4, finding 2: an unassigned server wrapper costs no pixels.
  await runRow("an unassigned server wrapper costs no pixels", async () => {
    const extra = renderScaffold({ layout: "list-detail" }, '<div slot="list">List</div><div slot="detail">Detail</div><div><span slot="list-top"></span></div>');
    const control = renderScaffold({ layout: "list-detail" }, '<div slot="list">List</div><div slot="detail">Detail</div>');
    type Boxes = { list: number[] | null; detail: number[] | null; bar: number[] | null };
    const measure = async (html: string): Promise<Boxes> => {
      await loadPage(page, wrapHtml("ltr", html, false), 1000);
      const boxes = await page.evaluate(() => {
        const host = document.querySelector("m-scaffold") as HTMLElement;
        const root = host.shadowRoot!;
        const box = (selector: string): number[] | null => {
          const node = root.querySelector(selector);
          if (!node) return null;
          const rect = node.getBoundingClientRect();
          return [rect.x, rect.y, rect.width, rect.height].map((v) => Math.round(v * 100) / 100);
        };
        return {
          list: box(".mtrl-scaffold__pane--list"),
          detail: box(".mtrl-scaffold__pane--detail"),
          bar: box(".mtrl-scaffold__pane-bar--top.mtrl-scaffold__pane-bar--list"),
        };
      });
      return boxes as Boxes;
    };
    const withExtra = await measure(extra);
    const withoutExtra = await measure(control);
    const near = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
    console.log(`${engineName} | empty-wrapper geometry | extra ${JSON.stringify(withExtra)} | control ${JSON.stringify(withoutExtra)}`);
    assert(near(withExtra.list, withoutExtra.list), `an empty wrapper leaves the pane where it was pre-define: ${JSON.stringify({ withExtra, withoutExtra })}`);
    assert(near(withExtra.detail, withoutExtra.detail), `an empty wrapper leaves the detail pane where it was pre-define: ${JSON.stringify({ withExtra, withoutExtra })}`);
    if (withExtra.bar !== null) {
      // The row spans the pane's column and takes no height of its own.
      assert.equal(withExtra.bar[3], 0, `an unassigned wrapper has no height: ${JSON.stringify(withExtra.bar)}`);
    }
  });

  // 20. Round 4, finding 3: the generic entry writes the same scaffold as renderScaffold.
  await runRow("the generic entry renders the same scaffold, pane bar assigned before define", async () => {
    const fixture = '<div slot="top" class="full-top">Full Top</div><div slot="list-top" class="bar">List Top</div><div slot="list" class="pane-content">List</div><div slot="detail" class="pane-content">Detail</div>';
    const { JSDOM } = await import("jsdom");
    const realm = new JSDOM("<!doctype html>");
    const restore = installGlobals({ DOMParser: realm.window.DOMParser });
    let generic: string;
    try {
      generic = renderElement("m-scaffold", { "pane-bars": "list-top" }, fixture);
    } finally {
      restore();
    }
    const direct = renderScaffold({ "pane-bars": "list-top" }, fixture);
    assert.equal(generic, direct, "renderElement and renderScaffold must write the same markup for the same children");
    await loadPage(page, wrapHtml("ltr", generic, false), 1000);
    const before = await page.evaluate(() => {
      const bar = document.querySelector(".bar") as HTMLElement | null;
      const rect = bar?.getBoundingClientRect();
      return rect ? [Math.round(rect.width), Math.round(rect.height)] : null;
    });
    assert.deepEqual(before, [360, 56], `the pane bar is assigned before define: ${JSON.stringify(before)}`);
  });

  // 21. Round 4, finding 4: pane-bar changes keep the same ruler object.
  await runRow("pane-bar changes keep the same ruler object", async () => {
    const markup = `<m-scaffold layout="list-detail" measure-rulers>
      <div slot="top" class="full-top">Full Top</div>
      <div slot="list" class="pane-content">List</div>
      <div slot="detail" class="pane-content">Detail</div>
    </m-scaffold>`;
    await loadPage(page, wrapHtml("ltr", markup), 1000);
    await page.evaluate(() => {
      const { defineScaffold, registerStyles } = (window as unknown as { __scaffoldTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void } }).__scaffoldTest;
      registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent! });
      defineScaffold();
    });
    await settle(page);
    await page.waitForTimeout(120);
    const identities = await page.evaluate(async () => {
      const host = document.querySelector("m-scaffold") as HTMLElement & { rulers?: unknown };
      const before = host.rulers;
      const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const bar = document.createElement("div");
      bar.className = "bar";
      bar.setAttribute("slot", "list-top");
      bar.textContent = "List Top";
      host.append(bar);
      await frame();
      await new Promise<void>((resolve) => setTimeout(resolve, 120));
      const added = host.rulers;
      bar.remove();
      await frame();
      await new Promise<void>((resolve) => setTimeout(resolve, 120));
      const removed = host.rulers;
      return { addedSame: added === before, removedSame: removed === before };
    });
    assert.equal(identities.addedSame, true, `adding a pane bar must keep the ruler object: ${JSON.stringify(identities)}`);
    assert.equal(identities.removedSame, true, `removing a pane bar must keep the ruler object: ${JSON.stringify(identities)}`);

    await loadPage(page, wrapHtml("ltr", ""), 1000);
    const factory = await page.evaluate(async () => {
      const { createScaffold, createTopAppBar } = (window as unknown as {
        __scaffoldTest: {
          createScaffold: (c: Record<string, unknown>) => { element: HTMLElement; setPaneBar: (p: string, e: string, n: HTMLElement | null) => void; getRulers: () => unknown };
          createTopAppBar: (c: Record<string, unknown>) => { element: HTMLElement };
        };
      }).__scaffoldTest;
      const pane = (text: string) => Object.assign(document.createElement("div"), { className: "pane-content", textContent: text });
      const sc = createScaffold({
        layout: "list-detail",
        container: document.getElementById("host"),
        panes: { list: pane("List"), detail: pane("Detail") },
        top: createTopAppBar({ title: "Document Bar" }).element,
      });
      const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      await frame();
      await new Promise<void>((resolve) => setTimeout(resolve, 120));
      const before = sc.getRulers();
      sc.setPaneBar("list", "top", createTopAppBar({ title: "List Bar" }).element);
      await frame();
      await new Promise<void>((resolve) => setTimeout(resolve, 120));
      const added = sc.getRulers();
      sc.setPaneBar("list", "top", null);
      await frame();
      await new Promise<void>((resolve) => setTimeout(resolve, 120));
      const removed = sc.getRulers();
      return { addedSame: added === before, removedSame: removed === before };
    });
    assert.equal(factory.addedSame, true, `factory: adding a pane bar must keep the ruler object: ${JSON.stringify(factory)}`);
    assert.equal(factory.removedSame, true, `factory: removing a pane bar must keep the ruler object: ${JSON.stringify(factory)}`);
  });

  // 17. Both features at once: a pane bar present, the rulers getter in use.
  await runRow("pane bars and measured rulers together: bar-top reports the full-width top", async () => {
    const markup = `<m-scaffold layout="list-detail" measure-rulers>
      <div slot="top" class="full-top">Full Top</div>
      <div slot="list-top" class="bar">List Top</div>
      <div slot="list" class="pane-content">List</div>
      <div slot="detail" class="pane-content">Detail</div>
    </m-scaffold>`;
    await loadPage(page, wrapHtml("ltr", markup), 1000);
    await page.evaluate(() => {
      const { defineScaffold, registerStyles } = (window as unknown as { __scaffoldTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void } }).__scaffoldTest;
      registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent! });
      defineScaffold();
    });
    await settle(page);
    await page.waitForTimeout(120);
    const both = await page.evaluate(() => {
      const host = document.querySelector("m-scaffold") as HTMLElement & { rulers?: { barTop: number; barBottom: number; railEdge: number } };
      const sr = host.shadowRoot!;
      const bar = document.querySelector(".bar") as HTMLElement;
      const box = bar.getBoundingClientRect();
      return {
        rulers: host.rulers,
        barWidth: Math.round(box.width),
        barAssigned: !!((sr.querySelector('slot[name="list-top"]') as HTMLSlotElement | null)?.assignedNodes().includes(bar)),
        paneBar: !!sr.querySelector(".mtrl-scaffold__pane-bar--top.mtrl-scaffold__pane-bar--list"),
      };
    });
    assert.equal(both.barAssigned, true, `the pane bar must be assigned in list-top: ${JSON.stringify(both)}`);
    assert.equal(both.paneBar, true, `the list-top wrapper must exist beside the rulers: ${JSON.stringify(both)}`);
    assert(both.barWidth > 0, `the pane bar must keep its width: ${JSON.stringify(both)}`);
    assert(both.rulers !== undefined, "the rulers getter must answer with measure-rulers set");
    assert.equal(Math.round(both.rulers!.barTop), FULL_TOP_H, `bar-top reports the full-width top height, not the pane bar: ${JSON.stringify(both.rulers)}`);
    assert.equal(Math.round(both.rulers!.barBottom), 0, `bar-bottom is 0 with no full-width bottom bar: ${JSON.stringify(both.rulers)}`);

    const snapshot = (): Promise<{ rulers: unknown; barTopVar: string; barBottomVar: string }> => page.evaluate(() => {
      const host = document.querySelector("m-scaffold") as HTMLElement & { rulers?: unknown };
      const root = host.shadowRoot!.querySelector(".mtrl-scaffold") as HTMLElement;
      const style = getComputedStyle(root);
      return {
        rulers: host.rulers,
        barTopVar: style.getPropertyValue("--mtrl-scaffold-bar-top").trim(),
        barBottomVar: style.getPropertyValue("--mtrl-scaffold-bar-bottom").trim(),
      };
    });
    const before = await snapshot();
    await page.evaluate(() => {
      document.querySelector(".bar")!.remove();
    });
    await settle(page);
    await page.waitForTimeout(120);
    const removed = await snapshot();
    assert.deepEqual(removed, before, `removing a pane bar must not change a ruler or its published value: ${JSON.stringify({ before, removed })}`);
    await page.evaluate(() => {
      const host = document.querySelector("m-scaffold")!;
      const bar = document.createElement("div");
      bar.className = "bar";
      bar.setAttribute("slot", "list-top");
      bar.textContent = "List Top";
      host.append(bar);
    });
    await settle(page);
    await page.waitForTimeout(120);
    const added = await snapshot();
    assert.deepEqual(added, before, `adding a pane bar must not change a ruler or its published value: ${JSON.stringify({ before, added })}`);
  });

  // The declared slots are the entire server contract, including an empty
  // declared slot. Distinguish wrapper creation from the browser's assignment.
  const children = '<div slot="list">List</div><div slot="detail">Detail</div>';
  const listBar = '<div slot="list-top" class="bar">List bar</div>';
  const declared = { "pane-bars": "list-top detail-bottom" };
  const defineForProbe = async () => {
    await page.evaluate(() => {
      const test = (window as unknown as {
        __scaffoldTest: { defineScaffold: () => void; registerStyles: (styles: Record<string, string>) => void };
      }).__scaffoldTest;
      test.registerStyles({ scaffold: document.getElementById("scaffold-css")!.textContent! });
      test.defineScaffold();
    });
    await settle(page);
  };
  if (!onlyRow || onlyRow.startsWith("r5-")) {
    for (const dir of DIRECTIONS) {
      await runRow(`r5-opposite-pane ${dir}`, async () => {
        const fixture = children + '<div slot="detail-top" class="bar">Detail bar</div>' +
          '<div slot="detail"><span slot="list-top">Nested content</span></div>';
        await loadPage(page, wrapHtml(dir, renderScaffold({ "pane-bars": "detail-top" }, fixture)), 1000);
        const before = await measureElement(page, ["list", "detail"]);
        await defineForProbe();
        const after = await measureElement(page, ["list", "detail"]);
        assert(before.list && after.list);
        close(before.list.top, after.list.top, "list top");
        close(before.list.height, after.list.height, "list height");
        assert.equal(await page.locator("m-scaffold").evaluate((host) =>
          host.shadowRoot!.querySelector('slot[name="list-top"]') !== null), false);
        assert.equal(after["detail-top"]?.height, BAR_H);
      });

      await runRow(`r5-undeclared ${dir}`, async () => {
        const fixture = children + '<div slot="list-top" class="bar" role="banner">List bar</div>';
        await loadPage(page, wrapHtml(dir, renderScaffold({}, fixture)), 1000);
        const read = () => page.locator(".bar").evaluate((bar) => ({
          slot: bar.assignedSlot?.name ?? null, height: bar.getBoundingClientRect().height, role: bar.getAttribute("role"),
        }));
        const before = await read();
        await defineForProbe();
        assert.deepEqual(await read(), { slot: "list-top", height: BAR_H, role: "group" });
        await page.locator(".bar").evaluate((bar) => document.body.append(bar));
        await settle(page);
        assert.equal(await page.locator('[role="banner"]').count(), 1);
        assert.deepEqual(before, { slot: null, height: 0, role: "banner" });
      });

      await runRow(`r5-banner-element ${dir}`, async () => {
        const bar = '<div slot="list-top" class="bar" role="banner">List bar</div>';
        await loadPage(page, wrapHtml(dir, `<m-scaffold id="a">${children}${bar}</m-scaffold><m-scaffold id="b">${children}</m-scaffold>`), 1000);
        await defineForProbe();
        const role = () => page.locator(".bar").getAttribute("role");
        assert.equal(await role(), "group");
        await page.locator("#b").evaluate((host) => host.append(document.createElement("span")));
        await settle(page);
        const afterOther = await role();
        await page.locator(".bar").evaluate((bar) => document.body.append(bar));
        await settle(page);
        assert.equal(await page.locator('[role="banner"]').count(), 1);
        assert.equal(afterOther, "group", "mutating another scaffold must keep this bar as a group");
      });

      await runRow(`r5-banner-factory ${dir}`, async () => {
        await loadPage(page, wrapHtml(dir, ""), 1000);
        await page.evaluate(() => {
          const { createScaffold } = (window as unknown as {
            __scaffoldTest: { createScaffold: (c: Record<string, unknown>) => {
              setPaneBar: (pane: string, edge: string, element: HTMLElement) => void;
            } };
          }).__scaffoldTest;
          const root = document.querySelector("#host");
          const pane = () => document.createElement("div");
          const a = createScaffold({ container: root, panes: { list: pane(), detail: pane() } });
          const b = createScaffold({ container: root, panes: { list: pane(), detail: pane() } });
          const bar = Object.assign(document.createElement("div"), { className: "bar" });
          bar.setAttribute("role", "banner");
          a.setPaneBar("list", "top", bar);
          b.setPaneBar("list", "top", document.createElement("div"));
        });
        await settle(page);
        assert.equal(await page.locator(".bar").getAttribute("role"), "group");
        await page.locator(".bar").evaluate((bar) => document.body.append(bar));
        await settle(page);
        assert.equal(await page.locator('[role="banner"]').count(), 1, "direct factory move restores the banner");
      });
    }

    // Use the built entries for the framework cases. These props and nodes
    // are intentionally opaque to the server's pane-bar declaration.
    const ssrCases = ["direct", "generic", "react-child", "react-fragment", "react-prop", "vue-child", "vue-fragment", "vue-slot", "solid"] as const;
    for (const kind of ssrCases) {
      for (const dir of DIRECTIONS) {
        await runRow(`r5-ssr-${kind} ${dir}`, async () => {
          const content = children + listBar;
          let html: string;
          if (kind === "direct") html = renderScaffold(declared, content);
          else if (kind === "generic") {
            const { JSDOM } = await import("jsdom");
            const realm = new JSDOM("<!doctype html>");
            const restore = installGlobals({ DOMParser: realm.window.DOMParser });
            try { html = renderElement("m-scaffold", declared, content); }
            finally { restore(); realm.window.close(); }
            assert.equal(html, renderScaffold(declared, content));
          } else {
            const load = (path: string) => import(resolve(root, "dist", path));
            await load("components/scaffold/server.js");
            const props = { paneBars: ["list-top", "detail-bottom"] };
            if (kind.startsWith("react-")) {
              const [{ Scaffold }, { createElement: h, Fragment }, { renderToStaticMarkup }] = await Promise.all([
                load("react/scaffold.js"), import("react"), import("react-dom/server"),
              ]);
              const panes = [h("div", { slot: "list", key: "list" }, "List"), h("div", { slot: "detail", key: "detail" }, "Detail")];
              const bar = h("div", { className: "bar", ...(kind === "react-prop" ? {} : { slot: "list-top" }) }, "List bar");
              const reactProps = { ...props, ...(kind === "react-prop" ? { listTop: bar } : {}) };
              html = renderToStaticMarkup(h(Scaffold, reactProps,
                ...panes, kind === "react-fragment" ? h(Fragment, null, bar) : kind === "react-prop" ? null : bar));
            } else if (kind.startsWith("vue-")) {
              const [{ MScaffold }, { createSSRApp, h, Fragment }, { renderToString }] = await Promise.all([
                load("vue/scaffold.js"), import("vue"), import("@vue/server-renderer"),
              ]);
              const panes = [h("div", { slot: "list" }, "List"), h("div", { slot: "detail" }, "Detail")];
              const bar = h("div", { class: "bar", ...(kind === "vue-slot" ? {} : { slot: "list-top" }) }, "List bar");
              html = await renderToString(createSSRApp({
                render: () => h(MScaffold, props, {
                  default: () => [...panes, ...(kind === "vue-slot" ? [] : [kind === "vue-fragment" ? h(Fragment, null, [bar]) : bar])],
                  ...(kind === "vue-slot" ? { "list-top": () => bar } : {}),
                }),
              }));
            } else {
              const [{ Scaffold }, { createComponent }, { ssr, renderToString }] = await Promise.all([
                load("solid/scaffold.js"), import("solid-js"), import("solid-js/web"),
              ]);
              html = renderToString(() => createComponent(Scaffold, { ...props, children: ssr(content) }));
            }
          }
          await loadPage(page, wrapHtml(dir, html), 1000);
          const read = () => page.locator(".bar").evaluate((bar) => {
            const { width, height } = bar.getBoundingClientRect();
            const host = bar.closest("m-scaffold")!;
            const slots = Array.from(host.shadowRoot!.querySelectorAll<HTMLSlotElement>(".mtrl-scaffold__pane-bar > slot"),
              (slot) => slot.name);
            let slottable = bar;
            while (slottable.parentElement && slottable.parentElement !== host) slottable = slottable.parentElement;
            return { width, height, assigned: slottable.assignedSlot?.name ?? null, slots };
          });
          const before = await read();
          assert.deepEqual(before, { width: 360, height: 56, assigned: "list-top", slots: ["list-top", "detail-bottom"] });
          await defineForProbe();
          assert.deepEqual(await read(), before, "the assigned bar and empty declared row remain after upgrade");
        });
      }
    }
  }

  if (failures.length > 0) {
    console.error(`${engineName}: ${passed} passed, ${failures.length} failed.`);
    process.exitCode = 1;
  } else {
    console.log(`${engineName}: ${passed} pane-bars checks passed (max upgrade delta = ${maxUpgradeDelta.toFixed(4)}px, case: ${maxUpgradeCase}).`);
  }
} finally {
  await browser.close();
  server.stop(true);
}
