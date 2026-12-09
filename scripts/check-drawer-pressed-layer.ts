/**
 * A held press on a navigation drawer item paints one 10% pressed state layer.
 *
 * M3's navigation drawer specs (vault snapshot 2026-11-19_06-20-01, fetched
 * 2026-11-26, https://m3.material.io/components/navigation-drawer/specs) give
 * hover 0.08 and pressed 0.10. When ripples are enabled, a hovered item held
 * down previously left the 0.08 hover layer painted on
 * .mtrl-drawer__active-indicator::after beneath the 0.10 ripple wave. With the
 * fix, the active ripple wave takes sole ownership of the 0.10 pressed layer
 * while held (matching Button), the hover layer returns on release, and
 * non-rippled items paint 0.10 directly on ::after.
 *
 *   bun run scripts/check-drawer-pressed-layer.ts
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as sass from "sass";
import { webkit, type Browser, type Page } from "playwright";

import { launchChromium } from "./browser-profile";
import { directionArmsPrelude, sassOptions } from "./build-styles";

const css = sass.compileString(
  directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()),
  sassOptions(),
).css;

const scratch = mkdtempSync(join(tmpdir(), "drawer-pressed-"));
const bundle = await Bun.build({
  entrypoints: ["src/components/drawer/index.ts"],
  target: "browser",
  outdir: join(scratch, "factory"),
});
assert(bundle.success, String(bundle.logs));
const factory = bundle.outputs[0];
assert(factory, "the drawer bundle was not emitted");
const factorySource = `data:text/javascript;base64,${Buffer.from(await factory.text()).toString("base64")}`;

async function waitForLayer(page: Page, selector: string, expected: number): Promise<void> {
  await page.waitForFunction(
    ([sel, value]) => {
      const indicator = document.querySelector(`${sel} .mtrl-drawer__active-indicator`);
      if (!indicator) return false;
      return Number(getComputedStyle(indicator, "::after").opacity) === Number(value);
    },
    [selector, expected] as const,
  );
}

async function runDirection(page: Page, engine: string, direction: "ltr" | "rtl"): Promise<void> {
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on("pageerror", onError);
  try {
    for (const ripple of [true, false]) {
      await page.mouse.move(0, 0);
      await page.setContent(
        `<!doctype html><html data-theme="baseline"><body style="margin:0;direction:${direction}"></body></html>`,
      );
      await page.addStyleTag({ content: css });
      await page.evaluate(
        async ([source, useRipple]) => {
          const module = (await import(source)) as {
            createDrawer: (config?: Record<string, unknown>) => { element: HTMLElement };
          };
          const icon = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
          const drawer = module.createDrawer({
            variant: "standard",
            open: true,
            ripple: useRipple,
            headline: "Navigation",
            items: [
              { id: "home", label: "Home", icon, active: true },
              { id: "trips", label: "Trips", icon },
            ],
          });
          document.body.append(drawer.element);
        },
        [factorySource, ripple] as const,
      );

      for (const id of ["home", "trips"] as const) {
        const selector = `.mtrl-drawer__item[data-id="${id}"]`;
        const item = page.locator(selector);
        const readLayer = () =>
          page.evaluate((sel) => {
            const indicator = document.querySelector(`${sel} .mtrl-drawer__active-indicator`)!;
            return Number(getComputedStyle(indicator, "::after").opacity);
          }, selector);

        await page.mouse.move(0, 0);
        await waitForLayer(page, selector, 0);
        const rest = await readLayer();
        assert.equal(rest, 0, `${engine} ${direction} ripple=${ripple} ${id}: rest layer ${rest}, expected 0`);

        await item.hover();
        await waitForLayer(page, selector, 0.08);
        const hovered = await readLayer();
        assert.equal(hovered, 0.08, `${engine} ${direction} ripple=${ripple} ${id}: hover layer ${hovered}, expected 0.08`);

        await page.mouse.down();
        let held: { layer: number; wave: number | null };
        try {
          if (ripple) {
            held = await page.evaluate(async (sel) => {
              const row = document.querySelector(sel)!;
              const indicator = row.querySelector(".mtrl-drawer__active-indicator")!;
              const wave = row.querySelector(".mtrl-ripple-wave.active:not(.fade-out)");
              if (!wave) return { layer: Number(getComputedStyle(indicator, "::after").opacity), wave: null };
              await Promise.all(wave.getAnimations().map((animation) => animation.finished));
              return {
                layer: Number(getComputedStyle(indicator, "::after").opacity),
                wave: Number(getComputedStyle(wave).opacity),
              };
            }, selector);
          } else {
            await waitForLayer(page, selector, 0.1);
            held = await page.evaluate((sel) => {
              const row = document.querySelector(sel)!;
              const indicator = row.querySelector(".mtrl-drawer__active-indicator")!;
              const wave = row.querySelector(".mtrl-ripple-wave");
              return {
                layer: Number(getComputedStyle(indicator, "::after").opacity),
                wave: wave ? Number(getComputedStyle(wave).opacity) : null,
              };
            }, selector);
          }
        } finally {
          await page.mouse.up();
        }

        if (ripple) {
          assert.equal(
            held.layer,
            0,
            `${engine} ${direction} ripple=true ${id}: held indicator ::after painted ${held.layer} beneath the ripple wave (expected 0)`,
          );
          assert.equal(
            held.wave,
            0.1,
            `${engine} ${direction} ripple=true ${id}: held ripple wave opacity ${held.wave} (expected 0.1)`,
          );
          await page.waitForFunction(
            (sel) => {
              const row = document.querySelector(sel)!;
              const indicator = row.querySelector(".mtrl-drawer__active-indicator")!;
              return (
                !row.querySelector(".mtrl-ripple-wave") &&
                Number(getComputedStyle(indicator, "::after").opacity) === 0.08
              );
            },
            selector,
          );
        } else {
          assert.equal(
            held.layer,
            0.1,
            `${engine} ${direction} ripple=false ${id}: held indicator ::after opacity ${held.layer} (expected 0.1)`,
          );
          assert.equal(
            held.wave,
            null,
            `${engine} ${direction} ripple=false ${id}: unexpected ripple wave`,
          );
          await waitForLayer(page, selector, 0.08);
        }
        const released = await readLayer();
        console.log(
          `${engine} ${direction} ripple=${ripple} ${id}: rest=${rest} hover=${hovered} held=${held.layer}+${held.wave ?? 0} released=${released}`,
        );
      }
    }
    assert.deepEqual(errors, [], `${engine} ${direction}: page errors ${errors.join("; ")}`);
  } finally {
    page.off("pageerror", onError);
  }
}

const skipMissingWebkit = process.argv.includes("--skip-missing-webkit");
const chromium = await launchChromium({
  headless: true,
  viewport: { width: 800, height: 640 },
  deviceScaleFactor: 1,
});
const webkitBrowsers: Browser[] = [];
try {
  const chromiumBrowser = chromium.browser();
  assert(chromiumBrowser, "Chromium did not start");
  try {
    webkitBrowsers.push(await webkit.launch({ headless: true }));
  } catch (error) {
    if (!skipMissingWebkit) throw error;
    console.log("drawer pressed: WebKit not installed here, skipped by --skip-missing-webkit");
  }
  try {
    const chromiumPage = await chromium.newPage();
    try {
      await runDirection(chromiumPage, "chromium", "ltr");
      await runDirection(chromiumPage, "chromium", "rtl");
    } finally {
      await chromiumPage.close();
    }
    for (const browser of webkitBrowsers) {
      const page = await browser.newPage({ viewport: { width: 800, height: 640 }, deviceScaleFactor: 1 });
      try {
        await runDirection(page, "webkit", "ltr");
        await runDirection(page, "webkit", "rtl");
      } finally {
        await page.close();
      }
    }
  } finally {
    for (const browser of webkitBrowsers) await browser.close();
  }
} finally {
  await chromium.close();
  rmSync(scratch, { recursive: true, force: true });
}
