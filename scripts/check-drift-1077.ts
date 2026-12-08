#!/usr/bin/env bun
/**
 * Drift reproduction for #1077:
 * Bottom sheet keyboard focus ring uses outline-offset: -3px where M3 places
 * the focus indicator 2 dp outside (md.comp.sheet.bottom.focus.indicator.outline.offset
 * -> md.sys.state.focus-indicator.outer-offset = 2dp,
 * https://m3.material.io/components/bottom-sheets/specs).
 *
 * Run against built dist/:
 *   bun run scripts/check-drift-1077.ts
 * Runs Chromium and WebKit.
 */
import assert from "node:assert/strict";
import type { BottomSheetComponent, BottomSheetConfig } from "../src/components/bottom-sheet/types";
import { createConformanceHarness } from "./conformance/measure";

type Fixture = {
  mtrl: { createBottomSheet(config: BottomSheetConfig): BottomSheetComponent };
  sheet?: BottomSheetComponent;
};

const failures: string[] = [];

for (const engine of ["chromium", "webkit"] as const) {
  const harness = await createConformanceHarness({ component: "bottom-sheet", engine });
  try {
    const { page } = harness;
    await page.evaluate(() => {
      const fixture = window as unknown as Fixture;
      fixture.sheet?.destroy();
      const body = document.createElement("p");
      body.textContent = "Sheet content";
      fixture.sheet = fixture.mtrl.createBottomSheet({ modal: true, content: body });
      document.querySelector("#mount")!.replaceChildren(fixture.sheet.element);
      fixture.sheet.open();
    });
    const handle = page.locator(".mtrl-bottom-sheet__handle");
    await handle.waitFor({ state: "visible", timeout: 5000 });
    await page.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
    const focused = await handle.evaluate((el) => document.activeElement === el);
    if (!focused) {
      await handle.focus();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Shift+Tab");
    }
    const reading = await handle.evaluate((el) => {
      const s = getComputedStyle(el);
      return {
        focusVisible: el.matches(":focus-visible"),
        outlineWidth: s.outlineWidth,
        outlineStyle: s.outlineStyle,
        outlineOffset: s.outlineOffset,
      };
    });
    console.log(`${engine} bottom-sheet handle focus:`, JSON.stringify(reading));
    if (!reading.focusVisible || reading.outlineStyle !== "solid" || reading.outlineWidth !== "3px" || reading.outlineOffset !== "2px") {
      failures.push(
        `${engine} bottom-sheet handle: got ${reading.outlineWidth} ${reading.outlineStyle} at ${reading.outlineOffset} (focusVisible=${reading.focusVisible}), expected 3px solid at 2px`,
      );
    }
  } finally {
    await harness.close();
  }
}

assert.deepEqual(failures, [], `drift #1077 reproduced:\n  ${failures.join("\n  ")}`);
console.log("Bottom sheet focus ring is 3px solid at 2px offset in Chromium and WebKit.");
