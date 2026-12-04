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

          window.mountKeyboardTimepicker = ({ surface, type, format, value, inline, min, max }) => {
            const fixture = document.querySelector("#fixture");
            fixture.replaceChildren();
            if (surface === "factory") {
              const picker = createTimePicker({ type, format, value, inline, minuteStep: 1, minTime: min, maxTime: max });
              fixture.append(picker.element);
              if (!inline) picker.open();
              return;
            }
            const picker = document.createElement("m-timepicker");
            for (const [name, setting] of Object.entries({ type, format, value, step: "60" })) {
              picker.setAttribute(name, setting);
            }
            if (min) picker.setAttribute("min", min);
            if (max) picker.setAttribute("max", max);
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
type FixtureOptions = {
  surface: Surface;
  type: "input" | "dial";
  format: "12h" | "24h";
  value: string;
  inline: boolean;
  min?: string;
  max?: string;
};
type Fixture = Window & { mountKeyboardTimepicker(options: FixtureOptions): void };
const failures: string[] = [];

const activeState = (page: Page) => page.evaluate(() => {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  const targetId = active?.getAttribute("aria-activedescendant");
  if (targetId && active) {
    active = (active.getRootNode() as Document | ShadowRoot).getElementById(targetId) ?? active;
  }
  const rect = active?.getBoundingClientRect();
  const style = active ? getComputedStyle(active) : null;
  return {
    name: active?.getAttribute("aria-valuetext")
      ?? active?.getAttribute("aria-label") ?? active?.textContent?.trim() ?? null,
    caret: active instanceof HTMLInputElement ? [active.selectionStart, active.selectionEnd] as const : null,
    box: rect && style ? {
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      clipPath: style.clipPath,
      outline: style.outlineStyle,
      opacity: style.opacity,
    } : null,
  };
});

const expectEqual = (label: string, actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    failures.push(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
};

const waitFocusedInput = async (page: Page, name: string, caret?: readonly [number, number]) => {
  await page.waitForFunction(({ name, caret }) => {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    if (!(active instanceof HTMLInputElement)) return false;
    if (active.getAttribute("aria-label") !== name) return false;
    if (caret && (active.selectionStart !== caret[0] || active.selectionEnd !== caret[1])) return false;
    return true;
  }, { name, caret });
};

const checkInput = async (page: Page, label: string) => {
  const hour = page.locator('input[data-type="hour"]');
  const minute = page.locator('input[data-type="minute"]');
  await hour.waitFor();
  await minute.waitFor();

  // Normal caret editing within Hour and Minute stays inside the field.
  await hour.fill("12");
  await waitFocusedInput(page, "Hour", [2, 2]);
  await page.keyboard.press("ArrowLeft");
  await waitFocusedInput(page, "Hour", [1, 1]);
  await page.keyboard.press("ArrowLeft");
  await waitFocusedInput(page, "Hour", [0, 0]);
  await page.keyboard.press("ArrowRight");
  await waitFocusedInput(page, "Hour", [1, 1]);
  await page.keyboard.press("Backspace");
  expectEqual(`${label} Right edits within Hour`, await hour.inputValue(), "2");

  // Real digit entry with End, Backspace, and ArrowLeft: must not jump to Hour
  // while one digit remains to cross.
  await minute.focus();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("30");
  await waitFocusedInput(page, "Minute", [2, 2]);
  await page.keyboard.press("End");
  await page.keyboard.press("Backspace");
  await waitFocusedInput(page, "Minute", [1, 1]);
  expectEqual(`${label} Backspace leaves 3`, await minute.inputValue(), "3");
  await page.keyboard.press("ArrowLeft");
  await waitFocusedInput(page, "Minute", [0, 0]);
  expectEqual(`${label} Left after Backspace stays in Minute`, (await activeState(page)).name, "Minute");
  await page.keyboard.press("ArrowLeft");
  await waitFocusedInput(page, "Hour");
  expectEqual(`${label} second Left crosses to Hour`, (await activeState(page)).name, "Hour");

  // Pointer-placed caret past the last Hour digit + Right moves to Minute;
  // pointer-placed caret before the first Minute digit + Left moves to Hour.
  await hour.fill("12");
  await minute.fill("25");
  const hourBox = (await hour.boundingBox())!;
  await page.mouse.click(hourBox.x + hourBox.width - 4, hourBox.y + hourBox.height / 2);
  await waitFocusedInput(page, "Hour", [2, 2]);
  await page.keyboard.press("ArrowRight");
  await waitFocusedInput(page, "Minute", [0, 0]);
  expectEqual(`${label} pointer end + Right → Minute`, (await activeState(page)).name, "Minute");

  const minBox = (await minute.boundingBox())!;
  await page.mouse.click(minBox.x + 4, minBox.y + minBox.height / 2);
  await waitFocusedInput(page, "Minute", [0, 0]);
  await page.keyboard.press("ArrowLeft");
  await waitFocusedInput(page, "Hour", [2, 2]);
  expectEqual(`${label} pointer start + Left → Hour`, (await activeState(page)).name, "Hour");
  console.log(`${label}: input boundaries, Backspace+Left, and pointer caret ok`);
};

const checkDial = async (page: Page, label: string, format: "12h" | "24h") => {
  const field = page.locator('button[data-type="minute"]');
  await field.focus();
  await page.keyboard.press("Enter");
  const dial = page.getByRole("listbox", { name: "Minute", exact: true });
  const marked = dial.getByRole("option", { name: "Minute 25 of 60", exact: true });
  await marked.waitFor();

  for (const [key, minute] of [["ArrowRight", 26], ["ArrowDown", 26], ["ArrowUp", 24], ["ArrowLeft", 24]] as const) {
    await marked.focus();
    await page.keyboard.press(key);
    const active = await activeState(page);
    expectEqual(`${label} ${format} ${key} from Minute 25`, active.name, `Minute ${minute} of 60`);
    if (!active.box || active.box.width < 40 || active.box.height < 40
        || active.box.clipPath !== "none" || active.box.outline !== "solid" || active.box.opacity !== "1") {
      failures.push(`${label} ${format} fine minute ${minute} focus not visible: ${JSON.stringify(active.box)}`);
    }
  }
  expectEqual(`${label} ${format} focus has not committed the minute`, (await field.textContent())?.trim() ?? null, "25");
  await page.keyboard.press("Enter");
  expectEqual(`${label} ${format} Enter selects the focused minute`, (await field.textContent())?.trim() ?? null, "24");
  console.log(`${label} ${format}: fine minute steps, visible focus ring, and Enter confirm ok`);
};

const checkNarrowRange = async (page: Page, label: string, format: "12h" | "24h") => {
  const field = page.locator('button[data-type="minute"]');
  await field.focus();
  await page.keyboard.press("Enter");
  const dial = page.getByRole("listbox", { name: "Minute", exact: true });
  const stop = dial.locator('[role="option"][tabindex="0"]');
  expectEqual(`${label} ${format} narrow range has 1 Tab stop`, await stop.count(), 1);
  expectEqual(`${label} ${format} narrow range Tab stop`, await stop.getAttribute("aria-label"), "Minute 28 of 60");
  await stop.focus();
  const focused28 = await activeState(page);
  if (!focused28.box || focused28.box.width < 40 || focused28.box.outline !== "solid" || focused28.box.opacity !== "1") {
    failures.push(`${label} ${format} narrow range focus not visible: ${JSON.stringify(focused28.box)}`);
  }
  await page.keyboard.press("ArrowRight");
  expectEqual(`${label} ${format} narrow ArrowRight → 29`, (await activeState(page)).name, "Minute 29 of 60");
  await page.keyboard.press("ArrowRight");
  expectEqual(`${label} ${format} narrow ArrowRight wraps → 27`, (await activeState(page)).name, "Minute 27 of 60");
  await page.keyboard.press(" ");
  expectEqual(`${label} ${format} narrow Space selects 27`, (await field.textContent())?.trim() ?? null, "27");
  console.log(`${label} ${format}: narrow range 21:27-21:29 Tab stop and Space confirm ok`);
};

const runPage = async (context: BrowserContext, options: FixtureOptions, fn: (page: Page) => Promise<void>) => {
  const page = await context.newPage();
  const pageErrors: Error[] = [];
  page.on("pageerror", error => pageErrors.push(error));
  try {
    page.setDefaultTimeout(5000);
    await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><meta charset="utf-8"><body><main id="fixture"></main></body></html>');
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: client });
    await page.evaluate(opts => (window as unknown as Fixture).mountKeyboardTimepicker(opts), options);
    await fn(page);
    assert.deepEqual(pageErrors, [], JSON.stringify(options));
  } finally { await page.close(); }
};

const check = async (context: BrowserContext, engine: string) => {
  for (const surface of ["factory", "element"] as const) {
    const label = `${engine} ${surface}`;
    await runPage(context, { surface, type: "input", format: "24h", value: "12:25", inline: true }, p => checkInput(p, `${label} input`));
    for (const format of ["12h", "24h"] as const) {
      await runPage(context, { surface, type: "dial", format, value: "07:25", inline: false }, p => checkDial(p, `${label} dial`, format));
      await runPage(context, { surface, type: "dial", format, value: "21:28", inline: false, min: "21:27", max: "21:29" }, p => checkNarrowRange(p, `${label} narrow`, format));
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
