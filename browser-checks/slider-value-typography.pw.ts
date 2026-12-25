// Converted from scripts/check-slider-value-typography.ts
//
// Verifies that the Slider Expressive value indicator paints the pinned M3
// typography metrics:
//   - size: 14px (md.comp.slider.value-indicator.label.label-text.size -> label-large)
//   - line-height: 20px (md.comp.slider.value-indicator.label.label-text.line-height -> label-large)
//   - weight: 400 (md.comp.slider.value-indicator.label.label-text.weight -> body-large)
//   - tracking: 0.5px (md.comp.slider.value-indicator.label.label-text.tracking -> body-large)
// The script's `--skip-missing-webkit` flag is on no package.json line, so the
// spec runs the bare command: a WebKit that does not start fails the run.
import assert from "node:assert/strict";
import type { Browser } from "playwright";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test } from "./fixtures";

async function runEngine(browser: Browser, engine: Engine): Promise<void> {
  const harness = await createSpecHarness({ component: "slider", engine }, browser);
  const { page } = harness;
  try {
    await page.evaluate(() => {
      const host = document.querySelector("#mount")!;
      const { createSlider } = (window as unknown as {
        mtrl: {
          createSlider(config: {
            value: number;
            ariaLabel: string;
            showValue: boolean;
          }): { element: HTMLElement };
        };
      }).mtrl;
      const slider = createSlider({ value: 40, ariaLabel: "Volume", showValue: true });
      host.replaceChildren(slider.element);
    });

    await page.focus(".mtrl-slider__handle[data-handle-index='0']");
    await page.waitForSelector(".mtrl-slider__value--visible", { state: "visible" });

    const metrics = await page.evaluate(() => {
      const bubble = document.querySelector(".mtrl-slider__value--visible")!;
      const s = getComputedStyle(bubble);
      return {
        fontSize: s.fontSize,
        lineHeight: s.lineHeight,
        fontWeight: s.fontWeight,
        letterSpacing: s.letterSpacing,
      };
    });

    assert.equal(metrics.fontSize, "14px", `${engine}: value indicator font-size expected 14px, got ${metrics.fontSize}`);
    assert.equal(metrics.lineHeight, "20px", `${engine}: value indicator line-height expected 20px, got ${metrics.lineHeight}`);
    assert.equal(metrics.fontWeight, "400", `${engine}: value indicator font-weight expected 400, got ${metrics.fontWeight}`);
    assert.equal(
      Math.abs(Number.parseFloat(metrics.letterSpacing) - 0.5) <= 0.01,
      true,
      `${engine}: value indicator letter-spacing expected 0.5px, got ${metrics.letterSpacing}`,
    );
  } finally {
    await harness.close();
  }
}

engines("chromium", "webkit");

test("slider value typography", async ({ launchBrowser, browserName }) => {
  await runEngine(await launchBrowser(), browserName as Engine);
  console.log("Slider value indicator typography check passed.");
});
