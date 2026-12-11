#!/usr/bin/env bun
// Input mode, hour field. A click paints the 2dp field outline and no ring.
// Typing a digit into that full field still paints no ring, and the value stays 02.
// Selecting both digits and typing 9 replaces them. Pasting 123 leaves at most two digits.
// Tab paints that outline and the 3dp ring 2dp outside it.
// https://m3.material.io/components/time-pickers/specs read 2026-12-11.
// md.comp.time-input.time-input-field.focus.outline.width is 2dp.
// md.comp.time-input.focus.indicator.thickness is 3dp, offset 2dp, keyboard only.
//
//   bun run scripts/check-timepicker-focus-ring.ts
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { firefox, webkit, type BrowserContext, type Page } from "playwright";
import { compileString, Logger } from "sass";
import { settle } from "./browser-settle";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string => compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
  logger: Logger.silent,
}).css;
const css = [compile("themes/baseline"), compile("base/reset"), compile("components/timepicker")].join("\n");

const entry = "timepicker-focus-ring-entry.ts";
const bundle = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "timepicker-focus-ring-fixture",
    setup(build) {
      build.onResolve({ filter: /^timepicker-focus-ring-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
      build.onLoad({ filter: /timepicker-focus-ring-entry\.ts$/ }, () => ({
        contents: `
          import { createTimePicker } from "./src/components/timepicker";
          window.createTimePicker = createTimePicker;
        `,
        loader: "ts",
      }));
    },
  }],
});
assert.ok(bundle.success, String(bundle.logs));
const client = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");

type Stroke = {
  active: boolean;
  borders: string[];
  borderStyle: string;
  outlineStyle: string;
  outlineWidth: string;
  outlineOffset: string;
};

const readHour = (page: Page) => page.locator(".mtrl-time-picker__hours[type=text]").evaluate((field): Stroke => {
  const style = getComputedStyle(field);
  return {
    active: document.activeElement === field,
    borders: [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth],
    borderStyle: style.borderTopStyle,
    outlineStyle: style.outlineStyle,
    outlineWidth: style.outlineWidth,
    outlineOffset: style.outlineOffset,
  };
});

const outlined = (stroke: Stroke): boolean =>
  stroke.borderStyle === "solid" && stroke.borders.every((width) => width === "2px");

const noRing = (stroke: Stroke): boolean =>
  stroke.outlineStyle === "none" || stroke.outlineWidth === "0px";

const failures: string[] = [];

