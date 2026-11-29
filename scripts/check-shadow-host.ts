#!/usr/bin/env bun
import assert from "node:assert/strict";
import { firefox, webkit } from "playwright";
import { launchChromium } from "./browser-profile";

const bundle = await Bun.build({ entrypoints: ["test/fixtures/shadow-host.ts"], target: "browser" });
assert(bundle.success, String(bundle.logs));
const source = "data:text/javascript," + encodeURIComponent(await bundle.outputs[0]!.text());

for (const name of ["chromium", "firefox", "webkit"]) {
  const context = name === "chromium" ? await launchChromium({ headless: true }) : undefined;
  const browser = context?.browser() ?? await (name === "firefox" ? firefox : webkit).launch();
  try {
    const page = await browser.newPage();
    await page.setContent("<!doctype html><title>DOM roots</title><body></body>");
    const checked = await page.evaluate(async url => (await import(url)).checkShadowHosts(window) as number, source);
    assert.equal(checked, 15);
    console.log(name, browser.version(), checked + " DOM root checks");
  } finally {
    await browser.close();
  }
}
