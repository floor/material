// browser-checks/timepicker-toggle-ripple.pw.ts
//
// #2302: the time picker's dial/input toggle keeps its button element and
// running ripple wave across setType() switches, updates only its icon and
// aria-label, preserves focus/modality routing, and keeps OK/Cancel working
// after repeated switches.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import type { TimePickerComponent, TimePickerConfig } from "../src/components/timepicker/types";
import { engines, expect, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");

type FixtureWindow = Window & {
  createTimePicker: (config?: TimePickerConfig) => TimePickerComponent;
  __tp?: TimePickerComponent;
  __btn?: HTMLElement;
  __wave?: HTMLElement | null;
  __iconBefore?: string;
  __confirmed?: number;
  __cancelled?: number;
};

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, { loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: Logger.silent }).css;

let js: string;
let theme: string;
let styles: string;

test.beforeAll(async () => {
  theme = compile("themes/baseline");
  styles = compile("main");
  const virtualEntry = "timepicker-toggle-ripple-entry.ts";
  const bundle = await Bun.build({
    entrypoints: [virtualEntry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "timepicker-toggle-ripple-fixture",
      setup(build) {
        build.onResolve({ filter: /^timepicker-toggle-ripple-entry\.ts$/ }, () => ({ path: virtualEntry, namespace: "timepicker-toggle-ripple" }));
        build.onLoad({ filter: /.*/, namespace: "timepicker-toggle-ripple" }, () => ({
          contents: `
            import createTimePicker from ${JSON.stringify(resolve(root, "src/components/timepicker/index.ts"))};
            Object.assign(window, { createTimePicker });
          `,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
});

const openPage = async (page: Page): Promise<void> => {
  await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body style="margin:0;padding:16px"><div id="stage"></div></body></html>');
  await page.addStyleTag({ content: theme });
  await page.addStyleTag({ content: styles });
  await page.addScriptTag({ content: js });
};

const mountPicker = async (page: Page, type: "dial" | "input"): Promise<void> => {
  await page.evaluate((t) => {
    const w = window as unknown as FixtureWindow;
    w.__tp?.destroy();
    document.querySelector("#stage")!.replaceChildren();
    w.__confirmed = 0;
    w.__cancelled = 0;
    const tp = w.createTimePicker({ type: t, value: "09:30" });
    tp.on("confirm", () => { w.__confirmed = (w.__confirmed ?? 0) + 1; });
    tp.on("cancel", () => { w.__cancelled = (w.__cancelled ?? 0) + 1; });
    w.__tp = tp;
    tp.open();
  }, type);
  await page.locator(".mtrl-time-picker__toggle-type").waitFor({ state: "visible" });
};

const toggleCenter = async (page: Page) => {
  const box = await page.locator(".mtrl-time-picker__toggle-type").boundingBox();
  assert(box, "toggle-type button has no box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

const waitWavesCleared = async (page: Page): Promise<void> => {
  await page.waitForFunction(
    () => document.querySelectorAll(".mtrl-time-picker__toggle-type .mtrl-ripple-wave").length === 0,
    null,
    { timeout: 2500 },
  );
};

test("time picker dial/input toggle keeps its button and ripple wave on pointer, hold, and keyboard", async ({ page }) => {
  await openPage(page);

  for (const from of ["dial", "input"] as const) {
    const to = from === "dial" ? "input" : "dial";

    // 1. Pointer click (and 800 ms hold on dial -> input)
    for (const holdMs of from === "dial" ? [0, 800] : [0]) {
      await mountPicker(page, from);
      const pt = await toggleCenter(page);
      await page.mouse.move(pt.x, pt.y);
      await page.mouse.down();
      if (holdMs > 0) await page.waitForTimeout(holdMs);

      const before = await page.evaluate(() => {
        const w = window as unknown as FixtureWindow;
        const btn = document.querySelector<HTMLElement>(".mtrl-time-picker__toggle-type")!;
        const wave = btn.querySelector<HTMLElement>(".mtrl-ripple-wave");
        w.__btn = btn;
        w.__wave = wave;
        w.__iconBefore = btn.querySelector("svg")?.outerHTML ?? "";
        return {
          hasWave: Boolean(wave),
          waveOpacity: wave ? Number(getComputedStyle(wave).opacity) : 0,
          active: btn.matches(":active"),
        };
      });
      expect(before.hasWave, `${from}->${to} hold=${holdMs}: wave created on pointerdown`).toBe(true);
      assert(before.waveOpacity >= 0.09, `${from}->${to} hold=${holdMs}: wave held (${before.waveOpacity})`);

      await page.mouse.up();

      const after = await page.evaluate(() => {
        const w = window as unknown as FixtureWindow;
        const btn = document.querySelector<HTMLElement>(".mtrl-time-picker__toggle-type")!;
        const wave = btn.querySelector<HTMLElement>(".mtrl-ripple-wave");
        const iconAfter = btn.querySelector("svg")?.outerHTML ?? "";
        const ae = document.activeElement as HTMLElement | null;
        return {
          sameBtn: btn === w.__btn,
          sameWave: Boolean(w.__wave && wave === w.__wave && w.__wave.isConnected),
          iconChanged: iconAfter !== "" && iconAfter !== w.__iconBefore,
          ariaLabel: btn.getAttribute("aria-label"),
          activeClass: ae?.className ?? "",
          dataPointer: ae?.hasAttribute("data-pointer") ?? false,
        };
      });
      expect(after.sameBtn, `${from}->${to} hold=${holdMs}: toggle button preserved`).toBe(true);
      expect(after.sameWave, `${from}->${to} hold=${holdMs}: exact same ripple wave stayed connected`).toBe(true);
      expect(after.iconChanged, `${from}->${to} hold=${holdMs}: icon swapped`).toBe(true);
      expect(after.ariaLabel, `${from}->${to}: aria-label`).toBe(to === "input" ? "Toggle dial picker" : "Toggle input picker");
      if (to === "input") {
        expect(after.activeClass, "dial->input pointer focuses hours").toContain("mtrl-time-picker__hours");
        expect(after.dataPointer, "dial->input pointer sets data-pointer").toBe(true);
      } else {
        expect(after.activeClass, "input->dial pointer focuses toggle-type").toContain("mtrl-time-picker__toggle-type");
        expect(after.dataPointer, "input->dial pointer has no data-pointer").toBe(false);
      }
      await waitWavesCleared(page);
    }

    // 2. Keyboard activation (Space)
    await mountPicker(page, from);
    await page.evaluate(() => {
      const w = window as unknown as FixtureWindow;
      const btn = document.querySelector<HTMLElement>(".mtrl-time-picker__toggle-type")!;
      btn.focus();
      w.__btn = btn;
      w.__iconBefore = btn.querySelector("svg")?.outerHTML ?? "";
    });
    await page.keyboard.press("Space");
    const afterKey = await page.evaluate(() => {
      const w = window as unknown as FixtureWindow;
      const btn = document.querySelector<HTMLElement>(".mtrl-time-picker__toggle-type")!;
      const iconAfter = btn.querySelector("svg")?.outerHTML ?? "";
      const ae = document.activeElement as HTMLElement | null;
      return {
        sameBtn: btn === w.__btn,
        iconChanged: iconAfter !== "" && iconAfter !== w.__iconBefore,
        activeClass: ae?.className ?? "",
        dataPointer: ae?.hasAttribute("data-pointer") ?? false,
      };
    });
    expect(afterKey.sameBtn, `${from}->${to} keyboard: toggle button preserved`).toBe(true);
    expect(afterKey.iconChanged, `${from}->${to} keyboard: icon swapped`).toBe(true);
    if (to === "input") {
      expect(afterKey.activeClass, "dial->input keyboard focuses hours").toContain("mtrl-time-picker__hours");
      expect(afterKey.dataPointer, "dial->input keyboard has no data-pointer").toBe(false);
    } else {
      expect(afterKey.activeClass, "input->dial keyboard focuses toggle-type").toContain("mtrl-time-picker__toggle-type");
      expect(afterKey.dataPointer, "input->dial keyboard has no data-pointer").toBe(false);
    }
    await waitWavesCleared(page);
  }
});

test("time picker OK and Cancel listeners remain intact after repeated mode switches", async ({ page }) => {
  await openPage(page);

  // Repeated switches then OK
  await mountPicker(page, "dial");
  for (let i = 0; i < 5; i += 1) {
    const pt = await toggleCenter(page);
    await page.mouse.click(pt.x, pt.y);
  }
  await waitWavesCleared(page);
  expect(await page.locator(".mtrl-time-picker__toggle-type").count(), "single toggle button after 5 switches").toBe(1);
  expect(await page.locator(".mtrl-time-picker__confirm").count(), "single confirm button after 5 switches").toBe(1);
  expect(await page.locator(".mtrl-time-picker__cancel").count(), "single cancel button after 5 switches").toBe(1);
  await page.locator(".mtrl-time-picker__confirm").click();
  expect(await page.evaluate(() => (window as unknown as FixtureWindow).__confirmed), "confirm fired once").toBe(1);

  // Repeated switches then Cancel
  await mountPicker(page, "dial");
  for (let i = 0; i < 4; i += 1) {
    const pt = await toggleCenter(page);
    await page.mouse.click(pt.x, pt.y);
  }
  await waitWavesCleared(page);
  await page.locator(".mtrl-time-picker__cancel").click();
  expect(await page.evaluate(() => (window as unknown as FixtureWindow).__cancelled), "cancel fired once").toBe(1);
});
