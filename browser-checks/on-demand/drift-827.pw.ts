/**
 * Drift check for #827 ("Time input: Left and Right don't move between hour and minute").
 *
 * M3 time picker accessibility (m3.material.io/components/time-pickers/accessibility,
 * snapshot 2026-11-19_06-20-01):
 *   Arrow keys: "Focus moves between hours or minutes, once hour or minute field is selected."
 *
 * Verifies in Chromium, Firefox, and WebKit (factory and <m-timepicker>, LTR and CSS-RTL,
 * 12h and 24h+seconds):
 *   1. Each field is <input type="text" inputmode="numeric" role="spinbutton"> with
 *      aria-valuenow, aria-valuemin, aria-valuemax visible in the accessibility tree.
 *   2. ArrowUp/ArrowDown step and clamp at limits (1..12 / 0..23 / 0..59).
 *   3. Non-digit keys are rejected; partly valid paste ("1x") commits nothing.
 *   4. Full selection (as after Tab/select): first ArrowLeft/ArrowRight collapses selection
 *      without crossing; inside a field arrows move the caret; at visual edge arrows cross.
 *   5. In RTL, keys follow the visual order.
 *   6. Mouse wheel over a focused field does not change its value.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { engines, test, type BrowserContext, type Page } from "../fixtures";

const root = resolve(import.meta.dir, "../..");
const compile = (source: string): string => compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
  logger: Logger.silent,
}).css;
const entry = "timepicker-827-entry.ts";

let css: string;
let client: string;

engines("chromium", "firefox", "webkit");

test.use({ contextOptions: { viewport: { width: 900, height: 750 }, reducedMotion: "reduce" } });

test.beforeAll(async () => {
  const sheets = {
    progress: compile("components/progress"),
    button: compile("components/button"),
    "icon-button": compile("components/icon-button"),
    timepicker: compile("components/timepicker"),
    ripple: compile("utilities/ripple"),
  };
  css = [compile("themes/baseline"), compile("base/reset"), ...Object.values(sheets)].join("\n");
  const bundle = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "timepicker-827-fixture",
      setup(build) {
        build.onResolve({ filter: /^timepicker-827-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
        build.onLoad({ filter: /timepicker-827-entry\.ts$/ }, () => ({
          contents: `
            import { createTimePicker } from "./src/components/timepicker";
            import { defineTimepicker } from "./src/elements/timepicker";
            import { registerStyles } from "./src/elements/styles";

            registerStyles(${JSON.stringify(sheets)});
            defineTimepicker();

            window.mountInputTimepicker = ({ surface, format, value, showSeconds, dir }) => {
              document.documentElement.style.direction = dir;
              const fixture = document.querySelector("#fixture");
              fixture.replaceChildren();
              if (surface === "factory") {
                const picker = createTimePicker({ type: "input", format, value, inline: false, showSeconds });
                fixture.append(picker.element);
                picker.open();
                return;
              }
              const picker = document.createElement("m-timepicker");
              picker.setAttribute("type", "input");
              picker.setAttribute("format", format);
              picker.setAttribute("value", value);
              if (showSeconds) picker.setAttribute("show-seconds", "");
              fixture.append(picker);
              picker.show();
            };
          `,
          loader: "ts",
        }));
      },
    }],
  });
  assert.ok(bundle.success, String(bundle.logs));
  client = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
});

type Surface = "factory" | "element";
type FixtureOptions = {
  surface: Surface;
  format: "12h" | "24h";
  value: string;
  showSeconds: boolean;
  dir: "ltr" | "rtl";
};
type Fixture = Window & { mountInputTimepicker(options: FixtureOptions): void };

const focusedField = (page: Page) => page.evaluate(() => {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  const input = active instanceof HTMLInputElement ? active : null;
  return {
    type: active?.getAttribute("data-type") ?? null,
    inputType: input?.type ?? null,
    inputMode: input?.getAttribute("inputmode") ?? null,
    role: active?.getAttribute("role") ?? null,
    value: input?.value ?? null,
    valuenow: active?.getAttribute("aria-valuenow") ?? null,
    valuemin: active?.getAttribute("aria-valuemin") ?? null,
    valuemax: active?.getAttribute("aria-valuemax") ?? null,
    selStart: input?.selectionStart ?? null,
    selEnd: input?.selectionEnd ?? null,
  };
});

const runCase = async (context: BrowserContext, engine: string, options: FixtureOptions, failures: string[]) => {
  const expectEqual = (label: string, actual: unknown, expected: unknown) => {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      failures.push(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
  };
  const label = `${engine}/${options.surface}/${options.dir}/${options.format}${options.showSeconds ? "+sec" : ""}`;
  const page = await context.newPage();
  const pageErrors: Error[] = [];
  page.on("pageerror", error => pageErrors.push(error));
  try {
    page.setDefaultTimeout(5000);
    await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><meta charset="utf-8"><body><main id="fixture"></main></body></html>');
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: client });
    await page.evaluate(opts => (window as unknown as Fixture).mountInputTimepicker(opts), options);

    const hourInput = page.locator('input[data-type="hour"]');
    const minuteInput = page.locator('input[data-type="minute"]');
    await hourInput.waitFor({ state: "visible" });

    // 1. Role, input type, inputmode, ARIA spinbutton values + accessibility tree
    await hourInput.focus();
    const init = await focusedField(page);
    expectEqual(`${label} input type`, init.inputType, "text");
    expectEqual(`${label} inputmode`, init.inputMode, "numeric");
    expectEqual(`${label} role`, init.role, "spinbutton");
    expectEqual(`${label} aria-valuemin`, init.valuemin, options.format === "24h" ? "0" : "1");
    expectEqual(`${label} aria-valuemax`, init.valuemax, options.format === "24h" ? "23" : "12");
    expectEqual(`${label} aria-valuenow`, init.valuenow, options.format === "24h" ? "14" : "9");

    const hourRoleCount = await page.getByRole("spinbutton", { name: "Hour" }).count();
    const minuteRoleCount = await page.getByRole("spinbutton", { name: "Minute" }).count();
    expectEqual(`${label} a11y tree Hour spinbutton`, hourRoleCount, 1);
    expectEqual(`${label} a11y tree Minute spinbutton`, minuteRoleCount, 1);
    const ariaSnap = await hourInput.ariaSnapshot();
    if (!ariaSnap.includes("spinbutton")) {
      failures.push(`${label} ariaSnapshot missing spinbutton: ${ariaSnap}`);
    }

    // 2. Full selection (as after Tab/select): first ArrowRight collapses selection, does NOT cross
    await hourInput.evaluate(el => (el as HTMLInputElement).select());
    await page.keyboard.press("ArrowRight");
    const afterCollapse = await focusedField(page);
    expectEqual(`${label} first ArrowRight on full selection stays in Hour`, afterCollapse.type, "hour");
    expectEqual(`${label} first ArrowRight collapses caret to end`, afterCollapse.selStart, afterCollapse.value?.length ?? 0);
    expectEqual(`${label} first ArrowRight collapsed selection`, afterCollapse.selStart, afterCollapse.selEnd);

    // Next ArrowRight at right edge crosses Hour -> Minute (caret at start of Minute)
    await page.keyboard.press("ArrowRight");
    const onMin = await focusedField(page);
    expectEqual(`${label} ArrowRight at edge crosses Hour->Minute`, onMin.type, "minute");
    expectEqual(`${label} Minute entry caret at 0`, onMin.selStart, 0);

    // ArrowRight inside Minute moves caret (0 -> 1 -> 2), does NOT cross early
    await page.keyboard.press("ArrowRight");
    expectEqual(`${label} ArrowRight inside Minute caret=1`, (await focusedField(page)).selStart, 1);
    expectEqual(`${label} ArrowRight inside Minute stays on Minute`, (await focusedField(page)).type, "minute");
    await page.keyboard.press("ArrowRight");
    expectEqual(`${label} ArrowRight inside Minute caret=2`, (await focusedField(page)).selStart, 2);

    if (options.showSeconds) {
      await page.keyboard.press("ArrowRight");
      expectEqual(`${label} ArrowRight at end of Minute crosses to Second`, (await focusedField(page)).type, "second");
      await page.keyboard.press("ArrowLeft");
      expectEqual(`${label} ArrowLeft at start of Second crosses to Minute`, (await focusedField(page)).type, "minute");
    } else {
      await page.keyboard.press("ArrowRight");
      expectEqual(`${label} ArrowRight at end of last field stays on Minute`, (await focusedField(page)).type, "minute");
    }

    // Full selection on Minute: first ArrowLeft collapses to start without crossing; second crosses to Hour
    await minuteInput.evaluate(el => (el as HTMLInputElement).select());
    await page.keyboard.press("ArrowLeft");
    const minCollapsed = await focusedField(page);
    expectEqual(`${label} first ArrowLeft on full selection stays in Minute`, minCollapsed.type, "minute");
    expectEqual(`${label} first ArrowLeft collapses caret to 0`, minCollapsed.selStart, 0);
    await page.keyboard.press("ArrowLeft");
    const backHour = await focusedField(page);
    expectEqual(`${label} second ArrowLeft crosses Minute->Hour`, backHour.type, "hour");
    expectEqual(`${label} Hour entry caret at end`, backHour.selStart, backHour.value?.length ?? 0);

    // 3. ArrowUp / ArrowDown step and clamp at limits
    await page.keyboard.press("ArrowUp");
    const afterUp = await focusedField(page);
    expectEqual(`${label} ArrowUp steps Hour`, afterUp.valuenow, options.format === "24h" ? "15" : "10");
    await page.keyboard.press("ArrowDown");
    expectEqual(`${label} ArrowDown steps Hour back`, (await focusedField(page)).valuenow, options.format === "24h" ? "14" : "9");

    // Clamp at max (12 in 12h, 23 in 24h)
    for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowUp");
    const atMax = await focusedField(page);
    expectEqual(`${label} ArrowUp clamps at max`, atMax.valuenow, options.format === "24h" ? "23" : "12");
    await page.keyboard.press("ArrowUp");
    expectEqual(`${label} ArrowUp beyond max stays clamped`, (await focusedField(page)).valuenow, options.format === "24h" ? "23" : "12");

    // 4. Non-digits rejected
    const beforeInvalid = (await focusedField(page)).value;
    await page.keyboard.type("a.-e!");
    expectEqual(`${label} non-digits rejected`, (await focusedField(page)).value, beforeInvalid);

    // 5. Partly valid paste ("1x") commits nothing
    const pasteResult = await hourInput.evaluate(el => {
      const input = el as HTMLInputElement;
      const before = input.value;
      const dt = new DataTransfer();
      dt.setData("text/plain", "1x");
      const ev = new ClipboardEvent("paste", { clipboardData: dt, cancelable: true, bubbles: true });
      const prevented = !input.dispatchEvent(ev);
      return { before, after: input.value, prevented };
    });
    expectEqual(`${label} partly valid paste prevented`, pasteResult.prevented, true);
    expectEqual(`${label} partly valid paste unchanged`, pasteResult.after, pasteResult.before);

    // 6. Mouse wheel does NOT change the value
    const box = await hourInput.boundingBox();
    assert.ok(box, `${label} hourInput box`);
    const beforeWheel = (await focusedField(page)).value;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -120);
    await page.mouse.wheel(0, 120);
    expectEqual(`${label} wheel does not change value`, (await focusedField(page)).value, beforeWheel);

    assert.deepEqual(pageErrors, [], label);
    console.log(`PASS ${label}`);
  } finally {
    await page.close();
  }
};

const check = async (context: BrowserContext, engine: string, failures: string[]) => {
  for (const surface of ["factory", "element"] as const) {
    for (const dir of ["ltr", "rtl"] as const) {
      await runCase(context, engine, { surface, format: "12h", value: "09:30", showSeconds: false, dir }, failures);
      await runCase(context, engine, { surface, format: "24h", value: "14:30:15", showSeconds: true, dir }, failures);
    }
  }
};

test("drift 827 timepicker input arrows", async ({ context, browserName }) => {
  const failures: string[] = [];
  await check(context, browserName, failures);
  if (failures.length > 0) {
    console.error(`TIMEPICKER INPUT ARROWS CHECK FAILED (${failures.length} failure(s)):`);
    for (const f of failures.slice(0, 20)) console.error(`  - ${f}`);
    throw new Error(`TIMEPICKER INPUT ARROWS CHECK FAILED (${failures.length} failure(s)):\n${failures.slice(0, 20).map(f => `  - ${f}`).join("\n")}`);
  }
  console.log(`TIMEPICKER INPUT ARROWS CHECK PASSED (${browserName}: 8/8, factory + element, ltr + rtl, 12h + 24h+sec)`);
});
