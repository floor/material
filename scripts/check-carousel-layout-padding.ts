#!/usr/bin/env bun
/**
 * Check the carousel layout padding on the factory, element and SSR upgrade paths.
 *
 * The full run reads both engines and directions. CI keeps Chromium together
 * and splits WebKit by direction.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, webkit, type Browser, type Page } from "playwright";
import { compileString } from "sass";
import type { CarouselComponent, CarouselVariant } from "../src/components/carousel/types";
import { registerStyles } from "../src/elements/styles";
import { renderElement } from "../src/ssr/render-element";

// A bare `--engine` or `--engine=` must never fall back to both engines: a
// caller that meant to shard would silently run the whole check again.
if (process.argv.includes("--engine")) throw new Error("Use --engine=chromium or --engine=webkit");
const asked = process.argv.find(arg => arg.startsWith("--engine="))?.slice("--engine=".length);
if (asked !== undefined && asked !== "chromium" && asked !== "webkit") {
  throw new Error(`Unknown --engine value ${JSON.stringify(asked)}; use chromium or webkit`);
}
const engines: readonly ("chromium" | "webkit")[] = asked === undefined ? ["chromium", "webkit"] : [asked];
if (process.argv.includes("--direction")) throw new Error("Use --direction=ltr or --direction=rtl");
const direction = process.argv.find(arg => arg.startsWith("--direction="))?.slice("--direction=".length);
if (direction !== undefined && direction !== "ltr" && direction !== "rtl") {
  throw new Error(`Unknown --direction value ${JSON.stringify(direction)}; use ltr or rtl`);
}
const directions = direction === undefined ? [false, true] : [direction === "rtl"];

type Spec = {
  lead: number;
  trail: number;
  block: number;
  gap: number;
  corner?: number;
  small?: boolean;
};

// M3 Carousel Specs, Measurements, vault snapshot 2026-11-19, read 2026-12-07.
// https://m3.material.io/components/carousel/specs
const contained: Spec = { lead: 16, trail: 16, block: 8, gap: 8, corner: 28, small: true };
const specByVariant = {
  "multi-browse": contained,
  hero: contained,
  "hero-center": contained,
  uncontained: { lead: 16, trail: 0, block: 8, gap: 8, corner: 28 },
  "full-screen": { lead: 0, trail: 0, block: 0, gap: 16 },
} satisfies Record<CarouselVariant, Spec>;
type Fixture = { variant: CarouselVariant; mixedRatios?: boolean };
const fixtures: Fixture[] = [
  { variant: "multi-browse" }, { variant: "hero" }, { variant: "hero-center" },
  { variant: "uncontained" }, { variant: "uncontained", mixedRatios: true },
  { variant: "full-screen" },
];
const widths = [360, 600, 840, 1200];
const paths = ["factory", "element", "ssr"] as const;
type Path = typeof paths[number];
const slideCount = 8;
const lastSlide = slideCount - 1;

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string => compileString(source, {
  loadPaths: [resolve(root, "src/styles")], style: "compressed",
}).css;
const theme = compile('@use "themes/baseline"; @use "base/reset";');
const sheets = {
  carousel: compile('@use "components/carousel";'),
  ripple: compile('@use "utilities/ripple";'),
};
registerStyles(sheets);
const entry = "carousel-padding-entry.ts";
const bundle = await Bun.build({
  entrypoints: [entry], target: "browser", format: "iife",
  plugins: [{
    name: "carousel-padding-fixture",
    setup(plugin) {
      plugin.onResolve({ filter: /^carousel-padding-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
      plugin.onLoad({ filter: /carousel-padding-entry\.ts$/ }, () => ({
        contents: `
          import { createCarousel } from "./src/components/carousel";
          import { defineCarousel } from "./src/elements/carousel";
          import { registerStyles } from "./src/elements/styles";
          registerStyles(${JSON.stringify(sheets)});
          Object.assign(window, { createCarousel, defineCarousel });
        `,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

type ElementCarousel = HTMLElement & { index: number; goTo: (index: number) => void };
type FixtureWindow = Window & {
  createCarousel: typeof import("../src/components/carousel").createCarousel;
  defineCarousel: typeof import("../src/elements/carousel").defineCarousel;
  carousel: CarouselComponent | ElementCarousel;
};

const mount = async (page: Page, path: Path, fixture: Fixture, width: number, rtl: boolean, fluidSsr = false) => {
  const { variant, mixedRatios } = fixture;
  const slides = Array.from({ length: slideCount }, (_, index) => {
    const [imageWidth, imageHeight] = mixedRatios ? [[1600, 900], [900, 1600], [1200, 1200], [900, 1200]][index % 4]! : [1600, 900];
    return { title: `Slide ${index + 1}`, width: imageWidth, height: imageHeight };
  });
  const children = slides.map(slide =>
    `<m-carousel-item title="${slide.title}" width="${slide.width}" height="${slide.height}"></m-carousel-item>`).join("");
  const style = `width:${width}px;height:240px`;
  const markup = path === "ssr" ? renderElement("m-carousel", { variant, style: fluidSsr ? "height:240px" : style, "aria-label": "Places" }, children)
    : path === "element" ? `<m-carousel variant="${variant}" aria-label="Places" style="${style}">${children}</m-carousel>` : "";
  await page.setContent(`<!doctype html><body style="margin:0"><div id="host" style="${style};direction:${rtl ? "rtl" : "ltr"}">${markup}</div></body>`);
  await page.addStyleTag({ content: theme + sheets.ripple + sheets.carousel });
  await page.addScriptTag({ content: js });
  await page.evaluate(({ path, variant, slides }) => {
    const win = window as unknown as FixtureWindow;
    const host = document.querySelector<HTMLElement>("#host")!;
    if (path === "factory") {
      const carousel = win.createCarousel({ variant, slides: slides.map(slide => ({
        ...slide, content: Object.assign(document.createElement("div"), { textContent: slide.title }),
      })) });
      host.append(carousel.element);
      win.carousel = carousel;
      return;
    }
    const element = host.querySelector<ElementCarousel>("m-carousel")!;
    if (customElements.get("m-carousel")) throw new Error("Carousel defined before this fixture mounted");
    if (Boolean(element.shadowRoot) !== (path === "ssr")) throw new Error("Unexpected declarative-shadow state before upgrade");
    if (path === "ssr" && !element.shadowRoot?.querySelector(".mtrl-carousel__scroller")) {
      throw new Error("SSR did not render a carousel scroller");
    }
    win.defineCarousel();
    win.carousel = element;
  }, { path, variant, slides });
  await page.waitForFunction(() => {
    const carousel = (window as unknown as FixtureWindow).carousel;
    const host = "element" in carousel ? carousel.element : carousel;
    return (host.shadowRoot ?? host).querySelector('.mtrl-carousel__item[data-index="0"]')?.getBoundingClientRect().width;
  });
};

const measure = (page: Page, last: number, vertical: boolean, atEnd: boolean, {
  navigate = atEnd,
} = {}) =>
  page.evaluate(async ({ last, vertical, atEnd, navigate }) => {
    const carousel = (window as unknown as FixtureWindow).carousel;
    const host = "element" in carousel ? carousel.element : carousel;
    const root = host.shadowRoot ?? host;
    const scroller = root.querySelector<HTMLElement>(".mtrl-carousel__scroller")!;
    const container = root.querySelector<HTMLElement>(".mtrl-carousel") ?? host;
    const rtl = !vertical && getComputedStyle(scroller).direction === "rtl";
    const read = () => {
      const bounds = scroller.getBoundingClientRect();
      return Array.from(scroller.querySelectorAll<HTMLElement>(".mtrl-carousel__item"), element => {
        const node = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        const raw = /^inset\(([^)]+)\)/.exec(style.clipPath)?.[1]?.split(/\s+round\s+/)[0]?.trim().split(/\s+/) ?? [];
        const sides = raw.map(value => (value.endsWith("%") ? 0 : parseFloat(value) || 0));
        const topInset = sides[0] ?? 0;
        const rightInset = sides.length <= 1 ? topInset : sides[1] ?? 0;
        const bottomInset = sides.length >= 3 ? sides[2] ?? topInset : topInset;
        const leftInset = sides.length >= 4 ? sides[3] ?? rightInset : rightInset;
        const startInset = vertical ? topInset : rtl ? rightInset : leftInset;
        const endInset = vertical ? bottomInset : rtl ? leftInset : rightInset;
        const start = (vertical ? node.top - bounds.top : rtl ? bounds.right - node.right : node.left - bounds.left) + startInset;
        const end = (vertical ? node.bottom - bounds.top : rtl ? bounds.right - node.left : node.right - bounds.left) - endInset;
        return {
          index: Number(element.dataset.index), start, end,
          visible: style.visibility === "visible" && style.display !== "none" && !element.hasAttribute("data-offscreen"),
          corner: Number.parseFloat(style.borderTopLeftRadius),
        };
      });
    };
    if (navigate) carousel.goTo(last);
    const target = atEnd ? last : 0;
    const started = performance.now();
    let previous = "";
    let equalFrames = 0;
    while (performance.now() - started < 5000) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      const rows = read();
      const bounds = scroller.getBoundingClientRect();
      const mainSize = vertical ? bounds.height : bounds.width;
      const paints = (row: typeof rows[number]) => row.visible && row.end > 0 && row.start < mainSize;
      const item = rows.find(row => row.index === target && paints(row));
      if (!item) continue;
      const sample = JSON.stringify(rows);
      equalFrames = previous === sample ? equalFrames + 1 : 0;
      previous = sample;
      if (equalFrames < 5 || performance.now() - started < 200) continue;
      const selected = "element" in carousel ? carousel.getCurrentSlide() : carousel.index;
      if (selected !== target) throw new Error(`Selected slide ${selected}; expected ${target}`);
      const box = container.getBoundingClientRect();
      const painted = rows.filter(paints);
      const sizes = painted.map(row => row.end - row.start);
      const next = rows.find(row => row.index === 1);
      const before = rows.find(row => row.index === last - 1);
      return {
        lead: item.start, trail: mainSize - item.end, paints: paints(item),
        top: bounds.top - box.top, bottom: box.bottom - bounds.bottom,
        gap: atEnd ? (before ? item.start - before.end : null) : (next ? next.start - item.end : null),
        adjacentPaints: Boolean(next && paints(next)),
        corner: item.corner, sizes,
      };
    }
    throw new Error(`Slide ${target} did not become visible and settle`);
  }, { last, vertical, atEnd, navigate });

const run = async (browser: Browser, engine: string, reducedMotion: "no-preference" | "reduce"): Promise<string[]> => {
  const failures: string[] = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 500 }, reducedMotion });
  try {
    for (const path of paths) for (const rtl of directions) for (const width of widths) for (const fixture of fixtures) {
      const { variant, mixedRatios } = fixture;
      const spec: Spec = specByVariant[variant];
      const label = `${engine}/${path}/${rtl ? "css-rtl" : "ltr"}/${width}/${variant}${mixedRatios ? "/mixed-ratios" : ""}/${reducedMotion}`;
      const page = await ctx.newPage();
      page.setDefaultTimeout(5000);
      const near = (name: string, value: number | null, expected: number) => {
        if (value === null || !Number.isFinite(value) || Math.abs(value - expected) > 0.5) failures.push(`${label}: ${name} ${value}, expected ${expected}`);
      };
      try {
        await mount(page, path, fixture, width, rtl);
        const vertical = variant === "full-screen";
        const start = await measure(page, lastSlide, vertical, false);
        const end = await measure(page, lastSlide, vertical, true);
        near("leading at rest", start.lead, spec.lead);
        near("trailing at scroll end", end.trail, spec.trail);
        if (vertical) {
          near("vertical gap", end.gap, spec.gap);
        } else {
          near("gap at rest", start.gap, spec.gap);
          if (reducedMotion === "reduce" && (variant === "hero" || variant === "hero-center")) {
            if (!start.adjacentPaints) failures.push(`${label}: reduced-motion hero must show the next item partially on screen`);
            else if (start.sizes.length >= 2 && Math.abs(start.sizes[0]! - start.sizes[1]!) > 0.5) {
              failures.push(`${label}: reduced-motion hero items must be the same size (${start.sizes[0]} vs ${start.sizes[1]})`);
            }
          }
          near("top padding", start.top, spec.block);
          near("bottom padding", start.bottom, spec.block);
        }
        if (spec.corner !== undefined) near("corner", start.corner, spec.corner);
        const smallest = Math.min(...start.sizes);
        // The reduced-motion strategy keeps the full slots and only an adjacent preview.
        if (reducedMotion === "no-preference" && spec.small && (smallest < 39.5 || smallest > 56.5)) {
          failures.push(`${label}: small width ${smallest}, expected within [40, 56]`);
        }
        const maximum = width;
        if (!vertical && Math.max(...start.sizes) > maximum + 0.5) failures.push(`${label}: item exceeds ${maximum}px container`);
        console.log(`${label}: last slide ${lastSlide} trailing ${end.trail.toFixed(3)}px`);
      } catch (error) {
        failures.push(`${label}: ${String(error)}`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await ctx.close();
  }
  return failures;
};

const checkReducedMotionBands = async (browser: Browser, engine: string): Promise<string[]> => {
  const failures: string[] = [];
  const context = await browser.newContext({ viewport: { width: 1536, height: 500 }, reducedMotion: "reduce" });
  try {
    // Check both edges and an integer midpoint of every affected band (#1122).
    const bandWidths = [522, 544, 567, 810, 832, 833, 840, 855, 1098, 1120, 1143, 1386, 1408, 1431];
    for (const width of bandWidths) for (const path of paths) for (const rtl of directions) {
      const label = `${engine}/${path}/${rtl ? "css-rtl" : "ltr"}/${width}/multi-browse/reduce`;
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      try {
        await mount(page, path, { variant: "multi-browse" }, width, rtl);
        const direct = await measure(page, lastSlide, false, true);
        assert.ok(Math.abs(direct.trail - specByVariant["multi-browse"].trail) <= 0.5,
          `goTo trailing inset ${direct.trail.toFixed(3)}px, expected 16px`);
        console.log(`${label}/goTo: last slide ${lastSlide} trailing ${direct.trail.toFixed(3)}px`);
        await page.evaluate(() => (window as unknown as FixtureWindow).carousel.goTo(0));
        await page.locator('.mtrl-carousel__item[data-index="0"]').focus();
        await page.keyboard.press("End");
        const end = await measure(page, lastSlide, false, true, { navigate: false });
        assert.ok(Math.abs(end.trail - specByVariant["multi-browse"].trail) <= 0.5,
          `End trailing inset ${end.trail.toFixed(3)}px, expected 16px`);
        const last = page.locator(`.mtrl-carousel__item[data-index="${lastSlide}"]`);
        assert.equal(await last.getAttribute("aria-label"), "Slide 8, 8 of 8");
        assert.ok(await last.evaluate(item => item.matches(":focus")), "End should focus the last slide");
        console.log(`${label}/End: last slide ${lastSlide} trailing ${end.trail.toFixed(3)}px, focused Slide 8, 8 of 8`);
      } catch (error) {
        failures.push(`${label}: ${String(error)}`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await context.close();
  }
  return failures;
};

const checkReducedMotionEndInsets = async (browser: Browser, engine: string): Promise<string[]> => {
  const failures: string[] = [];
  const context = await browser.newContext({ viewport: { width: 1536, height: 500 }, reducedMotion: "reduce" });
  try {
    for (let band = 0; band < 5; band++) for (let slack = 1; slack <= 8; slack++) {
      const width = 280 + band * 288 + slack;
      for (const path of paths) for (const rtl of directions) {
        const label = `${engine}/${path}/${rtl ? "css-rtl" : "ltr"}/${width}/multi-browse/reduce/end-inset`;
        const page = await context.newPage();
        page.setDefaultTimeout(5000);
        try {
          await mount(page, path, { variant: "multi-browse" }, width, rtl);
          const { trail } = await measure(page, lastSlide, false, true);
          const inset = trail.toFixed(2);
          console.log(`${label}: ${inset}px`);
          // WebKit can round the painted clip by one hundredth of a pixel.
          if (Math.abs(trail - 16) > 0.02) failures.push(`${label}: measured ${inset}px, expected 16px ± 0.02px`);
        } catch (error) {
          failures.push(`${label}: ${String(error)}`);
        } finally {
          await page.close();
        }
      }
    }
  } finally {
    await context.close();
  }
  return failures;
};

const checkFluidReducedMotionEnd = async (browser: Browser, engine: string): Promise<string[]> => {
  const failures: string[] = [];
  const context = await browser.newContext({ viewport: { width: 1280, height: 500 }, reducedMotion: "reduce" });
  try {
    for (const rtl of directions) for (const method of ["goTo", "End"] as const) {
      const label = `${engine}/fluid-ssr/${rtl ? "css-rtl" : "ltr"}/840/multi-browse/reduce/${method}`;
      const page = await context.newPage();
      try {
        await mount(page, "ssr", { variant: "multi-browse" }, 840, rtl, true);
        if (method === "End") {
          await page.locator('.mtrl-carousel__item[data-index="0"]').focus();
          await page.keyboard.press("End");
        }
        const { trail } = await measure(page, lastSlide, false, true, { navigate: method === "goTo" });
        assert.ok(Math.abs(trail - 16) <= 0.5, `fluid SSR trailing inset ${trail.toFixed(3)}px, expected 16px`);
        console.log(`${label}: last slide ${lastSlide} trailing ${trail.toFixed(3)}px`);
      } catch (error) {
        failures.push(`${label}: ${String(error)}`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await context.close();
  }
  return failures;
};

const failures: string[] = [];
const endInsetsOnly = process.argv.includes("--end-insets-only");
for (const engine of engines) {
  if (engine === "webkit" && process.argv.includes("--skip-missing-webkit")) continue;
  const browser = await (engine === "chromium" ? chromium : webkit).launch();
  try {
    failures.push(...await checkReducedMotionEndInsets(browser, engine));
    if (!endInsetsOnly) {
      for (const motion of ["no-preference", "reduce"] as const) failures.push(...await run(browser, engine, motion));
      failures.push(...await checkReducedMotionBands(browser, engine));
      failures.push(...await checkFluidReducedMotionEnd(browser, engine));
    }
  } finally {
    await browser.close();
  }
}
assert.deepEqual(failures, [], failures.join("\n"));
console.log("Carousel layout padding check passed.");
