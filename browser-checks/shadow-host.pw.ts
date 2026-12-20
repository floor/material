/**
 * Converted from scripts/check-shadow-host.ts: the loop over the three engines
 * is gone, and each project runs the body once.
 */
import assert from "node:assert/strict";
import { engines, test } from "./fixtures";

let source: string;

test.beforeAll(async () => {
  const bundle = await Bun.build({ entrypoints: ["test/fixtures/shadow-host.ts"], target: "browser" });
  assert(bundle.success, String(bundle.logs));
  source = "data:text/javascript," + encodeURIComponent(await bundle.outputs[0]!.text());
});

engines("chromium", "firefox", "webkit");

test("DOM roots", async ({ page, browserName: name }) => {
  await page.setContent("<!doctype html><title>DOM roots</title><body></body>");
  const checked = await page.evaluate(async url => (await import(url)).checkShadowHosts(window) as number, source);
  assert.equal(checked, 15);
  console.log(name, page.context().browser()?.version(), checked + " DOM root checks");
});
