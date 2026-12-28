// Automatic toolbar overflow (#2362): the factory measures its containing
// block, FAB and intrinsic item sizes, moves trailing actions into More and
// brings them back, scrolls only the action strip for items that must stay,
// closes docked centred gaps before moving actions, keeps focus and keyboard
// navigation, handles RTL and vertical bars, and turns off with autoOverflow.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { baseStyles, componentStyles, resolveStyleDependencies } from "../scripts/style-manifest";
import { registerStyles as registerServerStyles } from "../src/elements/styles";
import { hostStyleText } from "../src/elements/define";
import { toolbarElement } from "../src/elements/toolbar";
import { renderElement } from "../src/ssr";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");
test.describe.configure({ timeout: 30_000 });

let server: ReturnType<typeof Bun.serve>;
let menuChunk = "";
let realModule = "";
let realMenuChunk = "";
const realChunks = new Map<string, string>();

const compileCss = (sources: readonly string[]): string =>
  compileString(sources.map(source => `@use "${source}";`).join("\n"), {
    loadPaths: [resolve("src/styles")],
    logger: Logger.silent,
  }).css;

test.beforeAll(async () => {
  const pageCss = compileCss([...new Set([
    ...baseStyles,
    ...resolveStyleDependencies(["toolbar", "menu"]).map(name => componentStyles[name]!.source),
  ])]);
  const toolbarOnlyCss = compileCss([...new Set([
    ...baseStyles,
    ...resolveStyleDependencies(["toolbar"]).map(name => componentStyles[name]!.source),
  ])]);
  const menuOnlyCss = compileCss([componentStyles.menu!.source]);
  const shadowSheets = {
    ripple: compileCss(["utilities/ripple"]),
    "icon-button": compileCss([componentStyles["icon-button"]!.source]),
    button: compileCss([...resolveStyleDependencies(["button"]).map(name => componentStyles[name]!.source)]),
    toolbar: compileCss([componentStyles.toolbar!.source]),
  };
  const entry = resolve("toolbar-overflow-fixture.ts");
  const script = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    define: { "process.env.NODE_ENV": '"development"' },
    plugins: [{
      name: "toolbar-overflow-fixture",
      setup(build) {
        build.onResolve({ filter: /toolbar-overflow-fixture\.ts$/ }, () => ({ path: entry }));
        build.onLoad({ filter: /toolbar-overflow-fixture\.ts$/ }, () => ({
          loader: "ts",
          contents: `
            import createToolbar from "./src/components/toolbar/toolbar";
            import createMenu from "./src/components/menu/menu";
            window.api = { createToolbar, createMenu };
            window.ready = true;
          `,
        }));
      },
    }],
  });
  assert(script.success, String(script.logs));
  const module = await script.outputs[0]!.text();
  const splitEntry = resolve("toolbar-overflow-split.ts");
  const splitScript = await Bun.build({
    entrypoints: [splitEntry],
    target: "browser",
    splitting: true,
    format: "esm",
    define: { "process.env.NODE_ENV": '"development"' },
    plugins: [{
      name: "toolbar-overflow-split",
      setup(build) {
        build.onResolve({ filter: /toolbar-overflow-split\.ts$/ }, () => ({ path: splitEntry }));
        build.onLoad({ filter: /toolbar-overflow-split\.ts$/ }, () => ({
          loader: "ts",
          contents: `
            import createToolbar from "./src/components/toolbar/toolbar";
            import createDeferredMenu from "./src/components/menu/deferred";
            window.api = { createToolbar, createDeferredMenu };
            window.ready = true;
          `,
        }));
      },
    }],
  });
  assert(splitScript.success, String(splitScript.logs));
  const splitModule = await splitScript.outputs.find((output) => output.kind === "entry-point")!.text();
  const splitChunks = new Map(splitScript.outputs.filter((output) => output.kind === "chunk").map((output) => [`/${output.path.split("/").pop()}`, output]));
  const shadowEntry = resolve("toolbar-overflow-shadow.ts");
  const shadowScript = await Bun.build({
    entrypoints: [shadowEntry],
    target: "browser",
    splitting: true,
    format: "esm",
    define: { "process.env.NODE_ENV": '"development"' },
    plugins: [{
      name: "toolbar-overflow-shadow",
      setup(build) {
        build.onResolve({ filter: /toolbar-overflow-shadow\.ts$/ }, () => ({ path: shadowEntry }));
        build.onLoad({ filter: /toolbar-overflow-shadow\.ts$/ }, () => ({
          loader: "ts",
          contents: `
            import createToolbar from "./src/components/toolbar/toolbar";
            import { defineToolbar } from "./src/elements/toolbar";
            import { defineIconButton } from "./src/elements/icon-button";
            import { defineButton } from "./src/elements/button";
            import { adoptStyle, registerStyles, registerDeferredStyle } from "./src/elements/styles";
            window.api = { createToolbar, defineToolbar, defineIconButton, defineButton, adoptStyle, registerStyles, registerDeferredStyle };
            window.ready = true;
          `,
        }));
      },
    }],
  });
  assert(shadowScript.success, String(shadowScript.logs));
  const shadowModule = await shadowScript.outputs.find((output) => output.kind === "entry-point")!.text();
  const shadowChunks = new Map<string, string>();
  for (const output of shadowScript.outputs.filter((entry) => entry.kind === "chunk")) {
    shadowChunks.set(`/${output.path.split("/").pop()}`, await output.text());
  }
  menuChunk = [...shadowChunks].find(([, text]) => text.includes("Menu creation error"))?.[0] ?? "";
  assert.ok(menuChunk, "the shadow fixture splits the Menu code into its own chunk");
  if (!(await Bun.file(resolve("dist/elements/css/toolbar.js")).exists())) {
    const built = Bun.spawnSync(["bun", "run", "build"], { cwd: resolve("."), stdout: "pipe", stderr: "pipe" });
    assert.equal(built.exitCode, 0, `dist build needed for the real selective entry check:\n${built.stdout.toString()}\n${built.stderr.toString()}`);
  }
  const realEntry = resolve("toolbar-overflow-real-entry.ts");
  const realScript = await Bun.build({
    entrypoints: [realEntry],
    target: "browser",
    splitting: true,
    format: "esm",
    define: { "process.env.NODE_ENV": '"development"' },
    plugins: [{
      name: "toolbar-overflow-real",
      setup(build) {
        build.onResolve({ filter: /toolbar-overflow-real-entry\.ts$/ }, () => ({ path: realEntry }));
        build.onLoad({ filter: /toolbar-overflow-real-entry\.ts$/ }, () => ({
          loader: "ts",
          contents: `
            import ${JSON.stringify(resolve("dist/elements/css/toolbar.js"))};
            import ${JSON.stringify(resolve("dist/elements/css/icon-button.js"))};
            import ${JSON.stringify(resolve("dist/elements/css/button.js"))};
            import { defineToolbar } from ${JSON.stringify(resolve("dist/elements/toolbar.js"))};
            import { defineIconButton } from ${JSON.stringify(resolve("dist/elements/icon-button.js"))};
            import { defineButton } from ${JSON.stringify(resolve("dist/elements/button.js"))};
            defineToolbar();
            defineIconButton();
            defineButton();
            window.ready = true;
          `,
        }));
      },
    }],
  });
  assert(realScript.success, String(realScript.logs));
  const realOutputs = await Promise.all(realScript.outputs.map(async (output) => ({
    kind: output.kind,
    name: output.path.split("/").pop()!,
    text: await output.text(),
  })));
  const realEntryOutput = realOutputs.find((output) => output.kind === "entry-point");
  assert.ok(realEntryOutput, "the real selective entry has an entry chunk");
  realModule = realEntryOutput.text;
  const lazyMenuChunk = realOutputs.filter((output) => output.kind !== "entry-point" && output.text.includes("--mtrl-menu-ready:"));
  assert.equal(lazyMenuChunk.length, 1, "one split chunk carries the deferred menu stylesheet");
  realMenuChunk = `/real/${lazyMenuChunk[0]!.name}`;
  assert.ok(!realEntryOutput.text.includes("--mtrl-menu-ready:"), "the first payload has no menu styles");
  assert.ok(!toolbarOnlyCss.includes("--mtrl-menu-ready:"), "the toolbar-only page CSS has no menu marker");
  for (const output of realOutputs) {
    if (output !== realEntryOutput) realChunks.set(`/real/${output.name}`, output.text);
  }
  const realPage = (fallback: boolean): string => `<!doctype html><html lang="en" data-theme="baseline">
    <head><link rel="stylesheet" href="/toolbar-only.css">
    <style>body{margin:0}#pane{position:relative;overflow:hidden;margin:20px}#holder{position:relative;width:320px;height:100px}</style>
    ${fallback ? `<script>try{delete CSSStyleSheet.prototype.replaceSync;}catch{};if("replaceSync" in CSSStyleSheet.prototype)window.CSSStyleSheet=function(){};</script>` : ""}
    </head><body><div id="pane"><div id="holder"><m-toolbar id="bar" variant="floating" placement="bottom" aria-label="Real bar"></m-toolbar></div></div>
    <script type="module" src="/real/entry.js"></script></body></html>`;
  const lazyStyleJs = `window.__styleLoads = (window.__styleLoads || 0) + 1;\nwindow.api.registerStyles({ menu: ${JSON.stringify(menuOnlyCss)} });\n`;
  registerServerStyles({ ripple: shadowSheets.ripple, "icon-button": shadowSheets["icon-button"], button: shadowSheets.button, toolbar: shadowSheets.toolbar });
  const ssrToolbarMarkup = renderElement("m-toolbar", {
    id: "ssrbar", variant: "floating", placement: "bottom", "aria-label": "Server bar",
  }, "", { styles: "link", cssBase: "/ssr-css" });
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/fixture.js") return new Response(module, { headers: { "content-type": "text/javascript" } });
      if (path === "/fixture-split.js") return new Response(splitModule, { headers: { "content-type": "text/javascript" } });
      if (splitChunks.has(path)) {
        return new Response(await splitChunks.get(path)!.text(), { headers: { "content-type": "text/javascript" } });
      }
      if (path === "/shadow-fixture.js") return new Response(shadowModule, { headers: { "content-type": "text/javascript" } });
      if (shadowChunks.has(path)) return new Response(shadowChunks.get(path), { headers: { "content-type": "text/javascript" } });
      if (path === "/lazy-menu-style.js") return new Response(lazyStyleJs, { headers: { "content-type": "text/javascript" } });
      if (path === "/real/entry.js") return new Response(realModule, { headers: { "content-type": "text/javascript" } });
      if (realChunks.has(path)) return new Response(realChunks.get(path)!, { headers: { "content-type": "text/javascript" } });
      if (path === "/real" || path === "/real-fallback") {
        return new Response(realPage(path === "/real-fallback"), { headers: { "content-type": "text/html" } });
      }
      if (path === "/fixture.css") return new Response(pageCss, { headers: { "content-type": "text/css" } });
      if (path === "/toolbar-only.css") return new Response(toolbarOnlyCss, { headers: { "content-type": "text/css" } });
      if (path === "/shadow") {
        return new Response(`<!doctype html><html lang="en" data-theme="baseline">
          <head><link rel="stylesheet" href="/toolbar-only.css">
          <style>body{margin:0}#pane{position:relative;overflow:hidden;margin:20px}</style></head>
          <body><div id="pane"></div><button id="outside">Outside</button>
          <script>window.__sheets = ${JSON.stringify(shadowSheets)}; window.__menuCss = ${JSON.stringify(menuOnlyCss)};</script>
          <script type="module" src="/shadow-fixture.js"></script></body></html>`, { headers: { "content-type": "text/html" } });
      }
      if (path === "/shadow-ssr") {
        return new Response(`<!doctype html><html lang="en" data-theme="baseline">
          <head><link rel="stylesheet" href="/toolbar-only.css">
          <style>body{margin:0}#ssrbar{position:relative;width:320px;height:100px}#pane{position:relative;overflow:hidden;margin:20px}</style></head>
          <body>${ssrToolbarMarkup}
          <script>window.__sheets = ${JSON.stringify(shadowSheets)}; window.__menuCss = ${JSON.stringify(menuOnlyCss)};</script>
          <script type="module" src="/shadow-fixture.js"></script></body></html>`, { headers: { "content-type": "text/html" } });
      }
      if (path.startsWith("/ssr-css/")) {
        const css = path.includes("/hosts/")
          ? hostStyleText(toolbarElement.spec)
          : shadowSheets[path.replace("/ssr-css/", "").replace(/\.css$/, "") as keyof typeof shadowSheets];
        return new Response(css ?? "", { headers: { "content-type": "text/css" } });
      }
      const toolbarOnly = path === "/toolbar-only";
      const scriptPath = path === "/cold" ? "/fixture-split.js" : "/fixture.js";
      return new Response(`<!doctype html><html lang="en" data-theme="baseline">
        <head><link rel="stylesheet" href="${toolbarOnly ? "/toolbar-only.css" : "/fixture.css"}">
        <style>body{margin:0}#pane{position:relative;overflow:hidden;margin:20px}#pane.rtl{direction:rtl}</style></head>
        <body><div id="pane"></div><button id="outside">Outside</button>
        <script type="module" src="${scriptPath}"></script></body></html>`, { headers: { "content-type": "text/html" } });
    },
  });
});

test.afterAll(() => {
  server.stop(true);
});

const ICON = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
const LABELS = ["Bold", "Italic", "Underline", "Strike", "Text colour", "Highlight", "Align", "Link", "Share"];

const visit = async (page: Page): Promise<void> => {
  await page.goto(server.url.href);
  await page.waitForFunction(() => Reflect.get(window, "ready") === true);
};

const settle = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

type Split = { visible: string[]; parked: string[]; more: { visible: boolean; name: string | null } };

/** The toolbar's current split from the DOM: unparked strip items and More. */
const splitOf = (page: Page, id: string): Promise<Split> =>
  page.evaluate((id) => {
    const root = document.getElementById(id) as HTMLElement;
    const strip = root.querySelector(".mtrl-toolbar__strip") as HTMLElement;
    const items = Array.from(strip.children as HTMLCollectionOf<HTMLElement>);
    const label = (el: HTMLElement): string => el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "";
    const visible: string[] = [];
    const parked: string[] = [];
    for (const item of items) {
      if (item.classList.contains("mtrl-toolbar__item--parked")) parked.push(label(item));
      else visible.push(label(item));
    }
    const more = root.querySelector(".mtrl-toolbar__bar > .mtrl-toolbar__overflow") as HTMLElement | null;
    return {
      visible,
      parked,
      more: {
        visible: !!more && !more.classList.contains("mtrl-toolbar__item--parked"),
        name: more?.getAttribute("aria-label") ?? null,
      },
    };
  }, id);

const mountFactory = (
  page: Page,
  options: {
    id: string;
    width: number;
    height?: number;
    variant?: "floating" | "docked";
    arrangement?: "spread" | "center";
    orientation?: "horizontal" | "vertical";
    placement?: string;
    labels?: string[];
    autoOverflow?: boolean;
    rtl?: boolean;
    overflow?: "none" | "opaque" | "shared" | "empty";
    fab?: boolean;
    disabled?: string[];
    itemKind?: "icon" | "input";
    pageItems?: { id: string; text: string; data?: Record<string, unknown> }[];
  }
): Promise<void> =>
  page.evaluate(({ options, labels, icon, itemKind }) => {
    const api = (window as unknown as {
      api: {
        createToolbar: (config: Record<string, unknown>) => {
          element: HTMLElement;
          bar: HTMLElement;
          getItems(): HTMLElement[];
          remove(item: HTMLElement): void;
          destroy(): void;
        };
        createMenu: (config: Record<string, unknown>) => {
          destroy(): void;
          getItems?: () => unknown[];
          setItems?: (items: unknown[]) => void;
          setSelected?: (id: string | null) => void;
        };
      };
    }).api;
    const pane = document.getElementById("pane") as HTMLElement;
    pane.replaceChildren();
    if (options.rtl) pane.setAttribute("dir", "rtl");
    else pane.removeAttribute("dir");
    pane.style.width = `${options.width}px`;
    pane.style.height = `${options.height ?? 200}px`;
    const items = options.labels
      ? (itemKind === "input"
          ? options.labels.map((name) => {
              const input = document.createElement("input");
              input.setAttribute("aria-label", name);
              input.style.cssText = "width:150px;height:40px;box-sizing:border-box;padding:0;border:1px solid #000";
              return input;
            })
          : labels.slice(0, options.labels.length).map((ariaLabel) => ({
              icon,
              ariaLabel,
              ...(options.disabled?.includes(ariaLabel) ? { disabled: true } : {}),
            })))
      : [];
    const config: Record<string, unknown> = {
      ariaLabel: options.id,
      variant: options.variant ?? "floating",
      placement: options.placement ?? "bottom",
      items,
      ...(options.orientation ? { orientation: options.orientation } : {}),
      ...(options.arrangement ? { arrangement: options.arrangement } : {}),
      ...(options.autoOverflow === false ? { autoOverflow: false } : {}),
    };
    let menu: {
      destroy(): void;
      getItems?: () => unknown[];
      setItems?: (items: unknown[]) => void;
      setSelected?: (id: string | null) => void;
    } | null = null;
    const selects = ((window as unknown as { pageSelects: unknown[] }).pageSelects = []) as (string | number | undefined)[][];
    if (options.overflow && options.overflow !== "none") {
      config.overflow = (opener: HTMLElement) => {
        if (options.overflow === "opaque") return null;
        menu = api.createMenu({
          opener,
          items: options.pageItems ?? (options.overflow === "shared" ? [{ id: "page-row", text: "Page action" }] : []),
          on: { select: (event: { item: { id: string; data?: { page?: number } } }) => selects.push([event.item.id, event.item.data?.page]) },
        });
        return menu;
      };
    }
    if (options.fab) {
      const fab = document.createElement("button");
      fab.setAttribute("aria-label", "Compose");
      fab.style.cssText = "width:56px;height:56px";
      config.fab = fab;
    }
    const toolbar = api.createToolbar(config);
    toolbar.element.id = options.id;
    pane.appendChild(toolbar.element);
    Object.assign(window as unknown as { pm: unknown; bar: unknown }, { pm: menu, bar: toolbar });
  }, { options, labels: LABELS, icon: ICON, itemKind: options.itemKind ?? "icon" });

