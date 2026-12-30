// Input mode and scroll/dial toggle-to-input, hour and minute fields.
// M3 field outline on any focus: 2dp Primary border in baseline input mode
// (Compose TimeInputTokens.kt TimeFieldFocusOutlineWidth = 2.0.dp,
// TimeFieldFocusOutlineColor = Primary) and 2dp Primary inset shadow in
// expressive scroll-toggled input mode (scroll-fields specs,
// md.comp.scroll-field.active.container.outline.width = 2dp / Primary).
// Keyboard-only focus ring: 3dp Secondary 2dp outside the field
// (md.sys.state.focus-indicator.thickness = 3dp, .outer-offset = 2dp;
// scroll-fields state 7 'Focused (active)'). A pointer click on a field or on
// toggle-type paints only the 2dp M3 outline (no double border); Tab or
// keyboard activation (Space/Enter) of toggle-type adds the 3dp ring.
// Forced colours: a focused input field keeps its 2px Highlight border on
// pointer and keyboard focus; keyboard focus adds the 3dp Highlight ring.
//
//   bun run scripts/check-timepicker-focus-ring.ts
//
// Converted from that script: one test per engine, on the fixture's context,
// which takes the options the script gave each engine's context.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { settle } from "../scripts/browser-settle";
import { engines, test, type BrowserContext, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string => compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
  logger: Logger.silent,
}).css;
let css: string;
let client: string;
let server: ReturnType<typeof Bun.serve>;
let baseUrl: string;

const entry = "timepicker-focus-ring-entry.ts";
test.beforeAll(async () => {
// Keep the action button's ripple waves out of layout and pointer hit testing.
css = [compile("themes/baseline"), compile("base/reset"), compile("utilities/ripple"), compile("components/timepicker")].join("\n");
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
client = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");

server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch() {
    return new Response(
      '<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"></head><body></body></html>',
      { headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  },
});
baseUrl = `http://localhost:${server.port}/`;
});

test.afterAll(() => {
  server?.stop(true);
});

type Stroke = {
  active: boolean;
  borders: string[];
  borderStyle: string;
  boxShadow: string;
  outlineStyle: string;
  outlineWidth: string;
  outlineOffset: string;
};

const readField = (page: Page, selector: string) => page.locator(selector).evaluate((field): Stroke => {
  const style = getComputedStyle(field);
  return {
    active: document.activeElement === field,
    borders: [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth],
    borderStyle: style.borderTopStyle,
    boxShadow: style.boxShadow,
    outlineStyle: style.outlineStyle,
    outlineWidth: style.outlineWidth,
    outlineOffset: style.outlineOffset,
  };
});

const hasBaselineOutline = (stroke: Stroke): boolean =>
  stroke.borderStyle === "solid" && stroke.borders.every((width) => width === "2px");

const hasExpressiveOutline = (stroke: Stroke): boolean =>
  stroke.boxShadow.includes("inset") && stroke.boxShadow.includes("0px 0px 0px 2px");

const noBorder = (stroke: Stroke): boolean =>
  (stroke.borderStyle === "none" || stroke.borders.every((width) => width === "0px")) &&
  stroke.boxShadow === "none";

const noRing = (stroke: Stroke): boolean =>
  stroke.outlineStyle === "none" || stroke.outlineWidth === "0px";

const hasRing = (stroke: Stroke): boolean =>
  stroke.outlineStyle === "solid" && stroke.outlineWidth === "3px" && stroke.outlineOffset === "2px";

const failures: string[] = [];

