import assert from "node:assert/strict";
import { resolve, sep } from "node:path";
import { webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";
import { settle } from "./browser-settle";
import { parseColour } from "./conformance/matrix-colours";

const dist = resolve("dist");
const fixture = "/test/pages/shared/forced-control-states.js";
const surfaces = ["factory", "element"] as const;
const pressedOpacity = 0.1; // Compose Material 3 1.5.0, StateTokens.PressedStateLayerOpacity. M3 specs read 2026-12-19: unselected pressed is Primary, selected pressed OnSurface.
assert(await Bun.file(resolve(dist, "styles.css")).exists(), "Run bun run build before checking radio presses.");

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/") {
      return new Response(`<!doctype html><html data-theme="baseline"><meta charset="utf-8">
        <link rel="stylesheet" href="/dist/styles.css">
        <style>body { padding: 16px; background: var(--mtrl-sys-color-surface); }</style>
        <main></main>`, { headers: { "Content-Type": "text/html" } });
    }
    if (pathname === fixture) return new Response(Bun.file(resolve("." + fixture)));
    const file = Bun.file(resolve("." + pathname));
    if (file.name?.startsWith(dist + sep) && await file.exists()) return new Response(file);
    return new Response(null, { status: 404 });
  },
});

const failures: string[] = [];

async function run(page: Page, engine: string) {
  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(server.url.href);
    const palette = await page.evaluate(async ({ fixture, scheme, surfaces }) => {
      document.documentElement.dataset.themeMode = scheme;
      const { mountControlStates } = await import(fixture);
      for (const surface of surfaces) await mountControlStates(document.querySelector("main"), "radios", surface);
      const probe = document.createElement("span");
      document.body.append(probe);
      probe.style.color = "var(--mtrl-sys-color-on-surface)";
      const onSurface = getComputedStyle(probe).color;
      probe.style.color = "var(--mtrl-sys-color-primary)";
      const primary = getComputedStyle(probe).color;
      probe.remove();
      return { onSurface, primary };
    }, { fixture, scheme, surfaces });
    const onSurface = parseColour(palette.onSurface).hex;
    const primary = parseColour(palette.primary).hex;
    assert.notEqual(onSurface, primary);

    for (const surface of surfaces) {
      for (const checked of [false, true]) {
        for (const disabled of [false, true]) {
          const state = checked ? "selected" : "unselected";
          const enabled = disabled ? "disabled" : "enabled";
          const target = `[data-paint="radios-${surface}-${checked ? "on" : "off"}-${enabled}"]`;
          const row = page.locator(target);
          const input = row.locator(".mtrl-radios__input");
          const control = row.locator(".mtrl-radios__control");
          const layer = row.locator(".mtrl-radios__ripple");
          await control.scrollIntoViewIfNeeded();
          const box = await control.boundingBox();
          const name = `${engine} ${scheme} ${surface} ${state} ${enabled}`;
          assert.ok(box, `${name}: control has no box`);
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await page.mouse.down();
          try {
            if (!disabled) assert(await row.locator(".mtrl-radios__label").evaluate(label => label.matches(":active")), `${name}: press did not land`);
            assert.equal(await input.isChecked(), checked, `${name}: selection changed before release`);
            assert.equal(await input.isDisabled(), disabled, `${name}: disabled state mismatch`);
            const reading = await settle(page, { target, read: () => layer.evaluate(el => getComputedStyle(el).backgroundColor) });
            assert.ok(reading, `${name}: no layer reading`);
            const actual = parseColour(reading);
            const role = actual.opacity === 0 ? "transparent" :
              actual.hex === onSurface ? "OnSurface" : actual.hex === primary ? "Primary" : actual.hex;
            const expectedRole = disabled ? "transparent" : checked ? "OnSurface" : "Primary";
            const expectedOpacity = disabled ? 0 : pressedOpacity;
            const message = `${name}: ${role} at ${actual.opacity}, expected ${expectedRole} at ${expectedOpacity}`;
            console.log(message);
            if (role !== expectedRole || Math.abs(actual.opacity - expectedOpacity) > 0.001) failures.push(message);
          } finally {
            await page.mouse.up();
            await page.mouse.move(0, 0);
          }
        }
      }
    }
  }
  assert.deepEqual(pageErrors, [], `${engine}: page errors`);
}

try {
  const chromium = await launchChromium({ headless: true });
  try {
    await run(await chromium.newPage(), "chromium");
  } finally { await chromium.close(); }
  const browser = await webkit.launch({ headless: true });
  try {
    await run(await browser.newPage(), "webkit");
  } finally { await browser.close(); }
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log("Radio pressed state check passed in Chromium and WebKit.");
} finally {
  server.stop(true);
}