test("geometry: two 150px fields in a 320px floating pane scroll the strip without shrinking or overlapping", async ({ page }) => {
  await visit(page);
  for (const rtl of [false, true]) {
    await mountFactory(page, {
      id: "fields",
      width: 320,
      height: 200,
      labels: ["First", "Second"],
      itemKind: "input",
      rtl,
      placement: "bottom",
    });
    await settle(page);

    const measured = await page.evaluate(() => {
      const pane = document.getElementById("pane") as HTMLElement;
      const root = document.getElementById("fields") as HTMLElement;
      const bar = root.querySelector(".mtrl-toolbar__bar") as HTMLElement;
      const strip = root.querySelector(".mtrl-toolbar__strip") as HTMLElement;
      const [first, second] = Array.from(strip.children as HTMLCollectionOf<HTMLElement>);
      const box = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, width: r.width, top: r.top, bottom: r.bottom, height: r.height };
      };
      return {
        pane: box(pane),
        bar: box(bar),
        strip: box(strip),
        scrollWidth: strip.scrollWidth,
        clientWidth: strip.clientWidth,
        first: box(first!),
        second: box(second!),
        barOverflow: getComputedStyle(bar).overflowX,
        stripOverflow: getComputedStyle(strip).overflowX,
      };
    });
    assert.equal(measured.first.width, 150, `rtl ${rtl}: first field keeps its 150px width`);
    assert.equal(measured.second.width, 150, `rtl ${rtl}: second field keeps its 150px width`);
    assert.equal(measured.first.height, 40);
    assert.equal(measured.second.height, 40);
    const leftField = measured.first.left < measured.second.left ? measured.first : measured.second;
    const rightField = leftField === measured.first ? measured.second : measured.first;
    assert.equal(Math.round((rightField.left - leftField.right) * 100) / 100, 4, `rtl ${rtl}: fields keep a 4px gap and do not overlap`);
    assert(measured.scrollWidth >= 304, `rtl ${rtl}: the strip's tracks total 304px, not ${measured.scrollWidth}`);
    assert(measured.strip.width < measured.scrollWidth, `rtl ${rtl}: the strip scrolls locally`);
    assert.equal(measured.stripOverflow, "auto");
    assert(measured.bar.left >= measured.pane.left && measured.bar.right <= measured.pane.right, `rtl ${rtl}: the pill stays inside the 320px pane`);
  }
  assert.equal(await page.locator("#fields .mtrl-toolbar__overflow").count(), 0, "pinned fields alone show no More");
});

test("geometry: with a page More button the fields keep their width and More stays outside the scroller", async ({ page }) => {
  await visit(page);
  for (const rtl of [false, true]) {
    await mountFactory(page, {
      id: "fields-page",
      width: 320,
      height: 200,
      labels: ["First", "Second"],
      itemKind: "input",
      rtl,
      overflow: "shared",
    });
    await settle(page);
    const measured = await page.evaluate(() => {
      const root = document.getElementById("fields-page") as HTMLElement;
      const strip = root.querySelector(".mtrl-toolbar__strip") as HTMLElement;
      const more = root.querySelector(".mtrl-toolbar__bar > .mtrl-toolbar__overflow") as HTMLElement;
      const [first, second] = Array.from(strip.children as HTMLCollectionOf<HTMLElement>);
      const rect = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, width: r.width };
      };
      const before = { more: rect(more), stripRight: rect(strip).right, stripLeft: rect(strip).left };
      strip.scrollLeft = getComputedStyle(strip).direction === "rtl" ? -strip.scrollWidth : strip.scrollWidth;
      const after = rect(more);
      return {
        first: rect(first!),
        second: rect(second!),
        strip: rect(strip),
        scrollWidth: strip.scrollWidth,
        before,
        after,
        stripHasMore: strip.contains(more),
      };
    });
    assert.equal(measured.first.width, 150);
    assert.equal(measured.second.width, 150);
    const leftField = measured.first.left < measured.second.left ? measured.first : measured.second;
    const rightField = leftField === measured.first ? measured.second : measured.first;
    assert.equal(Math.round((rightField.left - leftField.right) * 100) / 100, 4);
    assert(measured.scrollWidth >= 304, `rtl ${rtl}: tracks 150+4+150`);
    assert.equal(measured.stripHasMore, false, "More is outside the scrolling strip");
    assert(measured.before.more.right <= (rtl ? measured.strip.left : measured.before.stripRight) + 0.5 || measured.before.more.left >= measured.before.stripRight - 0.5 || measured.before.more.right <= measured.strip.left + 0.5);
    assert.deepEqual(measured.after, measured.before.more, "scrolling the strip leaves More in place");
  }
});

test("nine actions at 320, 360 and 412 px: floating 4+5, 5+4, 6+3", async ({ page }) => {
  await visit(page);
  for (const [width, visible] of [[320, 4], [360, 5], [412, 6]] as const) {
    await mountFactory(page, { id: "float", width, labels: LABELS });
    await settle(page);
    const split = await splitOf(page, "float");
    assert.deepEqual(split.visible, LABELS.slice(0, visible), `width ${width}`);
    assert.deepEqual(split.parked, LABELS.slice(visible), `width ${width}`);
    assert.equal(split.more.visible, true, `width ${width}`);
    const pill = await page.evaluate(() => {
      const bar = document.querySelector("#float .mtrl-toolbar__bar") as HTMLElement;
      const pane = document.getElementById("pane") as HTMLElement;
      const r = bar.getBoundingClientRect();
      const p = pane.getBoundingClientRect();
      return { width: Math.round(r.width * 100) / 100, inside: r.left >= p.left - 0.5 && r.right <= p.right + 0.5 };
    });
    assert.equal(pill.inside, true, `width ${width}: pill inside pane`);
    assert.equal(pill.width, (visible + 1) * 48 + visible * 4 + 16, `width ${width}: slots + gaps + padding`);
  }
});

test("docked nine actions: 4+5, 5+4, 6+3, spread gap at 700 and centred gaps closing 32 to 4 before moving", async ({ page }) => {
  await visit(page);
  for (const [width, visible] of [[320, 4], [360, 5], [412, 6]] as const) {
    await mountFactory(page, { id: "dock", width, variant: "docked", labels: LABELS });
    await settle(page);
    const split = await splitOf(page, "dock");
    assert.deepEqual(split.visible, LABELS.slice(0, visible), `docked ${width}`);
    assert.deepEqual(split.parked, LABELS.slice(visible), `docked ${width}`);
  }
  for (const [width, arrangement, gap, visible] of [
    [700, "spread", 29.5, 9],
    [720, "center", 32, 9],
    [700, "center", 29.5, 9],
    [600, "center", 17, 9],
    [496, "center", 4, 9],
    [495, "center", 79 / 7, 7],
  ] as const) {
    await mountFactory(page, { id: "dock-gap", width, variant: "docked", arrangement, labels: LABELS });
    await settle(page);
    const measured = await page.evaluate(() => {
      const bar = document.querySelector("#dock-gap .mtrl-toolbar__bar") as HTMLElement;
      return parseFloat(getComputedStyle(bar).gap);
    });
    assert.ok(Math.abs(measured - gap) < 0.001, `${arrangement} at ${width}: gap ${measured}, expected ${gap}`);
    const split = await splitOf(page, "dock-gap");
    assert.equal(split.visible.length, visible, `${arrangement} at ${width} visible count`);
  }
});

test("ResizeObserver resizes the split and restores actions and focus; outside focus stays", async ({ page }) => {
  await visit(page);
  await mountFactory(page, { id: "resize", width: 512, labels: LABELS });
  await settle(page);
  let split = await splitOf(page, "resize");
  assert.equal(split.visible.length, 9);
  assert.equal(split.more.visible, false);

  // Focus an action that will park.
  const focused = await page.evaluate(() => {
    const button = document.querySelector('#resize [aria-label="Highlight"]') as HTMLElement;
    button.focus();
    return document.activeElement?.getAttribute("aria-label");
  });
  assert.equal(focused, "Highlight");

  await page.evaluate(() => { (document.getElementById("pane") as HTMLElement).style.width = "320px"; });
  await settle(page);
  split = await splitOf(page, "resize");
  assert.deepEqual(split.visible, LABELS.slice(0, 4));
  assert.deepEqual(split.parked, LABELS.slice(4));
  assert.equal(split.more.visible, true);
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
    "More options",
    "focus moved to More before the focused action parked"
  );

  // Growing back restores the action and returns focus to its original.
  await page.evaluate(() => { (document.getElementById("pane") as HTMLElement).style.width = "512px"; });
  await settle(page);
  split = await splitOf(page, "resize");
  assert.equal(split.visible.length, 9);
  assert.equal(split.parked.length, 0);
  assert.equal(split.more.visible, false);
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
    "Highlight",
    "the remembered action receives focus when it returns"
  );

  // Narrow with focus outside (nothing remembered), focus More itself, then
  // grow: the first restored enabled action takes focus.
  await page.evaluate(() => {
    (document.getElementById("outside") as HTMLElement).focus();
    (document.getElementById("pane") as HTMLElement).style.width = "320px";
  });
  await settle(page);
  await page.evaluate(() => {
    (document.querySelector("#resize .mtrl-toolbar__bar > .mtrl-toolbar__overflow") as HTMLElement).focus();
    (document.getElementById("pane") as HTMLElement).style.width = "512px";
  });
  await settle(page);
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
    "Text colour",
    "focused More disappears with no remembered action: the first restored action takes focus"
  );

  // Outside focus is left alone on a split change.
  await page.evaluate(() => {
    (document.getElementById("outside") as HTMLElement).focus();
    (document.getElementById("pane") as HTMLElement).style.width = "320px";
  });
  await settle(page);
  assert.equal(await page.evaluate(() => document.activeElement?.id), "outside");
});

test("keyboard skips parked and disabled items; RTL and vertical navigation follow the layout", async ({ page }) => {
  await visit(page);
  await mountFactory(page, { id: "keys", width: 320, labels: LABELS, disabled: ["Italic"] });
  await settle(page);
  const order = await page.evaluate(async () => {
    const active = () => document.activeElement?.getAttribute("aria-label");
    const press = (key: string) => (document.activeElement as HTMLElement).dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
    );
    (document.querySelector('#keys [aria-label="Bold"]') as HTMLElement).focus();
    const seen = [active()];
    press("ArrowRight"); seen.push(active()); // skips disabled Italic, lands Underline
    press("End"); seen.push(active()); // More is last
    press("Home"); seen.push(active());
    return seen;
  });
  assert.deepEqual(order, ["Bold", "Underline", "More options", "Bold"]);

  // RTL: source first action sits on the right; ArrowLeft moves forward.
  await mountFactory(page, { id: "rtl-keys", width: 320, labels: LABELS, rtl: true });
  await settle(page);
  const rtl = await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll<HTMLElement>("#rtl-keys .mtrl-toolbar__strip > *"));
    const first = buttons[0]!.getBoundingClientRect();
    const second = buttons[1]!.getBoundingClientRect();
    buttons[0]!.focus();
    (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
    return { firstIsRight: first.left > second.left, active: document.activeElement?.getAttribute("aria-label") };
  });
  assert.equal(rtl.firstIsRight, true, "RTL places the first action at the right");
  assert.equal(rtl.active, "Italic");
  assert.deepEqual((await splitOf(page, "rtl-keys")).visible, LABELS.slice(0, 4));

  // Vertical: height decides; trailing bottom actions move; Up/Down navigate.
  await mountFactory(page, {
    id: "vertical",
    width: 400,
    height: 400,
    labels: LABELS,
    orientation: "vertical",
    placement: "end",
  });
  await settle(page);
  const vertical = await splitOf(page, "vertical");
  assert.deepEqual(vertical.visible, LABELS.slice(0, 5));
  assert.deepEqual(vertical.parked, LABELS.slice(5));
  assert.equal(vertical.more.visible, true);
  const down = await page.evaluate(() => {
    (document.querySelector('#vertical [aria-label="Bold"]') as HTMLElement).focus();
    (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    return document.activeElement?.getAttribute("aria-label");
  });
  assert.equal(down, "Italic");
});

test("autoOverflow false disables movement only: items stay, the strip scrolls, docked centre spacing stays", async ({ page }) => {
  await visit(page);
  await mountFactory(page, { id: "off", width: 320, labels: LABELS, autoOverflow: false });
  await settle(page);
  const off = await page.evaluate(() => {
    const root = document.getElementById("off") as HTMLElement;
    const strip = root.querySelector(".mtrl-toolbar__strip") as HTMLElement;
    const more = root.querySelector(".mtrl-toolbar__bar > .mtrl-toolbar__overflow");
    return {
      parked: root.querySelectorAll(".mtrl-toolbar__item--parked").length,
      more: !!more,
      scrollWidth: strip.scrollWidth,
      clientWidth: strip.clientWidth,
    };
  });
  assert.equal(off.parked, 0);
  assert.equal(off.more, false);
  assert(off.scrollWidth > off.clientWidth, "the crowded strip scrolls locally");

  await mountFactory(page, { id: "off-center", width: 700, variant: "docked", arrangement: "center", labels: LABELS, autoOverflow: false });
  await settle(page);
  const gap = await page.evaluate(() => getComputedStyle(document.querySelector("#off-center .mtrl-toolbar__bar") as HTMLElement).gap);
  assert.equal(gap, "29.5px", "docked centre spacing still closes from 32px on a 700px bar");
  assert.equal((await splitOf(page, "off-center")).visible.length, 9);
});

test("page opener modes: shared keeps the opener slot, opaque scrolls, empty uses the automatic More", async ({ page }) => {
  await visit(page);
  await mountFactory(page, { id: "shared", width: 320, labels: LABELS, overflow: "shared" });
  await settle(page);
  const shared = await splitOf(page, "shared");
  assert.deepEqual(shared.visible, LABELS.slice(0, 4));
  assert.deepEqual(shared.parked, LABELS.slice(4));
  assert.equal(shared.more.visible, true, "the page's opener is the shared More");
  assert.equal(await page.evaluate(() => document.querySelectorAll("#shared .mtrl-toolbar__overflow").length), 1);

  await mountFactory(page, { id: "opaque", width: 320, labels: LABELS, overflow: "opaque" });
  await settle(page);
  const opaque = await splitOf(page, "opaque");
  assert.equal(opaque.visible.length, 9, "opaque callback: no automatic movement");
  assert.equal(opaque.parked.length, 0);
  assert.equal(opaque.more.visible, true, "the page's opener is preserved");
  assert.equal(await page.evaluate(() => {
    const strip = document.querySelector("#opaque .mtrl-toolbar__strip") as HTMLElement;
    return strip.scrollWidth > strip.clientWidth;
  }), true, "opaque callback: local scrolling");

  await mountFactory(page, { id: "empty", width: 320, labels: LABELS, overflow: "empty" });
  await settle(page);
  const empty = await splitOf(page, "empty");
  assert.deepEqual(empty.visible, LABELS.slice(0, 4));
  assert.equal(empty.parked.length, 5);
  assert.equal(empty.more.visible, true);
  assert.equal(await page.evaluate(() => document.querySelectorAll("#empty .mtrl-toolbar__overflow").length), 1, "no second More button");
});

type FixtureApi = {
  createToolbar: (config: Record<string, unknown>) => {
    element: HTMLElement;
    bar: HTMLElement;
    getItems(): HTMLElement[];
    destroy(): void;
  };
  createMenu: (config: Record<string, unknown>) => { destroy(): void };
};

test("empty frame passes page clicks through and exposes just one labelled toolbar", async ({ page }) => {
  await visit(page);
  await page.evaluate(() => {
    (window as unknown as { failures: string[] }).failures = [];
    window.addEventListener("error", (event) => (window as unknown as { failures: string[] }).failures.push(event.message));
  });
  for (const rtl of [false, true]) {
    await mountFactory(page, { id: "frame", width: 640, labels: LABELS.slice(0, 3), rtl });
    await settle(page);
    const points = await page.evaluate(() => {
      const outer = document.getElementById("frame")!;
      const bar = outer.querySelector("[role=toolbar]")!;
      const pane = document.getElementById("pane")!;
      const r = outer.getBoundingClientRect();
      const pill = bar.getBoundingClientRect();
      const p = pane.getBoundingClientRect();
      const clicks: string[] = ((window as unknown as { clicks: string[] }).clicks = []);
      bar.addEventListener("click", () => clicks.push("bar"));
      return [pill.left - 60, pill.right + 60].map((x, index) => {
        const y = (pill.top + pill.bottom) / 2;
        if (!(r.left < x && r.right > x && r.top < y && r.bottom > y)) throw new Error("not inside frame");
        const button = document.createElement("button");
        button.textContent = `under ${index}`;
        button.style.cssText = `position:absolute;left:${x - p.left - 20}px;top:${y - p.top - 20}px;width:40px;height:40px`;
        button.onclick = () => clicks.push(button.textContent!);
        pane.prepend(button);
        return { x, y };
      });
    });
    for (const { x, y } of points) await page.mouse.click(x, y);
    await page.getByRole("button", { name: "Bold" }).click({ timeout: 2000 });
    assert.deepEqual(
      await page.evaluate(() => (window as unknown as { clicks: string[] }).clicks),
      ["under 0", "under 1", "bar"]
    );
    const snapshot = await page.locator("#frame").ariaSnapshot();
    assert.equal(snapshot, await page.getByRole("toolbar", { name: "frame" }).ariaSnapshot());
    assert.equal((snapshot.match(/- toolbar /g) ?? []).length, 1);
    assert.equal((snapshot.match(/- button /g) ?? []).length, 3);
    assert.equal(await page.locator("#frame").evaluate((el) => el.tabIndex), -1);
  }
  assert.deepEqual(await page.evaluate(() => (window as unknown as { failures: string[] }).failures), []);
});

