// browser-checks/tabs-indicator-scroll.pw.ts
/**
 * The indicator of a scrollable row is part of what scrolls: a scroll of the
 * row leaves it on its tab without reading the layout, and does not cut short
 * its slide to a new tab. A tab removed before the active one takes the
 * indicator along, and a tab added after it leaves a slide alone. Runs with the indicator anchored by the stylesheet
 * and, as in a browser without anchor positioning, measured by the script.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compile, Logger } from "sass";
import { engines, test, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
let script: string;
let css: string;

engines("chromium", "firefox", "webkit");
test.use({ contextOptions: { viewport: { width: 420, height: 300 }, reducedMotion: "no-preference" } });

// A jump can make the requested gap negative. The timer also bounds a wait
// when the browser stops delivering frames.
function waitForGap(gap?: () => number, limit = 0): Promise<number> {
  return new Promise((resolve, reject) => {
    let frame = 0;
    let count = 0;
    let last = gap?.() ?? 0;
    const finish = (reason?: string) => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      if (gap || reason) console.log("tabs: " + JSON.stringify({ limit, last, frames: count, reason }));
      if (reason) reject(new Error(`${reason}: gap ${last}px, wanted at most ${limit}px`));
      else resolve(last);
    };
    const sample = () => {
      if (limit < 0 || !Number.isFinite(last)) return finish("impossible slide");
      if (gap ? last <= limit : count === 1) return finish();
      if (count === 60) return finish("slide did not reach the target in 60 frames");
      frame = requestAnimationFrame(() => {
        count++;
        last = gap?.() ?? 0;
        sample();
      });
    };
    const timer = setTimeout(() => finish("slide timed out after 2 s"), 2000);
    sample();
  });
}

declare global {
  interface Window { waitForTabsGap: typeof waitForGap }
}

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
          contents: `import createTabs from ${JSON.stringify(resolve(root, "src/components/tabs/index.ts"))};
            Object.assign(window, { createTabs, waitForTabsGap: ${waitForGap.toString()} });`,
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  script = await bundle.outputs[0]!.text();
  css = compile(resolve(root, "src/styles/main.scss"), { loadPaths: [resolve(root, "src/styles")], logger: Logger.silent }).css;
});

const requireAnchor = async (page: Page, browserName: string) => {
  const supported = await page.evaluate(() => CSS.supports("anchor-name", "none"));
  if (browserName === "chromium") assert(supported, "Chromium must support CSS anchor positioning");
  else test.skip(!supported, "CSS anchor positioning is unavailable");
};

// Keep measurements visible even if a later step in page.evaluate fails.
const logReadings = (page: Page) => {
  page.on("console", message => {
    if (message.text().startsWith("tabs: ")) console.log(message.text());
  });
};

for (const mode of ["anchored", "measured"] as const) {
  for (const dir of ["ltr", "rtl"]) {
    for (const scrollable of [false, true]) {
      test(`row changes during a slide in a ${scrollable ? "scrollable" : "fixed"} row, ${mode}, ${dir}`, async ({ page, browserName }) => {
        test.setTimeout(30_000);
        if (mode === "anchored") await requireAnchor(page, browserName);
        await page.setContent(`<!doctype html><html data-theme="baseline" dir="${dir}"><body style="margin:0"></body></html>`);
        await page.addStyleTag({ content: mode === "measured" ? css.replaceAll("(anchor-name: --a)", "(anchor-name-missing: --a)") : css });
        await page.addScriptTag({ content: script });
        logReadings(page);
        const restingOnly = mode === "anchored" && browserName === "firefox";
        const reading = await page.evaluate(async ({ mode, scrollable, restingOnly }) => {
          const report = (values: object) => console.log("tabs: " + JSON.stringify(values));
          if (mode === "measured") CSS.supports = () => false;
          const wait = (ms: number) => new Promise(done => setTimeout(done, ms));
          const frame = () => window.waitForTabsGap();
          const { createTabs } = window as unknown as { createTabs: typeof import("../src/components/tabs").default };
          const row = async (beforeFrame = false) => {
            const tabs = createTabs({
              scrollable,
              tabs: Array.from({ length: 4 }, (_, i) => ({ text: `Tab ${i}`, value: `s${i}`, state: i === 0 ? "active" : "inactive" })),
            });
            document.body.append(tabs.element);
            await wait(300);
            const indicator = tabs.getIndicator!().element;
            const target = tabs.getTabs()[3]!.element;
            const gap = () => {
              const a = indicator.getBoundingClientRect(), b = target.getBoundingClientRect();
              return Math.abs(a.left + a.width / 2 - b.left - b.width / 2);
            };
            const add = (value: string) => tabs.addTab({ text: value, value });
            const measureShift = (change: () => void) => {
              const { offsetLeft, offsetWidth } = target;
              change();
              return Math.abs(target.offsetLeft - offsetLeft) + Math.abs(target.offsetWidth - offsetWidth);
            };
            // Insert a fresh node: moving a mounted node would also report a removal.
            const insert = () => measureShift(() => {
              const inserted = tabs.getTabs()[0]!.element.cloneNode(true) as HTMLElement;
              inserted.removeAttribute("id");
              target.before(inserted);
            });
            target.click();
            const start = gap();
            if (beforeFrame) {
              // Let the selection observer record the new tab before the row
              // changes, without yielding to a frame or a transition event.
              await Promise.resolve();
            } else if (!restingOnly) await window.waitForTabsGap(gap, start - 5);
            return { tabs, measureShift, add, insert, gap, start, moving: gap() };
          };
          const { tabs, add, insert, gap, start, moving } = await row();
          if (restingOnly) {
            await wait(900);
            const clicked = gap();
            const shift = insert();
            await wait(900);
            return { restingOnly: true as const, clicked, shift, inserted: gap() };
          }
          report({ start, moving });
          const firstShift = insert();
          report({ firstShift });
          await frame();
          const added = gap();
          report({ added });
          for (let i = 1; i < 4; i++) await frame();
          const beforeSecond = gap();
          const secondShift = insert();
          report({ beforeSecond, secondShift });
          await frame();
          const addedAgain = gap();
          report({ addedAgain });
          await wait(900);
          const settled = gap();
          const shift = insert();
          report({ settled, shift });
          await frame();
          const restAfterFrame = gap();
          report({ restAfterFrame });
          await wait(900);
          const atRest = gap();
          report({ atRest });
          tabs.removeTab("s0");
          await frame();
          const removed = gap();
          report({ removed });
          tabs.removeTab("s1");
          add("replacement");
          await frame();
          const mixed = gap();
          report({ mixed });

          // Start each measurement from the same layout, even on versions
          // that leave the measured indicator behind after a row change.
          const duringSlide = async (replace: boolean) => {
            const slide = await row();
            const shift = slide.measureShift(() => {
              slide.tabs.removeTab("s0");
              if (replace) slide.add("replacement");
            });
            await frame();
            await frame();
            return { start: slide.start, moving: slide.moving, shift, afterTwoFrames: slide.gap() };
          };
          const removalDuringSlide = await duringSlide(false);
          report({ removalDuringSlide });
          const replacementDuringSlide = await duringSlide(true);
          report({ replacementDuringSlide });
          const early = await row(true);
          const earlyShift = early.insert();
          report({ earlyShift });
          await frame();
          const earlyGap = early.gap();
          report({ earlyGap });
          await wait(900);
          const earlySettled = early.gap();
          report({ earlySettled });

          const afterInterrupt = async (detach: boolean) => {
            const slide = await row();
            const element = slide.tabs.element;
            if (detach) element.remove();
            else element.style.display = "none";
            await frame();
            await frame();
            if (detach) document.body.append(element);
            else element.style.display = "";
            await wait(900);
            const shift = slide.insert();
            await frame();
            return { shift, gap: slide.gap() };
          };
          const hidden = await afterInterrupt(false);
          report({ hidden });
          const detached = await afterInterrupt(true);
          report({ detached });
          return {
            restingOnly: false as const, start, moving, firstShift, added, beforeSecond, secondShift, addedAgain, settled, shift, restAfterFrame, atRest, removed, mixed,
            removalDuringSlide, replacementDuringSlide, earlyShift, earlyGap, earlySettled, hidden, detached,
          };
        }, { mode, scrollable, restingOnly });
        console.log(JSON.stringify(reading));
        if (reading.restingOnly) {
          // #2646: Firefox's anchored scrollable RTL indicator rests off its tab.
          if (scrollable && dir === "rtl") {
            console.log("Firefox anchored scrollable RTL (#2646), diagnostic only: " + JSON.stringify(reading));
            return;
          }
          assert(reading.shift > 5, "the insertion did not move the selected tab");
          assert(reading.clicked < 1 && reading.inserted < 1, "the indicator rested off its tab");
          return;
        }
        assert(reading.moving <= reading.start - 5 && reading.moving > 5, "the indicator was not sliding before the addition");
        assert(reading.firstShift > 5 && reading.secondShift > 5, "the additions did not move the selected tab");
        assert(reading.beforeSecond > 5, "the slide ended before the second addition");
        assert(reading.added > 5 && reading.addedAgain > 5, "adding a tab cut the slide short");
        assert(reading.earlyShift > 5, "the addition before the first frame did not move the selected tab");
        assert(reading.earlyGap > 5 && reading.earlySettled < 1, "an addition before the first frame interrupted the slide");
        assert(reading.shift > 5, "the insertion did not move the selected tab");
        assert(reading.restAfterFrame < 1, "an addition at rest left the indicator behind");
        assert(reading.settled < 1 && reading.atRest < 1, "the indicator settled off its tab");
        assert(reading.removed < 1 && reading.mixed < 1, "a removal did not correct the indicator at once");
        for (const row of [reading.removalDuringSlide, reading.replacementDuringSlide]) {
          assert(row.moving > 5 && row.shift > 5, "the removal or replacement did not move a tab during a slide");
          assert(row.afterTwoFrames < 1, "a removal or replacement during a slide did not snap");
        }
        for (const row of [reading.hidden, reading.detached]) {
          assert(row.shift > 5 && row.gap < 1, "an addition after interrupting the slide did not snap");
        }
      });
    }

    test(`a scrolled ${mode} indicator, ${dir}`, async ({ page, browserName }) => {
      test.setTimeout(30_000);
      test.skip(mode === "anchored" && browserName === "firefox", "Firefox's anchored indicator has no slide to scroll through");
      if (mode === "anchored") await requireAnchor(page, browserName);
      await page.setContent(`<!doctype html><html data-theme="baseline" dir="${dir}"><body style="margin:0"><div id="row"></div></body></html>`);
      // Without anchor positioning: neither the @supports block nor supports().
      await page.addStyleTag({ content: mode === "measured" ? css.replaceAll("(anchor-name: --a)", "(anchor-name-missing: --a)") : css });
      await page.addScriptTag({ content: script });
      logReadings(page);
      const reading = await page.evaluate(async ({ mode, dir }) => {
        const report = (values: object) => console.log("tabs: " + JSON.stringify(values));
        if (mode === "measured") CSS.supports = () => false;
        const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
        const frame = () => window.waitForTabsGap();
        const { createTabs } = window as unknown as { createTabs: (config: object) => { element: HTMLElement; removeTab(value: string): unknown; addTab(config: object): { element: HTMLElement }; setActiveTab(value: string): unknown } };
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
        // Distance between the centres of the indicator and a tab, the third one by default.
        const gap = (to = buttons[2]!) => {
          const a = indicator.getBoundingClientRect(), b = to.getBoundingClientRect();
          return Math.abs(a.left + a.width / 2 - b.left - b.width / 2);
        };
        buttons[2]!.click();
        const before = await window.waitForTabsGap(gap, 150);
        report({ before });
        scroller.scrollLeft = 40 * sign;
        await frame();
        await frame();
        const sliding = gap();
        report({ sliding });
        await wait(900);
        const settled = gap();
        report({ settled });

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
        report({ scrolls, reads: counted, scrolled });
        tabs.removeTab("s0");
        await wait(900);
        const removed = gap();
        report({ removed });

        // A tab added at the end while the indicator slides to another one.
        buttons[5]!.click();
        const far = gap(buttons[5]);
        report({ far });
        await window.waitForTabsGap(() => gap(buttons[5]), far - 5);
        tabs.addTab({ text: "Added", value: "added" });
        await frame();
        const added = gap(buttons[5]);
        report({ added });
        await wait(900);
        const addedSettled = gap(buttons[5]);
        report({ addedSettled });

        // A new tab that is selected at once.
        const last = tabs.addTab({ text: "Selected", value: "selected" }).element;
        tabs.setActiveTab("selected");
        await frame();
        await frame();
        const selected = gap(last);
        report({ selected });
        await wait(900);
        const selectedSettled = gap(last);
        report({ selectedSettled });

        // A new tab that is selected some frames later.
        const later = tabs.addTab({ text: "Later", value: "later" }).element;
        await frame();
        await frame();
        tabs.setActiveTab("later");
        await wait(900);
        return { before, sliding, settled, scrolls, reads: counted, scrolled, removed, far, added, addedSettled, selected, selectedSettled, laterSettled: gap(later) };
      }, { mode, dir });
      console.log(JSON.stringify(reading));
      assert(reading.sliding > 5, `a scroll cut the slide short: ${reading.before}px away, then ${reading.sliding}px`);
      assert(reading.settled < 1, `the indicator settled ${reading.settled}px off its tab`);
      assert(reading.scrolled < 1, `scrolling the row left the indicator ${reading.scrolled}px off its tab`);
      assert(reading.removed < 1, `removing a tab left the indicator ${reading.removed}px off its tab`);
      assert(reading.added > 5, `a tab added at the end cut the slide short: ${reading.far}px away, then ${reading.added}px`);
      assert(reading.addedSettled < 1, `after a tab was added the indicator settled ${reading.addedSettled}px off its tab`);
      assert(reading.selected > 5, `the indicator jumped to a new tab: ${reading.selected}px away after two frames`);
      assert(reading.selectedSettled < 1, `the indicator settled ${reading.selectedSettled}px off the new tab`);
      assert(reading.laterSettled < 1, `the indicator settled ${reading.laterSettled}px off a tab selected some frames after it was added`);
      assert(reading.scrolls >= 25, `only ${reading.scrolls} scroll events`);
      assert.equal(reading.reads, 0, `${reading.scrolls} scroll events read the layout ${reading.reads} times`);
    });
  }
}
