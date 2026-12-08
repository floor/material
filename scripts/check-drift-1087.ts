#!/usr/bin/env bun
/**
 * Drift check for #1087: primary and secondary tab dividers paint SurfaceVariant.
 *
 * Reference:
 * - M3 tabs specs (https://m3.material.io/components/tabs/specs, read 2026-12-06):
 *   md.comp.primary-navigation-tab.divider.color = md.sys.color.surface-variant
 *   md.comp.secondary-navigation-tab.divider.color = md.sys.color.surface-variant
 * - Note: Compose at 08ec699d5ada44a374a61c892f3701e941916a0f has no DividerColor
 *   in PrimaryNavigationTabTokens.kt / SecondaryNavigationTabTokens.kt; TabRow.kt
 *   uses HorizontalDivider() -> DividerTokens.kt:25-26 OutlineVariant. The M3 table
 *   is authoritative here.
 *
 * Build first (`bun run build`), then run `bun run scripts/check-drift-1087.ts`.
 */
import assert from "node:assert/strict";
import { webkit } from "playwright";
import { launchChromium } from "./browser-profile";

interface ProbeResult {
  primaryDivider: string;
  secondaryDivider: string;
  expectedSurfaceVariant: string;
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
    #primary, #secondary { width: 480px; margin-bottom: 24px; }
    #probe-surface-variant { color: var(--mtrl-sys-color-surface-variant); }
  </style>
</head>
<body>
  <div id="primary"></div>
  <div id="secondary"></div>
  <span id="probe-surface-variant"></span>
  <script type="module">
    import createTabs from '/dist/components/tabs/index.js';
    const primary = createTabs({
      variant: 'primary',
      tabs: [{ text: 'Flights', state: 'active' }, { text: 'Trips' }, { text: 'Explore' }],
    });
    document.querySelector('#primary').append(primary.element);
    const secondary = createTabs({
      variant: 'secondary',
      tabs: [{ text: 'Overview', state: 'active' }, { text: 'Specs' }, { text: 'Guidelines' }],
    });
    document.querySelector('#secondary').append(secondary.element);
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
      const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
      for (const dir of dirs) {
        for (const mode of modes) {
          await page.goto(`http://127.0.0.1:${server.port}/?dir=${dir}&mode=${mode}`);
          await page.waitForFunction(() => (window as Window & { __ready?: boolean }).__ready === true);
          const result = await page.evaluate((): ProbeResult => {
            const pDiv = document.querySelector<HTMLElement>("#primary .mtrl-tabs__divider");
            const sDiv = document.querySelector<HTMLElement>("#secondary .mtrl-tabs__divider");
            if (!pDiv || !sDiv) throw new Error("Tab divider element not found");
            const surfaceVariant = getComputedStyle(document.querySelector("#probe-surface-variant")!).color;
            return {
              primaryDivider: getComputedStyle(pDiv).backgroundColor,
              secondaryDivider: getComputedStyle(sDiv).backgroundColor,
              expectedSurfaceVariant: surfaceVariant,
            };
          });
          const label = `${engineName}/${dir}/${mode}`;
          try {
            assert.equal(
              result.primaryDivider,
              result.expectedSurfaceVariant,
              `primary divider (${result.primaryDivider}) != surface-variant (${result.expectedSurfaceVariant})`,
            );
            assert.equal(
              result.secondaryDivider,
              result.expectedSurfaceVariant,
              `secondary divider (${result.secondaryDivider}) != surface-variant (${result.expectedSurfaceVariant})`,
            );
            console.log(`PASS ${label}: primary=${result.primaryDivider}, secondary=${result.secondaryDivider}`);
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
  console.error(`Failed #1087 check (${failures} failure(s)).`);
  process.exit(1);
}
console.log("Passed #1087 check (8/8).");