const check = async (context: BrowserContext, engine: string): Promise<void> => {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(5000);
  try {
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: client });
    await page.evaluate(() => {
      const picker = (window as unknown as {
        createTimePicker: (config: object) => { element: HTMLElement; open: () => void };
      }).createTimePicker({ type: "input", format: "12h", value: "14:30", title: "Appointment" });
      document.body.append(picker.element);
      picker.open();
    });
    const hourSelector = ".mtrl-time-picker__hours[type=text]";
    const minuteSelector = ".mtrl-time-picker__minutes[type=text]";
    const hour = page.locator(hourSelector);
    const minute = page.locator(minuteSelector);
    await hour.waitFor();

    // Rest state (neither field focused): no border, no shadow, no ring.
    await page.locator(".mtrl-time-picker__confirm").focus();
    const restHour = await settle(page, { read: () => readField(page, hourSelector) });
    const restMinute = await settle(page, { read: () => readField(page, minuteSelector) });

    // Pointer focus on minute, then hour: no border, no shadow, no ring.
    await minute.click();
    const clickedMinute = await settle(page, { read: () => readField(page, minuteSelector) });
    await hour.click();
    const clicked = await settle(page, { read: () => readField(page, hourSelector) });

    // The hour is already two digits. The extra digit is refused, and the
    // pointer mark keeps the ring off.
    await page.keyboard.press("9");
    const typed = await settle(page, { read: () => readField(page, hourSelector) });
    const typedValue = await hour.inputValue();

    // Keyboard focus. Confirm is the last tab stop; Tab wraps onto the hour, then minute.
    await page.locator(".mtrl-time-picker__confirm").focus();
    let tabbed: Stroke | undefined;
    for (let step = 0; step < 8 && !tabbed?.active; step++) {
      await page.keyboard.press("Tab");
      tabbed = await settle(page, { read: () => readField(page, hourSelector) });
    }
    await page.keyboard.press("Tab");
    const tabbedMinute = await settle(page, { read: () => readField(page, minuteSelector) });

    // Replacing the selection is a normal edit: both digits selected, then 9.
    await hour.evaluate((el) => {
      const input = el as HTMLInputElement;
      input.focus();
      input.setSelectionRange(0, 2);
    });
    await page.keyboard.press("9");
    const replacedValue = await settle(page, { read: () => hour.inputValue() });

    // A real paste: copy "123" from a live input via keyboard shortcut, then
    // paste into the selected hour field. `seen` is what the paste event
    // carried: an empty string means the paste never arrived.
    await hour.evaluate((el) => {
      const input = el as HTMLInputElement;
      const root = input.closest("dialog") ?? input.ownerDocument.body;
      const source = input.ownerDocument.createElement("input");
      source.id = "copy-123";
      source.type = "text";
      source.value = "123";
      root.append(source);
      input.addEventListener("paste", (event) => {
        const text = event.clipboardData?.getData("text/plain") ?? "";
        if (text) (input as HTMLInputElement & { __seen?: string }).__seen = text;
      });
    });
    await page.locator("#copy-123").evaluate((el) => {
      const source = el as HTMLInputElement;
      source.focus();
      source.setSelectionRange(0, source.value.length);
    });
    await page.keyboard.press("ControlOrMeta+c");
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

    const restOk = !!restHour && !restHour.active && noBorder(restHour) && noRing(restHour)
      && !!restMinute && !restMinute.active && noBorder(restMinute) && noRing(restMinute);
    const clickOk = !!clicked && clicked.active && hasBaselineOutline(clicked) && noRing(clicked)
      && !!clickedMinute && clickedMinute.active && hasBaselineOutline(clickedMinute) && noRing(clickedMinute);
    const typeOk = !!typed && typed.active && hasBaselineOutline(typed) && noRing(typed) && typedValue === "02";
    const tabOk = !!tabbed && tabbed.active && hasBaselineOutline(tabbed) && hasRing(tabbed)
      && !!tabbedMinute && tabbedMinute.active && hasBaselineOutline(tabbedMinute) && hasRing(tabbedMinute);
    const replaceOk = replacedValue === "9" || replacedValue === "09";
    const pasteOk = !!pasted && pasted.seen === "123" && pasted.value.length <= 2 && /^\d*$/.test(pasted.value);
    console.log(`${engine} restH ${JSON.stringify(restHour)} clickH ${JSON.stringify(clicked)} clickM ${JSON.stringify(clickedMinute)} type ${JSON.stringify(typed)} value ${JSON.stringify(typedValue)} tabH ${JSON.stringify(tabbed)} tabM ${JSON.stringify(tabbedMinute)} replace ${JSON.stringify(replacedValue)} paste ${JSON.stringify(pasted)}`);
    if (!restOk) failures.push(`${engine} rest: expected no border and no ring, got H=${JSON.stringify(restHour)} M=${JSON.stringify(restMinute)}`);
    if (!clickOk) failures.push(`${engine} click: expected 2px outline and no ring, got H=${JSON.stringify(clicked)} M=${JSON.stringify(clickedMinute)}`);
    if (!typeOk) failures.push(`${engine} type: expected the hour to stay 02 with 2px outline and no ring, got ${JSON.stringify(typed)} value ${JSON.stringify(typedValue)}`);
    if (!tabOk) failures.push(`${engine} tab: expected 2px outline and a 3px ring at +2px, got H=${JSON.stringify(tabbed)} M=${JSON.stringify(tabbedMinute)}`);
    if (!replaceOk) failures.push(`${engine} replace: expected the selected hour to become 9, got ${JSON.stringify(replacedValue)}`);
    if (!pasteOk) failures.push(`${engine} paste: expected at most 2 digits after pasting 123, got ${JSON.stringify(pasted)}`);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
};