test("every icon slot keeps its 48px floor and wider controls keep their size", async ({ page }) => {
  await visit(page);
  const results = await page.evaluate((icon) => {
    const pane = document.getElementById("pane")!;
    pane.style.width = "1200px";
    pane.style.height = "1200px";
    const api = (window as unknown as { api: FixtureApi }).api;
    const failures: Record<string, unknown>[] = [];
    let probes = 0;
    const bars: { tb: ReturnType<FixtureApi["createToolbar"]>; vertical: boolean; rtl: boolean; size: string; width: string }[] = [];
    for (const vertical of [false, true]) {
      for (const rtl of [false, true]) {
        for (const size of ["xs", "s", "m", "l", "xl"]) {
          for (const width of ["narrow", "default", "wide"]) {
            const item = { icon, ariaLabel: "Example", width, size };
            const tb = api.createToolbar({
              variant: "floating",
              orientation: vertical ? "vertical" : "horizontal",
              placement: vertical ? "start" : "bottom",
              items: [item, item],
            });
            tb.element.dir = rtl ? "rtl" : "ltr";
            pane.append(tb.element);
            bars.push({ tb, vertical, rtl, size, width });
          }
        }
      }
    }
    return new Promise<{ probes: number; failures: Record<string, unknown>[] }>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => {
        for (const { tb, vertical, rtl, size, width } of bars) {
          const [a, b] = tb.getItems().map((el) => el.getBoundingClientRect());
          const axis = vertical ? "height" : "width";
          const pos = vertical ? "y" : "x";
          const actual = tb.bar.getBoundingClientRect()[axis];
          const slot = Math.max(48, a![axis]);
          const expected = 2 * slot + 20;
          if (a![axis] <= 0 || Math.abs(actual - expected) > 0.1 || Math.abs(Math.abs(b![pos] - a![pos]) - slot - 4) > 0.1) {
            failures.push({ vertical, rtl, size, width, control: a![axis], actual, expected, distance: b![pos] - a![pos] });
          }
          probes++;
          tb.destroy();
        }
        resolve({ probes, failures });
      })))
  }, ICON);
  assert.ok(results.probes === 60, `60 icon combinations probed, got ${results.probes}`);
  assert.deepEqual(results.failures, []);
});

test("wide pinned fields grow after first layout without dropping their 48px neighbours", async ({ page }) => {
  await visit(page);
  for (const rtl of [false, true]) {
    await page.evaluate(({ rtl, icon }) => {
      const api = (window as unknown as { api: FixtureApi }).api;
      const pane = document.getElementById("pane")!;
      pane.style.cssText = "width:320px;height:120px";
      const field = document.createElement("input");
      field.style.cssText = "box-sizing:border-box;width:150px;height:40px";
      field.id = "resize-field";
      const item = { icon, size: "xs", width: "narrow", ariaLabel: "Short" };
      const tb = api.createToolbar({ variant: "floating", placement: "bottom", items: [item, field, item], autoOverflow: false });
      tb.element.dir = rtl ? "rtl" : "ltr";
      pane.replaceChildren(tb.element);
    }, { rtl, icon: ICON });
    for (const value of [150, 225, 370, 145]) {
      await page.locator("#resize-field").evaluate((el, n) => { (el as HTMLElement).style.width = `${n}px`; }, value);
      await settle(page);
      const measured = await page.locator("#resize-field").evaluate((input) => {
        const rect = input.getBoundingClientRect();
        const [a, b] = [input.previousElementSibling, input.nextElementSibling].map((el) => el!.getBoundingClientRect());
        const distance = (r: DOMRect) => Math.abs(r.left + r.width / 2 - rect.left - rect.width / 2) - rect.width / 2;
        return {
          width: rect.width,
          first: distance(a!),
          last: distance(b!),
          scroll: (input.closest(".mtrl-toolbar__strip") as HTMLElement).scrollWidth,
        };
      });
      assert.equal(measured.width, value);
      assert.equal(measured.first, 28);
      assert.equal(measured.last, 28);
      assert.ok(measured.scroll >= value + 104, `width ${value}: scroll ${measured.scroll}`);
    }
  }
});

test("fit thresholds: growing restores actions one by one, spare space does not stretch, 80 actions keep the split", async ({ page }) => {
  await visit(page);
  for (const [width, visible] of [[320, 4], [355, 4], [356, 5], [407, 5], [408, 6], [459, 6], [460, 7], [511, 7], [512, 9]] as const) {
    await mountFactory(page, { id: "grow", width, labels: LABELS });
    await settle(page);
    const split = await splitOf(page, "grow");
    assert.equal(split.visible.length, visible, `pane ${width}`);
    assert.equal(split.parked.length, 9 - visible, `pane ${width}`);
    assert.equal(split.more.visible, visible < 9, `pane ${width}`);
  }
  for (const arrangement of ["spread", "center"] as const) {
    await mountFactory(page, { id: "float-wide", width: 800, arrangement, labels: LABELS });
    await settle(page);
    const measured = await page.evaluate(() => {
      const bar = document.querySelector("#float-wide .mtrl-toolbar__bar") as HTMLElement;
      return { width: Math.round(bar.getBoundingClientRect().width * 100) / 100, gap: getComputedStyle(bar).gap };
    });
    assert.equal(measured.width, 480, `floating ${arrangement}: nine 48px slots + gaps + padding`);
    assert.equal(measured.gap, "4px");
    assert.equal((await splitOf(page, "float-wide")).visible.length, 9);
  }
  await page.evaluate((icon) => {
    const api = (window as unknown as { api: FixtureApi }).api;
    const pane = document.getElementById("pane")!;
    pane.style.width = "320px";
    pane.style.height = "200px";
    const items = Array.from({ length: 80 }, (_, index) => ({ icon, ariaLabel: `Action ${index}` }));
    const tb = api.createToolbar({ variant: "floating", placement: "bottom", ariaLabel: "Many", items });
    tb.element.id = "many";
    pane.replaceChildren(tb.element);
  }, ICON);
  await settle(page);
  const many = await splitOf(page, "many");
  assert.equal(many.visible.length, 4);
  assert.equal(many.parked.length, 76);
  assert.equal(many.more.visible, true);
});

test("fit FAB reserve: floating and docked leave the FAB size plus 8px, centre gap follows", async ({ page }) => {
  await visit(page);
  for (const [fab, visible, parked] of [[false, 7, 2], [true, 5, 4]] as const) {
    await mountFactory(page, { id: "fab-float", width: 464, labels: LABELS, fab });
    await settle(page);
    const split = await splitOf(page, "fab-float");
    assert.equal(split.visible.length, visible, `floating fab ${fab}`);
    assert.equal(split.parked.length, parked, `floating fab ${fab}`);
    assert.equal(split.more.visible, true);
  }
  for (const [fab, visible, parked] of [[false, 9, 0], [true, 6, 3]] as const) {
    await mountFactory(page, { id: "fab-dock", width: 504, variant: "docked", labels: LABELS, fab });
    await settle(page);
    const split = await splitOf(page, "fab-dock");
    assert.equal(split.visible.length, visible, `docked fab ${fab}`);
    assert.equal(split.parked.length, parked, `docked fab ${fab}`);
  }
  await mountFactory(page, { id: "fab-center", width: 720, variant: "docked", arrangement: "center", labels: LABELS, fab: true });
  await settle(page);
  assert.equal((await splitOf(page, "fab-center")).visible.length, 9);
  const gap = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector("#fab-center .mtrl-toolbar__bar") as HTMLElement).gap));
  assert.ok(Math.abs(gap - 24) < 0.001, `docked centre with FAB gap ${gap}, expected 24`);
});

test("fit pinned fields: mixed widths stay in source order, a too-wide field keeps More and scrolls", async ({ page }) => {
  await visit(page);
  await page.evaluate((icon) => {
    const api = (window as unknown as { api: FixtureApi }).api;
    const pane = document.getElementById("pane")!;
    pane.style.width = "320px";
    pane.style.height = "200px";
    const field = (label: string, width: number) => {
      const input = document.createElement("input");
      input.setAttribute("aria-label", label);
      input.style.cssText = `width:${width}px;height:40px;box-sizing:border-box;padding:0;border:1px solid #000`;
      return input;
    };
    const mixed = api.createToolbar({
      variant: "floating",
      placement: "bottom",
      ariaLabel: "Mixed",
      items: [
        { icon, ariaLabel: "Bold" },
        { icon, ariaLabel: "Italic" },
        field("Field", 120),
        { icon, ariaLabel: "Underline" },
        { icon, ariaLabel: "Strike" },
        { icon, ariaLabel: "Highlight" },
      ],
    });
    mixed.element.id = "mixed";
    const wide = api.createToolbar({
      variant: "floating",
      placement: "bottom",
      ariaLabel: "Wide",
      items: [field("Wide field", 250), { icon, ariaLabel: "Bold" }, { icon, ariaLabel: "Italic" }],
    });
    wide.element.id = "wide";
    pane.replaceChildren(mixed.element, wide.element);
  }, ICON);
  await settle(page);
  const mixed = await splitOf(page, "mixed");
  assert.deepEqual(mixed.visible, ["Bold", "Field"]);
  assert.deepEqual(mixed.parked, ["Italic", "Underline", "Strike", "Highlight"]);
  assert.equal(mixed.more.visible, true);
  const wide = await splitOf(page, "wide");
  assert.deepEqual(wide.visible, ["Wide field"]);
  assert.deepEqual(wide.parked, ["Bold", "Italic"]);
  assert.equal(wide.more.visible, true);
  assert.equal(await page.evaluate(() => {
    const strip = document.querySelector("#wide .mtrl-toolbar__strip") as HTMLElement;
    return strip.scrollWidth > strip.clientWidth;
  }), true, "the too-wide pinned field scrolls the strip with More kept");
});

test("fit narrow item slots: 30px takes a 48px slot, 70px keeps its width, tracks clear when they fit", async ({ page }) => {
  await visit(page);
  for (const [width, grows, columns] of [[169, true, "48px 70px"], [170, false, ""]] as const) {
    await page.evaluate(({ width, label }) => {
      const api = (window as unknown as { api: FixtureApi }).api;
      const pane = document.getElementById("pane")!;
      pane.style.width = `${width}px`;
      pane.style.height = "200px";
      const item = (name: string, itemWidth: number) => {
        const div = document.createElement("div");
        div.setAttribute("aria-label", name);
        div.style.cssText = `width:${itemWidth}px;height:40px`;
        return div;
      };
      const tb = api.createToolbar({
        variant: "floating",
        placement: "bottom",
        ariaLabel: label,
        items: [item("Narrow", 30), item("Wide", 70)],
      });
      tb.element.id = "slots";
      pane.replaceChildren(tb.element);
    }, { width, label: `Slots ${width}` });
    await settle(page);
    const measured = await page.evaluate(() => {
      const strip = document.querySelector("#slots .mtrl-toolbar__strip") as HTMLElement;
      const [a, b] = Array.from(strip.children as HTMLCollectionOf<HTMLElement>).map((el) => el.getBoundingClientRect());
      return {
        widths: [a!.width, b!.width],
        scrollWidth: strip.scrollWidth,
        clientWidth: strip.clientWidth,
        template: strip.style.gridTemplateColumns,
      };
    });
    assert.deepEqual(measured.widths, [30, 70]);
    assert.equal(measured.scrollWidth > measured.clientWidth, grows, `pane ${width}`);
    assert.equal(measured.template, columns, `pane ${width}`);
  }
});

test("fit docked alignment: both arrangements keep the same action count and gaps at every width", async ({ page }) => {
  await visit(page);
  const visibleFor = new Map<number, number>([[320, 4], [360, 5], [412, 6], [495, 7], [496, 9], [600, 9], [700, 9], [720, 9], [1000, 9]]);
  const gapFor = new Map<number, [number, number]>([
    [495, [79 / 7, 79 / 7]], [496, [4, 4]], [600, [17, 17]], [700, [29.5, 29.5]], [720, [32, 32]], [1000, [67, 32]],
  ]);
  for (const width of visibleFor.keys()) {
    const splits: Record<string, string[]> = {};
    for (const arrangement of ["spread", "center"] as const) {
      await mountFactory(page, { id: `align-${arrangement}`, width, variant: "docked", arrangement, labels: LABELS });
      await settle(page);
      const split = await splitOf(page, `align-${arrangement}`);
      assert.equal(split.visible.length, visibleFor.get(width), `${arrangement} at ${width}`);
      assert.equal(split.parked.length, 9 - visibleFor.get(width)!, `${arrangement} at ${width}`);
      assert.equal(split.more.visible, visibleFor.get(width)! < 9, `${arrangement} at ${width}`);
      splits[arrangement] = split.visible;
      const expected = gapFor.get(width);
      if (expected) {
        const gap = await page.evaluate((id) => parseFloat(getComputedStyle(document.querySelector(`#${id} .mtrl-toolbar__bar`) as HTMLElement).gap), `align-${arrangement}`);
        const want = arrangement === "spread" ? expected[0] : expected[1];
        assert.ok(Math.abs(gap - want) < 0.001, `${arrangement} at ${width}: gap ${gap}, expected ${want}`);
      }
    }
    assert.deepEqual(splits.spread, splits.center, `width ${width}: alignment preserves the action count`);
  }
});

test("fit vertical and unplaced: height thresholds, vertical FAB, unplaced frame room", async ({ page }) => {
  await visit(page);
  for (const [height, visible] of [[528, 9], [527, 7]] as const) {
    await mountFactory(page, { id: "vert", width: 400, height, orientation: "vertical", placement: "end", labels: LABELS });
    await settle(page);
    const split = await splitOf(page, "vert");
    assert.equal(split.visible.length, visible, `vertical height ${height}`);
    assert.equal(split.parked.length, 9 - visible);
    assert.equal(split.more.visible, visible < 9);
  }
  for (const [height, visible] of [[640, 9], [576, 7]] as const) {
    await mountFactory(page, { id: "vert-fab", width: 400, height, orientation: "vertical", placement: "end", labels: LABELS, fab: true });
    await settle(page);
    const split = await splitOf(page, "vert-fab");
    assert.equal(split.visible.length, visible, `vertical FAB height ${height}`);
    assert.equal(split.parked.length, 9 - visible);
  }
  await mountFactory(page, { id: "unplaced-h", width: 400, height: 200, placement: "none", labels: LABELS });
  await settle(page);
  const unplacedH = await splitOf(page, "unplaced-h");
  assert.equal(unplacedH.visible.length, 6);
  assert.equal(unplacedH.parked.length, 3);
  assert.equal(unplacedH.more.visible, true);
  for (const [height, visible] of [[480, 9], [479, 7]] as const) {
    await mountFactory(page, { id: "unplaced-v", width: 400, height, orientation: "vertical", placement: "none", labels: LABELS });
    await settle(page);
    const split = await splitOf(page, "unplaced-v");
    assert.equal(split.visible.length, visible, `unplaced vertical height ${height}`);
    assert.equal(split.parked.length, 9 - visible);
  }
});

const menuRows = (page: Page): Promise<{
  id: string; role: string | null; checked: string | null; disabled: string | null;
  text: string; selected: boolean; directional: boolean; icon: string | null;
}[]> => page.evaluate(() => Array.from(document.querySelectorAll(".mtrl-menu .mtrl-menu__item")).map((item) => {
  const icon = item.querySelector(".mtrl-menu__item-icon");
  return {
    id: item.getAttribute("data-id") ?? "",
    role: item.getAttribute("role"),
    checked: item.getAttribute("aria-checked"),
    disabled: item.getAttribute("aria-disabled"),
    text: item.querySelector(".mtrl-menu__item-text")?.textContent?.trim() ?? "",
    selected: item.classList.contains("mtrl-menu__item--selected"),
    directional: !!icon?.classList.contains("mtrl-icon--directional"),
    icon: icon?.querySelector("svg")?.getAttribute("data-icon") ?? null,
  };
}));

