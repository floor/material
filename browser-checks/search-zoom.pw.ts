import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import type createSearch from "../src/components/search";
import type { SearchComponent } from "../src/components/search/types";
import { sassOptions } from "../scripts/build-styles";

import type { Page } from "./fixtures";
import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

// removed: assert(requested in engines, `Unknown engine: ${requested}`);
let css: string;
let js: string;
test.beforeAll(async () => {
css = sass.compileString('@use "components/search";', sassOptions()).css;
const bundle = await Bun.build({
  entrypoints: ["search-zoom-fixture.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "search-zoom-fixture",
    setup(builder) {
      builder.onResolve({ filter: /^search-zoom-fixture\.ts$/ }, () => ({ path: resolve("search-zoom-fixture.ts") }));
      builder.onLoad({ filter: /search-zoom-fixture\.ts$/ }, () => ({
        loader: "ts",
        contents: `
          import createSearch from "./src/components/search";
          import { defineSearch } from "./src/elements/search";
          import { registerStyles } from "./src/elements/styles";
          import { effectiveZoom } from "./src/core/dom/zoom";
          registerStyles({ search: ${JSON.stringify(css)} });
          defineSearch();
          Object.assign(window, { createSearch, effectiveZoom });
        `,
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
js = await bundle.outputs[0]!.text();
});
type Fixture = Window & {
  createSearch: typeof createSearch;
  effectiveZoom: (element: Element) => number;
  search?: SearchComponent;
  restoreZoom?: () => void;
};
const cases = [
  ["0.64", "1", "1"], ["0.75", "1", "1"], ["1.25", "1", "1"], ["2", "1", "1"], ["1", "1", "1"],
  ["0.8", "1.5", "1"], ["var(--mtrl-scale)", "1", "1"], ["0.75", "1", "1.25"],
  ["0.8", "1.5", "1.25", true],
] as const;

type Mount = {
  kind: "factory" | "element";
  variant: "contained" | "divided";
  dir: "ltr" | "rtl";
  topLayer: boolean;
  outer: string;
  inner: string;
  surfaceZoom: string;
  fallback: boolean;
  viewMode: "docked" | "fullscreen";
};

const mount = (page: Page, options: Mount) => page.evaluate(({ kind, variant, dir, topLayer, outer, inner, surfaceZoom, fallback, viewMode }) => {
  const w = window as unknown as Fixture;
  w.restoreZoom?.();
  delete w.restoreZoom;
  const nativeZoom = Object.getOwnPropertyDescriptor(Element.prototype, "currentCSSZoom");
  if (fallback && nativeZoom) {
    Reflect.deleteProperty(Element.prototype, "currentCSSZoom");
    w.restoreZoom = () => Object.defineProperty(Element.prototype, "currentCSSZoom", nativeZoom);
  }
  w.search?.destroy();
  delete w.search;
  document.body.replaceChildren();
  document.documentElement.dir = dir;
  const scroll = document.createElement(topLayer ? "dialog" : "div");
  scroll.id = "scroll";
  const outerBox = document.createElement("div");
  outerBox.id = "outer";
  outerBox.style.zoom = outer;
  const mount = document.createElement("div");
  mount.id = "inner";
  mount.style.zoom = inner;
  scroll.append(outerBox);
  outerBox.append(mount);
  document.body.append(scroll);
  if (scroll instanceof HTMLDialogElement) scroll.showModal();
  if (kind === "factory") {
    const suggestions = Array.from({ length: 24 }, (_, index) => `Result ${index + 1}`);
    w.search = w.createSearch({ variant, viewMode, suggestions, collapseOnBlur: false });
    mount.append(w.search.element);
  } else {
    const host = document.createElement("m-search");
    host.setAttribute("variant", variant);
    host.setAttribute("view-mode", viewMode);
    host.setAttribute("no-collapse-on-blur", "");
    for (let i = 1; i <= 24; i++) {
      const suggestion = document.createElement("m-search-suggestion");
      suggestion.textContent = `Result ${i}`;
      host.append(suggestion);
    }
    mount.append(host);
  }
  const tree = mount.querySelector("m-search")?.shadowRoot ?? mount;
  const surface = tree.querySelector<HTMLElement>(".mtrl-search__surface")!;
  if (surfaceZoom !== "1") surface.style.zoom = surfaceZoom;
  if (w.search) w.search.expand();
  else mount.querySelector("m-search")!.setAttribute("open", "");
}, options);

test("search zoom", async ({ launchBrowser, browserName: engine }) => {
const failures: string[] = [];
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1360, height: 900 }, reducedMotion: "reduce" });
    await page.setContent('<!doctype html><body style="margin:0"></body>');
    await page.addStyleTag({ content: css + `
      :root { --mtrl-scale: 0.64 }
      #scroll { box-sizing:border-box; position:fixed; inset:24px; width:auto; height:auto; max-width:none; max-height:none; overflow:auto; margin:0; padding:0; border:0 }
      #outer { padding-block:120px 1800px; padding-inline-start:260px }
      #inner { width:390px }
      m-search { display:block }
    ` });
    await page.addScriptTag({ content: js });
    let count = 0;
    for (const kind of ["factory", "element"] as const) for (const variant of ["contained", "divided"] as const) {
      for (const dir of ["ltr", "rtl"] as const) for (const topLayer of [false, true]) {
        for (const [outer, inner, surfaceZoom, fallback = false] of cases) {
          await mount(page, { kind, variant, dir, topLayer, outer, inner, surfaceZoom, fallback, viewMode: "docked" });

          for (const phase of ["open", "scroll", "resize"] as const) {
            if (phase === "scroll") await page.locator("#scroll").evaluate(node => { node.scrollTop = 42; });
            if (phase === "resize") {
              const size = page.viewportSize()!;
              // Resize while the view is open, after changing the zoom chain.
              await page.locator("#outer").evaluate(node => { node.style.zoom = "1"; });
              await page.setViewportSize({ width: size.width === 1360 ? 1320 : 1360, height: 900 });
            }
            const reading = await page.evaluate(async () => {
              await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
              const mount = document.querySelector("#inner")!;
              const tree = mount.querySelector("m-search")?.shadowRoot ?? mount;
              const bar = tree.querySelector<HTMLElement>(".mtrl-search")!;
              const surface = bar.querySelector<HTMLElement>(".mtrl-search__surface")!;
              const content = bar.querySelector<HTMLElement>(".mtrl-search__content")!;
              const header = bar.querySelector<HTMLElement>(".mtrl-search__container")!;
              const r = bar.getBoundingClientRect(), s = surface.getBoundingClientRect();
              const native = (surface as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom ?? null;
              const coordinates = [r.left, r.top, r.width];
              return {
                bar: coordinates, surface: [s.left, s.top, s.width],
                inline: ["left", "top", "width"].map(key => surface.style.getPropertyValue(`--mtrl-search-${key}`)),
                zoom: [(window as unknown as Fixture).effectiveZoom(bar), (window as unknown as Fixture).effectiveZoom(surface), native],
                topLayer: surface.matches(":popover-open"),
                scroll: document.querySelector("#scroll")!.scrollTop,
                content: [getComputedStyle(content).maxHeight, getComputedStyle(content).marginTop],
                resultOffset: content.getBoundingClientRect().top - header.getBoundingClientRect().bottom,
              };
            });
            count++;
            const name = `${engine} ${kind} ${variant} ${dir} ${topLayer ? "modal" : "page"} ${outer} × ${inner} × ${surfaceZoom} ${fallback ? "fallback " : ""}${phase}`;
            // eslint-disable-next-line no-constant-condition -- debug logging stays off.
            if (false) console.log(JSON.stringify({ name, ...reading }));
            const wrongBox = reading.bar.some((value, i) => Math.abs(value - reading.surface[i]!) > 0.15);
            const wrongInline = outer === "1" && inner === "1" && surfaceZoom === "1"
              && reading.inline.some((value, i) => value !== `${reading.bar[i]}px`);
            // The contained variant's bound counts its 2px gap as well as the
            // 56px header, so the whole surface stays at two-thirds of the
            // viewport; the divided variant keeps its own bound.
            const expectedHeight = variant === "contained" ? 900 * 2 / 3 - 58 : 900 * 0.6667 - 56;
            const wrongHeight = Math.abs(parseFloat(reading.content[0]!) - expectedHeight) > 0.15;
            const wrongGap = variant === "contained" && Math.abs(parseFloat(reading.content[1]!) - 2) > 0.15;
            if (wrongBox || wrongInline || wrongHeight || wrongGap || !reading.topLayer
                || (fallback && reading.zoom[2] !== null) || (phase === "scroll" && !reading.scroll)) {
              failures.push(`${name}: bar ${reading.bar.join(", ")}; surface ${reading.surface.join(", ")}`);
            }
          }
        }
      }
    }

    let fullscreenCount = 0;
    for (const viewMode of ["fullscreen", "docked"] as const) {
      const width = viewMode === "fullscreen" ? 1360 : 480;
      await page.setViewportSize({ width, height: 900 });
      for (const kind of ["factory", "element"] as const) for (const variant of ["contained", "divided"] as const) {
        for (const outer of ["0.64", "1", "2"]) {
          await mount(page, { kind, variant, dir: "ltr", topLayer: false, outer, inner: "1", surfaceZoom: "1", fallback: false, viewMode });
          const reading = await page.evaluate(() => {
            const mount = document.querySelector("#inner")!;
            const tree = mount.querySelector("m-search")?.shadowRoot ?? mount;
            const surface = tree.querySelector<HTMLElement>(".mtrl-search__surface")!;
            const content = surface.querySelector<HTMLElement>(".mtrl-search__content")!;
            const box = surface.getBoundingClientRect();
            const style = getComputedStyle(surface);
            return {
              box: [box.left, box.top, box.width, box.height], inset: [style.top, style.right, style.bottom, style.left],
              content: getComputedStyle(content).maxHeight, padding: style.paddingTop,
              layered: surface.matches(":modal, :popover-open"),
            };
          });
          const name = `${engine} ${kind} ${variant} ${viewMode} ${outer} viewport ${width}`;
          // eslint-disable-next-line no-constant-condition -- debug logging stays off.
          if (false) console.log(JSON.stringify({ name, ...reading }));
          if ([0, 0, width, 900].some((value, i) => Math.abs(value - reading.box[i]!) > 0.15)
              || reading.inset.some(value => value !== "0px") || reading.content !== "none" || !reading.layered
              || Math.abs(parseFloat(reading.padding) - (variant === "contained" ? 12 : 0)) > 0.15) {
            failures.push(`${name}: fullscreen geometry ${JSON.stringify(reading)}`);
          }
          fullscreenCount++;
        }
      }
    }
    console.log(`${engine}: ${count} docked and ${fullscreenCount} fullscreen search readings`);
  } finally {
    await browser.close();
  }
if (failures.length) console.error(`${failures.length} mismatches\n${failures.slice(0, 16).join("\n")}`);
assert.equal(failures.length, 0, "Docked search aligns to its bar");
});
