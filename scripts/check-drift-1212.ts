/**
 * Drift check for list divider colour (`list/divider-colour/standard/rest`,
 * `md.comp.list.divider.color = Outline`).
 *
 * Verifies `.mtrl-list__divider` paints `--mtrl-sys-color-outline` across
 * Chromium and WebKit, LTR and CSS-RTL (`style="direction: rtl"`), light and dark.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Page } from "playwright";
import * as sass from "sass";
import { launchChromium } from "./browser-profile";
import { baseStyles, componentStyles } from "./style-manifest";
import type createList from "../src/components/list";

const built = await Bun.build({
  entrypoints: [resolve("src/components/list/index.ts")],
  target: "browser",
});
assert(built.success, String(built.logs));
const entryDataUrl = `data:text/javascript;base64,${Buffer.from(await built.outputs[0]!.text()).toString("base64")}`;

const css = sass.compileString(
  [...baseStyles, componentStyles.list.source].map((s) => `@use "${s}";`).join("\n"),
  { loadPaths: [resolve("src/styles")], logger: sass.Logger.silent },
).css;

const checkPage = async (page: Page, engine: string, dir: "ltr" | "css-rtl", mode: "light" | "dark") => {
  const styleAttr = dir === "css-rtl" ? ' style="direction: rtl"' : "";
  await page.setContent(
    `<!doctype html><html data-theme="baseline" data-theme-mode="${mode}"${styleAttr}><head></head><body></body></html>`,
  );
  await page.addStyleTag({ content: css });
  const res = await page.evaluate(async (entry) => {
    const createListFn = (await import(entry)).default as typeof createList;
    const list = createListFn({
      items: [
        { id: "a", headline: "Item A" },
        { kind: "divider" },
        { id: "b", headline: "Item B" },
      ],
    });
    document.body.append(list.element);
    const divider = list.element.querySelector<HTMLElement>(".mtrl-list__divider")!;
    const probe = document.createElement("span");
    probe.style.color = "var(--mtrl-sys-color-outline)";
    document.body.append(probe);
    const expected = getComputedStyle(probe).color;
    const actual = getComputedStyle(divider).backgroundColor;
    probe.remove();
    list.destroy();
    return { actual, expected };
  }, entryDataUrl);
  const ok = res.actual === res.expected;
  console.log(`${ok ? "PASS" : "FAIL"} ${engine}/${dir}/${mode}: divider=${res.actual} expected=${res.expected}`);
  return ok ? null : `${engine}/${dir}/${mode}: divider=${res.actual} expected ${res.expected}`;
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
          const fail = await checkPage(page, engine, dir, mode);
          if (fail) failures.push(fail);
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
  console.error(`LIST DIVIDER DRIFT CHECK FAILED (${failures.length}/8):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log("LIST DIVIDER DRIFT CHECK PASSED (8/8: chromium + webkit, ltr + css-rtl, light + dark)");
