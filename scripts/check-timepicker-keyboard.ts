#!/usr/bin/env bun
/**
 * Time input field boundaries and minute-dial values between the marks.
 * https://m3.material.io/components/time-pickers/accessibility
 * Keyboard navigation, Labeling elements and Dial navigation, read 2026-12-04.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { firefox, webkit, type BrowserContext, type Page } from "playwright";
import { compileString, Logger } from "sass";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string => compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
  logger: Logger.silent,
}).css;
const sheets = {
  progress: compile("components/progress"),
  button: compile("components/button"),
  "icon-button": compile("components/icon-button"),
  timepicker: compile("components/timepicker"),
  ripple: compile("utilities/ripple"),
};
const css = [compile("themes/baseline"), compile("base/reset"), ...Object.values(sheets)].join("\n");
const entry = "timepicker-keyboard-entry.ts";
const bundle = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "timepicker-keyboard-fixture",
    setup(build) {
      build.onResolve({ filter: /^timepicker-keyboard-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
      build.onLoad({ filter: /timepicker-keyboard-entry\.ts$/ }, () => ({
        contents: `
          import { createTimePicker } from "./src/components/timepicker";
          import { defineTimepicker } from "./src/elements/timepicker";
          import { registerStyles } from "./src/elements/styles";

          registerStyles(${JSON.stringify(sheets)});
          defineTimepicker();

          window.mountKeyboardTimepicker = ({ surface, type }) => {
            const inline = type === "input";
            const format = inline ? "24h" : "12h";
            const value = inline ? "12:25" : "07:25";
            const fixture = document.querySelector("#fixture");
            if (surface === "factory") {
              const picker = createTimePicker({ type, format, value, inline, minuteStep: 1 });
              fixture.append(picker.element);
              if (!inline) picker.open();
              return;
            }
            const picker = document.createElement("m-timepicker");
            for (const [name, setting] of Object.entries({ type, format, value, step: "60" })) {
              picker.setAttribute(name, setting);
            }
            picker.toggleAttribute("inline", inline);
            fixture.append(picker);
            if (!inline) picker.show();
          };
        `,
        loader: "ts",
      }));
    },
  }],
});
assert.ok(bundle.success, String(bundle.logs));
const client = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");

type Surface = "factory" | "element";
type FixtureOptions = { surface: Surface; type: "input" | "dial" };
type Fixture = Window & { mountKeyboardTimepicker(options: FixtureOptions): void };
const failures: string[] = [];

const focused = (page: Page) => page.evaluate(() => {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  const targetId = active?.getAttribute("aria-activedescendant");
  if (targetId && active) {
    active = (active.getRootNode() as Document | ShadowRoot).getElementById(targetId) ?? active;
  }
  return active?.getAttribute("aria-valuetext")
    ?? active?.getAttribute("aria-label") ?? active?.textContent?.trim() ?? null;
});

const expectEqual = (label: string, actual: string | null, expected: string) => {
  if (actual !== expected) failures.push(`${label}: expected ${expected}, got ${actual}`);
};

const checkInput = async (page: Page, label: string) => {
  const hour = page.locator('input[data-type="hour"]');
  const minute = page.locator('input[data-type="minute"]');
  await hour.waitFor();
  await minute.waitFor();
  // Probe caret movement with a native edit. selectionStart is unavailable
  // on number inputs, and Home is not a caret key in every engine.
  await hour.fill("12");
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Backspace");
  expectEqual(`${label} Right edits within Hour`, await hour.inputValue(), "2");

  await minute.fill("25");
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Backspace");
  expectEqual(`${label} Left edits within Minute`, await minute.inputValue(), "5");

  await hour.fill("12");
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowRight");
  const afterRight = await focused(page);
  expectEqual(`${label} Right at end of Hour`, afterRight, "Minute");

  await minute.fill("25");
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  const afterLeft = await focused(page);
  expectEqual(`${label} Left at start of Minute`, afterLeft, "Hour");
  console.log(`${label}: Right at Hour end → ${afterRight}; Left at Minute start → ${afterLeft}`);
};

const checkDial = async (page: Page, label: string) => {
  const field = page.locator('button[data-type="minute"]');
  await field.focus();
  await page.keyboard.press("Enter");
  const dial = page.getByRole("listbox", { name: "Minute", exact: true });
  const marked = dial.getByRole("option", { name: "Minute 25 of 60", exact: true });
  await marked.waitFor();

  // Enter the minute dial at a known mark. Use real arrow keys for the
  // between-mark positions. The 1-minute step is enabled in the fixture.
  for (const [key, minute] of [["ArrowRight", 26], ["ArrowDown", 26], ["ArrowUp", 24], ["ArrowLeft", 24]] as const) {
    await marked.focus();
    await page.keyboard.press(key);
    const active = await focused(page);
    console.log(`${label}: ${key} from Minute 25 → ${active}`);
    expectEqual(`${label} ${key} from Minute 25`, active, `Minute ${minute} of 60`);
  }
  expectEqual(`${label} focus has not committed the minute`, (await field.textContent())?.trim() ?? null, "25");
  await page.keyboard.press("Enter");
  expectEqual(`${label} Enter selects the focused minute`, (await field.textContent())?.trim() ?? null, "24");
};

const check = async (context: BrowserContext, engine: string) => {
  for (const surface of ["factory", "element"] as const) {
    for (const type of ["input", "dial"] as const) {
      const label = `${engine} ${surface} ${type}`;
      const page = await context.newPage();
      const pageErrors: Error[] = [];
      page.on("pageerror", error => pageErrors.push(error));
      try {
        page.setDefaultTimeout(5000);
        await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><meta charset="utf-8"><body><main id="fixture"></main></body></html>');
        await page.addStyleTag({ content: css });
        await page.addScriptTag({ content: client });
        await page.evaluate(options => (window as unknown as Fixture).mountKeyboardTimepicker(options), { surface, type });
        if (type === "input") await checkInput(page, label);
        else await checkDial(page, label);
        assert.deepEqual(pageErrors, [], label);
      } finally { await page.close(); }
    }
  }
};

const options = { viewport: { width: 900, height: 750 }, reducedMotion: "reduce" } as const;
const chromium = await launchChromium({ headless: true, ...options });
try { await check(chromium, "chromium"); }
finally { await chromium.close(); }
for (const [engine, launcher] of Object.entries({ firefox, webkit })) {
  const browser = await launcher.launch({ headless: true });
  try { await check(await browser.newContext(options), engine); }
  finally { await browser.close(); }
}

assert.equal(failures.length, 0, `Time picker keyboard failures:\n${failures.join("\n")}`);
console.log("Time picker keyboard check passed in Chromium, Firefox, and WebKit.");
