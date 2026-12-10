#!/usr/bin/env bun
/**
 * Drift check for #1054: input chip close target is at least 48px tall while
 * the painted chip stays 32px tall and the close glyph stays 8px from the end edge.
 *
 * Reference:
 * - M3 chips specs (https://m3.material.io/components/chips/specs, Input chip measurements,
 *   read 2026-12-06): close icon target is 48dp minimum; container height is 32dp;
 *   trailing icon is 18dp, 8dp from the end edge.
 * - Compose Material 3 at 08ec699d5ada44a374a61c892f3701e941916a0f:
 *   InputChipTokens.kt:158 ContainerHeight = 32.0.dp, L176 TrailingIconSize = 18.0.dp;
 *   minimumInteractiveComponentSize (48dp) is layout-only and does not inflate the
 *   32dp painted chip box or shift glyph distances.
 *
 * Build first (`bun run build`), then run `bun run scripts/check-drift-1054.ts`.
 */
import assert from "node:assert/strict";
import { webkit } from "playwright";
import { launchChromium } from "./browser-profile";

interface ProbeResult {
  chipHeight: number;
  hitHeight: number;
  hitWidth: number;
  beforeWidth: number;
  glyphEndInset: number;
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
    const dirStyle = dir === "rtl" ? "direction: rtl;" : "";
    return new Response(
      `<!doctype html>
<html data-theme="baseline" data-theme-mode="light">
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="/dist/styles.css">
  <style>
    body { margin: 0; padding: 48px; ${dirStyle} }
    #host { display: inline-flex; }
  </style>
</head>
<body>
  <div id="host"></div>
  <script type="module">
    import { createInputChip } from '/dist/components/chips/index.js';
    const chip = createInputChip({ label: 'Alex', removable: true });
    document.querySelector('#host').append(chip.element);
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

let failures = 0;

try {
  for (const engineName of engines) {
    const context = engineName === "chromium" ? await launchChromium({ headless: true }) : null;
    const browser = context?.browser() ?? (await webkit.launch({ headless: true }));
    try {
      const page = await browser.newPage({ viewport: { width: 600, height: 300 } });
      for (const dir of dirs) {
        await page.goto(`http://127.0.0.1:${server.port}/?dir=${dir}`);
        await page.waitForFunction(() => (window as Window & { __ready?: boolean }).__ready === true);
        const result = await page.evaluate((isRtl): ProbeResult => {
          const chip = document.querySelector<HTMLElement>(".mtrl-chip");
          const remove = document.querySelector<HTMLElement>(".mtrl-chip__remove");
          const glyph = document.querySelector<SVGElement>(".mtrl-chip__remove svg");
          if (!chip || !remove || !glyph) throw new Error("Input chip remove elements not found");
          const chipRect = chip.getBoundingClientRect();
          const removeRect = remove.getBoundingClientRect();
          const glyphRect = glyph.getBoundingClientRect();
          const x = removeRect.x + removeRect.width / 2;
          const y = removeRect.y + removeRect.height / 2;
          const beforeStyle = getComputedStyle(remove, "::before");
          const beforeWidth = Math.round(parseFloat(beforeStyle.width) * 100) / 100;
          const halves = [-1, 1].map((direction) => {
            let pixels = 0;
            while (remove.contains(document.elementFromPoint(x, y + direction * (pixels + 0.5)))) {
              pixels += 1;
            }
            return pixels;
          });
          let leftPx = 0;
          while (remove.contains(document.elementFromPoint(x - leftPx - 0.5, y))) leftPx += 1;
          let rightPx = 0;
          while (remove.contains(document.elementFromPoint(x + rightPx + 0.5, y))) rightPx += 1;
          const glyphEndInset = isRtl
            ? Math.round((glyphRect.left - chipRect.left) * 100) / 100
            : Math.round((chipRect.right - glyphRect.right) * 100) / 100;
          return {
            chipHeight: Math.round(chipRect.height * 100) / 100,
            hitHeight: 2 * Math.min(...halves),
            hitWidth: leftPx + rightPx,
            beforeWidth,
            glyphEndInset,
          };
        }, dir === "css-rtl");
        const label = `${engineName}/${dir}`;
        try {
          assert.equal(result.chipHeight, 32, `painted chip height (${result.chipHeight}px) != 32px`);
          assert.equal(result.glyphEndInset, 8, `close glyph end inset (${result.glyphEndInset}px) != 8px`);
          assert.ok(result.hitHeight >= 48, `close target hit height (${result.hitHeight}px) < 48px`);
          // Moving the 8dp label-to-icon padding into the remove button widens the close
          // target from 26px to 34px without altering painted geometry or the 8dp chip gap
          // (remaining 34px vs 48dp horizontal gap is tracked in #1343).
          assert.ok(result.beforeWidth >= 34, `close target ::before width (${result.beforeWidth}px) < 34px`);
          assert.ok(result.hitWidth >= 34, `close target hit width (${result.hitWidth}px) < 34px`);
          console.log(`PASS ${label}: hitWidth=${result.hitWidth}px (::before ${result.beforeWidth}px; 34px vs 48dp tracked in #1343), hitHeight=${result.hitHeight}px, chipHeight=${result.chipHeight}px, glyphEndInset=${result.glyphEndInset}px`);
        } catch (error) {
          failures += 1;
          console.error(`FAIL ${label}: ${error instanceof Error ? error.message : String(error)}`);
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
  console.error(`Failed #1054 check (${failures} failure(s)).`);
  process.exit(1);
}
console.log("Passed #1054 check (4/4).");
