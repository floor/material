// A mouse open of the date picker must not paint a focus ring on the initially
// focused day button (notably in WebKit, where programmatic .focus() on a
// button during a click matches :focus-visible), while a keyboard open (and
// subsequent keyboard navigation) must still show the 3dp secondary focus ring
// (https://m3.material.io/components/date-pickers/accessibility).
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

const repoRoot = resolve(import.meta.dir, "..");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, {
    loadPaths: [resolve(repoRoot, "src/styles")],
    style: "compressed",
    logger: Logger.silent,
  }).css;

let css: string;
let js: string;

test.beforeAll(async () => {
  css = [
    compile("themes/baseline"),
    compile("components/datepicker"),
    compile("utilities/ripple"),
  ].join("\n");

  const bundle = await Bun.build({
    entrypoints: ["datepicker-mouse-open-focus-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^datepicker-mouse-open-focus-entry\.ts$/ }, () => ({
          path: resolve(repoRoot, "datepicker-mouse-open-focus-entry.ts"),
        }));
        build.onLoad({ filter: /datepicker-mouse-open-focus-entry\.ts$/ }, () => ({
          contents: `
import { createDatePicker } from ${JSON.stringify(resolve(repoRoot, "src/components/datepicker/index.ts"))};
window.createDatePicker = createDatePicker;
`,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

const readFocusedRing = () => {
  const active = document.activeElement as HTMLElement | null;
  if (!active) return null;
  const own = getComputedStyle(active);
  const after = getComputedStyle(active, "::after");
  return {
    date: active.dataset.date ?? null,
    ownOutlineStyle: own.outlineStyle,
    ownOutlineWidth: own.outlineWidth,
    afterOutlineStyle: after.outlineStyle,
    afterOutlineWidth: after.outlineWidth,
  };
};

test("date picker mouse open shows no focus ring and keyboard open shows it", async ({ launchBrowser, browserName }) => {
  const browser = await launchBrowser();
  try {
    for (const variant of ["docked", "modal"] as const) {
      // 1. Mouse open: no focus ring; subsequent ArrowRight restores it.
      const mousePage = await browser.newPage({ reducedMotion: "reduce" });
      try {
        await mousePage.setContent(`<!doctype html><html lang="en" data-theme="baseline" data-theme-mode="light"><head><meta charset="utf-8"><style>body{margin:40px;}</style></head><body></body></html>`);
        await mousePage.addStyleTag({ content: css });
        await mousePage.addScriptTag({ content: js });
        await mousePage.evaluate((v) => {
          const w = window as unknown as {
            createDatePicker: (config: Record<string, unknown>) => { element: HTMLElement };
          };
          const picker = w.createDatePicker({ variant: v, value: new Date(2026, 5, 15) });
          document.body.append(picker.element);
        }, variant);

        await mousePage.locator(".mtrl-datepicker__trigger").click();
        await mousePage.locator(".mtrl-datepicker__calendar[open]").waitFor();
        const afterMouseOpen = await mousePage.evaluate(readFocusedRing);
        assert.ok(afterMouseOpen?.date, `${browserName}/${variant}: mouse open did not focus a day button`);
        assert.equal(afterMouseOpen.ownOutlineStyle, "none", `${browserName}/${variant}: mouse open painted element outline ${afterMouseOpen.ownOutlineStyle}`);
        assert.equal(afterMouseOpen.afterOutlineStyle, "none", `${browserName}/${variant}: mouse open painted focus ring ${afterMouseOpen.afterOutlineStyle} ${afterMouseOpen.afterOutlineWidth}`);

        await mousePage.keyboard.press("ArrowRight");
        const afterArrow = await mousePage.evaluate(readFocusedRing);
        assert.ok(afterArrow?.date && afterArrow.date !== afterMouseOpen.date, `${browserName}/${variant}: ArrowRight did not move day focus`);
        assert.equal(afterArrow.afterOutlineStyle, "solid", `${browserName}/${variant}: ArrowRight did not show focus ring`);
        assert.equal(afterArrow.afterOutlineWidth, "3px", `${browserName}/${variant}: ArrowRight focus ring width ${afterArrow.afterOutlineWidth} != 3px`);
      } finally {
        await mousePage.close();
      }

      // 2. Keyboard open: focus ring is shown immediately.
      const keyPage = await browser.newPage({ reducedMotion: "reduce" });
      try {
        await keyPage.setContent(`<!doctype html><html lang="en" data-theme="baseline" data-theme-mode="light"><head><meta charset="utf-8"><style>body{margin:40px;}</style></head><body></body></html>`);
        await keyPage.addStyleTag({ content: css });
        await keyPage.addScriptTag({ content: js });
        await keyPage.evaluate((v) => {
          const w = window as unknown as {
            createDatePicker: (config: Record<string, unknown>) => { element: HTMLElement };
          };
          const picker = w.createDatePicker({ variant: v, value: new Date(2026, 5, 15) });
          document.body.append(picker.element);
        }, variant);

        const trigger = keyPage.locator(".mtrl-datepicker__trigger");
        await trigger.focus();
        await keyPage.keyboard.press("Enter");
        await keyPage.locator(".mtrl-datepicker__calendar[open]").waitFor();
        const afterKeyOpen = await keyPage.evaluate(readFocusedRing);
        assert.ok(afterKeyOpen?.date, `${browserName}/${variant}: keyboard open did not focus a day button`);
        assert.equal(afterKeyOpen.afterOutlineStyle, "solid", `${browserName}/${variant}: keyboard open did not show focus ring`);
        assert.equal(afterKeyOpen.afterOutlineWidth, "3px", `${browserName}/${variant}: keyboard open focus ring width ${afterKeyOpen.afterOutlineWidth} != 3px`);
      } finally {
        await keyPage.close();
      }
    }
  } finally {
    await browser.close();
  }
});
