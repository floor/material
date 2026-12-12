#!/usr/bin/env bun
// A focused carousel slide activates like a mouse click, in a horizontal
// carousel and in a full-screen one.
import assert from "node:assert/strict";
import { resolve } from "node:path";

import { firefox, webkit, type Page } from "playwright";
import { compileString } from "sass";

import type { CarouselComponent, CarouselConfig } from "../src/components/carousel/types";
import { launchChromium } from "./browser-profile";

const repoRoot = resolve(import.meta.dir, "..");
const css = compileString('@use "themes/baseline"; @use "components/carousel";', {
  loadPaths: [resolve(repoRoot, "src/styles")],
}).css;
const entry = "carousel-item-activation-entry.ts";
const bundle = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^carousel-item-activation-entry\.ts$/ }, () => ({
        path: entry, namespace: "carousel-item-activation",
      }));
      build.onLoad({ filter: /.*/, namespace: "carousel-item-activation" }, () => ({
        contents: `import { createCarousel } from ${JSON.stringify(resolve(repoRoot, "src/components/carousel/index.ts"))};
window.createCarousel = createCarousel;`,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

type Fixture = {
  carousel: CarouselComponent;
  clicks: number;
  changes: number[];
};

type FixtureWindow = Window & {
  createCarousel: (config: CarouselConfig) => CarouselComponent;
  fixture: Fixture;
};

const run = async (page: Page, engine: string, variant: "multi-browse" | "full-screen"): Promise<void> => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><div id="host" style="width: 760px; height: 240px"></div></html>');
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: js });
  await page.evaluate((variant) => {
    const win = window as unknown as FixtureWindow;
    const carousel = win.createCarousel({
      variant,
      itemWidth: 200,
      slides: Array.from({ length: 6 }, (_, index) => ({ title: `Slide ${index + 1}` })),
    });
    document.querySelector("#host")!.append(carousel.element);
    win.fixture = { carousel, clicks: 0, changes: [] };
    carousel.on("change", ({ value }) => win.fixture.changes.push(value));
  }, variant);
  const slide = page.locator('.mtrl-carousel__item[data-index="1"]');
  await slide.evaluate((element) => {
    const fixture = (window as unknown as FixtureWindow).fixture;
    element.addEventListener("click", () => { fixture.clicks++; });
  });
  const activate = async (input: "click" | "Enter" | "Space", initial: number) => {
    await slide.focus();
    // Focus follows selection. Move selection back while leaving focus on the
    // slide so the unselected cases can prove what activation itself does.
    const before = await slide.evaluate((element, index) => {
      const fixture = (window as unknown as FixtureWindow).fixture;
      fixture.carousel.goTo(index);
      fixture.clicks = 0;
      fixture.changes = [];
      return { focused: document.activeElement === element, selected: fixture.carousel.getValue() };
    }, initial);
    assert.deepEqual(before, { focused: true, selected: initial }, `${engine} ${input}: fixture before activation`);

    if (input === "click") {
      if (variant === "full-screen") {
        // Only the selected slide lies within the viewport, so a pointer
        // cannot reach the unselected one: its own click event is the
        // baseline, the same event a pointer would raise.
        await slide.evaluate(element => (element as HTMLElement).click());
      } else {
        await slide.click();
      }
    } else await page.keyboard.press(input);

    const after = await page.evaluate(() => {
      const { carousel, clicks, changes } = (window as unknown as FixtureWindow).fixture;
      return { clicks, selected: carousel.getValue(), changes };
    });
    console.log(`${engine} ${input} from slide ${initial}: ${JSON.stringify(after)}`);
    return after;
  };

  const unselected = { clicks: 1, selected: 1, changes: [1] };
  const selected = { clicks: 1, selected: 1, changes: [] };
  const mouse = { unselected: await activate("click", 0), selected: await activate("click", 1) };
  assert.deepEqual(mouse, { unselected, selected }, `${engine}: a mouse click activates the slide`);
  const keyboard = {
    Enter: { unselected: await activate("Enter", 0), selected: await activate("Enter", 1) },
    Space: { unselected: await activate("Space", 0), selected: await activate("Space", 1) },
  };
  const child = await slide.evaluateHandle(element => {
    const button = document.createElement("button");
    button.textContent = "Details";
    const link = document.createElement("a");
    link.href = "#details";
    link.textContent = "Details link";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.setAttribute("aria-label", "Remember");
    const clicks: string[] = [];
    const keydowns: Event[] = [];
    element.addEventListener("keydown", event => keydowns.push(event));
    element.addEventListener("click", event => {
      if (event.target === element) clicks.push("slide");
    });
    button.addEventListener("click", () => clicks.push("button"));
    link.addEventListener("click", event => {
      clicks.push("link");
      event.preventDefault();
    });
    checkbox.addEventListener("click", () => clicks.push("checkbox"));
    element.append(button, link, checkbox);
    return { clicks, keydowns };
  });
  const button = slide.getByRole("button", { name: "Details", exact: true });
  const link = slide.getByRole("link", { name: "Details link" });
  const checkbox = slide.getByRole("checkbox", { name: "Remember" });
  for (const [name, control, key, clicks] of [
    ["button", button, "Enter", ["button"]],
    ["button", button, "Space", ["button"]],
    ["link", link, "Enter", ["link"]],
    ["link", link, "Space", []],
    ["checkbox", checkbox, "Enter", []],
    ["checkbox", checkbox, "Space", ["checkbox"]],
  ] as const) {
    await control.press(key);
    const received = await child.evaluate(({ clicks, keydowns }) => ({
      clicks: clicks.splice(0),
      prevented: keydowns.splice(0).map(event => event.defaultPrevented),
    }));
    assert.deepEqual(received, { clicks, prevented: [false] }, `${engine}: ${key} on the nested ${name}`);
    if (name === "checkbox") {
      assert.equal(await checkbox.isChecked(), key === "Space", `${engine}: checkbox toggles once on Space`);
    }
  }
  assert.deepEqual(errors, [], `${engine}: uncaught page errors`);
  assert.deepEqual(keyboard, {
    Enter: { unselected: mouse.unselected, selected: mouse.selected },
    Space: { unselected: mouse.unselected, selected: mouse.selected },
  }, `${engine}: Enter and Space activate the focused slide like a click`);
};

const failures: string[] = [];
const variants = ["multi-browse", "full-screen"] as const;
for (const engine of ["chromium", firefox, webkit] as const) {
  const name = typeof engine === "string" ? engine : engine.name();
  try {
    const options = { reducedMotion: "reduce", viewport: { width: 900, height: 400 } } as const;
    if (engine === "chromium") {
      const context = await launchChromium({ ...options, headless: true });
      try {
        const page = await context.newPage();
        for (const variant of variants) await run(page, `${name} ${variant}`, variant);
      } finally {
        await context.close();
      }
    } else {
      const browser = await engine.launch({ headless: true });
      try {
        const page = await browser.newPage(options);
        for (const variant of variants) await run(page, `${name} ${variant}`, variant);
      } finally {
        await browser.close();
      }
    }
  } catch (error) {
    const message = error instanceof assert.AssertionError ? error.message.split("\n", 1)[0]! : `${name}: ${String(error)}`;
    failures.push(message);
  }
}
assert(failures.length === 0, `Carousel item activation check failed.\n${failures.join("\n")}`);
console.log("Carousel item activation check passed.");
