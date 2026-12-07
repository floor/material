import assert from "node:assert/strict";
import { chromium } from "playwright";
import { settle } from "./browser-settle";
import { compileRuntimeProbe } from "./conformance/probe-runtime-theme";
import { roleForProbeColour } from "./conformance/colour-probe-theme";
import { elevationRole } from "./conformance/matrix-metrics";

const { css, variables } = compileRuntimeProbe();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 480, height: 320 } });
  await page.setContent(`<!doctype html><html data-theme="baseline" data-theme-mode="light"><body style="margin:24px">
    <button id="button" class="mtrl-button mtrl-button--filled mtrl-button--s mtrl-button--square">Save</button>
    <button id="elevation" class="mtrl-button mtrl-button--elevated">Other</button>
    <div id="mix" style="background-color:color-mix(in srgb,var(--mtrl-sys-color-on-primary) calc(var(--mtrl-sys-state-dragged-state-layer-opacity) * 100%),transparent)"></div>
  </body></html>`);
  await page.addStyleTag({ content: css });
  await settle(page);
  const button = page.locator("#button");
  const readings = await button.evaluate(element => {
    const style = getComputedStyle(element);
    return {
      background: style.backgroundColor, radius: style.borderTopLeftRadius,
      size: style.fontSize, lineHeight: style.lineHeight, tracking: style.letterSpacing, weight: style.fontWeight,
    };
  });
  assert.equal(roleForProbeColour(readings.background)?.resolverRole, "Primary", JSON.stringify(readings));
  assert.equal(readings.radius, variables["--mtrl-sys-shape-corner-medium"]);
  assert.deepEqual([readings.size, readings.lineHeight, readings.tracking, readings.weight],
    ["14.01px", "20.01px", "0.11px", "501"]);
  assert.equal(elevationRole(await page.locator("#elevation").evaluate(el => getComputedStyle(el).boxShadow)), "Level1");
  const opacity = async (value: string) => {
    await page.waitForFunction(expected =>
      Number(getComputedStyle(document.getElementById("button")!, "::before").opacity) === Number(expected), value);
  };
  await page.keyboard.press("Tab");
  assert.ok(await button.evaluate(element => element.matches(":focus-visible")));
  await opacity("0.101");
  await page.evaluate(() => document.documentElement.style.setProperty("--mtrl-sys-state-focus-state-layer-opacity", "0.113", "important"));
  await opacity("0.113");
  await button.evaluate(element => element.blur());
  await button.hover();
  await opacity("0.081");
  await page.mouse.down();
  try {
    assert.ok(await button.evaluate(element => element.matches(":active")));
    await opacity("0.102");
  } finally {
    await page.mouse.up();
  }
  const mix = roleForProbeColour(await page.locator("#mix").evaluate(element => getComputedStyle(element).backgroundColor));
  assert.equal(mix?.resolverRole, "OnPrimary");
  assert.equal(mix?.opacity, 0.161);
} finally {
  await browser.close();
}
console.log("Runtime probe theme check passed.");
