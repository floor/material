// browser-checks/tabs-indicator-scroll.pw.ts
/**
 * The indicator of a scrollable row is part of what scrolls: a scroll of the
 * row leaves it on its tab without reading the layout, and does not cut short
 * its slide to a new tab. A tab removed before the active one takes the
 * indicator along. Runs with the indicator anchored by the stylesheet
 * and, as in a browser without anchor positioning, measured by the script.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compile, Logger } from "sass";
import { engines, test } from "./fixtures";

const root = resolve(import.meta.dir, "..");
let script: string;
let css: string;

engines("chromium");
test.use({ contextOptions: { viewport: { width: 420, height: 300 } } });

test.beforeAll(async () => {
  const bundle = await Bun.build({
    entrypoints: ["tabs-scroll-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "entry",
      setup(build) {
        build.onResolve({ filter: /^tabs-scroll-entry/ }, () => ({ path: resolve(root, "tabs-scroll-entry.ts") }));
        build.onLoad({ filter: /tabs-scroll-entry\.ts$/ }, () => ({
          loader: "ts",
          contents: `import createTabs from ${JSON.stringify(resolve(root, "src/components/tabs/index.ts"))}; Object.assign(window, { createTabs });`,
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  script = await bundle.outputs[0]!.text();
  css = compile(resolve(root, "src/styles/main.scss"), { loadPaths: [resolve(root, "src/styles")], logger: Logger.silent }).css;
});

for (const mode of ["anchored", "measured"] as const) {
  for (const dir of ["ltr", "rtl"]) {
    test(`a scrolled ${mode} indicator, ${dir}`, async ({ page }) => {
      await page.setContent(`<!doctype html><html data-theme="baseline" dir="${dir}"><body style="margin:0"><div id="row"></div></body></html>`);
      // Without anchor positioning: neither the @supports block nor supports().
      await page.addStyleTag({ content: mode === "measured" ? css.replaceAll("(anchor-name: --a)", "(anchor-name-missing: --a)") : css });
      await page.addScriptTag({ content: script });
      const reading = await page.evaluate(async ({ mode, dir }) => {
        if (mode === "measured") CSS.supports = () => false;
        const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
        const frame = () => new Promise((done) => requestAnimationFrame(done));
        const { createTabs } = window as unknown as { createTabs: (config: object) => { element: HTMLElement; removeTab(value: string): unknown } };
        const tabs = createTabs({
          tabs: Array.from({ length: 12 }, (_, i) => ({ text: `Section ${i}`, value: `s${i}`, state: i === 0 ? "active" : "inactive" })),
        });
        document.querySelector("#row")!.append(tabs.element);
        await wait(300);
        const indicator = tabs.element.querySelector<HTMLElement>(".mtrl-tabs__indicator")!;
        const scroller = tabs.element.querySelector<HTMLElement>(".mtrl-tabs__scroll")!;
        scroller.style.scrollBehavior = "auto";
        const buttons = [...tabs.element.querySelectorAll<HTMLElement>('[role="tab"]')];
        const sign = dir === "rtl" ? -1 : 1;
        // Distance between the centres of the indicator and the third tab.
        const gap = () => {
          const a = indicator.getBoundingClientRect(), b = buttons[2]!.getBoundingClientRect();
          return Math.abs(a.left + a.width / 2 - b.left - b.width / 2);
        };
        buttons[2]!.click();
        while (gap() > 150) await frame();
        const before = gap();
        scroller.scrollLeft = 40 * sign;
        await frame();
        await frame();
        const sliding = gap();
        await wait(900);
        const settled = gap();

        let reads = 0;
        const height = indicator.offsetHeight;
        Object.defineProperty(indicator, "offsetHeight", { get: () => (reads++, height) });
        buttons[2]!.getBoundingClientRect = function () {
          reads++;
          return Element.prototype.getBoundingClientRect.call(this);
        };
        let scrolls = 0;
        scroller.addEventListener("scroll", () => scrolls++);
        for (let i = 1; i <= 30; i++) {
          scroller.scrollLeft = (40 + i * 3) * sign;
          await frame();
        }
        await frame();
        const counted = reads;
        const scrolled = gap();
        tabs.removeTab("s0");
        await wait(900);
        return { before, sliding, settled, scrolls, reads: counted, scrolled, removed: gap() };
      }, { mode, dir });
      console.log(JSON.stringify(reading));
      assert(reading.sliding > 5, `a scroll cut the slide short: ${reading.before}px away, then ${reading.sliding}px`);
      assert(reading.settled < 1, `the indicator settled ${reading.settled}px off its tab`);
      assert(reading.scrolled < 1, `scrolling the row left the indicator ${reading.scrolled}px off its tab`);
      assert(reading.removed < 1, `removing a tab left the indicator ${reading.removed}px off its tab`);
      assert(reading.scrolls >= 25, `only ${reading.scrolls} scroll events`);
      assert.equal(reading.reads, 0, `${reading.scrolls} scroll events read the layout ${reading.reads} times`);
    });
  }
}
