// scripts/check-drift-1122.ts
// Reproduces #1122 on origin/next (2fa31cfd4):
// Fluid SSR multi-browse carousel with reduced motion at 840px stops short at
// ~539.2px trailing inset instead of 16px in Chromium and WebKit, in both LTR
// and CSS-inherited direction: rtl (no dir attribute), via goTo(7) and End.
//
// Converted from scripts/check-drift-1122.ts: its loop over Chromium and WebKit
// is the project; it opened its own context with options, so it takes
// launchBrowser (the script called chromium.launch()).
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { renderElement } from "../../src/ssr/index";
import { registerStyles } from "../../src/elements/styles";
import { engines, test, type Browser, type Page } from "../fixtures";

const repoRoot = resolve(import.meta.dir, "../..");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, { loadPaths: [resolve(repoRoot, "src/styles")], style: "expanded" }).css;
let theme: string;
let sheets: { ripple: string; carousel: string };
let js: string;

const at = (path: string): string => JSON.stringify(resolve(repoRoot, path));

test.beforeAll(async () => {
  theme = compile("themes/baseline");
  sheets = { ripple: compile("utilities/ripple"), carousel: compile("components/carousel") };
  registerStyles(sheets);

  const bundle = await Bun.build({
    entrypoints: ["drift-1122-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^drift-1122-entry\.ts$/ }, () => ({ path: resolve(repoRoot, "drift-1122-entry.ts") }));
        build.onLoad({ filter: /drift-1122-entry\.ts$/ }, () => ({
          contents: [
            `import { defineCarousel } from ${at("src/elements/carousel.ts")};`,
            `import { registerStyles } from ${at("src/elements/styles.ts")};`,
            `registerStyles(${JSON.stringify(sheets)});`,
            `defineCarousel();`,
          ].join("\n"),
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

const slideCount = 8;
const lastSlide = slideCount - 1;

const mountFluidSsr = async (page: Page, width: number, rtl: boolean) => {
  const children = Array.from({ length: slideCount }, (_, i) =>
    `<m-carousel-item title="Slide ${i + 1}" width="1600" height="900"></m-carousel-item>`).join("");
  const markup = renderElement("m-carousel", { variant: "multi-browse", style: "height:240px", "aria-label": "Places" }, children);
  await page.setContent(`<!doctype html><body style="margin:0"><div id="host" style="width:${width}px;height:240px;direction:${rtl ? "rtl" : "ltr"}">${markup}</div></body>`);
  await page.addStyleTag({ content: theme + sheets.ripple + sheets.carousel });
  await page.addScriptTag({ content: js });
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
};

const measureTrail = async (page: Page, rtl: boolean): Promise<number> =>
  page.evaluate(({ lastSlide, rtl }) => {
    const el = document.querySelector<HTMLElement>("m-carousel")!;
    const root: ParentNode = el.shadowRoot ?? el;
    const scroller = root.querySelector<HTMLElement>(".mtrl-carousel__scroller")!.getBoundingClientRect();
    const itemEl = root.querySelector<HTMLElement>(`.mtrl-carousel__item[data-index="${lastSlide}"]`)!;
    const item = itemEl.getBoundingClientRect();
    const inset = Number(/^inset\(0(?:px)? ([\d.]+)px/.exec(getComputedStyle(itemEl).clipPath)?.[1] ?? 0);
    return (rtl ? item.left - scroller.left : scroller.right - item.right) + inset;
  }, { lastSlide, rtl });

engines("chromium", "webkit");

test("drift #1122", async ({ launchBrowser, browserName }) => {
  const failures: string[] = [];
  const browser: Browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 500 }, reducedMotion: "reduce" });
    try {
      for (const rtl of [false, true]) {
        for (const method of ["goTo", "End"] as const) {
          const label = `${browserName}/fluid-ssr/${rtl ? "css-rtl" : "ltr"}/840/multi-browse/reduce/${method}`;
          const page = await context.newPage();
          try {
            await mountFluidSsr(page, 840, rtl);
            if (method === "goTo") {
              await page.evaluate((idx) => (document.querySelector("m-carousel") as unknown as { goTo(i: number): void }).goTo(idx), lastSlide);
            } else {
              await page.locator('.mtrl-carousel__item[data-index="0"]').focus();
              await page.keyboard.press("End");
            }
            await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
            const trail = await measureTrail(page, rtl);
            const line = `${label}: trailing=${trail.toFixed(3)}px (want 16.0 +/- 0.5px)`;
            console.log(line);
            if (Math.abs(trail - 16) > 0.5) failures.push(line);
          } finally {
            await page.close();
          }
        }
      }
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }

  if (failures.length) {
    throw new Error(`\n#1122 reproduced (${failures.length} failure(s)):\n${failures.join("\n")}`);
  }
  console.log("Passed #1122 check.");
});
