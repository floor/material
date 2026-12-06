#!/usr/bin/env bun
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { launchChromium } from "./browser-profile";
import { standaloneThemes, themeStyles } from "./style-manifest";

const browser = await launchChromium({ headless: true });
try {
  const page = await browser.newPage();
  let checked = 0;
  const check = async (label: string, attrs: Record<string, string>, nested = false, expected?: string) => {
    const { primary, tint } = await page.evaluate(({ attrs, nested }) => {
      const root = document.documentElement;
      const scope = nested ? document.body.firstElementChild! : root;
      for (const attr of ["data-theme", "data-theme-mode", "data-theme-contrast", "class"]) {
        root.removeAttribute(attr);
        scope.removeAttribute(attr);
      }
      for (const [name, value] of Object.entries(attrs)) scope.setAttribute(name, value);
      const style = getComputedStyle(scope);
      return {
        primary: style.getPropertyValue("--mtrl-sys-color-primary").trim().toLowerCase(),
        tint: style.getPropertyValue("--mtrl-sys-color-surface-tint").trim().toLowerCase(),
      };
    }, { attrs, nested });
    assert.ok(primary, `${label}: primary is defined`);
    if (expected) assert.equal(primary, expected, `${label}: baseline primary`);
    assert.equal(tint, primary, `${label}: surface tint follows primary`);
    checked++;
  };

  for (const theme of [...themeStyles, ...standaloneThemes]) {
    const standardSheet = await readFile(`dist/themes/${theme}.css`, "utf8");
    const contrastSheet = await readFile(`dist/themes/${theme}-contrast.css`, "utf8");
    await page.setContent("<main></main>");
    await page.addStyleTag({ content: standardSheet });
    await page.addStyleTag({ content: contrastSheet });
    for (const mode of ["light", "dark"] as const) {
      const attrs = { "data-theme": theme, "data-theme-mode": mode };
      await page.emulateMedia({ colorScheme: mode === "dark" ? "light" : "dark", contrast: "no-preference" });
      await check(`${theme}/${mode}`, attrs, true);
      for (const level of ["medium", "high"]) {
        await check(`${theme}/${mode}/${level}`, { ...attrs, "data-theme-contrast": level }, true);
      }
      await page.emulateMedia({ contrast: "more" });
      await check(`${theme}/${mode}/system contrast`, attrs, true);
    }
  }

  await page.setContent("<main></main>");
  await page.addStyleTag({ path: "dist/styles/base.css" });
  await page.addStyleTag({ path: "dist/styles/contrast.css" });
  for (const mode of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: mode, contrast: "no-preference" });
    await check(`unthemed root/${mode}`, {}, false, mode === "light" ? "#6750a4" : "#d0bcff");
    for (const level of ["medium", "high"]) {
      await check(`unthemed root/${mode}/${level}`, { "data-theme-contrast": level });
    }
    await page.emulateMedia({ contrast: "more" });
    await check(`unthemed root/${mode}/system contrast`, {});
  }
  await page.emulateMedia({ colorScheme: "light", contrast: "no-preference" });
  await check("manual dark root", { class: "dark-theme" }, false, "#d0bcff");
  await check("manual dark scope", { class: "dark-theme" }, true, "#d0bcff");

  console.log(`Surface tint follows primary in all ${checked} Chromium cases.`);
} finally {
  await browser.close();
}
