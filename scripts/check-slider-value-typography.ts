// scripts/check-slider-value-typography.ts
//
// Verifies in Chromium and WebKit that the Slider Expressive value indicator
// paints the pinned M3 typography metrics:
//   - size: 14px (md.comp.slider.value-indicator.label.label-text.size -> label-large)
//   - line-height: 20px (md.comp.slider.value-indicator.label.label-text.line-height -> label-large)
//   - weight: 400 (md.comp.slider.value-indicator.label.label-text.weight -> body-large)
//   - tracking: 0.5px (md.comp.slider.value-indicator.label.label-text.tracking -> body-large)
import assert from "node:assert/strict";
import { createConformanceHarness } from "./conformance/measure";

const skipMissingWebkit = process.argv.includes("--skip-missing-webkit");

async function runEngine(engine: "chromium" | "webkit"): Promise<void> {
  let harness;
  try {
    harness = await createConformanceHarness({ component: "slider", engine });
  } catch (error) {
    if (engine === "webkit" && skipMissingWebkit) {
      console.log("slider-value-typography: WebKit not installed here, skipped by --skip-missing-webkit");
      return;
    }
    throw error;
  }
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

await runEngine("chromium");
await runEngine("webkit");
console.log("Slider value indicator typography check passed.");
