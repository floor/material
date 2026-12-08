#!/usr/bin/env bun
/**
 * Drift reproduction for #822:
 * Scroll time picker inactive rows beside the selected value are clipped
 * below M3's 48 dp minimum tap-target height
 * (https://m3.material.io/components/time-pickers/accessibility).
 *
 * Run against built dist/:
 *   bun run scripts/check-drift-822.ts
 * Runs Chromium and WebKit.
 */
import assert from "node:assert/strict";
import type { TimePickerComponent, TimePickerConfig } from "../src/components/timepicker/types";
import { createConformanceHarness } from "./conformance/measure";

type Fixture = {
  mtrl: { createTimePicker(config: TimePickerConfig): TimePickerComponent };
  picker?: TimePickerComponent;
};

const failures: string[] = [];

for (const engine of ["chromium", "webkit"] as const) {
  const harness = await createConformanceHarness({ component: "timepicker", engine });
  try {
    const { page } = harness;
    for (const mode of ["dialog", "inline"] as const) {
      await page.evaluate((m) => {
        const fixture = window as unknown as Fixture;
        fixture.picker?.destroy();
        fixture.picker = fixture.mtrl.createTimePicker({
          type: "scroll",
          inline: m === "inline",
          value: "08:30",
        });
        document.querySelector("#mount")!.replaceChildren(fixture.picker.element);
        if (m === "dialog") fixture.picker.open();
      }, mode);
      if (mode === "dialog") {
        await page.evaluate(async () => {
          const dialog = document.querySelector(".mtrl-time-picker__dialog");
          if (dialog) {
            await Promise.race([
              Promise.allSettled(dialog.getAnimations({ subtree: true }).map((a) => a.finished)),
              new Promise((r) => setTimeout(r, 600)),
            ]);
          }
        });
      }
      const reading = await page.evaluate(() => {
        const field = document.querySelector<HTMLElement>(".mtrl-time-picker__scroll-field.mtrl-time-picker__hours")!;
        const fieldRect = field.getBoundingClientRect();
        const items = [...field.querySelectorAll<HTMLElement>(".mtrl-time-picker__scroll-item")];
        const visibleHeights = items
          .map((item) => {
            const r = item.getBoundingClientRect();
            const top = Math.max(r.top, fieldRect.top);
            const bottom = Math.min(r.bottom, fieldRect.bottom);
            return {
              text: item.textContent?.trim() ?? "",
              selected: item.getAttribute("aria-selected") === "true",
              boxHeight: Math.round(r.height * 100) / 100,
              visibleHeight: Math.round(Math.max(0, bottom - top) * 100) / 100,
            };
          })
          .filter((row) => row.visibleHeight > 0);
        return { fieldHeight: Math.round(fieldRect.height * 100) / 100, visibleHeights };
      });

      const inactive = reading.visibleHeights.filter((row) => !row.selected);
      const minInactive = Math.min(...inactive.map((row) => row.visibleHeight));
      console.log(
        `${engine} scroll-${mode}: field=${reading.fieldHeight}px, inactive=${JSON.stringify(inactive)}`,
      );
      if (inactive.length < 2 || minInactive < 48) {
        failures.push(
          `${engine} scroll-${mode}: adjacent inactive row visible height is ${minInactive}px (expected >= 48px)`,
        );
      }
    }
  } finally {
    await harness.close();
  }
}

assert.deepEqual(failures, [], `drift #822 reproduced:\n  ${failures.join("\n  ")}`);
console.log("Scroll time picker inactive row target heights >= 48px in Chromium and WebKit.");
