#!/usr/bin/env bun
/**
 * Drift check for #1086: basic dialog divider paints Outline and full-screen
 * dialog divider paints SurfaceVariant.
 *
 * Reference:
 * - M3 dialogs specs (https://m3.material.io/components/dialogs/specs, read 2026-12-06):
 *   md.comp.dialog.with-divider.divider.color = md.sys.color.outline
 *   md.comp.full-screen-dialog.with-divider.divider.color = md.sys.color.surface-variant
 * - Note: Compose at 08ec699d5ada44a374a61c892f3701e941916a0f has no DividerColor
 *   in DialogTokens.kt; dialogs use HorizontalDivider() -> DividerTokens.kt:25-26
 *   OutlineVariant. M3 is authoritative here.
 *
 * Build first (`bun run build`), then run `bun run scripts/check-drift-1086.ts`.
 */
import assert from "node:assert/strict";
import { webkit } from "playwright";
import { launchChromium } from "./browser-profile";

interface ProbeResult {
  basicFooterDivider: string;
  fullscreenFooterDivider: string;
  expectedOutline: string;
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
    #probe-outline { color: var(--mtrl-sys-color-outline); }
    #probe-surface-variant { color: var(--mtrl-sys-color-surface-variant); }
  </style>
</head>
<body>
  <div id="basic-host"></div>
  <div id="fullscreen-host"></div>
  <span id="probe-outline"></span>
  <span id="probe-surface-variant"></span>
  <script type="module">
    import createDialog from '/dist/components/dialog/index.js';
    const basic = createDialog({
      title: 'Basic dialog',
      content: 'Body copy.',
      divider: true,
      animation: 'none',
      buttons: [{ text: 'OK' }],
    });
    basic.open();

    const fs = createDialog({
      title: 'Full screen',
      content: 'Body copy.',
      size: 'fullscreen',
      divider: true,
      animation: 'none',
      buttons: [{ text: 'Save' }],
    });
    fs.open();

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
            const basicDivider = document.querySelector<HTMLElement>(".mtrl-dialog:not(.mtrl-dialog--fullscreen) .mtrl-dialog__footer-divider");
            const fsDivider = document.querySelector<HTMLElement>(".mtrl-dialog--fullscreen .mtrl-dialog__footer-divider");
            if (!basicDivider || !fsDivider) throw new Error("Dialog footer divider not found");
            return {
              basicFooterDivider: getComputedStyle(basicDivider).backgroundColor,
              fullscreenFooterDivider: getComputedStyle(fsDivider).backgroundColor,
              expectedOutline: getComputedStyle(document.querySelector("#probe-outline")!).color,
              expectedSurfaceVariant: getComputedStyle(document.querySelector("#probe-surface-variant")!).color,
            };
          });
          const label = `${engineName}/${dir}/${mode}`;
          try {
            assert.equal(
              result.basicFooterDivider,
              result.expectedOutline,
              `basic dialog divider (${result.basicFooterDivider}) != outline (${result.expectedOutline})`,
            );
            assert.equal(
              result.fullscreenFooterDivider,
              result.expectedSurfaceVariant,
              `fullscreen dialog divider (${result.fullscreenFooterDivider}) != surface-variant (${result.expectedSurfaceVariant})`,
            );
            console.log(`PASS ${label}: basic=${result.basicFooterDivider}, fullscreen=${result.fullscreenFooterDivider}`);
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
  console.error(`Failed #1086 check (${failures} failure(s)).`);
  process.exit(1);
}
console.log("Passed #1086 check (8/8).");
