/**
 * Drift check for navigation-bar M3 tokens:
 *   - `navigation-bar/container-elevation` (`md.comp.nav-bar.container.elevation = Level2`)
 *   - `navigation-bar/label-colour/horizontal/selected` (`md.comp.nav-bar.item.active.label-text.color = Secondary`)
 *
 * Verifies across Chromium and WebKit, LTR and CSS-RTL (`style="direction: rtl"`), light and dark.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { baseStyles, componentStyles } from "../../scripts/style-manifest";
import type createNavigationBar from "../../src/components/navigation-bar";
import { engines, test, type Browser, type BrowserContext, type Page } from "../fixtures";

const icon = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';

let entryDataUrl: string;
let css: string;

engines("chromium", "webkit");

test.beforeAll(async () => {
  const built = await Bun.build({
    entrypoints: [resolve("src/components/navigation-bar/index.ts")],
    target: "browser",
  });
  assert(built.success, String(built.logs));
  entryDataUrl = `data:text/javascript;base64,${Buffer.from(await built.outputs[0]!.text()).toString("base64")}`;

  css = sass.compileString(
    [...baseStyles, componentStyles["navigation-bar"].source].map((s) => `@use "${s}";`).join("\n"),
    { loadPaths: [resolve("src/styles")], logger: sass.Logger.silent },
  ).css;
});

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
      const probe = document.createElement("span");
      probe.style.color = "var(--mtrl-sys-color-secondary)";
      document.body.append(probe);
      const expectedSecondary = getComputedStyle(probe).color;
      probe.remove();

      const measureLayout = (itemLayout: "horizontal" | "vertical") => {
        const bar = createBar({
          itemLayout,
          items: [
            { id: "home", label: "Home", icon, active: true },
            { id: "search", label: "Search", icon },
            { id: "library", label: "Library", icon },
          ],
        });
        document.body.append(bar.element);
        const active = bar.element.querySelector<HTMLElement>(".mtrl-navigation-bar__item--active")!;
        const iconEl = active.querySelector<HTMLElement>(".mtrl-navigation-bar__icon")!;
        const label = active.querySelector<HTMLElement>(".mtrl-navigation-bar__label")!;
        const iconRect = iconEl.getBoundingClientRect();
        const labelRect = label.getBoundingClientRect();
        const shadow = getComputedStyle(bar.element).boxShadow;
        const labelColor = getComputedStyle(label).color;
        bar.destroy();
        return {
          itemLayout,
          shadow,
          labelColor,
          iconCenterY: Math.round((iconRect.top + iconRect.bottom) / 2),
          labelCenterY: Math.round((labelRect.top + labelRect.bottom) / 2),
          labelTop: Math.round(labelRect.top),
          iconBottom: Math.round(iconRect.bottom),
        };
      };

      const horizontal = measureLayout("horizontal");
      const vertical = measureLayout("vertical");
      return { expectedSecondary, horizontal, vertical };
    },
    { entry: entryDataUrl, icon },
  );
  const fails: string[] = [];
  for (const m of [res.horizontal, res.vertical]) {
    if (m.shadow === "none") {
      fails.push(`${engine}/${dir}/${mode}/${m.itemLayout}: container box-shadow=none (expected Level2 elevation)`);
    }
    if (m.labelColor !== res.expectedSecondary) {
      fails.push(`${engine}/${dir}/${mode}/${m.itemLayout}: active label=${m.labelColor} (expected Secondary ${res.expectedSecondary})`);
    }
  }
  if (Math.abs(res.horizontal.labelCenterY - res.horizontal.iconCenterY) > 4) {
    fails.push(`${engine}/${dir}/${mode}: horizontal layout did not align label beside icon (iconCenterY=${res.horizontal.iconCenterY}, labelCenterY=${res.horizontal.labelCenterY})`);
  }
  if (res.vertical.labelTop < res.vertical.iconBottom - 1) {
    fails.push(`${engine}/${dir}/${mode}: vertical layout did not place label below icon (iconBottom=${res.vertical.iconBottom}, labelTop=${res.vertical.labelTop})`);
  }
  if (res.horizontal.labelCenterY === res.vertical.labelCenterY) {
    fails.push(`${engine}/${dir}/${mode}: horizontal and vertical label Y positions did not differ (${res.horizontal.labelCenterY})`);
  }
  console.log(
    `${fails.length === 0 ? "PASS" : "FAIL"} ${engine}/${dir}/${mode}: ` +
    `horiz(shadow=${res.horizontal.shadow === "none" ? "none" : "present"}, label=${res.horizontal.labelColor}, labelY=${res.horizontal.labelCenterY} vs iconY=${res.horizontal.iconCenterY}) ` +
    `vert(shadow=${res.vertical.shadow === "none" ? "none" : "present"}, label=${res.vertical.labelColor}, labelTop=${res.vertical.labelTop} >= iconBottom=${res.vertical.iconBottom})`,
  );
  return fails;
};

test("drift 1215 nav bar tokens", async ({ launch, browserName: engine }) => {
  const failures: string[] = [];
  const handle = await launch({ headless: true });
  try {
    for (const dir of ["ltr", "css-rtl"] as const) {
      for (const mode of ["light", "dark"] as const) {
        const page =
          engine === "chromium"
            ? await (handle as BrowserContext).newPage()
            : await (handle as Browser).newPage();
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
  if (failures.length > 0) {
    console.error(`NAV-BAR DRIFT CHECK FAILED (${failures.length} failure(s)):`);
    for (const f of failures) console.error(`  - ${f}`);
    throw new Error(`NAV-BAR DRIFT CHECK FAILED (${failures.length} failure(s)):\n${failures.map(f => `  - ${f}`).join("\n")}`);
  }
  console.log(`NAV-BAR DRIFT CHECK PASSED (${engine}: horizontal + vertical, ltr + css-rtl, light + dark)`);
});
