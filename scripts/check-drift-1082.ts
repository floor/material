#!/usr/bin/env bun
/**
 * Drift check for #1082: the slider's inactive stop indicator paints OnSecondaryContainer.
 *
 * Reference:
 * - Compose Material 3 at 08ec699d5ada44a374a61c892f3701e941916a0f:
 *   SliderTokens.kt:88-89 StopIndicatorColor = ColorSchemeKeyTokens.OnSecondaryContainer
 *   SliderTokens.kt:70-71 InactiveStopIndicatorContainerColor = ColorSchemeKeyTokens.OnSecondaryContainer
 *   SliderTokens.kt:52-53 DisabledInactiveStopIndicatorContainerColor = ColorSchemeKeyTokens.OnSurface
 * - M3 sliders specs (https://m3.material.io/components/sliders/specs, read 2026-12-06):
 *   md.comp.slider.stop-indicator.color = md.sys.color.on-secondary-container
 *
 * Build first (`bun run build`), then run `bun run scripts/check-drift-1082.ts`.
 */
import assert from "node:assert/strict";
import { webkit } from "playwright";
import { launchChromium } from "./browser-profile";

interface ProbeResult {
  dotBackground: string;
  expectedOnSecondaryContainer: string;
  disabledDotBackground: string;
  disabledDotOpacity: string;
  expectedOnSurface: string;
}

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/dist/")) {
      return new Response(Bun.file(`.${url.pathname}`));
    }
    const dir = url.searchParams.get("dir") === "css-rtl" ? "rtl" : "ltr";
    const mode = url.searchParams.get("mode") === "dark" ? "dark" : "light";
    const dirStyle = dir === "rtl" ? "direction: rtl;" : "";
    return new Response(
      `<!doctype html>
<html data-theme="baseline" data-theme-mode="${mode}">
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="/dist/styles.css">
  <style>
    body { margin: 0; padding: 24px; ${dirStyle} }
    #host { width: 320px; }
    #probe-on-secondary-container { color: var(--mtrl-sys-color-on-secondary-container); }
    #probe-on-surface { color: var(--mtrl-sys-color-on-surface); }
  </style>
</head>
<body>
  <div id="host"></div>
  <div id="disabled-host"></div>
  <span id="probe-on-secondary-container"></span>
  <span id="probe-on-surface"></span>
  <script type="module">
    import createSlider from '/dist/components/slider/index.js';
    const enabled = createSlider({ value: 40, ariaLabel: 'Volume' });
    document.querySelector('#host').append(enabled.element);
    const disabled = createSlider({ value: 40, disabled: true, ariaLabel: 'Muted' });
    document.querySelector('#disabled-host').append(disabled.element);
    window.__ready = true;
  </script>
</body>
</html>`,
      { headers: { "Content-Type": "text/html" } },
    );
  },
});

const engines = ["chromium", "webkit"] as const;
const dirs = ["ltr", "css-rtl"] as const;
const modes = ["light", "dark"] as const;

let failures = 0;

try {
  for (const engineName of engines) {
    const context = engineName === "chromium" ? await launchChromium({ headless: true }) : null;
    const browser = context?.browser() ?? (await webkit.launch({ headless: true }));
    try {
      const page = await browser.newPage({ viewport: { width: 600, height: 300 } });
      for (const dir of dirs) {
        for (const mode of modes) {
          await page.goto(`http://127.0.0.1:${server.port}/?dir=${dir}&mode=${mode}`);
          await page.waitForFunction(() => (window as Window & { __ready?: boolean }).__ready === true);
          const result = await page.evaluate((): ProbeResult => {
            // The stop at the end of the inactive track. The active track has a
            // stop of its own, on-primary, which comes first in the DOM.
            const inactiveStop = ".mtrl-slider__dot:not([hidden], .mtrl-slider__dot--active)";
            const dot = document.querySelector<HTMLElement>(`#host ${inactiveStop}`);
            const disabledDot = document.querySelector<HTMLElement>(`#disabled-host ${inactiveStop}`);
            if (!dot || !disabledDot) throw new Error("Visible slider stop indicator dot not found");
            const onSecondaryContainer = getComputedStyle(document.querySelector("#probe-on-secondary-container")!).color;
            const onSurface = getComputedStyle(document.querySelector("#probe-on-surface")!).color;
            return {
              dotBackground: getComputedStyle(dot).backgroundColor,
              expectedOnSecondaryContainer: onSecondaryContainer,
              disabledDotBackground: getComputedStyle(disabledDot).backgroundColor,
              disabledDotOpacity: getComputedStyle(disabledDot).opacity,
              expectedOnSurface: onSurface,
            };
          });
          const label = `${engineName}/${dir}/${mode}`;
          try {
            assert.equal(
              result.dotBackground,
              result.expectedOnSecondaryContainer,
              `enabled dot background (${result.dotBackground}) != on-secondary-container (${result.expectedOnSecondaryContainer})`,
            );
            assert.equal(
              result.disabledDotBackground,
              result.expectedOnSurface,
              `disabled dot background (${result.disabledDotBackground}) != on-surface (${result.expectedOnSurface})`,
            );
            assert.equal(Number(result.disabledDotOpacity), 0.38, `disabled dot opacity (${result.disabledDotOpacity}) != 0.38`);
            console.log(`PASS ${label}: dot=${result.dotBackground}, disabled=${result.disabledDotBackground} @ ${result.disabledDotOpacity}`);
          } catch (error) {
            failures += 1;
            console.error(`FAIL ${label}: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
      }
      await page.close();
    } finally {
      await context?.close();
      await browser.close();
    }
  }
} finally {
  server.stop(true);
}

if (failures > 0) {
  console.error(`Failed #1082 check (${failures} failure(s)).`);
  process.exit(1);
}
console.log("Passed #1082 check (8/8).");
