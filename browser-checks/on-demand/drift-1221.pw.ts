/**
 * Drift check for M3 button & split-button disabled label and icon colour
 * (m3.material.io/components/buttons/specs, snapshot 2026-11-19_06-20-01):
 * md.comp.button.{,elevated.,filled.,tonal.,outlined.,text.}disabled.{icon,label-text}.color
 * = OnSurface (38% opacity) — Compose uses OnSurfaceVariant (38%).
 *
 * Runs in Chromium and WebKit, LTR and CSS-only RTL (no dir attribute), light and dark.
 *
 * Converted from scripts/check-drift-1221.ts: its loop over Chromium and WebKit
 * is the project; it opened a page with options per case, so it takes
 * launchBrowser (the script called chromium.launch()).
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { engines, test } from "../fixtures";

const repoRoot = resolve(import.meta.dir, "../..");
let css: string;
let js: string;

const entrySource = `import * as mtrl from ${JSON.stringify(resolve(repoRoot, "src/index.ts"))}; window.mtrl = mtrl;`;

test.beforeAll(async () => {
  css = sass.compileString(`@use "main" as sheet;`, {
    loadPaths: [resolve(repoRoot, "src/styles"), repoRoot],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;

  const bundle = await Bun.build({
    entrypoints: ["drift-btn-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^drift-btn-entry\.ts$/ }, () => ({ path: resolve(repoRoot, "drift-btn-entry.ts") }));
        build.onLoad({ filter: /drift-btn-entry\.ts$/ }, () => ({ contents: entrySource, loader: "ts" }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

const icon = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h16v16H4z"/></svg>';

engines("chromium", "webkit");

test("button disabled drift #1221", async ({ launchBrowser, browserName }) => {
  const failures: string[] = [];
  let checks = 0;

  const browser = await launchBrowser();
  try {
    for (const dirMode of ["ltr", "css-rtl"] as const) {
      for (const themeMode of ["light", "dark"] as const) {
        const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
        await page.setContent(`<!doctype html><html data-theme="baseline" data-theme-mode="${themeMode}"><head><meta charset="utf-8"><style>${
          dirMode === "css-rtl" ? "body { direction: rtl; }" : ""
        }</style></head><body><div id="host"></div></body></html>`);
        await page.addStyleTag({ content: css });
        await page.addScriptTag({ content: js });

        const readings = await page.evaluate((svgIcon) => {
          const w = window as unknown as {
            mtrl: {
              createButton: (c: Record<string, unknown>) => { element: HTMLElement };
              createSplitButton: (c: Record<string, unknown>) => { element: HTMLElement };
            };
          };
          const host = document.getElementById("host")!;
          const probe = document.createElement("span");
          probe.style.color = "color-mix(in srgb, var(--mtrl-sys-color-on-surface) 38%, transparent)";
          host.append(probe);
          const expected = getComputedStyle(probe).color;

          const out: Array<{ name: string; labelColor: string; iconColor: string; expected: string }> = [];
          for (const variant of ["filled", "elevated", "tonal", "outlined", "text"] as const) {
            const btn = w.mtrl.createButton({ text: "Action", icon: svgIcon, variant, disabled: true });
            host.append(btn.element);
            const iconEl = btn.element.querySelector<HTMLElement>(".mtrl-button__icon")!;
            out.push({
              name: `button/${variant}`,
              labelColor: getComputedStyle(btn.element).color,
              iconColor: getComputedStyle(iconEl).color,
              expected,
            });
          }
          for (const variant of ["elevated", "filled", "outlined"] as const) {
            const sb = w.mtrl.createSplitButton({
              text: "Action",
              icon: svgIcon,
              variant,
              disabled: true,
              items: [{ id: "a", text: "One" }],
            });
            host.append(sb.element);
            const leading = sb.element.querySelector<HTMLElement>(".mtrl-split-button__leading")!;
            const iconEl = leading.querySelector<HTMLElement>(".mtrl-button__icon")!;
            out.push({
              name: `split-button/${variant}`,
              labelColor: getComputedStyle(leading).color,
              iconColor: getComputedStyle(iconEl).color,
              expected,
            });
          }
          return out;
        }, icon);

        for (const r of readings) {
          checks += 2;
          const prefix = `${browserName}/${dirMode}/${themeMode}/${r.name}`;
          if (r.labelColor !== r.expected) failures.push(`FAIL ${prefix} label: got ${r.labelColor}, want ${r.expected}`);
          else console.log(`PASS ${prefix} label: ${r.labelColor}`);
          if (r.iconColor !== r.expected) failures.push(`FAIL ${prefix} icon: got ${r.iconColor}, want ${r.expected}`);
          else console.log(`PASS ${prefix} icon: ${r.iconColor}`);
        }
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }

  if (failures.length > 0) {
    for (const f of failures.slice(0, 16)) console.error(f);
    if (failures.length > 16) console.error(`... and ${failures.length - 16} more`);
    throw new Error(`BUTTON DISABLED DRIFT CHECK FAILED (${failures.length}/${checks} failed)`);
  }
  console.log(`BUTTON DISABLED DRIFT CHECK PASSED (${checks}/${checks}: chromium + webkit, ltr + css-rtl, light + dark)`);
});