test("automatic overflow menu: loaded on first open, projects parked actions, mirrors toggles, clicks originals once", async ({ page }) => {
  await visit(page);
  await page.evaluate(() => {
    const api = (window as unknown as { api: FixtureApi }).api;
    const pane = document.getElementById("pane")!;
    pane.style.width = "320px";
    pane.style.height = "200px";
    const icon = (name: string) =>
      `<svg viewBox="0 0 24 24" data-icon="${name}"><path d="M4 4h16v16H4z"/></svg>`;
    const items = [
      { icon: icon("bold"), ariaLabel: "Bold" },
      { icon: icon("italic"), ariaLabel: "Italic" },
      { icon: icon("underline"), ariaLabel: "Underline" },
      { icon: icon("strike"), ariaLabel: "Strike" },
      { icon: icon("highlight"), selectedIcon: icon("highlight-filled"), ariaLabel: "Highlight", toggle: true, selected: true },
      { icon: icon("colour"), ariaLabel: "Text colour", toggle: true },
      { icon: icon("link"), ariaLabel: "Link", iconDirectional: true },
      { icon: icon("align"), ariaLabel: "Align", disabled: true },
      { icon: icon("share"), ariaLabel: "Share" },
    ];
    const tb = api.createToolbar({ variant: "floating", placement: "bottom", ariaLabel: "Automatic", items });
    tb.element.id = "menu-auto";
    pane.replaceChildren(tb.element);
  });
  await settle(page);
  assert.equal(await page.locator("#menu-auto .mtrl-toolbar__overflow").count(), 1);
  assert.equal(await page.locator(".mtrl-menu").count(), 0, "the menu is not created before the first open");
  await page.evaluate(() => {
    const clicks: Record<string, number> = ((window as unknown as { menuClicks: Record<string, number> }).menuClicks = {});
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("#menu-auto .mtrl-toolbar__strip > *"))) {
      const name = el.getAttribute("aria-label")!;
      el.addEventListener("click", () => { clicks[name] = (clicks[name] ?? 0) + 1; });
    }
  });
  await page.locator("#menu-auto .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  const first = await menuRows(page);
  assert.deepEqual(first.map((row) => row.text), ["Highlight", "Text colour", "Link", "Align", "Share"]);
  for (const row of first) assert.ok(row.id.startsWith("__mtrl-toolbar-"), `private row id ${row.id}`);
  assert.deepEqual(
    { role: first[0]!.role, checked: first[0]!.checked, selected: first[0]!.selected, icon: first[0]!.icon },
    { role: "menuitemcheckbox", checked: "true", selected: true, icon: "highlight-filled" },
    "selected toggle shows a check and its selected icon"
  );
  assert.deepEqual(
    { role: first[1]!.role, checked: first[1]!.checked, selected: first[1]!.selected, icon: first[1]!.icon },
    { role: "menuitemcheckbox", checked: "false", selected: false, icon: "colour" }
  );
  assert.equal(first[2]!.directional, true, "trusted icon keeps its direction");
  assert.equal(first[2]!.icon, "link");
  assert.equal(first[3]!.disabled, "true");
  assert.equal(first[4]!.role, "menuitem");

  // Disabled row does not click its original and leaves the menu open.
  await page.locator(".mtrl-menu .mtrl-menu__item", { hasText: "Align" }).dispatchEvent("click");
  await page.waitForTimeout(50);
  assert.equal(await page.locator(".mtrl-menu--visible").count(), 1, "a disabled row keeps the menu open");
  assert.equal(await page.evaluate(() => (window as unknown as { menuClicks: Record<string, number> }).menuClicks.Align ?? 0), 0);

  // While open, selected and disabled states mirror the original controls.
  await page.evaluate(() => {
    const original = (name: string) => document.querySelector<HTMLElement>(`#menu-auto .mtrl-toolbar__strip [aria-label="${name}"]`)!;
    original("Text colour").setAttribute("aria-pressed", "true");
    original("Align").removeAttribute("disabled");
    original("Share").setAttribute("aria-disabled", "true");
  });
  await page.waitForFunction(() => {
    const rows = Array.from(document.querySelectorAll(".mtrl-menu .mtrl-menu__item"));
    const text = (name: string) => rows.find((row) => row.textContent?.includes(name))!;
    return text("Text colour").getAttribute("aria-checked") === "true"
      && text("Align").getAttribute("aria-disabled") === "false"
      && text("Share").getAttribute("aria-disabled") === "true";
  });
  const mirrored = await menuRows(page);
  assert.equal(mirrored[0]!.selected, true);
  assert.equal(mirrored[1]!.selected, true, "two toggle rows carry their checks at once");

  // Clicking an automatic row clicks the original control once and closes.
  await page.locator(".mtrl-menu .mtrl-menu__item", { hasText: "Highlight" }).click();
  await page.waitForFunction(() => document.querySelector(".mtrl-menu--visible") === null);
  const clicks = await page.evaluate(() => (window as unknown as { menuClicks: Record<string, number> }).menuClicks);
  assert.equal(clicks.Highlight, 1, "the original control was clicked once");
  assert.equal(
    await page.evaluate(() => document.querySelector<HTMLElement>('#menu-auto [aria-label="Highlight"]')!.getAttribute("aria-pressed")),
    "false",
    "the original toggle changed state from the menu row"
  );
  assert.equal(await page.locator("#menu-auto .mtrl-toolbar__overflow").getAttribute("aria-expanded"), "false");
});

test("resize with the same split keeps the open More menu rows", async ({ page }) => {
  await visit(page);
  await mountFactory(page, { id: "steady", width: 320, labels: LABELS });
  await settle(page);
  const beforeSplit = await splitOf(page, "steady");
  assert.equal(beforeSplit.visible.length, 4);
  await page.locator("#steady .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  const before = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll(".mtrl-menu .mtrl-menu__item"));
    (window as unknown as { steadyRow?: Element | null }).steadyRow = rows[0] ?? null;
    return rows.map((row) => row.textContent?.trim());
  });
  assert.ok(before.length > 0);
  await resizePane(page, 340);
  const afterSplit = await splitOf(page, "steady");
  assert.deepEqual(afterSplit.visible, beforeSplit.visible);
  assert.deepEqual(afterSplit.parked, beforeSplit.parked);
  assert.equal(await page.locator(".mtrl-menu--visible").count(), 1, "the menu stays open");
  assert.equal(
    await page.evaluate(() => document.querySelector(".mtrl-menu .mtrl-menu__item") === (window as unknown as { steadyRow?: Element | null }).steadyRow),
    true,
    "an unchanged split does not rebuild the menu rows"
  );
  const after = await page.evaluate(() => Array.from(document.querySelectorAll(".mtrl-menu .mtrl-menu__item")).map((row) => row.textContent?.trim()));
  assert.deepEqual(after, before);
});

test("shared page menu: page rows stay first with a divider, rows update on resize and selections stay separate", async ({ page }) => {
  await visit(page);
  await page.evaluate(() => {
    const api = (window as unknown as { api: FixtureApi }).api;
    const pane = document.getElementById("pane")!;
    pane.style.width = "320px";
    pane.style.height = "200px";
    const makeIcon = (name: string) =>
      `<svg viewBox="0 0 24 24" data-icon="${name}"><path d="M4 4h16v16H4z"/></svg>`;
    const selects: string[] = ((window as unknown as { pageSelects: string[] }).pageSelects = []);
    const clicks: Record<string, number> = ((window as unknown as { menuClicks: Record<string, number> }).menuClicks = {});
    const items = ["Bold", "Italic", "Underline", "Strike", "Text colour", "Highlight", "Align", "Link", "Share"]
      .map((ariaLabel) => ({ icon: makeIcon(ariaLabel.toLowerCase()), ariaLabel }));
    const tb = api.createToolbar({
      variant: "floating",
      placement: "bottom",
      ariaLabel: "Shared page",
      items,
      overflow: (opener: HTMLElement) => api.createMenu({
        opener,
        items: [
          { id: "page-copy", text: "Copy page", icon: makeIcon("copy"), data: { page: 1 } },
          { id: "page-paste", text: "Paste page", icon: makeIcon("paste"), data: { page: 2 } },
        ],
        on: { select: (event: { item: { id: string } }) => selects.push(event.item.id) },
      }),
    });
    tb.element.id = "menu-shared";
    pane.replaceChildren(tb.element);
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("#menu-shared .mtrl-toolbar__strip > *"))) {
      const name = el.getAttribute("aria-label")!;
      el.addEventListener("click", () => { clicks[name] = (clicks[name] ?? 0) + 1; });
    }
  });
  await settle(page);
  await page.locator("#menu-shared .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  const rows = await menuRows(page);
  assert.deepEqual(rows.map((row) => row.text), ["Copy page", "Paste page", "Text colour", "Highlight", "Align", "Link", "Share"]);
  assert.equal(await page.locator(".mtrl-menu [role=separator]").count(), 1, "one divider separates the nonempty groups");
  assert.equal(await page.locator(".mtrl-menu .mtrl-menu__item").count(), 7);

  // Growing past nine actions plus the opener slot (600px) returns all
  // actions: the menu keeps only the page rows, no divider.
  await page.evaluate(() => { (document.getElementById("pane") as HTMLElement).style.width = "600px"; });
  await settle(page);
  const pageOnly = await menuRows(page);
  assert.deepEqual(pageOnly.map((row) => row.text), ["Copy page", "Paste page"]);
  assert.equal(await page.locator(".mtrl-menu [role=separator]").count(), 0);

  // Shrinking brings the automatic rows back through one shared opener.
  await page.evaluate(() => { (document.getElementById("pane") as HTMLElement).style.width = "320px"; });
  await settle(page);
  assert.deepEqual((await menuRows(page)).map((row) => row.text), ["Copy page", "Paste page", "Text colour", "Highlight", "Align", "Link", "Share"]);
  assert.equal(await page.locator("#menu-shared .mtrl-toolbar__overflow").count(), 1);

  // A page row invokes the page callback.
  await page.locator(".mtrl-menu .mtrl-menu__item", { hasText: "Copy page" }).click();
  await page.waitForFunction(() => document.querySelector(".mtrl-menu--visible") === null);
  assert.deepEqual(await page.evaluate(() => (window as unknown as { pageSelects: string[] }).pageSelects), ["page-copy"]);

  // An automatic row clicks its original once.
  await page.locator("#menu-shared .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  await page.locator(".mtrl-menu .mtrl-menu__item", { hasText: "Share" }).click();
  await page.waitForFunction(() => document.querySelector(".mtrl-menu--visible") === null);
  assert.equal(await page.evaluate(() => (window as unknown as { menuClicks: Record<string, number> }).menuClicks.Share), 1);
  assert.deepEqual(
    await page.evaluate(() => (window as unknown as { pageSelects: string[] }).pageSelects),
    ["page-copy"],
    "the page callback never fires for an automatic row"
  );
});

test("menu focus: Enter opens at the remembered row, Escape returns to More, a returning focused row closes and takes focus", async ({ page }) => {
  await visit(page);
  await mountFactory(page, { id: "focus-menu", width: 512, labels: LABELS });
  await settle(page);
  await page.evaluate(() => { (document.querySelector('#focus-menu [aria-label="Highlight"]') as HTMLElement).focus(); });
  await page.evaluate(() => { (document.getElementById("pane") as HTMLElement).style.width = "320px"; });
  await settle(page);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "More options");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".mtrl-menu--visible");
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === "Highlight");
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("role")), "menuitem");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelector(".mtrl-menu--visible") === null);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "More options");
  assert.equal(await page.locator("#focus-menu .mtrl-toolbar__overflow").getAttribute("aria-expanded"), "false");

  // Open again and focus another row; growing restores it, closes the menu
  // and focuses the original action.
  await page.keyboard.press("Enter");
  await page.waitForSelector(".mtrl-menu--visible");
  await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll<HTMLElement>(".mtrl-menu .mtrl-menu__item"));
    rows.find((row) => row.textContent?.trim() === "Text colour")!.focus();
  });
  await page.evaluate(() => { (document.getElementById("pane") as HTMLElement).style.width = "512px"; });
  await page.waitForFunction(() =>
    document.querySelector(".mtrl-menu--visible") === null
    && document.activeElement?.getAttribute("aria-label") === "Text colour"
  );
  assert.equal(await page.locator("#focus-menu .mtrl-toolbar__strip > .mtrl-toolbar__item--parked").count(), 0);
});

test("pointer-opened More closes when the pane widens past the split and restores focus", async ({ page }) => {
  await visit(page);
  await mountFactory(page, { id: "pointer-wide", width: 320, labels: LABELS });
  await settle(page);
  await page.locator("#pointer-wide .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  await page.waitForFunction(() => {
    const menu = document.querySelector(".mtrl-menu--visible");
    return !!menu && document.activeElement === menu;
  }, undefined, { timeout: 3000 });
  await resizePane(page, 512);
  await page.waitForFunction(() => {
    const overflow = document.querySelector("#pointer-wide .mtrl-toolbar__overflow");
    const menus = Array.from(document.querySelectorAll(".mtrl-menu"));
    return document.querySelectorAll(".mtrl-menu--visible").length === 0
      && menus.every((menu) => !menu.matches(":popover-open"))
      && overflow?.getAttribute("aria-expanded") === "false"
      && document.activeElement?.getAttribute("aria-label") === "Text colour";
  }, undefined, { timeout: 3000 });
});

test("separate stylesheets: without the menu sheet the strip scrolls and there is no automatic More; with it the menu works", async ({ page }) => {
  const warnings: string[] = [];
  page.on("console", (message) => { if (message.type() === "warning") warnings.push(message.text()); });
  await page.goto(`${server.url.href}toolbar-only`);
  await page.waitForFunction(() => Reflect.get(window, "ready") === true);
  await mountFactory(page, { id: "styles-only", width: 320, labels: LABELS });
  await settle(page);
  const bare = await page.evaluate(() => {
    const root = document.getElementById("styles-only") as HTMLElement;
    const strip = root.querySelector(".mtrl-toolbar__strip") as HTMLElement;
    return {
      more: root.querySelectorAll(".mtrl-toolbar__overflow").length,
      parked: root.querySelectorAll(".mtrl-toolbar__item--parked").length,
      scrollWidth: strip.scrollWidth,
      clientWidth: strip.clientWidth,
    };
  });
  assert.equal(bare.more, 0, "no automatic More without the menu stylesheet");
  assert.equal(bare.parked, 0, "no action is parked without the menu stylesheet");
  assert.ok(bare.scrollWidth > bare.clientWidth, "the strip scrolls as it did before");
  assert.equal(warnings.filter((line) => line.includes("material/styles/menu")).length, 1, "one development hint names the missing stylesheet");

  await mountFactory(page, { id: "styles-shared", width: 320, labels: LABELS, overflow: "shared" });
  await settle(page);
  const shared = await splitOf(page, "styles-shared");
  assert.equal(shared.more.visible, true, "the page's own opener stays as it is");
  assert.equal(shared.parked.length, 0, "no automatic parking without the menu stylesheet");
  assert.equal(shared.visible.length, 9);
  await page.locator("#styles-shared .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelector(".mtrl-menu--visible") === null);

  await page.goto(server.url.href);
  await page.waitForFunction(() => Reflect.get(window, "ready") === true);
  await mountFactory(page, { id: "styles-with-menu", width: 320, labels: LABELS });
  await settle(page);
  await page.locator("#styles-with-menu .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  const withMenuSheet = await page.evaluate(() => {
    const item = document.querySelector<HTMLElement>(".mtrl-menu .mtrl-menu__item")!;
    const menu = document.querySelector<HTMLElement>(".mtrl-menu")!;
    const row = getComputedStyle(item);
    const sheet = getComputedStyle(menu);
    return { display: row.display, minHeight: row.minHeight, menuBackground: sheet.backgroundColor };
  });
  assert.equal(withMenuSheet.display, "flex", "with the menu sheet the row lays out");
  assert.notEqual(withMenuSheet.menuBackground, "rgba(0, 0, 0, 0)", "with the menu sheet the surface is painted");
  assert.ok(parseFloat(withMenuSheet.minHeight) >= 40, `menu row height ${withMenuSheet.minHeight}`);
});

const resizePane = async (page: Page, width: number): Promise<void> => {
  await page.evaluate((width) => { (document.getElementById("pane") as HTMLElement).style.width = `${width}px`; }, width);
  await settle(page);
  await settle(page);
};

test("empty page menu: automatic More parks actions in a narrow bar and disappears once every action fits", async ({ page }) => {
  await visit(page);
  await mountFactory(page, { id: "mine", width: 320, labels: LABELS, overflow: "empty" });
  await settle(page);
  const narrow = await splitOf(page, "mine");
  assert.equal(narrow.parked.length, 5);
  assert.equal(narrow.more.visible, true);
  await resizePane(page, 512);
  const a = await splitOf(page, "mine");
  assert.equal(a.visible.length, 9, "all nine actions fit at 512");
  assert.equal(a.parked.length, 0);
  assert.equal(a.more.visible, false, "no More once every action fits");
  await resizePane(page, 620);
  const b = await splitOf(page, "mine");
  assert.equal(b.visible.length, 9);
  assert.equal(b.more.visible, false, "no empty More at 620");
  assert.equal(await page.evaluate(() => (window as unknown as { pm: { getItems(): unknown[] } }).pm.getItems().length), 0);
});

test("autoOverflow false: a page setItems replacement survives a resize", async ({ page }) => {
  await visit(page);
  await mountFactory(page, {
    id: "mine", width: 500, labels: LABELS, autoOverflow: false, overflow: "shared",
    pageItems: [{ id: "old", text: "Old", data: { page: 1 } }],
  });
  await settle(page);
  await page.evaluate(() => {
    (window as unknown as { pm: { setItems(items: unknown[]): void } }).pm.setItems([{ id: "new", text: "New", data: { page: 2 } }]);
  });
  await resizePane(page, 460);
  await page.locator("#mine .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  const items = await page.evaluate(() =>
    (window as unknown as { pm: { getItems(): { id: string; data?: { page?: number } }[] } }).pm.getItems()
      .map((item) => [item.id, item.data?.page])
  );
  assert.deepEqual(items, [["new", 2]]);
  assert.deepEqual((await menuRows(page)).map((row) => row.text), ["New"]);
});

