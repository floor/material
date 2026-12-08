/**
 * Drift check for navigation-bar M3 tokens:
 *   - `navigation-bar/container-elevation` (`md.comp.nav-bar.container.elevation = Level2`)
 *   - `navigation-bar/label-colour/horizontal/selected` (`md.comp.nav-bar.item.active.label-text.color = Secondary`)
 *
 * Verifies across Chromium and WebKit, LTR and CSS-RTL (`style="direction: rtl"`), light and dark.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Page } from "playwright";
import * as sass from "sass";
import { launchChromium } from "./browser-profile";
import { baseStyles, componentStyles } from "./style-manifest";
import type createNavigationBar from "../src/components/navigation-bar";

const built = await Bun.build({
  entrypoints: [resolve("src/components/navigation-bar/index.ts")],
  target: "browser",
});
assert(built.success, String(built.logs));
const entryDataUrl = `data:text/javascript;base64,${Buffer.from(await built.outputs[0]!.text()).toString("base64")}`;

const css = sass.compileString(
  [...baseStyles, componentStyles["navigation-bar"].source].map((s) => `@use "${s}";`).join("\n"),
  { loadPaths: [resolve("src/styles")], logger: sass.Logger.silent },
).css;

const icon = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';

const checkPage = async (page: Page, engine: string, dir: "ltr" | "css-rtl", mode: "light" | "dark") => {
  await page.setViewportSize({ width: 700, height: 400 });
  const styleAttr = dir === "css-rtl" ? ' style="direction: rtl"' : "";
  await page.setContent(
    `<!doctype html><html data-theme="baseline" data-theme-mode="${mode}"${styleAttr}><head></head><body></body></html>`,
  );
  await page.addStyleTag({ content: css });
  const res = await page.evaluate(
    async ({ entry, icon }) => {
      const createBar = (await import(entry)).default as typeof createNavigationBar;
      const bar = createBar({
        layout: "horizontal",
        items: [
          { id: "home", label: "Home", icon, active: true },
          { id: "search", label: "Search", icon },
          { id: "library", label: "Library", icon },
        ],
      });
      document.body.append(bar.element);
      const label = bar.element.querySelector<HTMLElement>(".mtrl-navigation-bar__item--active .mtrl-navigation-bar__label")!;
      const probe = document.createElement("span");
      probe.style.color = "var(--mtrl-sys-color-secondary)";
      document.body.append(probe);
      const expectedSecondary = getComputedStyle(probe).color;
      const shadow = getComputedStyle(bar.element).boxShadow;
      const labelColor = getComputedStyle(label).color;
      probe.remove();
      bar.destroy();
      return { shadow, labelColor, expectedSecondary };
    },
    { entry: entryDataUrl, icon },
  );
  const fails: string[] = [];
  if (res.shadow === "none") {
    fails.push(`${engine}/${dir}/${mode}: container box-shadow=none (expected Level2 elevation)`);
  }
  if (res.labelColor !== res.expectedSecondary) {
    fails.push(`${engine}/${dir}/${mode}: horizontal active label=${res.labelColor} (expected Secondary ${res.expectedSecondary})`);
  }
  console.log(`${fails.length === 0 ? "PASS" : "FAIL"} ${engine}/${dir}/${mode}: shadow=${res.shadow === "none" ? "none" : "present"}, label=${res.labelColor} (want ${res.expectedSecondary})`);
  return fails;
};

const failures: string[] = [];
for (const engine of ["chromium", "webkit"] as const) {
  const handle =
    engine === "chromium"
      ? await launchChromium({ headless: true })
      : await webkit.launch({ headless: true });
  try {
    for (const dir of ["ltr", "css-rtl"] as const) {
      for (const mode of ["light", "dark"] as const) {
        const page =
          engine === "chromium"
            ? await (handle as Awaited<ReturnType<typeof launchChromium>>).newPage()
            : await (handle as Awaited<ReturnType<typeof webkit.launch>>).newPage();
        try {
          failures.push(...(await checkPage(page, engine, dir, mode)));
        } finally {
          await page.close();
        }
      }
    }
  } finally {
    await handle.close();
  }
}

if (failures.length > 0) {
  console.error(`NAV-BAR DRIFT CHECK FAILED (${failures.length}/16):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log("NAV-BAR DRIFT CHECK PASSED (16/16: chromium + webkit, ltr + css-rtl, light + dark)");