const checkToggle = async (
  context: BrowserContext,
  engine: string,
  label: string,
  config: object,
  key: "Enter" | "Space",
): Promise<void> => {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(5000);
  try {
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: client });
    await page.evaluate((cfg) => {
      const picker = (window as unknown as {
        createTimePicker: (c: object) => { element: HTMLElement; open: () => void };
      }).createTimePicker(cfg);
      document.body.append(picker.element);
      if (!(cfg as { inline?: boolean }).inline) picker.open();
    }, config);

    const toggleSelector = ".mtrl-time-picker__toggle-type";
    const hourSelector = ".mtrl-time-picker__hours[type=text]";
    const minuteSelector = ".mtrl-time-picker__minutes[type=text]";

    // (a) Pointer click on toggle-type: focuses hours, no border, no ring.
    await page.locator(toggleSelector).click();
    await page.locator(hourSelector).waitFor();
    const caseA = await settle(page, { read: () => readField(page, hourSelector) });

    // (b) Pointer click into minute field: no border, no ring.
    await page.locator(minuteSelector).click();
    const caseB = await settle(page, { read: () => readField(page, minuteSelector) });

    // (c) Tab from hours into minutes: no border, 3px ring at +2px.
    await page.locator(hourSelector).click();
    await page.keyboard.press("Tab");
    const caseC = await settle(page, { read: () => readField(page, minuteSelector) });

    // Return to non-input mode, then (d) keyboard activation (Enter/Space) on toggle-type.
    // Space activates on keyup and Enter on keydown. Both leave focus on hours.
    // The Enter keyup after activation did not start in the hours field.
    await page.locator(toggleSelector).click();
    await page.locator(hourSelector).waitFor({ state: "detached" });
    await page.locator(toggleSelector).focus();
    await page.keyboard.press(key);
    await page.locator(hourSelector).waitFor();
    const caseD = await settle(page, { read: () => readField(page, hourSelector) });

    // (e) A separate, complete Enter press in hours advances focus to minutes.
    await page.keyboard.press("Enter");
    const caseE = await settle(page, { read: () => readField(page, minuteSelector) });

    const hasOutline = (config as { type?: string }).type === "scroll" ? hasExpressiveOutline : hasBaselineOutline;
    const okA = !!caseA && caseA.active && hasOutline(caseA) && noRing(caseA);
    const okB = !!caseB && caseB.active && hasOutline(caseB) && noRing(caseB);
    const okC = !!caseC && caseC.active && hasOutline(caseC) && hasRing(caseC);
    const okD = !!caseD && caseD.active && hasOutline(caseD) && hasRing(caseD);
    const okE = !!caseE && caseE.active && hasOutline(caseE) && hasRing(caseE);
    console.log(`${engine} ${label} (a) ${JSON.stringify(caseA)} (b) ${JSON.stringify(caseB)} (c) ${JSON.stringify(caseC)} (d/${key}) ${JSON.stringify(caseD)} (e/Enter) ${JSON.stringify(caseE)}`);
    if (!okA) failures.push(`${engine} ${label} (a) pointer toggle-type: expected active with 2px M3 outline and no ring, got ${JSON.stringify(caseA)}`);
    if (!okB) failures.push(`${engine} ${label} (b) pointer field click: expected active with 2px M3 outline and no ring, got ${JSON.stringify(caseB)}`);
    if (!okC) failures.push(`${engine} ${label} (c) Tab into field: expected active with 2px M3 outline and 3px ring at +2px, got ${JSON.stringify(caseC)}`);
    if (!okD) failures.push(`${engine} ${label} (d) ${key} on toggle-type: expected hours active with 2px M3 outline and 3px ring at +2px, got ${JSON.stringify(caseD)}`);
    if (!okE) failures.push(`${engine} ${label} (e) Enter from hours: expected minutes active with 2px M3 outline and 3px ring at +2px, got ${JSON.stringify(caseE)}`);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
};