test("page callback id like an automatic row id still reaches the page callback", async ({ page }) => {
  await visit(page);
  await mountFactory(page, {
    id: "mine", width: 320, labels: LABELS, overflow: "shared",
    pageItems: [{ id: "__mtrl-toolbar-8", text: "Copy", data: { page: 1 } }],
  });
  await settle(page);
  await page.evaluate(() => {
    const clicks: string[] = ((window as unknown as { clicks: string[] }).clicks = []);
    for (const element of Array.from(document.querySelectorAll<HTMLElement>("#mine .mtrl-toolbar__strip > *"))) {
      element.addEventListener("click", () => clicks.push(element.getAttribute("aria-label")!));
    }
  });
  await page.locator("#mine .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  await page.locator(".mtrl-menu .mtrl-menu__item", { hasText: "Copy" }).click();
  await page.waitForFunction(() => document.querySelector(".mtrl-menu--visible") === null);
  assert.deepEqual(
    await page.evaluate(() => [
      (window as unknown as { pageSelects: unknown[] }).pageSelects,
      (window as unknown as { clicks: string[] }).clicks,
    ]),
    [[["__mtrl-toolbar-8", 1]], []]
  );
});

test("shared row identity: Enter on a parked Share never activates a page Copy with the same candidate id", async ({ page }) => {
  await visit(page);
  await mountFactory(page, {
    id: "mine", width: 630, labels: LABELS, overflow: "shared",
    pageItems: [{ id: "__mtrl-toolbar-8", text: "Copy" }],
  });
  await settle(page);
  await page.evaluate(() => {
    const share = document.querySelector<HTMLElement>('#mine [aria-label="Share"]')!;
    share.addEventListener("click", () => { document.body.dataset.clicked = "Share"; });
    share.focus();
    document.getElementById("pane")!.style.width = "320px";
  });
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "More options");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".mtrl-menu--visible");
  await page.waitForFunction(() => document.activeElement?.matches(".mtrl-menu__item"));
  await settle(page);
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Share");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => !document.querySelector(".mtrl-menu--visible"));
  assert.deepEqual(await page.evaluate(() => [document.body.dataset.clicked, Reflect.get(window, "pageSelects")]), ["Share", []]);
});

test("shared row identity: selecting a page id after opening keeps automatic actions plain", async ({ page }) => {
  await visit(page);
  await mountFactory(page, { id: "mine", width: 320, labels: LABELS, overflow: "shared" });
  await settle(page);
  // Give the page an id already used by the projection, regardless of how
  // that id was generated. The page keeps its id when More opens again.
  const id = await page.evaluate(() => {
    const { pm } = window as unknown as {
      pm: { getItems(): { id: string; text?: string }[]; setItems(items: unknown[]): void };
    };
    const share = pm.getItems().find(item => item.text === "Share")!;
    pm.setItems([{ id: share.id, text: "Copy" }]);
    return share.id;
  });
  await page.locator("#mine .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  await page.evaluate(id => {
    (window as unknown as { pm: { setSelected(id: string): void } }).pm.setSelected(id);
  }, id);
  const rows = await menuRows(page);
  const share = rows.find(row => row.text === "Share")!;
  assert.deepEqual([share.role, share.checked, share.selected], ["menuitem", null, false]);
  assert.deepEqual(rows.filter(row => row.selected).map(row => row.id), [id]);
  assert.equal(new Set(rows.map(row => row.id)).size, rows.length);
});

test("shared state observer: disabled follows a resize while open and a change made while closed", async ({ page }) => {
  await visit(page);
  await mountFactory(page, { id: "mine", width: 630, labels: LABELS, overflow: "shared" });
  await settle(page);
  assert.equal((await splitOf(page, "mine")).parked.length, 0, "nothing is parked at 630");
  await page.locator("#mine .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  await resizePane(page, 320);
  await page.evaluate(() => {
    (document.querySelector('#mine [aria-label="Share"]') as HTMLButtonElement).disabled = true;
  });
  await page.waitForFunction(() => {
    const rows = Array.from(document.querySelectorAll(".mtrl-menu .mtrl-menu__item"));
    return rows.some((row) => row.textContent?.trim() === "Share" && row.getAttribute("aria-disabled") === "true");
  }, undefined, { timeout: 3000 });
  assert.equal(await page.locator(".mtrl-menu .mtrl-menu__item", { hasText: "Share" }).getAttribute("aria-disabled"), "true");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelectorAll(".mtrl-menu").length === 0, undefined, { timeout: 3000 });

  await mountFactory(page, { id: "closed", width: 320, labels: LABELS, overflow: "none" });
  await settle(page);
  await page.locator("#closed .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  await page.keyboard.press("Escape");
  await page.waitForSelector(".mtrl-menu--visible", { state: "detached", timeout: 3000 });
  await page.evaluate(() => {
    (document.querySelector('#closed [aria-label="Share"]') as HTMLButtonElement).disabled = true;
  });
  await settle(page);
  await page.locator("#closed .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  await page.waitForFunction(() => {
    const rows = Array.from(document.querySelectorAll(".mtrl-menu .mtrl-menu__item"));
    return rows.some((row) => row.textContent?.trim() === "Share" && row.getAttribute("aria-disabled") === "true");
  }, undefined, { timeout: 3000 });
  assert.equal(await page.locator(".mtrl-menu .mtrl-menu__item", { hasText: "Share" }).getAttribute("aria-disabled"), "true");
});

test("removing an earlier action before ResizeObserver runs keeps the clicked row's target", async ({ page }) => {
  await visit(page);
  await mountFactory(page, { id: "mine", width: 320, labels: LABELS });
  await settle(page);
  await page.evaluate(() => {
    const presses: string[] = ((window as unknown as { presses: string[] }).presses = []);
    for (const element of Array.from(document.querySelectorAll<HTMLElement>("#mine .mtrl-toolbar__strip > *"))) {
      element.addEventListener("click", () => presses.push(element.getAttribute("aria-label")!));
    }
  });
  await page.locator("#mine .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  const presses = await page.evaluate(() => {
    const row = Array.from(document.querySelectorAll<HTMLElement>(".mtrl-menu .mtrl-menu__item"))
      .find((element) => element.textContent?.trim() === "Highlight")!;
    const bar = (window as unknown as { bar: { remove(item: HTMLElement): void; getItems(): HTMLElement[] } }).bar;
    bar.remove(bar.getItems()[0]!);
    row.click();
    return (window as unknown as { presses: string[] }).presses;
  });
  assert.deepEqual(presses, ["Highlight"]);
});

for (const mode of ["owned", "shared"] as const) {
  test(`open More drops a removed action (${mode} menu)`, async ({ page }) => {
    await visit(page);
    await mountFactory(page, {
      id: "remove-row",
      width: 320,
      labels: LABELS,
      overflow: mode === "shared" ? "shared" : "none",
      ...(mode === "shared" ? { pageItems: [] } : {}),
    });
    await settle(page);
    await page.evaluate(() => {
      const clicks: Record<string, number> = {};
      (window as unknown as { rowClicks: Record<string, number> }).rowClicks = clicks;
      for (const element of Array.from(document.querySelectorAll<HTMLElement>("#remove-row .mtrl-toolbar__strip > *"))) {
        element.addEventListener("click", () => {
          const label = element.getAttribute("aria-label")!;
          clicks[label] = (clicks[label] ?? 0) + 1;
        });
      }
    });
    await page.locator("#remove-row .mtrl-toolbar__overflow").click();
    await page.waitForSelector(".mtrl-menu--visible");
    await settle(page);
    await page.locator(".mtrl-menu .mtrl-menu__item", { hasText: "Highlight" }).focus();
    assert.equal(await activeRowText(page), "Highlight");
    await page.evaluate(() => {
      const bar = (window as unknown as { bar: { remove(item: HTMLElement): void; getItems(): HTMLElement[] } }).bar;
      bar.remove(bar.getItems()[8]!);
    });
    await settle(page);
    await settle(page);
    assert.equal(await page.locator(".mtrl-menu--visible").count(), 1, "the menu stays open");
    assert.deepEqual((await menuRows(page)).map((row) => row.text), ["Text colour", "Highlight", "Align", "Link"]);
    assert.equal(await page.locator(".mtrl-menu--visible .mtrl-menu__item", { hasText: "Share" }).count(), 0);
    assert.equal(await activeRowText(page), "Highlight");
    await page.locator(".mtrl-menu .mtrl-menu__item", { hasText: "Highlight" }).click();
    await page.waitForFunction(() => document.querySelector(".mtrl-menu--visible") === null);
    assert.equal(await page.evaluate(() => (window as unknown as { rowClicks: Record<string, number> }).rowClicks.Highlight), 1);
  });
}

test("page selection does not turn automatic action rows into radios", async ({ page }) => {
  await visit(page);
  await mountFactory(page, {
    id: "mine", width: 320, labels: LABELS, overflow: "shared",
    pageItems: [{ id: "copy", text: "Copy", data: { page: 1 } }],
  });
  await settle(page);
  await page.evaluate(() => {
    (window as unknown as { pm: { setSelected(id: string | null): void } }).pm.setSelected("copy");
  });
  await page.locator("#mine .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  const rows = await menuRows(page);
  const byText = (text: string) => rows.find((row) => row.text === text)!;
  assert.equal(byText("Share").role, "menuitem");
  assert.equal(byText("Link").role, "menuitem");
  assert.equal(byText("Copy").role, "menuitemradio");
  assert.equal(byText("Copy").checked, "true");
  assert.equal(byText("Copy").selected, true);
});

const visitSplit = async (page: Page): Promise<void> => {
  await page.goto(`${server.url.href}cold`);
  await page.waitForFunction(() => Reflect.get(window, "ready") === true);
};

const mountCold = async (page: Page, dbl = false): Promise<void> => {
  await page.evaluate(({ labels, icon, dbl }) => {
    const api = (window as unknown as {
      api: { createToolbar: (config: Record<string, unknown>) => { element: HTMLElement; getItems(): HTMLElement[] } };
    }).api;
    const pane = document.getElementById("pane") as HTMLElement;
    pane.style.cssText = "width:320px;height:560px;position:relative;overflow:visible";
    const presses: string[] = ((window as unknown as { presses: string[]; bars: Record<string, unknown> }).presses = []);
    const bars: Record<string, unknown> = ((window as unknown as { bars: Record<string, unknown> }).bars = {});
    for (const id of (dbl ? ["A", "B"] : ["A"])) {
      const holder = document.createElement("div");
      holder.id = id;
      holder.style.cssText = "position:relative;height:270px;width:320px";
      const toolbar = api.createToolbar({
        variant: "floating",
        placement: "bottom",
        ariaLabel: id,
        items: labels.map((ariaLabel) => ({ ariaLabel: id + ariaLabel, icon })),
      });
      toolbar.element.id = `${id}bar`;
      bars[id] = toolbar;
      holder.append(toolbar.element);
      pane.append(holder);
      for (const element of toolbar.getItems()) {
        element.addEventListener("click", () => presses.push(element.getAttribute("aria-label")!));
      }
    }
  }, { labels: LABELS, icon: ICON, dbl });
  await settle(page);
};

const coldMore = (page: Page, id = "A") => page.locator(`#${id} .mtrl-toolbar__overflow`);
const visibleRows = (page: Page): Promise<string[]> => page.locator(".mtrl-menu--visible .mtrl-menu__item").allTextContents();

test("cold menu chunk failure: local scrolling returns, More leaves the focus order and no row is parked", async ({ page }) => {
  await visitSplit(page);
  await mountCold(page);
  let requests = 0;
  await page.route("**/*.js", async (route) => { requests++; await route.abort(); });
  await coldMore(page).click();
  await page.waitForTimeout(300);
  const got = await page.evaluate(() => {
    const strip = document.querySelector("#A .mtrl-toolbar__strip") as HTMLElement;
    return [
      strip.querySelectorAll("[inert]").length,
      strip.scrollWidth > strip.clientWidth,
      (document.querySelector("#A .mtrl-toolbar__overflow") as HTMLElement).hasAttribute("inert"),
    ];
  });
  assert.ok(requests > 0, "the deferred menu chunk was requested");
  assert.deepEqual(got, [0, true, true]);
});

for (const cancel of ["outside", "escape", "hide", "grow", "destroy", "second"] as const) {
  test(`cold delayed menu import: ${cancel} cancels the pending open`, async ({ page }) => {
    await visitSplit(page);
    await mountCold(page, cancel === "second");
    let unlock!: () => void;
    const gate = new Promise<void>((resolve) => { unlock = resolve; });
    let started!: (value: boolean) => void;
    const ready = new Promise<boolean | void>((resolve) => { started = resolve; });
    await page.route("**/*.js", async (route) => { started(true); await gate; await route.continue(); });
    await coldMore(page).click();
    const split = await Promise.race([ready, page.waitForTimeout(1300).then(() => false)]);
    assert.ok(split, "expected a split menu chunk");
    if (cancel === "outside") await page.locator("#outside").click();
    if (cancel === "escape") await page.keyboard.press("Escape");
    if (cancel === "hide") await page.evaluate(() => {
      (window as unknown as { bars: { A: { hide(): void } } }).bars.A.hide();
    });
    if (cancel === "grow") await page.evaluate(() => {
      (document.getElementById("A") as HTMLElement).style.width = "650px";
    });
    if (cancel === "destroy") await page.evaluate(() => {
      (window as unknown as { bars: { A: { destroy(): void } } }).bars.A.destroy();
    });
    if (cancel === "second") await coldMore(page, "B").click();
    await settle(page);
    unlock();
    await page.waitForTimeout(450);
    await settle(page);
    const rows = await visibleRows(page);
    if (cancel === "second") {
      assert.deepEqual(rows, ["BText colour", "BHighlight", "BAlign", "BLink", "BShare"]);
    } else {
      assert.deepEqual(rows, []);
    }
  });
}

test("cold two toolbars sequential: A, B, A each act on their own items", async ({ page }) => {
  await visitSplit(page);
  await mountCold(page, true);
  for (const id of ["A", "B", "A"]) {
    await coldMore(page, id).click();
    await page.waitForFunction(
      (id) => Array.from(document.querySelectorAll(".mtrl-menu--visible .mtrl-menu__item")).some((row) => row.textContent?.trim() === `${id}Share`),
      id,
      { timeout: 3000 },
    );
    await page.locator(".mtrl-menu--visible .mtrl-menu__item", { hasText: `${id}Share` }).click();
    await settle(page);
  }
  assert.deepEqual(await page.evaluate(() => (window as unknown as { presses: string[] }).presses), ["AShare", "BShare", "AShare"]);
});

test("cold partial return: growing restores the focused row, closes the menu and focuses the original", async ({ page }) => {
  await visitSplit(page);
  await mountCold(page);
  await coldMore(page).click();
  await page.waitForSelector(".mtrl-menu--visible", { timeout: 3000 });
  await settle(page);
  await page.locator(".mtrl-menu--visible .mtrl-menu__item", { hasText: "AText colour" }).focus();
  await page.evaluate(() => { (document.getElementById("A") as HTMLElement).style.width = "360px"; });
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "AText colour"
      && document.querySelectorAll(".mtrl-menu--visible").length === 0
      && document.querySelector("#A .mtrl-toolbar__overflow")?.getAttribute("aria-expanded") === "false",
    undefined,
    { timeout: 3000 },
  );
  assert.deepEqual(
    await page.evaluate(() => [
      document.activeElement?.getAttribute("aria-label"),
      document.querySelectorAll(".mtrl-menu--visible").length,
      document.querySelector("#A .mtrl-toolbar__overflow")?.getAttribute("aria-expanded"),
    ]),
    ["AText colour", 0, "false"],
  );
});

for (const autoOverflow of [true, false] as const) {
  test(`deferred page menu: no early load or page error, rows after Enter, Escape returns to More (autoOverflow ${autoOverflow})`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await visitSplit(page);
    const requests: string[] = [];
    page.on("request", (request) => {
      if (/\.js($|\?)/.test(request.url())) requests.push(request.url());
    });
    await page.evaluate(({ autoOverflow, labels, icon }) => {
      const api = (window as unknown as {
        api: {
          createToolbar(config: Record<string, unknown>): { element: HTMLElement };
          createDeferredMenu(config: Record<string, unknown>): { element: HTMLElement | null };
        };
      }).api;
      const pane = document.getElementById("pane") as HTMLElement;
      pane.style.cssText = "width:320px;height:200px;position:relative;overflow:hidden";
      const toolbar = api.createToolbar({
        variant: "floating",
        placement: "bottom",
        ariaLabel: "Deferred",
        autoOverflow,
        overflow: (opener: HTMLElement) => api.createDeferredMenu({
          opener,
          items: [{ id: "p", text: "Page" }],
        }),
        items: labels.map((ariaLabel) => ({ ariaLabel, icon })),
      });
      toolbar.element.id = "deferred-bar";
      pane.replaceChildren(toolbar.element);
    }, { autoOverflow, labels: LABELS, icon: ICON });
    await settle(page);
    await settle(page);
    assert.deepEqual(errors, [], "mounting and fitting a deferred menu does not throw");
    assert.deepEqual(requests, [], "the deferred menu implementation is not requested before open");
    await page.evaluate(() => { (document.querySelector("#deferred-bar .mtrl-toolbar__overflow") as HTMLElement).focus(); });
    await page.keyboard.press("Enter");
    await page.waitForSelector(".mtrl-menu--visible", { timeout: 3000 });
    await page.waitForFunction(() => document.querySelector(".mtrl-menu .mtrl-menu__item") !== null, undefined, { timeout: 3000 });
    await settle(page);
    assert.deepEqual(errors, [], "opening the deferred menu does not throw");
    assert.ok(requests.length > 0, "the deferred menu implementation loads on open");
    const rows = (await menuRows(page)).map((row) => row.text);
    assert.deepEqual(rows, autoOverflow
      ? ["Page", "Text colour", "Highlight", "Align", "Link", "Share"]
      : ["Page"]);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector(".mtrl-menu--visible") === null, undefined, { timeout: 3000 });
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "More options");
    assert.equal(await page.locator("#deferred-bar .mtrl-toolbar__overflow").getAttribute("aria-expanded"), "false");
  });
}

