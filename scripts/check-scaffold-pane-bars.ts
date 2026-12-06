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

const root = resolve(import.meta.dir, "..");
const engines = { chromium, firefox, webkit };
const named = process.argv.find((arg) => arg.startsWith("--engine="))?.split("=")[1];
const reportAll = process.argv.includes("--report-all");

if (!named) {
  for (const engine of Object.keys(engines)) {
    const args = ["bun", "run", "scripts/check-scaffold-pane-bars.ts", `--engine=${engine}`];
    if (reportAll) args.push("--report-all");
    const run = Bun.spawnSync(args, { cwd: root, stdio: ["ignore", "inherit", "inherit"] });
    if (run.exitCode !== 0) process.exit(run.exitCode ?? 1);
  }
  console.log("Scaffold pane-bars check passed in all three engines.");
  process.exit(0);
}
assert(named in engines, `Unknown engine: ${named}`);
const engineName = named as keyof typeof engines;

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
          import createScaffold from ${JSON.stringify(resolve(root, "src/components/scaffold/scaffold.ts"))};
          import { defineScaffold } from ${JSON.stringify(resolve(root, "src/components/scaffold/element.ts"))};
          import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
          window.__scaffoldTest = { createScaffold, defineScaffold, registerStyles };
        `,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, bundle.logs.map(String).join("\n"));
const scriptText = await bundle.outputs[0]!.text();

type Direction = "ltr" | "dir-rtl" | "css-rtl";
type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number };

const DIRECTIONS: readonly Direction[] = ["ltr", "dir-rtl", "css-rtl"];
const BAR_H = 56;
const BOTTOM_H = 48;
const FULL_TOP_H = 64;
const TOL = 0.5;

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

const settle = async (p: Page): Promise<void> => {
  await p.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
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
        const { createScaffold } = (window as unknown as { __scaffoldTest: { createScaffold: (c: Record<string, unknown>) => { show: (p: string) => boolean } } }).__scaffoldTest;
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
        (window as unknown as { __sc: unknown }).__sc = createScaffold({
          layout: "list-detail",
          container: document.getElementById("host"),
          panes: { list: makePane("List"), detail: makePane("Detail") },
          paneBars: {
            list: { top: makeBar("bar", "btn-list-top"), bottom: makeBar("bar-bottom", "btn-list-bottom") },
            detail: { top: makeBar("bar", "btn-detail-top"), bottom: makeBar("bar-bottom", "btn-detail-bottom") },
          },
        });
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
        await page.keyboard.press("Tab");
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
      const { createScaffold } = (window as unknown as { __scaffoldTest: { createScaffold: (c: Record<string, unknown>) => unknown } }).__scaffoldTest;
      const bar = (cls: string) => Object.assign(document.createElement("div"), { className: cls });
      const pane = (t: string) => Object.assign(document.createElement("div"), { className: "pane-content", textContent: t });
      (window as unknown as { __sc: unknown }).__sc = createScaffold({
        layout: "list-detail",
        container: document.getElementById("host"),
        panes: { list: pane("List"), detail: pane("Detail") },
        paneBars: { list: { top: bar("bar"), bottom: bar("bar-bottom") } },
      });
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
        const ssr = renderScaffold({ layout },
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

  if (failures.length > 0) {
    console.error(`${engineName}: ${passed} passed, ${failures.length} failed.`);
    process.exit(1);
  }
  console.log(`${engineName}: ${passed} pane-bars checks passed (max upgrade delta = ${maxUpgradeDelta.toFixed(4)}px, case: ${maxUpgradeCase}).`);
} finally {
  await browser.close();
  server.stop(true);
}
