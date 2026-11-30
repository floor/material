// Compare document-level and shadow dial motion at fixed points in the transition.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import * as sass from "sass";
import { renderElement } from "../src/ssr/index";
import { registerStyles, timepickerElement } from "../src/elements/index";
import { baseStyles } from "./style-manifest";
import type createTimePicker from "../src/components/timepicker";

const ANGLE = "--mtrl-time-picker-angle";
const FACE = ".mtrl-time-picker__dial-face";
const compile = (...entries: string[]) => sass.compileString(entries.map(name => `@use "${name}";`).join("\n"), {
  loadPaths: [resolve("src/styles")], style: "compressed", logger: sass.Logger.silent,
}).css;
const styles = {
  ripple: compile("utilities/ripple"),
  progress: compile("components/progress"),
  button: compile("components/button"),
  timepicker: compile("components/timepicker"),
};
registerStyles(styles);

const entry = resolve("timepicker-motion-entry.ts");
const browserCode = await Bun.build({
  entrypoints: [entry], target: "browser", format: "iife",
  plugins: [{ name: "timepicker-motion", setup(build) {
    build.onResolve({ filter: /timepicker-motion-entry\.ts$/ }, () => ({ path: entry }));
    build.onLoad({ filter: /timepicker-motion-entry\.ts$/ }, () => ({
      contents: `
        import createTimePicker from "./src/components/timepicker";
        import createButton from "./src/components/button";
        import { defineTimepicker, defineButton, registerStyles } from "./src/elements";
        registerStyles(${JSON.stringify(styles)});
        Object.assign(window, { createTimePicker, createButton, defineTimepicker, defineButton });
      `,
      loader: "ts",
    }));
  } }],
});
assert(browserCode.success, String(browserCode.logs));
const code = await browserCode.outputs[0]!.text();
const base = compile(...baseStyles);
const springOption = "dial-spring" in (timepickerElement.spec.attributes ?? {});
type Surface = "factory" | "client" | "server";
type Spring = "fast" | "default";
type FixtureWindow = Window & {
  createTimePicker: typeof createTimePicker;
  createButton: typeof import("../src/components/button").default;
  defineTimepicker: typeof import("../src/elements/timepicker").defineTimepicker;
  defineButton: typeof import("../src/elements/button").defineButton;
};

const frame = (page: Page) => page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

async function setUp(page: Page, surface: Surface, spring: Spring) {
  const settings = spring === "default" ? { "dial-spring": "default-spatial" } : {};
  const markup = surface === "server" ? renderElement("m-timepicker", { value: "07:00", ...settings })
    : surface === "client" ? `<m-timepicker value="07:00" ${spring === "default" ? 'dial-spring="default-spatial"' : ""}></m-timepicker>` : "";
  await page.setContent(`<!doctype html><html data-theme="baseline"><body>${markup}</body></html>`);
  await page.addStyleTag({ content: surface === "factory" ? base + styles.timepicker : base });
  assert.equal(await page.locator("m-timepicker").count(), surface === "factory" ? 0 : 1);
  if (surface !== "factory") {
    assert.equal(await page.locator("m-timepicker").evaluate(host => !!host.shadowRoot), surface === "server");
  }
  await page.addScriptTag({ content: code });
  await page.evaluate(({ surface, spring }) => {
    const app = window as FixtureWindow;
    if (surface === "factory") {
      const picker = app.createTimePicker({ value: "07:00", dialSpring: spring === "default" ? "default-spatial" : undefined });
      document.body.append(picker.element);
      picker.open();
    } else {
      app.defineTimepicker();
      (document.querySelector("m-timepicker") as HTMLElement & { show(): void }).show();
    }
  }, { surface, spring });
  await frame(page);
}

const sample = async (page: Page) => {
  const face = page.locator(FACE);
  const start = await face.evaluate((element, angle) => parseFloat(getComputedStyle(element).getPropertyValue(angle)), ANGLE);
  const choice = page.getByRole("option", { name: "Hour 12 of 12", exact: true });
  const box = await choice.boundingBox();
  assert(box);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  return face.evaluate((element, { angle, start }) => {
    const css = () => getComputedStyle(element).getPropertyValue(angle);
    const immediate = parseFloat(css());
    const target = parseFloat((element as HTMLElement).style.getPropertyValue(angle));
    const motion = element.getAnimations().find(animation =>
      animation instanceof CSSTransition && animation.transitionProperty === angle);
    const times = [0, 50, 100, 150, 200, 250, 300, 375];
    const values = times.map(time => {
      if (motion) {
        motion.pause();
        motion.currentTime = time;
      }
      return parseFloat(css());
    });
    return { start, immediate, target, duration: motion?.effect?.getTiming().duration ?? null, times, values };
  }, { angle: ANGLE, start });
};

async function readDensity(page: Page, withBase: boolean) {
  await page.setContent('<!doctype html><html data-theme="baseline"><body><div id="density" style="--mtrl-density:-3"><m-button label="Element"></m-button></div></body></html>');
  if (withBase) await page.addStyleTag({ content: base });
  await page.addStyleTag({ content: styles.button });
  await page.addScriptTag({ content: code });
  return page.evaluate(() => {
    const app = window as FixtureWindow;
    const holder = document.getElementById("density")!;
    app.defineButton();
    const factory = app.createButton({ text: "Factory" });
    holder.append(factory.element);
    const read = (button: Element) => ({ height: button.getBoundingClientRect().height,
      density: getComputedStyle(button).getPropertyValue("--mtrl-density").trim() });
    const element = holder.querySelector("m-button")!.shadowRoot!.querySelector("button")!;
    const inherited = [read(factory.element), read(element)];
    holder.style.transition = "--mtrl-density 200ms linear";
    holder.style.setProperty("--mtrl-density", "0");
    read(element);
    const motion = holder.getAnimations().find(animation =>
      animation instanceof CSSTransition && animation.transitionProperty === "--mtrl-density");
    if (motion) {
      motion.pause();
      motion.currentTime = 100;
    }
    const midpoint = { active: !!motion, values: [read(factory.element), read(element)] };
    motion?.finish();
    holder.style.transition = "none";
    holder.style.setProperty("--mtrl-density", "invalid");
    return { inherited, midpoint, invalid: [read(factory.element), read(element)] };
  });
}

const failures: string[] = [];
for (const [name, engine] of Object.entries({ chromium, firefox, webkit })) {
  const browser = await engine.launch();
  try {
    for (const surface of ["factory", "client", "server"] as const) {
      for (const spring of springOption ? ["fast", "default"] as const : ["fast"] as const) {
        const page = await browser.newPage({ reducedMotion: "no-preference" });
        try {
          await setUp(page, surface, spring);
          const result = await sample(page);
          console.log(JSON.stringify({ name, surface, spring, ...result }));
          const expected = springOption && spring === "fast" ? 425 : 450;
          if (result.duration !== expected || !result.values.some(value => Math.abs(value - result.target) > 1))
            failures.push(`${name} / ${surface} / ${spring}: dial does not interpolate`);
        } finally {
          await page.close();
        }
      }
    }
    for (const withBase of [false, true]) {
      const page = await browser.newPage();
      try { console.log(JSON.stringify({ name, withBase, density: await readDensity(page, withBase) })); }
      finally { await page.close(); }
    }
  } finally {
    await browser.close();
  }
}
assert.deepEqual(failures, []);