const openSharedMenu = async (page: Page, id = "copy"): Promise<void> => {
  await visit(page);
  await mountFactory(page, {
    id: "mine", width: 320, labels: LABELS, overflow: "shared",
    pageItems: [{ id, text: "Copy", data: { page: 1 } }],
  });
  await settle(page);
  await page.locator("#mine .mtrl-toolbar__overflow").click({ timeout: 3000 });
  await page.waitForSelector(".mtrl-menu--visible", { timeout: 3000 });
  await settle(page);
  await page.waitForTimeout(250);
};
const activeRowText = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => document.activeElement?.textContent?.trim().slice(0, 18));

test("shared row identity: a page row id with a quote keeps focus across a resize", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await openSharedMenu(page, 'say"yes');
  await page.locator(".mtrl-menu .mtrl-menu__item", { hasText: "Copy" }).focus();
  await resizePane(page, 360);
  assert.deepEqual(errors, []);
  assert.equal(await activeRowText(page), "Copy");
});

test("shared row identity: focus stays on Highlight after the first button is removed", async ({ page }) => {
  await openSharedMenu(page);
  await page.locator(".mtrl-menu .mtrl-menu__item", { hasText: "Highlight" }).focus();
  await page.evaluate(() => {
    const bar = (window as unknown as { bar: { remove(item: HTMLElement): void; getItems(): HTMLElement[] } }).bar;
    bar.remove(bar.getItems()[0]!);
  });
  await settle(page);
  await settle(page);
  assert.equal(await activeRowText(page), "Highlight");
});

test("shared row identity: a page row appended to current items does not duplicate Share", async ({ page }) => {
  await openSharedMenu(page);
  await page.evaluate(() => {
    const pm = (window as unknown as { pm: { getItems(): unknown[]; setItems(items: unknown[]): void } }).pm;
    pm.setItems([...pm.getItems(), { id: "extra", text: "Extra" }]);
  });
  await resizePane(page, 360);
  assert.equal(await page.locator(".mtrl-menu--visible .mtrl-menu__item", { hasText: "Share" }).count(), 1);
});

test("shared row identity: a retained copy of current items keeps one set of automatic rows across two resizes", async ({ page }) => {
  await openSharedMenu(page);
  await page.evaluate(() => {
    const pm = (window as unknown as { pm: { getItems(): unknown[] } }).pm;
    (window as unknown as { saved: unknown[] }).saved = [...pm.getItems()];
  });
  await resizePane(page, 360);
  await page.evaluate(() => {
    const pm = (window as unknown as { pm: { setItems(items: unknown[]): void } }).pm;
    pm.setItems([...(window as unknown as { saved: unknown[] }).saved, { id: "extra", text: "Extra" }]);
  });
  await resizePane(page, 412);
  const rows = await page.locator(".mtrl-menu--visible .mtrl-menu__item").allTextContents();
  assert.equal(rows.filter((text) => text.trim() === "Share").length, 1);
  assert.equal(rows.filter((text) => text.trim() === "Extra").length, 1);
  assert.equal(rows.filter((text) => text.trim() === "Copy").length, 1);
});

const visitShadow = async (page: Page): Promise<void> => {
  await page.goto(`${server.url.href}shadow`);
  await page.waitForFunction(() => Reflect.get(window, "ready") === true);
};
const prepareShadow = (page: Page, preloaded = false): Promise<void> => page.evaluate((preloaded) => {
  const api = (window as unknown as {
    api: {
      registerStyles(styles: Record<string, string>): void;
      defineToolbar(): void;
      defineIconButton(): void;
      defineButton(): void;
      registerDeferredStyle(name: string, load: () => Promise<unknown>): void;
    };
  }).api;
  const globals = window as unknown as { __sheets: Record<string, string>; __menuCss: string };
  api.registerStyles(preloaded ? { ...globals.__sheets, menu: globals.__menuCss } : globals.__sheets);
  api.defineToolbar();
  api.defineIconButton();
  api.defineButton();
  api.registerDeferredStyle("menu", () => import("/lazy-menu-style.js" as string));
}, preloaded);
const mountElementToolbars = (page: Page, count: number, width = 320): Promise<void> => page.evaluate(({ count, labels, icon, width }) => {
  const pane = document.getElementById("pane") as HTMLElement;
  pane.style.cssText = `width:${width}px;height:${count * 110 + 20}px;position:relative;overflow:hidden;margin:20px`;
  pane.replaceChildren();
  for (let index = 0; index < count; index++) {
    const holder = document.createElement("div");
    holder.id = `holder${index}`;
    holder.style.cssText = "position:relative;width:100%;height:100px";
    const host = document.createElement("m-toolbar") as HTMLElement & { component: { add(item: unknown): HTMLElement } };
    host.id = `bar${index}`;
    host.setAttribute("variant", "floating");
    host.setAttribute("placement", "bottom");
    host.setAttribute("aria-label", `Bar ${index}`);
    holder.append(host);
    pane.append(holder);
    for (const ariaLabel of labels) host.component.add({ ariaLabel, icon });
  }
}, { count, labels: LABELS, icon: ICON, width });
const mountFactoryToolbars = (page: Page, count: number): Promise<void> => page.evaluate(({ count, labels, icon }) => {
  const api = (window as unknown as {
    api: {
      createToolbar(config: Record<string, unknown>): { element: HTMLElement };
      registerStyles(styles: Record<string, string>): void;
      registerDeferredStyle(name: string, load: () => Promise<unknown>): void;
      adoptStyle(root: Node, name: string): Promise<void>;
    };
  }).api;
  const globals = window as unknown as { __sheets: Record<string, string> };
  api.registerStyles(globals.__sheets);
  api.registerDeferredStyle("menu", () => import("/lazy-menu-style.js" as string));
  const pane = document.getElementById("pane") as HTMLElement;
  pane.style.cssText = `width:320px;height:${count * 110 + 20}px;position:relative;overflow:hidden;margin:20px`;
  pane.replaceChildren();
  for (let index = 0; index < count; index++) {
    const holder = document.createElement("div");
    holder.id = `holder${index}`;
    holder.style.cssText = "position:relative;width:320px;height:100px";
    const toolbar = api.createToolbar({
      variant: "floating",
      placement: "bottom",
      ariaLabel: `Factory ${index}`,
      prepareMenu: (opener: HTMLElement) => api.adoptStyle(opener.getRootNode(), "menu"),
      items: labels.map((ariaLabel) => ({ ariaLabel, icon })),
    });
    toolbar.element.id = `bar${index}`;
    holder.append(toolbar.element);
    pane.append(holder);
  }
}, { count, labels: LABELS, icon: ICON });
const openShadowMore = async (page: Page, id = "bar0"): Promise<void> => {
  await page.locator(`#${id} .mtrl-toolbar__overflow`).click({ timeout: 3000 });
};
const shadowMenuInfo = (page: Page, id = "bar0") => page.evaluate((id) => {
  const host = document.getElementById(id)!;
  const searchRoot: ParentNode = host.shadowRoot ?? document;
  const menu = searchRoot.querySelector<HTMLElement>(".mtrl-menu");
  const row = menu?.querySelector<HTMLElement>(".mtrl-menu__item") ?? null;
  if (!menu || !row) return null;
  return {
    popover: menu.matches(":popover-open"),
    display: getComputedStyle(row).display,
    minHeight: getComputedStyle(row).minHeight,
    background: getComputedStyle(menu).backgroundColor,
  };
}, id);

test("shadow lazy style: a delayed leaf holds the first menu frame then opens styled and returns focus", async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let seen!: () => void;
  const requested = new Promise<void>((resolve) => { seen = resolve; });
  let styleRequests = 0;
  await page.route("**/*.js", async (route) => {
    if (route.request().url().endsWith("/lazy-menu-style.js")) {
      styleRequests++;
      seen();
      await gate;
      await route.continue();
      return;
    }
    await route.continue();
  });
  await visitShadow(page);
  await prepareShadow(page);
  await mountElementToolbars(page, 1);
  await settle(page);
  await page.evaluate(() => {
    const root = document.getElementById("bar0")!.shadowRoot!;
    const frames: string[] = ((window as unknown as { framesSeen: string[] }).framesSeen = []);
    const watch = (): void => {
      const row = root.querySelector<HTMLElement>(".mtrl-menu--visible .mtrl-menu__item");
      if (row) frames.push(getComputedStyle(row).display);
      requestAnimationFrame(watch);
    };
    watch();
  });
  await page.locator("#bar0 .mtrl-toolbar__overflow").click({ timeout: 3000 });
  await requested;
  await page.waitForTimeout(380);
  assert.deepEqual(
    await page.evaluate(() => [
      document.getElementById("bar0")!.shadowRoot!.querySelectorAll(".mtrl-menu--visible").length,
      (window as unknown as { framesSeen: string[] }).framesSeen.length,
    ]),
    [0, 0],
    "no menu frame paints while the stylesheet leaf is withheld"
  );
  assert.equal(styleRequests, 1);
  release();
  await page.waitForSelector("#bar0 .mtrl-menu--visible", { timeout: 3000 });
  await settle(page);
  assert.deepEqual([...new Set(await page.evaluate(() => (window as unknown as { framesSeen: string[] }).framesSeen))], ["flex"]);
  assert.deepEqual(await shadowMenuInfo(page), {
    popover: true,
    display: "flex",
    minHeight: "44px",
    background: "rgb(247, 242, 250)",
  });
  const focused = await page.evaluate(() => {
    const host = document.getElementById("bar0")!;
    const root = host.shadowRoot!;
    root.querySelector<HTMLElement>(".mtrl-menu--visible .mtrl-menu__item")!.focus();
    (document.getElementById("holder0") as HTMLElement).style.width = "360px";
    return new Promise<unknown>((resolve) => setTimeout(() => resolve([
      root.querySelectorAll(".mtrl-menu--visible").length,
      root.activeElement?.getAttribute("aria-label"),
    ]), 380));
  });
  assert.deepEqual(focused, [0, "Text colour"]);
});

test("shadow lazy style: a failed style leaf restores local scrolling and hides More", async ({ page }) => {
  await page.route("**/lazy-menu-style.js", (route) => route.abort());
  await visitShadow(page);
  await prepareShadow(page);
  await mountElementToolbars(page, 1);
  await settle(page);
  await openShadowMore(page);
  await page.waitForTimeout(300);
  const result = await page.evaluate(() => {
    const root = document.getElementById("bar0")!.shadowRoot!;
    const strip = root.querySelector<HTMLElement>(".mtrl-toolbar__strip")!;
    return [
      root.querySelectorAll(".mtrl-menu--visible").length,
      strip.querySelectorAll("[inert]").length,
      strip.scrollWidth > strip.clientWidth,
      root.querySelector<HTMLElement>(".mtrl-toolbar__overflow")!.hasAttribute("inert"),
    ];
  });
  assert.deepEqual(result, [0, 0, true, true]);
});

test("shadow lazy style: a failed Menu code chunk restores local scrolling and hides More", async ({ page }) => {
  await page.route("**/*.js", async (route) => {
    if (route.request().url().endsWith(menuChunk)) {
      await route.abort();
      return;
    }
    await route.continue();
  });
  await visitShadow(page);
  await prepareShadow(page);
  await mountElementToolbars(page, 1);
  await settle(page);
  await openShadowMore(page);
  await page.waitForTimeout(300);
  const result = await page.evaluate(() => {
    const root = document.getElementById("bar0")!.shadowRoot!;
    const strip = root.querySelector<HTMLElement>(".mtrl-toolbar__strip")!;
    return [
      root.querySelectorAll(".mtrl-menu--visible").length,
      strip.querySelectorAll("[inert]").length,
      strip.scrollWidth > strip.clientWidth,
      root.querySelector<HTMLElement>(".mtrl-toolbar__overflow")!.hasAttribute("inert"),
    ];
  });
  assert.deepEqual(result, [0, 0, true, true]);
});

test("shadow lazy style: two toolbars in one document root load and adopt the leaf once", async ({ page }) => {
  await visitShadow(page);
  await mountFactoryToolbars(page, 2);
  await settle(page);
  await openShadowMore(page, "bar0");
  await page.waitForSelector(".mtrl-menu--visible", { timeout: 3000 });
  await settle(page);
  const first = await shadowMenuInfo(page, "bar0");
  assert.deepEqual({ display: first?.display, minHeight: first?.minHeight, background: first?.background }, {
    display: "flex", minHeight: "44px", background: "rgb(247, 242, 250)",
  });
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelectorAll(".mtrl-menu--visible").length === 0);
  await openShadowMore(page, "bar1");
  await page.waitForSelector(".mtrl-menu--visible", { timeout: 3000 });
  await settle(page);
  const second = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>(".mtrl-menu--visible")).map((menu) => ({
    display: getComputedStyle(menu.querySelector<HTMLElement>(".mtrl-menu__item")!).display,
    background: getComputedStyle(menu).backgroundColor,
  })));
  assert.deepEqual(second, [{ display: "flex", background: "rgb(247, 242, 250)" }]);
  assert.equal(await page.evaluate(() => Reflect.get(window, "__styleLoads")), 1);
});

test("shadow lazy style: two shadow roots each adopt the leaf from one load", async ({ page }) => {
  await visitShadow(page);
  await prepareShadow(page);
  await mountElementToolbars(page, 2);
  await settle(page);
  await openShadowMore(page, "bar0");
  await page.waitForSelector("#bar0 .mtrl-menu--visible", { timeout: 3000 });
  await settle(page);
  assert.equal((await shadowMenuInfo(page, "bar0"))?.display, "flex");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.getElementById("bar0")!.shadowRoot!.querySelectorAll(".mtrl-menu--visible").length === 0);
  await openShadowMore(page, "bar1");
  await page.waitForSelector("#bar1 .mtrl-menu--visible", { timeout: 3000 });
  await settle(page);
  assert.equal((await shadowMenuInfo(page, "bar1"))?.display, "flex");
  assert.equal(await page.evaluate(() => Reflect.get(window, "__styleLoads")), 1);
  const adopted = await page.evaluate(() => ["bar0", "bar1"].map((id) => {
    const root = document.getElementById(id)!.shadowRoot!;
    return root.adoptedStyleSheets.some((sheet) => Array.from(sheet.cssRules).some((rule) => rule.cssText.includes("mtrl-menu")));
  }));
  assert.deepEqual(adopted, [true, true]);
});

test("shadow lazy style: preloaded menu CSS is adopted without fetching the leaf", async ({ page }) => {
  await visitShadow(page);
  await prepareShadow(page, true);
  await mountElementToolbars(page, 1);
  await settle(page);
  await openShadowMore(page);
  await page.waitForSelector("#bar0 .mtrl-menu--visible", { timeout: 3000 });
  await settle(page);
  const info = await shadowMenuInfo(page);
  assert.deepEqual({ display: info?.display, minHeight: info?.minHeight, background: info?.background }, {
    display: "flex", minHeight: "44px", background: "rgb(247, 242, 250)",
  });
  assert.equal(await page.evaluate(() => Reflect.get(window, "__styleLoads") ?? 0), 0);
});

test("shadow lazy style: a server-rendered toolbar adopts the leaf into its declarative root", async ({ page }) => {
  await page.goto(`${server.url.href}shadow-ssr`);
  await page.waitForFunction(() => Reflect.get(window, "ready") === true);
  await prepareShadow(page);
  await page.waitForFunction(() =>
    Array.from(document.getElementById("ssrbar")!.shadowRoot!.querySelectorAll("link")).every((link) => !!(link as HTMLLinkElement).sheet)
  );
  await page.evaluate(({ labels, icon }) => {
    const host = document.getElementById("ssrbar") as HTMLElement & { component: { add(item: unknown): HTMLElement } };
    for (const ariaLabel of labels) host.component.add({ ariaLabel, icon });
  }, { labels: LABELS, icon: ICON });
  await settle(page);
  await settle(page);
  assert.equal(await page.locator("#ssrbar .mtrl-toolbar__overflow").count(), 1);
  await openShadowMore(page, "ssrbar");
  await page.waitForSelector("#ssrbar .mtrl-menu--visible", { timeout: 3000 });
  await settle(page);
  const info = await shadowMenuInfo(page, "ssrbar");
  assert.deepEqual({ display: info?.display, minHeight: info?.minHeight, background: info?.background }, {
    display: "flex", minHeight: "44px", background: "rgb(247, 242, 250)",
  });
});

