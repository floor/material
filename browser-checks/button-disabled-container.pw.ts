// Disabled outlined (default and selected toggle) and disabled text buttons
// paint the Material 3 on-surface 10% disabled container fill
// (md.comp.button.outlined.disabled.container.opacity,
// md.comp.button.outlined.selected.disabled.container.color,
// md.comp.button.text.disabled.container.color,
// md.comp.button.text.disabled.container.opacity), while resting outlined and
// text buttons keep a transparent container.
//
// Converted from scripts/check-button-disabled-container.ts.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { engines, test, type Browser, type BrowserContext } from "./fixtures";

// The script ran its Chromium checks, then its WebKit checks.
engines("chromium", "webkit");

const repoRoot = resolve(import.meta.dir, "..");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, {
    loadPaths: [resolve(repoRoot, "src/styles")],
    style: "expanded",
  }).css;

let css: string;
let js: string;

test.beforeAll(async () => {
  css = [
    compile("themes/baseline"),
    compile("components/button"),
    compile("components/split-button"),
  ].join("\n");

  const bundle = await Bun.build({
    entrypoints: ["button-disabled-container-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^button-disabled-container-entry\.ts$/ }, () => ({
          path: resolve(repoRoot, "button-disabled-container-entry.ts"),
        }));
        build.onLoad({ filter: /button-disabled-container-entry\.ts$/ }, () => ({
          contents: `
import { createButton } from ${JSON.stringify(resolve(repoRoot, "src/components/button/index.ts"))};
import { createSplitButton } from ${JSON.stringify(resolve(repoRoot, "src/components/split-button/index.ts"))};
window.createButton = createButton;
window.createSplitButton = createSplitButton;
`,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

const run = async (target: Browser | BrowserContext, engine: string): Promise<void> => {
  for (const mode of ["light", "dark"] as const) {
    const page = await target.newPage();
    try {
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.setContent(`<!doctype html><html lang="en" data-theme="baseline" data-theme-mode="${mode}"><head><meta charset="utf-8"></head><body></body></html>`);
      await page.addStyleTag({ content: css });
      await page.addScriptTag({ content: js });

      const measured = await page.evaluate(() => {
        const w = window as unknown as {
          createButton: (config: Record<string, unknown>) => { element: HTMLElement };
          createSplitButton: (config: Record<string, unknown>) => { element: HTMLElement };
        };
        const probe = document.createElement("span");
        probe.style.backgroundColor = "color-mix(in srgb, var(--mtrl-sys-color-on-surface) 10%, transparent)";
        document.body.append(probe);
        const expected = getComputedStyle(probe).backgroundColor;

        const outlinedRest = w.createButton({ text: "Outlined", variant: "outlined" });
        const outlinedDisabled = w.createButton({ text: "Outlined", variant: "outlined", disabled: true });
        const outlinedSelectedDisabled = w.createButton({
          text: "Outlined", variant: "outlined", toggle: true, selected: true, disabled: true,
        });
        const textRest = w.createButton({ text: "Text", variant: "text" });
        const textDisabled = w.createButton({ text: "Text", variant: "text", disabled: true });
        const splitOutlinedRest = w.createSplitButton({
          text: "Split", variant: "outlined", items: [{ id: "a", text: "One" }],
        });
        const splitOutlinedDisabled = w.createSplitButton({
          text: "Split", variant: "outlined", disabled: true, items: [{ id: "a", text: "One" }],
        });
        document.body.append(
          outlinedRest.element,
          outlinedDisabled.element,
          outlinedSelectedDisabled.element,
          textRest.element,
          textDisabled.element,
          splitOutlinedRest.element,
          splitOutlinedDisabled.element,
        );

        const bg = (el: HTMLElement) => getComputedStyle(el).backgroundColor;
        const splitRestLeading = splitOutlinedRest.element.querySelector<HTMLElement>(".mtrl-split-button__leading")!;
        const splitDisabledLeading = splitOutlinedDisabled.element.querySelector<HTMLElement>(".mtrl-split-button__leading")!;
        return {
          expected,
          outlinedRest: bg(outlinedRest.element),
          outlinedDisabled: bg(outlinedDisabled.element),
          outlinedSelectedDisabled: bg(outlinedSelectedDisabled.element),
          textRest: bg(textRest.element),
          textDisabled: bg(textDisabled.element),
          splitOutlinedRest: bg(splitRestLeading),
          splitOutlinedDisabled: bg(splitDisabledLeading),
        };
      });

      console.log(JSON.stringify({ engine, mode, ...measured, errors }));
      assert.deepEqual(errors, [], `${engine}/${mode}: unexpected page errors`);
      assert.equal(measured.outlinedRest, "rgba(0, 0, 0, 0)", `${engine}/${mode}: resting outlined button should be transparent`);
      assert.equal(measured.textRest, "rgba(0, 0, 0, 0)", `${engine}/${mode}: resting text button should be transparent`);
      assert.equal(measured.splitOutlinedRest, "rgba(0, 0, 0, 0)", `${engine}/${mode}: resting outlined split-button should be transparent`);
      assert.equal(measured.outlinedDisabled, measured.expected, `${engine}/${mode}: disabled outlined button should paint on-surface 10% (${measured.expected}), got ${measured.outlinedDisabled}`);
      assert.equal(measured.outlinedSelectedDisabled, measured.expected, `${engine}/${mode}: disabled selected toggle outlined button should paint on-surface 10% (${measured.expected}), got ${measured.outlinedSelectedDisabled}`);
      assert.equal(measured.textDisabled, measured.expected, `${engine}/${mode}: disabled text button should paint on-surface 10% (${measured.expected}), got ${measured.textDisabled}`);
      assert.equal(measured.splitOutlinedDisabled, measured.expected, `${engine}/${mode}: disabled outlined split-button should paint on-surface 10% (${measured.expected}), got ${measured.splitOutlinedDisabled}`);
    } finally {
      await page.close();
    }
  }
};

test("button disabled container", async ({ launch, browserName }) => {
  if (browserName === "chromium") {
    const chromiumContext = await launch();
    try {
      await run(chromiumContext, "chromium");
    } finally {
      await chromiumContext.close();
    }
  }

  if (browserName === "webkit") {
    // package.json runs the script without --skip-missing-webkit.
    const skipMissingWebkit = false;
    let webkitBrowser: Browser | null = null;
    try {
      webkitBrowser = (await launch()) as Browser;
    } catch (error) {
      if (!skipMissingWebkit) throw error;
      console.log("button-disabled-container: WebKit not installed here, skipped by --skip-missing-webkit");
    }
    if (webkitBrowser) {
      try {
        await run(webkitBrowser, "webkit");
      } finally {
        await webkitBrowser.close();
      }
    }
  }

  console.log("Button disabled container check passed.");
});
