// Converted from scripts/check-slider-baseline.ts
import assert from "node:assert/strict";
import type { Browser } from "playwright";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test } from "./fixtures";

async function run(browser: Browser, engine: Engine): Promise<void> {
  const harness = await createSpecHarness({ component: "slider", engine }, browser);
  const { page } = harness;
  try {
    await page.evaluate(() => {
      const { createSlider } = (window as unknown as {
        mtrl: { createSlider(options: { variant?: "baseline"; ticks: boolean; step: number; value: number; ariaLabel: string; showValue: boolean }): { element: HTMLElement } };
      }).mtrl;
      const options = { ticks: true, step: 10, value: 40, ariaLabel: "Volume", showValue: true };
      document.querySelector("#mount")!.replaceChildren(
        createSlider({ ...options, variant: "baseline" }).element,
        createSlider(options).element,
      );
    });
    const baseline = page.locator(".mtrl-slider").first();
    const handle = baseline.getByRole("slider");
    const rest = await baseline.evaluate((root) => {
      const style = (selector: string, pseudo?: string) => getComputedStyle(root.querySelector(selector)!, pseudo);
      const thumb = style(".mtrl-slider__handle", "::before");
      const ticks = style(".mtrl-slider__ticks--active svg path");
      return {
        thumb: [thumb.width, thumb.height],
        shadow: thumb.boxShadow,
        track: style(".mtrl-slider__track").height,
        tick: [ticks.strokeWidth, ticks.strokeLinecap, style(".mtrl-slider__ticks--active").opacity],
      };
    });
    assert.deepEqual(rest.thumb, ["20px", "20px"], `${engine}: baseline thumb must be circular`);
    assert.notEqual(rest.shadow, "none", `${engine}: baseline thumb has an elevation shadow`);
    assert.equal(rest.track, "4px", `${engine}: baseline track height`);
    assert.deepEqual(rest.tick, ["2px", "round", "0.38"], `${engine}: baseline active tick paint`);

    await handle.focus();
    const label = await baseline.locator(".mtrl-slider__value--visible").evaluate((element) => {
      const css = getComputedStyle(element);
      return [css.height, css.fontSize, css.lineHeight, css.fontWeight, css.letterSpacing];
    });
    assert.deepEqual(label, ["28px", "12px", "16px", "500", "0.5px"], `${engine}: baseline value label`);
    await page.keyboard.press("ArrowRight");
    assert.equal(await handle.getAttribute("aria-valuenow"), "50", `${engine}: baseline keyboard step`);
    const expressive = await page.locator(".mtrl-slider").last().evaluate((root) => {
      const thumb = getComputedStyle(root.querySelector(".mtrl-slider__handle")!, "::before");
      return [thumb.width, thumb.height, getComputedStyle(root.querySelector(".mtrl-slider__track")!).height];
    });
    assert.deepEqual(expressive, ["4px", "44px", "16px"], `${engine}: default Expressive geometry`);
    console.log(`${engine}: baseline 20px circular handle, 4px track, 2px ticks, 28px label`);
  } finally {
    await harness.close();
  }
}

engines("chromium", "webkit");

test("slider baseline", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const errors: unknown[] = [];
  try { await run(await launchBrowser(), engine); } catch (error) { errors.push(error); }
  if (errors.length) throw new AggregateError(errors, "Slider baseline check failed");
  console.log("Slider baseline conformance check passed.");
});