const check = async (context: BrowserContext, engine: string): Promise<void> => {
  // Chromium hides clipboard writes until the context grants them. Firefox
  // uses the test prefs on its launch. WebKit accepts a clipboard write made
  // from a real click.
  if (engine === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(5000);
  try {
    await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"></head><body></body></html>');
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: client });
    await page.evaluate(() => {
      const picker = (window as unknown as {
        createTimePicker: (config: object) => { element: HTMLElement; open: () => void };
      }).createTimePicker({ type: "input", format: "12h", value: "14:30", title: "Appointment" });
      document.body.append(picker.element);
      picker.open();
    });
    const hour = page.locator(".mtrl-time-picker__hours[type=text]");
    await hour.waitFor();

    // Pointer focus. Open() focuses the hour from script, so click the minute
    // first and then the hour: the hour's focus comes from the pointer.
    await page.locator(".mtrl-time-picker__minutes[type=text]").click();
    await hour.click();
    const clicked = await settle(page, { read: () => readHour(page) });

    // The hour is already two digits. The extra digit is refused, and the
    // pointer mark keeps the ring off.
    await page.keyboard.press("9");
    const typed = await settle(page, { read: () => readHour(page) });
    const typedValue = await hour.inputValue();

    // Keyboard focus. Confirm is the last tab stop; Tab wraps onto the hour.
    await page.locator(".mtrl-time-picker__confirm").focus();
    let tabbed: Stroke | undefined;
    for (let step = 0; step < 8 && !tabbed?.active; step++) {
      await page.keyboard.press("Tab");
      tabbed = await settle(page, { read: () => readHour(page) });
    }

    // Replacing the selection is a normal edit: both digits selected, then 9.
    await hour.evaluate((el) => {
      const input = el as HTMLInputElement;
      input.focus();
      input.setSelectionRange(0, 2);
    });
    await page.keyboard.press("9");
    const replacedValue = await settle(page, { read: () => hour.inputValue() });

    // A real paste. The click writes 123 while the browser still counts the
    // gesture, then the keyboard paste lands on the selected hour. seen is
    // what that paste event carried: an empty string means it never arrived.
    await hour.evaluate((el) => {
      const input = el as HTMLInputElement;
      const root = input.closest("dialog") ?? input.ownerDocument.body;
      const button = input.ownerDocument.createElement("button");
      button.id = "copy-123";
      button.type = "button";
      button.textContent = "copy";
      button.addEventListener("click", () => {
        (window as unknown as { __clip?: Promise<void> }).__clip = navigator.clipboard.writeText("123");
      });
      root.append(button);
      input.addEventListener("paste", (event) => {
        const text = event.clipboardData?.getData("text/plain") ?? "";
        if (text) (input as HTMLInputElement & { __seen?: string }).__seen = text;
      });
    });
    await page.locator("#copy-123").click();
    await page.evaluate(() => (window as unknown as { __clip: Promise<void> }).__clip);
    await hour.evaluate((el) => {
      const input = el as HTMLInputElement;
      input.focus();
      input.setSelectionRange(0, input.value.length);
    });
    await page.keyboard.press("ControlOrMeta+v");
    const pasted = await settle(page, {
      read: () => hour.evaluate((el) => {
        const input = el as HTMLInputElement & { __seen?: string };
        return { value: input.value, seen: input.__seen ?? "" };
      }),
    });

    const clickOk = !!clicked && clicked.active && outlined(clicked) && noRing(clicked);
    const typeOk = !!typed && typed.active && outlined(typed) && noRing(typed) && typedValue === "02";
    const tabOk = !!tabbed && tabbed.active && outlined(tabbed)
      && tabbed.outlineStyle === "solid" && tabbed.outlineWidth === "3px" && tabbed.outlineOffset === "2px";
    const replaceOk = replacedValue === "9" || replacedValue === "09";
    const pasteOk = pasted.seen === "123" && pasted.value.length <= 2 && /^\d*$/.test(pasted.value);
    console.log(`${engine} click ${JSON.stringify(clicked)} type ${JSON.stringify(typed)} value ${JSON.stringify(typedValue)} tab ${JSON.stringify(tabbed)} replace ${JSON.stringify(replacedValue)} paste ${JSON.stringify(pasted)}`);
    if (!clickOk) failures.push(`${engine} click: expected a 2px outline and no ring, got ${JSON.stringify(clicked)}`);
    if (!typeOk) failures.push(`${engine} type: expected the hour to stay 02 with a 2px outline and no ring, got ${JSON.stringify(typed)} value ${JSON.stringify(typedValue)}`);
    if (!tabOk) failures.push(`${engine} tab: expected a 2px outline and a 3px ring at +2px, got ${JSON.stringify(tabbed)}`);
    if (!replaceOk) failures.push(`${engine} replace: expected the selected hour to become 9, got ${JSON.stringify(replacedValue)}`);
    if (!pasteOk) failures.push(`${engine} paste: expected at most 2 digits after pasting 123, got ${JSON.stringify(pasted)}`);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
};

const options = { viewport: { width: 800, height: 700 }, reducedMotion: "reduce" } as const;
const chromium = await launchChromium({ headless: true, ...options });
try {
  await check(chromium, "chromium");
} finally {
  await chromium.close();
}
const firefoxBrowser = await firefox.launch({
  headless: true,
  firefoxUserPrefs: {
    "dom.events.testing.asyncClipboard": true,
    "dom.events.asyncClipboard.readText": true,
    "dom.events.asyncClipboard.clipboardItem": true,
  },
});
try {
  await check(await firefoxBrowser.newContext(options), "firefox");
} finally {
  await firefoxBrowser.close();
}
const webkitBrowser = await webkit.launch({ headless: true });
try {
  await check(await webkitBrowser.newContext(options), "webkit");
} finally {
  await webkitBrowser.close();
}

assert.equal(failures.length, 0, failures.join("\n"));
console.log("passed.");
