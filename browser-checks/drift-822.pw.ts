// Converted from scripts/check-drift-822.ts
/**
 * Drift check for #822:
 * Scroll time picker inactive rows beside the selected value must each have
 * at least a 48 px tall tap target while preserving the visual field box
 * (120 px dialog, 136 px inline) and row pitch (52 px dialog, 60 px inline).
 *
 * M3 source: https://m3.material.io/components/time-pickers/accessibility ("Targets").
 * Tests dialog and inline modes in LTR and CSS-inherited RTL across Chromium and WebKit.
 */
import assert from "node:assert/strict";
import type { TimePickerComponent, TimePickerConfig } from "../src/components/timepicker/types";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test } from "./fixtures";

type Fixture = {
  mtrl: { createTimePicker(config: TimePickerConfig): TimePickerComponent };
  picker?: TimePickerComponent;
};

engines("chromium", "webkit");

test("drift #822 scroll time picker tap targets", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const failures: string[] = [];
  const harness = await createSpecHarness({ component: "timepicker", engine }, await launchBrowser());
  try {
    const { page } = harness;
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const dir of ["ltr", "rtl"] as const) {
      for (const mode of ["dialog", "inline"] as const) {
        const expectedField = mode === "dialog" ? 120 : 136;
        const expectedPitch = mode === "dialog" ? 52 : 60;
        await page.evaluate(({ d, m }) => {
          document.documentElement.removeAttribute("dir");
          document.documentElement.style.direction = d;
          const fixture = window as unknown as Fixture;
          fixture.picker?.destroy();
          fixture.picker = fixture.mtrl.createTimePicker({
            type: "scroll",
            inline: m === "inline",
            value: "08:30",
          });
          document.querySelector("#mount")!.replaceChildren(fixture.picker.element);
          if (m === "dialog") fixture.picker.open();
        }, { d: dir, m: mode });
        await page.locator(".mtrl-time-picker__scroll-field.mtrl-time-picker__hours [role=spinbutton]").waitFor({ state: "attached" });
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
        // Reduced motion can leave no animations, so the dialog wait can finish
        // in a microtask before the first frame delivers ResizeObserver.
        await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
        const metrics = await page.evaluate(() => {
          const field = document.querySelector<HTMLElement>(".mtrl-time-picker__scroll-field.mtrl-time-picker__hours .mtrl-scroll-field__container")!;
          const selected = field.querySelector<HTMLElement>(".mtrl-scroll-field__item[data-selected]")!;
          const rows = [...field.querySelectorAll<HTMLElement>(".mtrl-scroll-field__item")];
          const index = rows.indexOf(selected);
          const neighbour = (rows[index + 1] ?? rows[index - 1])!.getBoundingClientRect();
          const fRect = field.getBoundingClientRect();
          const sRect = selected.getBoundingClientRect();
          // The pitch is the distance between two values' centres: the row box
          // is shorter than the pitch by md.comp.scroll-field.items.gap.
          const pitch = Math.abs((neighbour.top + neighbour.height / 2) - (sRect.top + sRect.height / 2));
          const cx = fRect.left + fRect.width / 2;
          const hitsField = (y: number): boolean => {
            const hit = document.elementFromPoint(cx, y);
            return hit !== null && (hit === field || field.contains(hit));
          };
          let upper = 0;
          for (let dy = 0.5; dy <= 64; dy += 1) {
            if (hitsField(sRect.top - dy)) upper++;
            else break;
          }
          let lower = 0;
          for (let dy = 0.5; dy <= 64; dy += 1) {
            if (hitsField(sRect.bottom + dy)) lower++;
            else break;
          }
          return {
            cx,
            fieldTop: fRect.top,
            fieldBottom: fRect.bottom,
            fieldHeight: Math.round(fRect.height * 100) / 100,
            pitch: Math.round(pitch * 100) / 100,
            upper,
            lower,
          };
        });

        const label = `${engine} ${dir} scroll-${mode}`;
        console.log(`${label}: field=${metrics.fieldHeight}px, pitch=${metrics.pitch}px, upper=${metrics.upper}px, lower=${metrics.lower}px`);
        if (Math.abs(metrics.fieldHeight - expectedField) > 0.5) {
          failures.push(`${label}: visual field height ${metrics.fieldHeight}px !== ${expectedField}px`);
        }
        if (Math.abs(metrics.pitch - expectedPitch) > 0.5) {
          failures.push(`${label}: visual pitch ${metrics.pitch}px !== ${expectedPitch}px`);
        }
        if (metrics.upper < 48) {
          failures.push(`${label}: upper inactive row hit target is ${metrics.upper}px (expected >= 48px)`);
        }
        if (metrics.lower < 48) {
          failures.push(`${label}: lower inactive row hit target is ${metrics.lower}px (expected >= 48px)`);
        }

        // Verify real pointer clicks in the outer hit extensions step the value.
        const ext = mode === "dialog" ? 12 : 8;
        await page.mouse.click(metrics.cx, metrics.fieldTop - ext);
        const afterUp = await page.evaluate(() =>
          document.querySelector(".mtrl-time-picker__scroll-field.mtrl-time-picker__hours [role=spinbutton]")?.getAttribute("aria-valuenow"),
        );
        if (afterUp !== "7") {
          failures.push(`${label}: tap at fieldTop-${ext}px gave hour=${afterUp}, expected 7`);
        }
        await page.mouse.click(metrics.cx, metrics.fieldBottom + ext);
        const afterDown = await page.evaluate(() =>
          document.querySelector(".mtrl-time-picker__scroll-field.mtrl-time-picker__hours [role=spinbutton]")?.getAttribute("aria-valuenow"),
        );
        if (afterDown !== "8") {
          failures.push(`${label}: tap at fieldBottom+${ext}px gave hour=${afterDown}, expected 8`);
        }
      }
    }
  } finally {
    await harness.close();
  }

  assert.deepEqual(failures, [], `drift #822 check failed:\n  ${failures.join("\n  ")}`);
  console.log("Passed #822 scroll time picker inactive row targets (>= 48px) in LTR + CSS-RTL.");
});