test("shadow pointer-opened More closes when the pane widens past the split and restores focus", async ({ page }) => {
  await visitShadow(page);
  await prepareShadow(page);
  await mountElementToolbars(page, 1);
  await settle(page);
  await openShadowMore(page);
  await page.waitForSelector("#bar0 .mtrl-menu--visible", { timeout: 3000 });
  await page.waitForFunction(() => {
    const root = document.getElementById("bar0")!.shadowRoot!;
    const menu = root.querySelector(".mtrl-menu--visible");
    return !!menu && root.activeElement === menu;
  }, undefined, { timeout: 3000 });
  await page.evaluate(() => { (document.getElementById("pane") as HTMLElement).style.width = "512px"; });
  await page.waitForFunction(() => {
    const root = document.getElementById("bar0")!.shadowRoot!;
    const overflow = root.querySelector(".mtrl-toolbar__overflow");
    return root.querySelectorAll(".mtrl-menu--visible").length === 0
      && Array.from(root.querySelectorAll(".mtrl-menu")).every((menu) => !menu.matches(":popover-open"))
      && overflow?.getAttribute("aria-expanded") === "false"
      && root.activeElement?.getAttribute("aria-label") === "Text colour";
  }, undefined, { timeout: 3000 });
});

const mountRealToolbar = async (page: Page, fallback: boolean): Promise<void> => {
  await page.goto(`${server.url.href}real${fallback ? "-fallback" : ""}`);
  await page.waitForFunction(() => Reflect.get(window, "ready") === true);
  await page.evaluate(({ labels, icon }) => {
    const host = document.getElementById("bar") as HTMLElement & {
      component: { add(item: { ariaLabel: string; icon: string }): HTMLElement };
    };
    for (const ariaLabel of labels) host.component.add({ ariaLabel, icon });
  }, { labels: LABELS, icon: ICON });
  await settle(page);
  await settle(page);
};

for (const fallback of [false, true] as const) {
  test(`real selective toolbar entry in a split build: no menu styles before open, one adoption (${fallback ? "fallback style" : "constructable sheet"})`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const menuRequests: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === realMenuChunk) menuRequests.push(realMenuChunk);
    });
    await mountRealToolbar(page, fallback);
    const inspect = () => page.evaluate(() => {
      const root = document.getElementById("bar")!.shadowRoot!;
      const hasMarker = (text: string) => text.includes("--mtrl-menu-ready:");
      const ruleText = (sheet: CSSStyleSheet): string => Array.from(sheet.cssRules).map((rule) => rule.cssText).join("");
      const menuSheets = root.adoptedStyleSheets.filter((sheet) => hasMarker(ruleText(sheet))).length;
      const menuStyles = Array.from(root.querySelectorAll("style")).filter((style) => hasMarker(style.textContent ?? "")).length;
      const documentMenu = Array.from(document.styleSheets).some((sheet) => {
        try {
          return hasMarker(ruleText(sheet));
        } catch {
          return false;
        }
      });
      return {
        overflow: !!root.querySelector(".mtrl-toolbar__overflow"),
        menuSheets,
        menuStyles,
        documentMenu,
        visible: root.querySelectorAll(".mtrl-menu--visible").length,
      };
    });
    assert.deepEqual(errors, []);
    assert.deepEqual(await inspect(), {
      overflow: true,
      menuSheets: 0,
      menuStyles: 0,
      documentMenu: false,
      visible: 0,
    });
    assert.deepEqual(menuRequests, [], "the deferred menu style chunk is not requested before open");
    await page.locator("#bar .mtrl-toolbar__overflow").click({ timeout: 3000 });
    await page.waitForSelector("#bar .mtrl-menu--visible", { timeout: 3000 });
    await settle(page);
    assert.deepEqual(errors, []);
    const opened = await inspect();
    assert.equal(opened.documentMenu, false, "the menu sheet is not adopted into the document");
    assert.equal(fallback ? opened.menuSheets : opened.menuStyles, 0);
    assert.equal(fallback ? opened.menuStyles : opened.menuSheets, 1, "one menu adoption into the toolbar's shadow root");
    assert.equal(menuRequests.length, 1, "the deferred menu style chunk loads once");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.getElementById("bar")!.shadowRoot!.querySelectorAll(".mtrl-menu--visible").length === 0, undefined, { timeout: 3000 });
    await page.locator("#bar .mtrl-toolbar__overflow").click({ timeout: 3000 });
    await page.waitForSelector("#bar .mtrl-menu--visible", { timeout: 3000 });
    await settle(page);
    const reopened = await inspect();
    assert.equal(fallback ? reopened.menuStyles : reopened.menuSheets, 1, "reopening does not adopt a second menu sheet");
    assert.equal(menuRequests.length, 1, "reopening does not load the deferred leaf again");
    assert.deepEqual(errors, []);
  });
}

type SlottedItemSpec = {
  kind: "icon" | "button" | "input" | "composite" | "overflow";
  name?: string;
  text?: string;
  width?: number;
  attrs?: Record<string, string>;
};
type SlottedOptions = {
  id?: string;
  width?: number;
  prefix?: string;
  items: SlottedItemSpec[];
  attrs?: Record<string, string>;
};

const definePrefixedElements = (page: Page, prefix: string): Promise<void> => page.evaluate((prefix) => {
  const api = (window as unknown as {
    api: {
      defineToolbar(options?: { prefix?: string }): void;
      defineIconButton(options?: { prefix?: string }): void;
      defineButton(options?: { prefix?: string }): void;
    };
  }).api;
  api.defineToolbar({ prefix });
  api.defineIconButton({ prefix });
  api.defineButton({ prefix });
}, prefix);

const mountSlotted = (page: Page, options: SlottedOptions): Promise<void> => page.evaluate(({ options, icon }) => {
  const id = options.id ?? "sbar";
  const prefix = options.prefix ? `${options.prefix}-` : "m-";
  const width = options.width ?? 320;
  const pane = document.getElementById("pane") as HTMLElement;
  pane.style.cssText = `width:${width}px;height:120px;position:relative;overflow:hidden;margin:20px`;
  const holder = document.createElement("div");
  holder.id = "slotted-holder";
  holder.style.cssText = `position:relative;width:${width}px;height:100px`;
  const toolbar = document.createElement(`${prefix}toolbar`);
  toolbar.id = id;
  toolbar.setAttribute("variant", "floating");
  toolbar.setAttribute("placement", "bottom");
  toolbar.setAttribute("aria-label", "Slotted bar");
  for (const [name, value] of Object.entries(options.attrs ?? {})) toolbar.setAttribute(name, value);
  for (const item of options.items) {
    let element: HTMLElement;
    if (item.kind === "icon") {
      element = document.createElement(`${prefix}icon-button`);
      element.setAttribute("icon", icon);
      if (item.name !== undefined) element.setAttribute("aria-label", item.name);
      element.setAttribute("class", "page-action");
    } else if (item.kind === "button") {
      element = document.createElement(`${prefix}button`);
      if (item.text !== undefined) element.textContent = item.text;
      if (item.name !== undefined) element.setAttribute("aria-label", item.name);
      element.setAttribute("class", "page-action");
    } else if (item.kind === "input") {
      element = document.createElement("input");
      if (item.name !== undefined) element.setAttribute("aria-label", item.name);
      element.style.cssText = `width:${item.width ?? 120}px;height:40px;box-sizing:border-box;padding:0;border:1px solid #000`;
    } else if (item.kind === "composite") {
      element = document.createElement("div");
      if (item.name !== undefined) element.setAttribute("aria-label", item.name);
      element.textContent = item.text ?? "x";
      element.style.cssText = `display:inline-block;width:${item.width ?? 60}px;height:40px`;
    } else {
      element = document.createElement("div");
      element.setAttribute("slot", "overflow");
    }
    for (const [name, value] of Object.entries(item.attrs ?? {})) element.setAttribute(name, value);
    toolbar.append(element);
  }
  holder.append(toolbar);
  pane.replaceChildren(holder);
}, { options, icon: ICON });

const slottedInfo = (page: Page, id = "sbar") => page.evaluate((id) => {
  const host = document.getElementById(id) as HTMLElement & { shadowRoot: ShadowRoot };
  const root = host.shadowRoot;
  const items = Array.from(host.children).filter((child) => child.getAttribute("slot") !== "overflow") as HTMLElement[];
  const strip = root.querySelector<HTMLElement>(".mtrl-toolbar__strip")!;
  const more = root.querySelector<HTMLElement>(".mtrl-toolbar__overflow");
  const stub = Array.from(host.children).find((child) => child.getAttribute("slot") === "overflow") as
    (HTMLElement & { anchor?: unknown }) | undefined;
  const menu = root.querySelector<HTMLElement>(".mtrl-menu--visible");
  const rows = Array.from(root.querySelectorAll<HTMLElement>(".mtrl-menu--visible .mtrl-menu__item")).map((row) => {
    const icon = row.querySelector(".mtrl-menu__item-icon");
    return {
      text: row.querySelector(".mtrl-menu__item-text")?.textContent?.trim() ?? "",
      role: row.getAttribute("role"),
      checked: row.getAttribute("aria-checked"),
      disabled: row.getAttribute("aria-disabled"),
      selected: row.classList.contains("mtrl-menu__item--selected"),
      icon: icon?.querySelector("svg")?.getAttribute("data-icon") ?? null,
    };
  });
  const firstRow = root.querySelector<HTMLElement>(".mtrl-menu--visible .mtrl-menu__item");
  return {
    labels: items.map((el) => el.getAttribute("aria-label") ?? el.textContent?.trim() ?? ""),
    parked: items.map((el) => el.hasAttribute("data-mtrl-parked")),
    inert: items.map((el) => el.hasAttribute("inert")),
    classes: items.map((el) => el.getAttribute("class") ?? ""),
    markers: items.map((el) => [el.hasAttribute("data-mtrl-icon-button"), el.hasAttribute("data-mtrl-button")]),
    stripScrolls: strip.scrollWidth > strip.clientWidth + 1,
    more: !!more && !more.classList.contains("mtrl-toolbar__item--parked"),
    moreParked: !!more && more.classList.contains("mtrl-toolbar__item--parked"),
    anchored: !!more && !!stub && stub.anchor === more,
    menu: !!menu,
    menuDisplay: firstRow ? getComputedStyle(firstRow).display : null,
    rows,
  };
}, id);

const waitSlottedOverflow = (page: Page, id = "sbar"): Promise<unknown> => page.waitForFunction((id) => {
  const host = document.getElementById(id) as (HTMLElement & { shadowRoot: ShadowRoot | null }) | null;
  return !!host?.shadowRoot?.querySelector(".mtrl-toolbar__overflow");
}, id, { timeout: 3000 });

const openSlottedMore = async (page: Page, id = "sbar"): Promise<void> => {
  await page.locator(`#${id} .mtrl-toolbar__overflow`).click({ timeout: 3000 });
  await page.waitForSelector(`#${id} .mtrl-menu--visible`, { timeout: 3000 });
  await settle(page);
};

const clickSlottedRow = (page: Page, text: string, id = "sbar"): Promise<void> => page.evaluate(({ id, text }) => {
  const root = document.getElementById(id)!.shadowRoot!;
  const row = Array.from(root.querySelectorAll<HTMLElement>(".mtrl-menu--visible .mtrl-menu__item"))
    .find((item) => (item.querySelector(".mtrl-menu__item-text")?.textContent?.trim() ?? "") === text);
  if (!row) throw new Error(`menu row not found: ${text}`);
  row.click();
}, { id, text });

test("slotted elements: named icon buttons and buttons park with data-mtrl-parked, More opens styled rows and a row activates the original once", async ({ page }) => {
  await visitShadow(page);
  await prepareShadow(page);
  await mountSlotted(page, {
    items: [
      ...["Bold", "Italic", "Underline", "Strike", "Highlight", "Text colour"].map((name) => ({ kind: "icon" as const, name })),
      { kind: "button", text: "Save" },
      { kind: "button", text: "Delete" },
      { kind: "button", text: "Share" },
    ],
  });
  await settle(page);
  await settle(page);
  await waitSlottedOverflow(page);
  await page.waitForFunction(() => {
    const host = document.getElementById("sbar");
    return Array.from(host?.children ?? []).some((el) => el.hasAttribute("data-mtrl-parked"));
  }, undefined, { timeout: 3000 });
  const before = await slottedInfo(page);
  assert.ok(before.parked.some(Boolean), "some slotted actions park");
  assert.ok(before.parked.some((parked, index) => parked && before.markers[index]![0]), "a named slotted icon button parks");
  assert.ok(before.parked.some((parked, index) => parked && before.markers[index]![1]), "a named slotted button parks");
  assert.equal(before.classes.every((name) => name === "page-action"), true, "the page class is left alone");
  assert.equal(before.classes.some((name) => name.includes("mtrl-toolbar__item--parked")), false);
  assert.equal(before.inert.filter(Boolean).length, before.parked.filter(Boolean).length);
  assert.equal(before.markers.every(([icon, button]) => icon !== button), true);
  const parkedLabels = before.labels.filter((_, index) => before.parked[index]);
  await page.evaluate(() => {
    const clicks: string[] = ((window as unknown as { slottedClicks: string[] }).slottedClicks = []);
    for (const element of Array.from(document.getElementById("sbar")!.children) as HTMLElement[]) {
      element.addEventListener("click", () => {
        clicks.push(element.getAttribute("aria-label") ?? element.textContent?.trim() ?? "");
      });
    }
  });
  await openSlottedMore(page);
  const open = await slottedInfo(page);
  assert.deepEqual(open.rows.map((row) => row.text), parkedLabels);
  assert.ok(open.rows.every((row) => row.role === "menuitem"), "slotted rows are plain menuitems");
  assert.equal(open.menuDisplay, "flex", "the menu is styled on first open");
  assert.equal(await page.evaluate(() => Reflect.get(window, "__styleLoads")), 1, "the menu sheet loads once");
  const target = parkedLabels[0]!;
  await clickSlottedRow(page, target);
  await page.waitForFunction(() => document.getElementById("sbar")!.shadowRoot!.querySelector(".mtrl-menu--visible") === null);
  const clicks = await page.evaluate(() => (window as unknown as { slottedClicks: string[] }).slottedClicks);
  assert.deepEqual(clicks, [target], "the original slotted control was clicked once");
});

test("slotted live state: label, icon, toggle and disabled follow while the menu is open", async ({ page }) => {
  await visitShadow(page);
  await prepareShadow(page);
  const icon = (name: string) => `<svg viewBox="0 0 24 24" data-icon="${name}"><path d="M4 4h16v16H4z"/></svg>`;
  await mountSlotted(page, {
    items: [
      ...["Bold", "Italic", "Underline", "Strike", "Highlight", "Text colour", "Link"].map((name) => ({ kind: "icon" as const, name })),
      {
        kind: "icon",
        name: "Toggle",
        attrs: { toggle: "", selected: "", icon: icon("off"), "selected-icon": icon("on") },
      },
    ],
  });
  await settle(page);
  await settle(page);
  await waitSlottedOverflow(page);
  await page.waitForFunction(() => {
    const host = document.getElementById("sbar")!.lastElementChild;
    return host?.hasAttribute("data-mtrl-parked") ?? false;
  }, undefined, { timeout: 3000 });
  await page.evaluate(() => {
    const clicks: string[] = ((window as unknown as { toggleClicks: string[] }).toggleClicks = []);
    const toggle = document.getElementById("sbar")!.lastElementChild!;
    toggle.addEventListener("click", () => clicks.push("Toggle"));
  });
  await openSlottedMore(page);
  const initial = await slottedInfo(page);
  const toggleRow = initial.rows.find((row) => row.text === "Toggle");
  assert.ok(toggleRow, "the toggle row is in the open menu");
  assert.deepEqual(
    { role: toggleRow.role, checked: toggleRow.checked, selected: toggleRow.selected, icon: toggleRow.icon },
    { role: "menuitemcheckbox", checked: "true", selected: true, icon: "on" }
  );
  await page.evaluate((markup) => {
    const toggle = document.getElementById("sbar")!.lastElementChild!;
    toggle.setAttribute("aria-label", "Renamed");
    toggle.setAttribute("selected-icon", markup);
  }, icon("on2"));
  await page.waitForFunction(() => {
    const row = Array.from(document.getElementById("sbar")!.shadowRoot!.querySelectorAll<HTMLElement>(".mtrl-menu--visible .mtrl-menu__item"))
      .find((item) => item.querySelector(".mtrl-menu__item-text")?.textContent?.trim() === "Renamed");
    return !!row && row.querySelector(".mtrl-menu__item-icon svg")?.getAttribute("data-icon") === "on2";
  }, undefined, { timeout: 3000 });
  await page.evaluate(() => document.getElementById("sbar")!.lastElementChild!.removeAttribute("selected"));
  await page.waitForFunction(() => {
    const row = Array.from(document.getElementById("sbar")!.shadowRoot!.querySelectorAll<HTMLElement>(".mtrl-menu--visible .mtrl-menu__item"))
      .find((item) => item.querySelector(".mtrl-menu__item-text")?.textContent?.trim() === "Renamed");
    return !!row && row.getAttribute("aria-checked") === "false"
      && row.querySelector(".mtrl-menu__item-icon svg")?.getAttribute("data-icon") === "off";
  }, undefined, { timeout: 3000 });
  await page.evaluate(() => document.getElementById("sbar")!.lastElementChild!.setAttribute("disabled", ""));
  await page.waitForFunction(() => {
    const row = Array.from(document.getElementById("sbar")!.shadowRoot!.querySelectorAll<HTMLElement>(".mtrl-menu--visible .mtrl-menu__item"))
      .find((item) => item.querySelector(".mtrl-menu__item-text")?.textContent?.trim() === "Renamed");
    return !!row && row.getAttribute("aria-disabled") === "true";
  }, undefined, { timeout: 3000 });
  await clickSlottedRow(page, "Renamed");
  await page.waitForTimeout(50);
  assert.equal(await page.evaluate(() => (window as unknown as { toggleClicks: string[] }).toggleClicks.length), 0, "a disabled row does not activate");
  assert.equal(await page.evaluate(() => document.getElementById("sbar")!.shadowRoot!.querySelector(".mtrl-menu--visible") !== null), true, "a disabled row keeps the menu open");
  await page.evaluate(() => document.getElementById("sbar")!.lastElementChild!.removeAttribute("disabled"));
  await page.waitForFunction(() => {
    const row = Array.from(document.getElementById("sbar")!.shadowRoot!.querySelectorAll<HTMLElement>(".mtrl-menu--visible .mtrl-menu__item"))
      .find((item) => item.querySelector(".mtrl-menu__item-text")?.textContent?.trim() === "Renamed");
    return !!row && row.getAttribute("aria-disabled") === "false";
  }, undefined, { timeout: 3000 });
  await clickSlottedRow(page, "Renamed");
  await page.waitForFunction(() => document.getElementById("sbar")!.shadowRoot!.querySelector(".mtrl-menu--visible") === null);
  assert.deepEqual(await page.evaluate(() => (window as unknown as { toggleClicks: string[] }).toggleClicks), ["Toggle"]);
});

