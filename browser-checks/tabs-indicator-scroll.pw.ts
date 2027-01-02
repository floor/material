// browser-checks/tabs-indicator-scroll.pw.ts
/**
 * The indicator of a scrollable row is part of what scrolls: a scroll of the
 * row leaves it on its tab without reading the layout, and does not cut short
 * its slide to a new tab. A tab removed before the active one takes the
 * indicator along, and a tab added after it leaves a slide alone. Resizing a
 * visible fixed or scrollable row keeps the indicator sliding to its new spot.
 * Runs with the indicator anchored by the stylesheet
 * and, as in a browser without anchor positioning, measured by the script.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compile, Logger } from "sass";
import { registerStyles } from "../src/elements/styles";
import { renderElement } from "../src/ssr";
import { engines, test, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
let script: string;
let css: string;
let served: string;
// Synthetic wide glyphs, as in the coupled button group fixture.
const wideFont = "d09GMgABAAAAAAFgAAoAAAAAAtgAAAEZAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAABmAAgQYKHDcBNgIkAwgLBgAEIAVvBysbOAIgngPuzgZDhKKAPJZhav35/uYW8Xz8vXnuzNuW1nE9VrU0jHg04GGPcBf8I3O7eElff4jPVu9NxEtRPLIOlREj65Dpf4BfsgnOiaOT41bigWIetbaA7KQtoMADSW+4c8+KiEt5HDbqTrOZGagB3Y7Gg67pf/Qa+BQAWINC40gLjgzvACf2tLkHIpXNF8uUGt0kJXalOHdvD/dMN+dMq7kA2AmMuIFQYCAYmAMGIEPfR/dcUnqVAACC8Pbx09xlf0TDH/F/gbCh+lUGQCsQphLGl4VpgAQAUPmiERBlCCgAAAw3AmILAWVhS8sggThzmHrZcX7Uqlw8dX3j/6L6A6CLeXy0F7FJp9fwSXyhXsbWgFgqUsjSAA==";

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
  const sheets = Object.fromEntries(["ripple", "badge", "progress", "button", "tabs"].map(name => [
    name, compile(resolve(root, "src/styles", name === "ripple" ? "utilities" : "components", `_${name}.scss`), {
      loadPaths: [resolve(root, "src/styles")], logger: Logger.silent,
    }).css,
  ]));
  registerStyles(sheets);
  served = renderElement("m-tabs", { value: "s3" },
    Array.from({ length: 4 }, (_, i) => `<m-tab value="s${i}">Tab ${i}</m-tab>`).join(""));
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
            import { registerStyles } from "./src/elements/styles";
            import { defineTabs } from "./src/elements/tabs";
            registerStyles(${JSON.stringify(sheets)});
            Object.assign(window, { createTabs, defineTabs, waitForTabsGap: ${waitForGap.toString()} });`,
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  script = await bundle.outputs[0]!.text();
  css = compile(resolve(root, "src/styles/main.scss"), { loadPaths: [resolve(root, "src/styles")], logger: Logger.silent }).css;
});

// Keep measurements visible even if a later step in page.evaluate fails.
const logReadings = (page: Page) => {
  page.on("console", message => {
    if (message.text().startsWith("tabs: ")) console.log(message.text());
  });
};

test("the served RTL row aligns after upgrade", async ({ page }) => {
  test.setTimeout(30_000);
  await page.route("http://127.0.0.1/tabs", route => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html dir="rtl" data-theme="baseline"><body style="margin:0">${served}</body></html>`,
  }));
  await page.goto("http://127.0.0.1/tabs");
  const read = async (phase: string) => {
    const state = await page.evaluate(() => {
      const root = document.querySelector("m-tabs")!.shadowRoot!;
      const indicator = root.querySelector(".mtrl-tabs__indicator")!;
      const label = root.querySelector(".mtrl-tab--active .mtrl-button__text")!;
      const center = (node: Element) => {
        const box = node.getBoundingClientRect();
        return box.left + box.width / 2;
      };
      return { distance: center(indicator) - center(label), measured: indicator.hasAttribute("data-measured"),
        transition: getComputedStyle(indicator).transitionProperty };
    });
    console.log(phase, JSON.stringify(state));
    return state;
  };
  await page.evaluate(() => new Promise<void>(resolve => {
    const timer = setTimeout(resolve, 2000);
    requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(timer); resolve(); }));
  }));
  const before = await read("served");
  await page.addScriptTag({ content: script });
  await page.evaluate(() => {
    const { defineTabs } = window as unknown as { defineTabs: typeof import("../src/elements/tabs").defineTabs };
    defineTabs();
  });
  await page.waitForFunction(() => document.querySelector("m-tabs")?.matches(":defined"), null, { timeout: 2000 });
  assert(await page.evaluate(() => document.querySelector("m-tabs") instanceof customElements.get("m-tabs")!));
  await page.evaluate(() => window.waitForTabsGap());
  const first = await read("first");
  await page.waitForTimeout(900);
  const settled = await read("settled");
  assert(!before.measured, "the server must leave the anchor path intact");
  assert(Math.abs(first.distance) < 1 && Math.abs(settled.distance) < 1, "the upgraded indicator must align");
});

for (const scrollable of [false, true]) {
  test(`measured element follows ancestor direction, scrollable=${scrollable}`, async ({ page }) => {
    await page.setContent('<!doctype html><html dir="ltr" data-theme="baseline"><body style="margin:0"></body></html>');
    await page.addScriptTag({ content: script });
    const readings = await page.evaluate(async ({ served, scrollable }) => {
      CSS.supports = () => false;
      const { defineTabs } = window as unknown as { defineTabs: typeof import("../src/elements/tabs").defineTabs };
      defineTabs();
      document.body.innerHTML = served;
      const host = document.querySelector("m-tabs")!;
      host.setAttribute("scrollable", String(scrollable));
      const read = async () => {
        await window.waitForTabsGap();
        await window.waitForTabsGap();
        const root = host.shadowRoot!;
        const indicator = root.querySelector(".mtrl-tabs__indicator")!;
        const label = root.querySelector(".mtrl-tab--active .mtrl-button__text")!;
        const center = (node: Element) => {
          const box = node.getBoundingClientRect();
          return box.left + box.width / 2;
        };
        return { measured: indicator.hasAttribute("data-measured"), center: center(label),
          distance: center(indicator) - center(label) };
      };
      const initial = await read();
      document.documentElement.dir = "rtl";
      const flipped = await read();
      host.remove();
      await Promise.resolve();
      document.body.append(host);
      document.documentElement.dir = "ltr";
      return [initial, flipped, await read()];
    }, { served, scrollable });
    for (const state of readings) assert(state.measured && Math.abs(state.distance) < 1, JSON.stringify(state));
    assert(Math.abs(readings[0].center - readings[1].center) > 5, "the direction change must move the selected tab");
  });
}

test("measured geometry follows labels, fonts, direction and zoom", async ({ page }) => {
  test.setTimeout(30_000);
  await page.setContent('<!doctype html><html data-theme="baseline"><body style="margin:0"></body></html>');
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: script });
  logReadings(page);
  const states = await page.evaluate(async font => {
    CSS.supports = () => false;
    const { createTabs } = window as unknown as { createTabs: typeof import("../src/components/tabs").default };
    const tabs = createTabs({ tabs: [
      { text: "One", value: "a" }, { text: "Two", value: "b", state: "active" },
      { text: "Three", value: "c" }, { text: "Four", value: "d" },
    ] });
    const [preceding, active] = tabs.getTabs();
    const indicator = tabs.getIndicator!().element;
    document.documentElement.style.zoom = "1.5";
    document.body.style.display = "none";
    document.body.append(tabs.element);
    const hidden = indicator.style.transform;
    const read = async (phase: string) => {
      await window.waitForTabsGap();
      await window.waitForTabsGap();
      const label = active!.element.querySelector(".mtrl-button__text")!.getBoundingClientRect();
      const box = indicator.getBoundingClientRect();
      const state = { phase, distance: box.left + box.width / 2 - label.left - label.width / 2,
        width: box.width, label: label.width, center: label.left + label.width / 2,
        measured: indicator.hasAttribute("data-measured"), transition: getComputedStyle(indicator).transitionProperty };
      console.log("tabs: " + JSON.stringify(state));
      return state;
    };
    document.body.style.display = "";
    const shown = await read("revealed");
    preceding!.setText("A much wider preceding tab that moves the selection");
    const moved = await read("preceding label");
    active!.setText("A much wider selected tab");
    const wider = await read("selected label");
    const face = new FontFace("LateTabs", `url(data:font/woff2;base64,${font})`);
    document.fonts.add(face);
    active!.element.querySelector<HTMLElement>(".mtrl-button__text")!.style.fontFamily = "LateTabs, sans-serif";
    await Promise.race([face.load(), new Promise<void>((_, reject) => setTimeout(() => reject(new Error("late font timed out")), 2000))]);
    const loaded = await read("font");
    document.documentElement.dir = "rtl";
    return { hidden, readings: [shown, moved, wider, loaded, await read("rtl")] };
  }, wideFont);
  assert.equal(states.hidden, "", "a hidden row must not store a zero position");
  for (const state of states.readings) {
    assert(state.measured && state.transition.includes("transform"), JSON.stringify(state));
    assert(Math.abs(state.distance) < 1, JSON.stringify(state));
    assert(Math.abs(state.width - Math.max(36, state.label - 6)) < 1, JSON.stringify(state));
  }
  const [shown, moved, wider, loaded, flipped] = states.readings;
  assert(Math.abs(moved.center - shown.center) > 5, "the preceding label must move the selected one");
  assert(wider.label > moved.label + 5, "the selected label must grow");
  assert(Math.abs(loaded.label - wider.label) > 1, "the late font must change the label width");
  assert(Math.abs(flipped.center - loaded.center) > 5, "the direction change must move the selected tab");
});

for (const mode of ["auto", "measured"] as const) {
  test(`indicator variants, timing and reduced motion, ${mode}`, async ({ page, browserName }) => {
    test.setTimeout(30_000);
    await page.setContent('<!doctype html><html data-theme="baseline"><body style="margin:0"></body></html>');
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: script });
    logReadings(page);
    for (const kind of ["badge", "secondary", "custom", "zero", "reduced"] as const) {
      await page.emulateMedia({ reducedMotion: kind === "reduced" ? "reduce" : "no-preference" });
      const state = await page.evaluate(async ({ mode, kind }) => {
        if (mode === "measured") CSS.supports = () => false;
        const { createTabs } = window as unknown as { createTabs: typeof import("../src/components/tabs").default };
        const tabs = createTabs({
          scrollable: false, variant: kind === "secondary" ? "secondary" : "primary",
          indicator: kind === "custom" || kind === "zero"
            ? { animationDuration: kind === "zero" ? 0 : 300, animationTiming: "linear" } : undefined,
          tabs: [{ text: "One", value: "a", state: "active" }, {
            text: "Destination", value: "b", badge: kind === "badge" ? 3 : undefined,
          }],
        });
        document.body.append(tabs.element);
        const indicator = tabs.getIndicator!().element;
        const target = tabs.getTabs()[1]!.element;
        const label = target.querySelector(".mtrl-button__text")!;
        const reference = kind === "secondary" ? target : label.closest(".mtrl-badge__wrapper") ?? label;
        const read = () => {
          const box = indicator.getBoundingClientRect();
          const ref = reference.getBoundingClientRect();
          return { distance: box.left + box.width / 2 - ref.left - ref.width / 2, width: box.width, reference: ref.width };
        };
        await window.waitForTabsGap();
        await window.waitForTabsGap();
        const style = getComputedStyle(indicator);
        const motion = { measured: indicator.hasAttribute("data-measured"), property: style.transitionProperty,
          duration: style.transitionDuration, easing: style.transitionTimingFunction };
        target.click();
        await window.waitForTabsGap();
        const first = read();
        console.log("tabs: " + JSON.stringify({ kind, motion, first }));
        await new Promise<void>(resolve => setTimeout(resolve, 900));
        const settled = read();
        tabs.destroy();
        return { motion, first, settled };
      }, { mode, kind });
      const { motion, first, settled } = state;
      assert(Math.abs(settled.distance) < 1, JSON.stringify(state));
      const expected = kind === "secondary" ? settled.reference : Math.max(24, settled.reference - 4);
      assert(Math.abs(settled.width - expected) < 1, JSON.stringify(state));
      if (mode === "measured") assert(motion.measured);
      else {
        console.log(`tabs: ${browserName} auto ${kind}: ${motion.measured ? "measured" : "anchored"}`);
        if (browserName === "chromium") assert(!motion.measured, "Chromium should use anchors");
      }
      if (kind === "custom") {
        assert(motion.property.includes(motion.measured ? "transform" : "left"));
        assert(motion.duration.includes("0.3s") && motion.easing.includes("linear"));
      }
      if (kind === "reduced" || kind === "zero") assert(Math.abs(first.distance) < 1, JSON.stringify(state));
    }
  });

  test(`four tabs in an overflowing RTL row, ${mode}`, async ({ page }) => {
    test.setTimeout(30_000);
    await page.setContent('<!doctype html><html dir="rtl" data-theme="baseline"><body style="margin:0"></body></html>');
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: script });
    logReadings(page);
    const readings = await page.evaluate(async mode => {
      if (mode === "measured") CSS.supports = () => false;
      const { createTabs } = window as unknown as { createTabs: typeof import("../src/components/tabs").default };
      const tabs = createTabs({ tabs: Array.from({ length: 4 }, (_, i) => ({
        text: `Tab ${i}`, value: `s${i}`, state: i === 0 ? "active" : "inactive",
      })) });
      document.body.append(tabs.element);
      const indicator = tabs.getIndicator!().element;
      const row = tabs.element.querySelector<HTMLElement>(".mtrl-tabs__scroll")!;
      row.style.scrollBehavior = "auto";
      const target = tabs.getTabs()[3]!.element;
      const center = (node: Element) => {
        const box = node.getBoundingClientRect();
        return box.left + box.width / 2;
      };
      const read = (phase: string) => {
        const label = tabs.element.querySelector(".mtrl-tab--active .mtrl-button__text")!;
        const distance = center(indicator) - center(label);
        const overflow = row.scrollWidth - row.clientWidth;
        indicator.style.display = "none";
        const without = row.scrollWidth - row.clientWidth;
        indicator.style.display = "";
        const state = { phase, distance, overflow, without, scrollLeft: row.scrollLeft,
          measured: indicator.hasAttribute("data-measured"), transition: getComputedStyle(indicator).transitionProperty };
        console.log("tabs: " + JSON.stringify(state));
        return state;
      };
      const settle = () => new Promise<void>(resolve => setTimeout(resolve, 900));
      await settle();
      const initial = read("initial");
      target.click();
      await settle();
      const selected = read("selected");
      const added = tabs.getTabs()[0]!.element.cloneNode(true) as HTMLElement;
      added.removeAttribute("id");
      target.before(added);
      await settle();
      const inserted = read("inserted");
      row.scrollLeft = -20;
      await window.waitForTabsGap();
      return [initial, selected, inserted, read("scrolled")];
    }, mode);
    for (const state of readings) {
      assert(Math.abs(state.distance) < 1, JSON.stringify(state));
      assert.equal(state.overflow, state.without, "the indicator must not enlarge the scroll range");
      if (mode === "measured") assert(state.measured && state.transition.includes("transform"));
    }
    assert.equal(readings[3].scrollLeft, -20);
  });

  for (const dir of ["ltr", "rtl"]) {
    for (const scrollable of [false, true]) {
      test(`row changes during a slide in a ${scrollable ? "scrollable" : "fixed"} row, ${mode}, ${dir}`, async ({ page }) => {
        test.setTimeout(30_000);
        await page.setContent(`<!doctype html><html data-theme="baseline" dir="${dir}"><body style="margin:0"></body></html>`);
        await page.addStyleTag({ content: css });
        await page.addScriptTag({ content: script });
        logReadings(page);
        const reading = await page.evaluate(async ({ mode, scrollable }) => {
          const report = (values: object) => console.log("tabs: " + JSON.stringify(values));
          if (mode === "measured") CSS.supports = () => false;
          const wait = (ms: number) => new Promise(done => setTimeout(done, ms));
          const frame = () => window.waitForTabsGap();
          const { createTabs } = window as unknown as { createTabs: typeof import("../src/components/tabs").default };
          const row = async (beforeFrame = false, resize = false) => {
            const tabs = createTabs({
              scrollable,
              tabs: Array.from({ length: 4 }, (_, i) => ({ text: `Tab ${i}`, value: `s${i}`, state: i === 0 ? "active" : "inactive" })),
            });
            document.body.append(tabs.element);
            if (resize) {
              // Scrollable tabs normally keep their width as the viewport changes.
              tabs.element.style.width = "640px";
              for (const tab of tabs.getTabs()) tab.element.style.flex = "1 1 0";
              await frame();
              await frame();
            } else await wait(300);
            const indicator = tabs.getIndicator!().element;
            const style = getComputedStyle(indicator);
            report({ measured: indicator.hasAttribute("data-measured"), transition: style.transitionProperty, left: style.left, transform: style.transform });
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
            } else await window.waitForTabsGap(gap, start - 5);
            return { tabs, measureShift, add, insert, gap, start, moving: gap() };
          };
          const { tabs, add, insert, gap, start, moving } = await row();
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
          const revealed = createTabs({
            scrollable, tabs: [{ text: "One", value: "a", state: "active" }, { text: "Two", value: "b" }],
          });
          document.body.append(revealed.element);
          await frame();
          await frame();
          const indicator = revealed.getIndicator!().element;
          const center = (node: Element) => {
            const box = node.getBoundingClientRect();
            return box.left + box.width / 2;
          };
          const initial = center(indicator);
          revealed.element.style.display = "none";
          await frame();
          await frame();
          revealed.setActiveTab("b");
          revealed.element.style.display = "";
          await frame();
          await frame();
          const target = center(revealed.getTabs()[1]!.element);
          const reveal = { shift: Math.abs(target - initial), gap: Math.abs(center(indicator) - target) };
          report({ reveal });

          const hidden = await afterInterrupt(false);
          report({ hidden });
          const detached = await afterInterrupt(true);
          report({ detached });
          const resizing = await row(false, true);
          const resizeShift = resizing.measureShift(() => { resizing.tabs.element.style.width = "560px"; });
          const atResize = resizing.gap();
          let intermediate = false;
          const resizeEnd = await window.waitForTabsGap(() => {
            const distance = resizing.gap();
            if (distance > 1 && distance < atResize - 1) intermediate = true;
            return distance;
          }, 0.5);
          return {
            resizeShift, atResize, intermediate, resizeEnd, resizeMoving: resizing.moving,
            start, moving, firstShift, added, beforeSecond, secondShift, addedAgain, settled, shift, restAfterFrame, atRest, removed, mixed,
            removalDuringSlide, replacementDuringSlide, earlyShift, earlyGap, earlySettled, hidden, detached, reveal,
          };
        }, { mode, scrollable });
        console.log(JSON.stringify(reading));
        assert(reading.resizeMoving > 5 && reading.resizeShift > 5, "the resize must move the selected tab during a slide");
        assert(reading.intermediate, "the indicator jumped to the resized tab");
        assert(reading.resizeEnd < 1, "the indicator missed the resized tab");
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
        assert(reading.reveal.shift > 5 && reading.reveal.gap < 1, "selection on reveal must snap to the new tab");
        for (const row of [reading.hidden, reading.detached]) {
          assert(row.shift > 5 && row.gap < 1, "an addition after interrupting the slide did not snap");
        }
      });
    }

    test(`a scrolled ${mode} indicator, ${dir}`, async ({ page }) => {
      test.setTimeout(30_000);
      await page.setContent(`<!doctype html><html data-theme="baseline" dir="${dir}"><body style="margin:0"><div id="row"></div></body></html>`);
      await page.addStyleTag({ content: css });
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