const checkForcedColors = async (context: BrowserContext, engine: string): Promise<void> => {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(5000);
  try {
    await page.emulateMedia({ forcedColors: "active" });
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: client });
    await page.evaluate(() => {
      const picker = (window as unknown as {
        createTimePicker: (cfg: object) => { element: HTMLElement; open: () => void };
      }).createTimePicker({ type: "input", format: "12h", value: "14:30", title: "Appointment" });
      document.body.append(picker.element);
      picker.open();
    });
    const hourSelector = ".mtrl-time-picker__hours[type=text]";
    const minuteSelector = ".mtrl-time-picker__minutes[type=text]";
    await page.locator(hourSelector).waitFor();

    // Pointer focus in forced-colors: 2px solid Highlight border, no ring.
    await page.locator(hourSelector).click();
    const pointerField = await settle(page, { read: () => readField(page, hourSelector) });

    // Keyboard Tab in forced-colors: 2px solid Highlight border + 3px Highlight ring.
    await page.keyboard.press("Tab");
    const tabField = await settle(page, { read: () => readField(page, minuteSelector) });

    const pointerOk = !!pointerField && pointerField.active && hasBaselineOutline(pointerField) && noRing(pointerField);
    const tabOk = !!tabField && tabField.active && hasBaselineOutline(tabField) && hasRing(tabField);
    console.log(`${engine} forced-colors pointer ${JSON.stringify(pointerField)} tab ${JSON.stringify(tabField)}`);
    if (!pointerOk) failures.push(`${engine} forced-colors pointer: expected 2px solid border and no ring, got ${JSON.stringify(pointerField)}`);
    if (!tabOk) failures.push(`${engine} forced-colors tab: expected 2px solid border and 3px ring at +2px, got ${JSON.stringify(tabField)}`);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
};

const runEngine = async (context: BrowserContext, engine: string): Promise<void> => {
  await check(context, engine);
  await checkToggle(context, engine, "scroll-inline", { type: "scroll", inline: true, format: "12h", value: "14:30" }, "Enter");
  await checkToggle(context, engine, "modal-dial", { type: "dial", format: "12h", value: "14:30", title: "Appointment" }, "Space");
  await checkForcedColors(context, engine);
};

const options = { viewport: { width: 800, height: 700 }, reducedMotion: "reduce" } as const;
// The script ran Chromium, Firefox and WebKit, each context with these options.
engines("chromium", "firefox", "webkit");
test.use({ contextOptions: options });

test("timepicker focus ring", async ({ context, browserName }) => {
  await runEngine(context, browserName);

  assert.equal(failures.length, 0, failures.join("\n"));
  console.log("passed.");
});