test("slotted pinned controls stay in the bar: unnamed, field and composite; only named movable hosts become rows", async ({ page }) => {
  await visitShadow(page);
  await prepareShadow(page);
  await mountSlotted(page, {
    width: 200,
    items: [
      { kind: "icon", name: "Movable" },
      { kind: "icon", attrs: { icon: "<svg><title>Icon title</title></svg>" } },
      { kind: "button", text: "Save" },
      { kind: "button" },
      { kind: "input", name: "Search", width: 120 },
      { kind: "composite", name: "Composite", width: 60 },
    ],
  });
  await settle(page);
  await settle(page);
  await waitSlottedOverflow(page);
  await page.waitForFunction(() => {
    const host = document.getElementById("sbar");
    return Array.from(host?.children ?? []).some((el) => el.hasAttribute("data-mtrl-parked"));
  }, undefined, { timeout: 3000 });
  const info = await slottedInfo(page);
  assert.deepEqual(info.parked, [true, false, true, false, false, false], "only the named icon button and button park");
  assert.deepEqual(info.inert, [true, false, true, false, false, false]);
  assert.deepEqual(info.markers, [[true, false], [true, false], [false, true], [false, true], [false, false], [false, false]]);
  assert.equal(info.stripScrolls, true, "pinned controls still scroll the strip when they do not fit");
  assert.equal(info.more, true);
  await openSlottedMore(page);
  const open = await slottedInfo(page);
  assert.deepEqual(open.rows.map((row) => row.text), ["Movable", "Save"], "pinned controls are never automatic rows");
});

test("slotted focus and slot changes: Enter/Escape, removing, adding, widening and no-auto-overflow keep the component", async ({ page }) => {
  await visitShadow(page);
  await prepareShadow(page);
  await mountSlotted(page, {
    items: Array.from({ length: 9 }, (_, index) => ({ kind: "icon" as const, name: `Action ${index}` })),
  });
  await settle(page);
  await settle(page);
  await waitSlottedOverflow(page);
  await page.waitForFunction(() => {
    const host = document.getElementById("sbar");
    return Array.from(host?.children ?? []).filter((el) => el.hasAttribute("data-mtrl-parked")).length > 0;
  }, undefined, { timeout: 3000 });
  await page.evaluate(() => {
    const host = document.getElementById("sbar") as HTMLElement & { component: unknown };
    (window as unknown as { slottedComponent: unknown }).slottedComponent = host.component;
  });
  await page.evaluate(() => {
    const root = document.getElementById("sbar")!.shadowRoot!;
    root.querySelector<HTMLElement>(".mtrl-toolbar__overflow")!.focus();
  });
  await page.keyboard.press("Enter");
  await page.waitForSelector("#sbar .mtrl-menu--visible", { timeout: 3000 });
  await settle(page);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.getElementById("sbar")!.shadowRoot!.querySelector(".mtrl-menu--visible") === null, undefined, { timeout: 3000 });
  const focusBack = await page.evaluate(() => {
    const root = document.getElementById("sbar")!.shadowRoot!;
    return root.activeElement?.classList.contains("mtrl-toolbar__overflow") ?? false;
  });
  assert.equal(focusBack, true, "Escape returns focus to More");

  await openSlottedMore(page);
  const beforeRemove = await slottedInfo(page);
  const removeIndex = beforeRemove.parked.lastIndexOf(true);
  const removedLabel = beforeRemove.labels[removeIndex]!;
  await page.evaluate((index) => {
    const items = Array.from(document.getElementById("sbar")!.children).filter((el) => el.getAttribute("slot") !== "overflow");
    const host = items[index] as HTMLElement;
    (window as unknown as { removedSlotted: HTMLElement }).removedSlotted = host;
    host.remove();
  }, removeIndex);
  await page.waitForFunction((label) => {
    const root = document.getElementById("sbar")!.shadowRoot!;
    const rows = Array.from(root.querySelectorAll<HTMLElement>(".mtrl-menu--visible .mtrl-menu__item"))
      .map((row) => row.querySelector(".mtrl-menu__item-text")?.textContent?.trim());
    const removed = (window as unknown as { removedSlotted: HTMLElement }).removedSlotted;
    return !rows.includes(label) && !removed.hasAttribute("data-mtrl-parked") && !removed.hasAttribute("inert");
  }, removedLabel, { timeout: 3000 });
  assert.equal(await page.evaluate(() => (window as unknown as { removedSlotted: HTMLElement }).removedSlotted.getAttribute("class")), "page-action");
  await page.evaluate(() => {
    const added = document.createElement("m-icon-button");
    added.setAttribute("aria-label", "Added");
    added.setAttribute("icon", '<svg viewBox="0 0 24 24" data-icon="added"><path d="M4 4h16v16H4z"/></svg>');
    added.setAttribute("class", "page-action");
    document.getElementById("sbar")!.append(added);
  });
  await page.waitForFunction(() => {
    const host = document.getElementById("sbar") as HTMLElement & { component: unknown };
    const root = host.shadowRoot!;
    const rows = Array.from(root.querySelectorAll<HTMLElement>(".mtrl-menu--visible .mtrl-menu__item"))
      .map((row) => row.querySelector(".mtrl-menu__item-text")?.textContent?.trim());
    return rows.includes("Added")
      && (window as unknown as { slottedComponent: unknown }).slottedComponent === host.component;
  }, undefined, { timeout: 3000 });
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.getElementById("sbar")!.shadowRoot!.querySelector(".mtrl-menu--visible") === null, undefined, { timeout: 3000 });
  await page.evaluate(() => {
    const pane = document.getElementById("pane") as HTMLElement;
    pane.style.width = "700px";
    (document.getElementById("slotted-holder") as HTMLElement).style.width = "700px";
  });
  await page.waitForFunction(() => {
    const host = document.getElementById("sbar") as HTMLElement & { component: unknown };
    const items = Array.from(host.children);
    return items.length > 0
      && items.every((el) => !el.hasAttribute("data-mtrl-parked") && !el.hasAttribute("inert"))
      && (window as unknown as { slottedComponent: unknown }).slottedComponent === host.component;
  }, undefined, { timeout: 3000 });

  await mountSlotted(page, {
    items: Array.from({ length: 9 }, (_, index) => ({ kind: "icon" as const, name: `Action ${index}` })),
  });
  await settle(page);
  await settle(page);
  await waitSlottedOverflow(page);
  await page.waitForFunction(() => {
    const host = document.getElementById("sbar");
    return Array.from(host?.children ?? []).some((el) => el.hasAttribute("data-mtrl-parked"));
  }, undefined, { timeout: 3000 });
  await page.evaluate(() => {
    const host = document.getElementById("sbar") as HTMLElement & { component: unknown };
    (window as unknown as { noAutoComponent: unknown }).noAutoComponent = host.component;
    host.setAttribute("no-auto-overflow", "");
  });
  await page.waitForFunction(() => {
    const host = document.getElementById("sbar") as HTMLElement & { component: unknown };
    const root = host.shadowRoot!;
    const items = Array.from(host.children);
    const more = root.querySelector(".mtrl-toolbar__overflow");
    return items.length > 0
      && items.every((el) => !el.hasAttribute("data-mtrl-parked") && !el.hasAttribute("inert"))
      && !!more && more.classList.contains("mtrl-toolbar__item--parked")
      && (window as unknown as { noAutoComponent: unknown }).noAutoComponent === host.component;
  }, undefined, { timeout: 3000 });
  const off = await slottedInfo(page);
  assert.equal(off.stripScrolls, true, "the strip scrolls locally with no-auto-overflow");
  assert.equal(off.moreParked, true);
  await page.evaluate(() => document.getElementById("sbar")!.removeAttribute("no-auto-overflow"));
  await page.waitForFunction(() => {
    const host = document.getElementById("sbar") as HTMLElement & { component: unknown };
    return Array.from(host.children).some((el) => el.hasAttribute("data-mtrl-parked"))
      && (window as unknown as { noAutoComponent: unknown }).noAutoComponent === host.component;
  }, undefined, { timeout: 3000 });
});

test("slotted manual overflow slot keeps automatic movement off and stays anchored", async ({ page }) => {
  await visitShadow(page);
  await prepareShadow(page);
  await mountSlotted(page, {
    items: [
      ...Array.from({ length: 9 }, (_, index) => ({ kind: "icon" as const, name: `Action ${index}` })),
      { kind: "overflow" },
    ],
  });
  await settle(page);
  await settle(page);
  await waitSlottedOverflow(page);
  const info = await slottedInfo(page);
  assert.equal(info.parked.some(Boolean), false, "a manual overflow slot keeps actions out of automatic movement");
  assert.equal(info.inert.some(Boolean), false);
  assert.equal(info.anchored, true, "the manual menu in the overflow slot is anchored to More");
  assert.equal(info.more, true);
  assert.equal(info.stripScrolls, true);
});

test("slotted custom prefix: x-toolbar, x-icon-button and x-button carry the markers and overflow in their shadow root", async ({ page }) => {
  await visitShadow(page);
  await prepareShadow(page);
  await definePrefixedElements(page, "x");
  await mountSlotted(page, {
    prefix: "x",
    items: [
      ...Array.from({ length: 6 }, (_, index) => ({ kind: "icon" as const, name: `Icon ${index}` })),
      ...Array.from({ length: 3 }, (_, index) => ({ kind: "button" as const, text: `Button ${index}` })),
    ],
  });
  await settle(page);
  await settle(page);
  await waitSlottedOverflow(page);
  await page.waitForFunction(() => {
    const host = document.getElementById("sbar");
    return Array.from(host?.children ?? []).some((el) => el.hasAttribute("data-mtrl-parked"));
  }, undefined, { timeout: 3000 });
  const info = await slottedInfo(page);
  assert.ok(info.parked.some(Boolean), "prefixed named controls park");
  assert.equal(info.markers.every(([icon, button]) => icon !== button), true);
  assert.equal(info.markers.some(([icon]) => icon), true);
  assert.equal(info.markers.some(([, button]) => button), true);
  assert.equal(info.classes.every((name) => name === "page-action"), true);
  const parkedLabels = info.labels.filter((_, index) => info.parked[index]);
  await openSlottedMore(page);
  const open = await slottedInfo(page);
  assert.deepEqual(open.rows.map((row) => row.text), parkedLabels);
  assert.equal(open.menuDisplay, "flex");
  assert.equal(await page.evaluate(() => Reflect.get(window, "__styleLoads")), 1);
});

test("real selective toolbar entry with slotted items: markers, parked attribute, first open styled once, row activates original once", async ({ page }) => {
  const menuRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === realMenuChunk) menuRequests.push(realMenuChunk);
  });
  await page.goto(`${server.url.href}/real`);
  await page.waitForFunction(() => Reflect.get(window, "ready") === true);
  await page.evaluate(() => {
    const bar = document.getElementById("bar")!;
    const icon = '<svg viewBox="0 0 24 24" data-icon="real"><path d="M4 4h16v16H4z"/></svg>';
    for (let index = 0; index < 8; index++) {
      const button = document.createElement("m-icon-button");
      button.setAttribute("aria-label", `Action ${index}`);
      button.setAttribute("icon", icon);
      button.setAttribute("class", "page-action");
      bar.append(button);
    }
    const last = document.createElement("m-button");
    last.textContent = "Share";
    last.setAttribute("class", "page-action");
    bar.append(last);
  });
  await settle(page);
  await settle(page);
  await page.waitForFunction(() => {
    const root = document.getElementById("bar")!.shadowRoot!;
    return !!root.querySelector(".mtrl-toolbar__overflow")
      && Array.from(document.getElementById("bar")!.children).some((el) => el.hasAttribute("data-mtrl-parked"));
  }, undefined, { timeout: 3000 });
  const before = await page.evaluate(() => {
    const host = document.getElementById("bar")!;
    const root = host.shadowRoot!;
    const items = Array.from(host.children) as HTMLElement[];
    return {
      markers: items.map((el) => [el.hasAttribute("data-mtrl-icon-button"), el.hasAttribute("data-mtrl-button")]),
      labels: items.map((el) => el.getAttribute("aria-label") ?? el.textContent?.trim() ?? ""),
      parked: items.map((el) => el.hasAttribute("data-mtrl-parked")),
      classes: items.map((el) => el.getAttribute("class") ?? ""),
      menuSheets: root.adoptedStyleSheets.filter((sheet) => Array.from(sheet.cssRules).some((rule) => rule.cssText.includes("--mtrl-menu-ready:"))).length,
      menuStyles: Array.from(root.querySelectorAll("style")).filter((style) => (style.textContent ?? "").includes("--mtrl-menu-ready:")).length,
      documentMenu: Array.from(document.styleSheets).some((sheet) => {
        try {
          return Array.from(sheet.cssRules).some((rule) => rule.cssText.includes("--mtrl-menu-ready:"));
        } catch {
          return false;
        }
      }),
    };
  });
  assert.equal(before.parked.some(Boolean), true);
  assert.equal(before.classes.every((name) => name === "page-action"), true);
  assert.equal(before.markers.every(([icon, button]) => icon !== button), true);
  assert.equal(before.menuSheets + before.menuStyles, 0, "no menu styles before the first open");
  assert.equal(before.documentMenu, false);
  assert.deepEqual(menuRequests, [], "the deferred menu style chunk is not requested before open");
  await page.evaluate(() => {
    const clicks: string[] = ((window as unknown as { realSlottedClicks: string[] }).realSlottedClicks = []);
    for (const element of Array.from(document.getElementById("bar")!.children) as HTMLElement[]) {
      element.addEventListener("click", () => {
        clicks.push(element.getAttribute("aria-label") ?? element.textContent?.trim() ?? "");
      });
    }
  });
  await page.locator("#bar .mtrl-toolbar__overflow").click({ timeout: 3000 });
  await page.waitForSelector("#bar .mtrl-menu--visible", { timeout: 3000 });
  await settle(page);
  const after = await page.evaluate(() => {
    const root = document.getElementById("bar")!.shadowRoot!;
    const rows = Array.from(root.querySelectorAll<HTMLElement>(".mtrl-menu--visible .mtrl-menu__item")).map((row) => ({
      text: row.querySelector(".mtrl-menu__item-text")?.textContent?.trim() ?? "",
      display: getComputedStyle(row).display,
    }));
    const menuSheets = root.adoptedStyleSheets.filter((sheet) => Array.from(sheet.cssRules).some((rule) => rule.cssText.includes("--mtrl-menu-ready:"))).length;
    const menuStyles = Array.from(root.querySelectorAll("style")).filter((style) => (style.textContent ?? "").includes("--mtrl-menu-ready:")).length;
    return { rows, menuSheets, menuStyles };
  });
  const parkedLabels = before.labels.filter((_, index) => before.parked[index]);
  assert.deepEqual(after.rows.map((row) => row.text), parkedLabels);
  assert.equal(after.rows.every((row) => row.display === "flex"), true, "the first open is styled from the adopted sheet");
  assert.equal(after.menuSheets + after.menuStyles, 1, "one menu sheet adoption into the toolbar shadow root");
  assert.equal(menuRequests.length, 1, "the deferred menu style chunk loads once");
  const target = parkedLabels[0]!;
  await page.evaluate((text) => {
    const root = document.getElementById("bar")!.shadowRoot!;
    const row = Array.from(root.querySelectorAll<HTMLElement>(".mtrl-menu--visible .mtrl-menu__item"))
      .find((item) => (item.querySelector(".mtrl-menu__item-text")?.textContent?.trim() ?? "") === text);
    if (!row) throw new Error(`menu row not found: ${text}`);
    row.click();
  }, target);
  await page.waitForFunction(() => document.getElementById("bar")!.shadowRoot!.querySelector(".mtrl-menu--visible") === null, undefined, { timeout: 3000 });
  assert.deepEqual(await page.evaluate(() => (window as unknown as { realSlottedClicks: string[] }).realSlottedClicks), [target]);
});
