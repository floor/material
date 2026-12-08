#!/usr/bin/env bun
/**
 * Drift check for #1096: search bar and search view containers paint Level 3 elevation.
 *
 * Reference:
 * - M3 search specs (https://m3.material.io/components/search/specs, read 2026-12-06):
 *   md.comp.search-bar.container.elevation = md.sys.elevation.level3 (6dp)
 *   md.comp.search-view.container.elevation = md.sys.elevation.level3 (6dp)
 * - Compose Material 3 at 08ec699d5ada44a374a61c892f3701e941916a0f:
 *   SearchBarTokens.kt:101-102 ContainerElevation = ElevationTokens.Level3
 *   SearchViewTokens.kt:80-81 ContainerElevation = ElevationTokens.Level3
 *
 * Build first (`bun run build`), then run `bun run scripts/check-drift-1096.ts`.
 */
import assert from "node:assert/strict";
import { webkit } from "playwright";
import { launchChromium } from "./browser-profile";

interface ProbeResult {
  barShadow: string;
  dockedViewShadow: string;
  fullscreenViewShadow: string;
  expectedLevel3: string;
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
    #bar-host, #docked-host, #fullscreen-host { width: 420px; }
    #probe-level3 { box-shadow: 0px 1px 3px rgba(0, 0, 0, 0.3), 0px 4px 8px 3px rgba(0, 0, 0, 0.15); }
  </style>
</head>
<body>
  <div id="bar-host"></div>
  <div id="docked-host"></div>
  <div id="fullscreen-host"></div>
  <div id="probe-level3"></div>
  <script type="module">
    import createSearch from '/dist/components/search/index.js';
    const bar = createSearch({ variant: 'contained', viewMode: 'docked', placeholder: 'Search' });
    document.querySelector('#bar-host').append(bar.element);

    const docked = createSearch({ variant: 'divided', viewMode: 'docked', placeholder: 'Search', suggestions: [{ text: 'Alpha' }] });
    document.querySelector('#docked-host').append(docked.element);
    docked.expand();

    const fs = createSearch({ variant: 'divided', viewMode: 'fullscreen', placeholder: 'Search', suggestions: [{ text: 'Alpha' }] });
    document.querySelector('#fullscreen-host').append(fs.element);
    fs.expand();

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
      const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
      for (const dir of dirs) {
        for (const mode of modes) {
          await page.goto(`http://127.0.0.1:${server.port}/?dir=${dir}&mode=${mode}`);
          await page.waitForFunction(() => (window as Window & { __ready?: boolean }).__ready === true);
          const result = await page.evaluate((): ProbeResult => {
            const bar = document.querySelector<HTMLElement>("#bar-host .mtrl-search__container");
            const dockedSurface = document.querySelector<HTMLElement>("#docked-host .mtrl-search__surface");
            const fsSurface = document.querySelector<HTMLElement>("#fullscreen-host .mtrl-search__surface");
            if (!bar || !dockedSurface || !fsSurface) throw new Error("Search elements not found");
            return {
              barShadow: getComputedStyle(bar).boxShadow,
              dockedViewShadow: getComputedStyle(dockedSurface).boxShadow,
              fullscreenViewShadow: getComputedStyle(fsSurface).boxShadow,
              expectedLevel3: getComputedStyle(document.querySelector("#probe-level3")!).boxShadow,
            };
          });
          const label = `${engineName}/${dir}/${mode}`;
          try {
            assert.equal(result.barShadow, result.expectedLevel3, `bar shadow (${result.barShadow}) != Level3 (${result.expectedLevel3})`);
            assert.equal(result.dockedViewShadow, result.expectedLevel3, `docked view shadow (${result.dockedViewShadow}) != Level3 (${result.expectedLevel3})`);
            assert.equal(result.fullscreenViewShadow, result.expectedLevel3, `fullscreen view shadow (${result.fullscreenViewShadow}) != Level3 (${result.expectedLevel3})`);
            console.log(`PASS ${label}: level3=${result.barShadow}`);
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
  console.error(`Failed #1096 check (${failures} failure(s)).`);
  process.exit(1);
}
console.log("Passed #1096 check (8/8).");
