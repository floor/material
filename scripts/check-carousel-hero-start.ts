#!/usr/bin/env bun
// The hero carousel's first item must start at the same inline inset at rest
// as it does after another slide and coming back: Material 3's contained
// carousel keeps its 16dp leading padding at every scroll position.
//
//   bun run scripts/check-carousel-hero-start.ts
//
// Geometry needs a browser. Each page loads the carousel factory and the
// stylesheets compiled for this run, with reduced motion so springs settle.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type BrowserContext, type Page } from "playwright";
import { compileString } from "sass";
import { launchChromium } from "./browser-profile";

const repoRoot = resolve(import.meta.dir, "..");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, {
    loadPaths: [resolve(repoRoot, "src/styles")],
    style: "expanded",
  }).css;

const bundleSource = async (entrySource: string): Promise<string> => {
  const bundle = await Bun.build({
    entrypoints: ["carousel-hero-start-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^carousel-hero-start-entry\.ts$/ }, () => ({
          path: resolve(repoRoot, "carousel-hero-start-entry.ts"),
        }));
        build.onLoad({ filter: /carousel-hero-start-entry\.ts$/ }, () => ({
          contents: entrySource,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  return bundle.outputs[0]!.text();
};

const css = [compile("themes/baseline"), compile("components/carousel")].join("\n");
const js = await bundleSource(`
import { createCarousel } from ${JSON.stringify(resolve(repoRoot, "src/components/carousel/index.ts"))};
import { defineCarousel } from ${JSON.stringify(resolve(repoRoot, "src/elements/carousel.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(repoRoot, "src/elements/styles.ts"))};
registerStyles({ carousel: ${JSON.stringify(css)} });
defineCarousel();
(window as unknown as { createCarousel: typeof createCarousel }).createCarousel = createCarousel;
`);

interface StartReport {
  rest: number;
  afterLoop: number;
  width: number;
  gap: number;
}

const openPage = async (context: BrowserContext, dir: "ltr" | "rtl"): Promise<{ page: Page; errors: string[] }> => {
  const browser = context.browser()!;
  // No reduced motion: the hero keylines differ under `prefers-reduced-motion`
  // (capped uniform items), and the launch demos run with motion enabled.
  const page = await browser.newPage({ viewport: { width: 1200, height: 600 } });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setContent(`<!doctype html><html lang="en" dir="${dir}" data-theme="baseline"><head><meta charset="utf-8"></head><body></body></html>`);
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: js });
  return { page: page as unknown as Page, errors };
};

const measure = (page: Page, mode: "factory" | "element", width: number, itemWidth: number | null) => page.evaluate(async ({ mode, width, itemWidth }): Promise<StartReport> => {
  const w = window as unknown as {
    createCarousel: (config: Record<string, unknown>) => {
      element: HTMLElement;
      goTo: (index: number) => unknown;
      destroy?: () => void;
    };
  };
  const image = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="#88a"/></svg>');
  document.body.replaceChildren();
  const host = document.createElement("div");
  host.style.cssText = `width:${width}px;height:300px`;
  document.body.append(host);
  let element: HTMLElement;
  let goTo: (index: number) => unknown;
  if (mode === "element") {
    const el = document.createElement("m-carousel") as HTMLElement & { goTo: (index: number) => unknown };
    el.setAttribute("variant", "hero");
    if (itemWidth !== null) el.setAttribute("item-width", String(itemWidth));
    for (let i = 0; i < 6; i += 1) {
      const item = document.createElement("m-carousel-item");
      const img = document.createElement("img");
      img.src = image;
      img.alt = "";
      item.append(img);
      el.append(item);
    }
    host.append(el);
    element = el;
    goTo = (index) => el.goTo(index);
  } else {
    const slides = Array.from({ length: 6 }, (_, i) => ({ title: "Item " + (i + 1), image, alt: "" }));
    const carousel = w.createCarousel({
      variant: "hero", ...(itemWidth === null ? {} : { itemWidth }), initialSlide: 0, slides, parent: host,
    });
    element = carousel.element;
    goTo = (index) => carousel.goTo(index);
  }

  const root = (): Document | ShadowRoot => element.shadowRoot ?? document;
  const scroller = (): HTMLElement => root().querySelector(".mtrl-carousel__scroller") as HTMLElement;
  const first = (): HTMLElement => scroller().querySelector(".mtrl-carousel__item") as HTMLElement;
  const inlineStart = (): number => {
    const s = scroller().getBoundingClientRect();
    const r = first().getBoundingClientRect();
    return document.documentElement.dir === "rtl" ? s.right - r.right : r.left - s.left;
  };
  // The strip settles by its own spring: wait until the first item's start
  // and the scroller's scroll position hold still for three frames.
  const settle = async (): Promise<void> => {
    let still = 0;
    let previous = Number.NaN;
    for (let i = 0; i < 240 && still < 3; i += 1) {
      await new Promise(requestAnimationFrame);
      const current = inlineStart() + scroller().scrollLeft;
      still = current === previous ? still + 1 : 0;
      previous = current;
    }
  };

  await settle();
  const rest = inlineStart();
  const rect = first().getBoundingClientRect();
  goTo(1);
  await settle();
  goTo(0);
  await settle();
  const afterLoop = inlineStart();
  return { rest, afterLoop, width: rect.width, gap: 0 };
}, { mode, width, itemWidth });

const failures: string[] = [];
try {
  const engines: ReadonlyArray<readonly [string, () => Promise<BrowserContext>]> = [
    ["chromium", () => launchChromium({ viewport: { width: 1200, height: 600 } })],
    ["webkit", async () => {
      const browser = await webkit.launch();
      return browser.newContext({ viewport: { width: 1200, height: 600 } });
    }],
  ];
  for (const [engine, make] of engines) {
    const context = await make();
    try {
      for (const dir of ["ltr", "rtl"] as const) {
        for (const mode of ["factory", "element"] as const) {
          for (const [width, itemWidth] of [[1050, 420], [1050, null], [800, 420], [600, null]] as const) {
            const { page, errors } = await openPage(context, dir);
            try {
              const report = await measure(page, mode, width, itemWidth);
              const label = `${engine}/${dir}/${mode}/${width}${itemWidth === null ? "" : `/${itemWidth}`}`;
              console.log(JSON.stringify({ engine, dir, mode, container: width, itemWidth, ...report }));
              assert.deepEqual(errors, [], `${label}: page errors`);
              assert.ok(Math.abs(report.rest - report.afterLoop) < 0.5,
                `${label}: the first item starts at ${report.rest}px at rest but at ${report.afterLoop}px after goTo(1) then goTo(0)`);
              assert.ok(Math.abs(report.rest - 16) < 0.5,
                `${label}: the first item starts at ${report.rest}px, expected the 16dp leading padding`);
            } finally {
              await page.close();
            }
          }
        }
      }
    } finally {
      await context.browser()?.close();
    }
  }
} catch (error) {
  failures.push((error as Error).message);
}

if (failures.length) {
  for (const failure of failures) console.error(failure);
  process.exit(1);
}
console.log("carousel hero start: Chromium and WebKit, LTR and RTL passed.");
