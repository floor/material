import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Browser, type BrowserContext } from "playwright";
import * as sass from "sass";
import type createTextField from "../src/components/text-field";
import { launchChromium } from "./browser-profile";
import { settle } from "./browser-settle";
import { baseStyles, componentStyles } from "./style-manifest";

type TextFieldWindow = Window & {
  core: { createTextField: typeof createTextField };
  field?: ReturnType<typeof createTextField>;
};

const built = await Bun.build({
  entrypoints: [resolve("src/components/text-field/index.ts")],
  target: "browser",
});
assert(built.success, String(built.logs));
const entryDataUrl = `data:text/javascript;base64,${Buffer.from(await built.outputs[0].text()).toString("base64")}`;

const css = sass.compileString(
  [...baseStyles, componentStyles["text-field"].source].map(s => `@use "${s}";`)
    .concat('@use "compat/3.16" as compatibility;')
    .join("\n"),
  { loadPaths: [resolve("src/styles")], logger: sass.Logger.silent },
).css;

const near = (actual: number, expected: number, tol = 0.25) => Math.abs(actual - expected) <= tol;

async function run(browser: Browser | BrowserContext, engine: string) {
  const page = await browser.newPage();
  await page.setViewportSize({ width: 800, height: 600 });
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setContent(`<!doctype html><html data-theme="baseline" data-theme-mode="light"><body style="padding:32px"></body></html>`);
    await page.addStyleTag({ content: css });
    await page.evaluate(async entry => {
      (window as unknown as TextFieldWindow).core = { createTextField: (await import(entry)).default };
    }, entryDataUrl);

    const readLabel = async (variant: "filled" | "outlined", populated: boolean, compat = false) => {
      await page.evaluate(
        ({ variant, populated, compat }) => {
          const w = window as unknown as TextFieldWindow;
          w.field?.destroy();
          document.body.replaceChildren();
          if (compat) document.body.setAttribute("data-material-compat", "3.16");
          else document.body.removeAttribute("data-material-compat");
          w.field = w.core.createTextField({
            variant,
            label: "Email address",
            supportingText: "Enter a valid address",
            value: populated ? "example@site.com" : undefined,
          });
          document.body.append(w.field.element);
        },
        { variant, populated, compat },
      );
      await settle(page, { target: ".mtrl-text-field" });
      return page.evaluate(() => {
        const label = document.querySelector<HTMLElement>(".mtrl-text-field__label")!;
        const field = document.querySelector<HTMLElement>(".mtrl-text-field__field")!;
        const style = getComputedStyle(label);
        const matrix = new DOMMatrixReadOnly(style.transform);
        const scale = Math.hypot(matrix.a, matrix.b);
        const fontSize = Number.parseFloat(style.fontSize);
        const lineHeight = Number.parseFloat(style.lineHeight);
        const labelRect = label.getBoundingClientRect();
        const fieldRect = field.getBoundingClientRect();
        return {
          scale,
          paintedFontSize: fontSize * scale,
          paintedLineHeight: lineHeight * scale,
          labelCenterOffsetFromTop: labelRect.top + labelRect.height / 2 - fieldRect.top,
        };
      });
    };

    for (const variant of ["filled", "outlined"] as const) {
      // Resting (unpopulated): Body Large (16sp font-size, 24sp line-height)
      const rest = await readLabel(variant, false);
      assert(
        near(rest.paintedFontSize, 16),
        `${engine} ${variant} resting label fontSize=${rest.paintedFontSize.toFixed(2)}px, expected 16px`,
      );
      assert(
        near(rest.paintedLineHeight, 24),
        `${engine} ${variant} resting label lineHeight=${rest.paintedLineHeight.toFixed(2)}px, expected 24px`,
      );

      // Populated (floated): Label Small (11sp font-size, 16sp line-height)
      const pop = await readLabel(variant, true);
      assert(
        near(pop.paintedFontSize, 11),
        `${engine} ${variant} populated label painted fontSize=${pop.paintedFontSize.toFixed(2)}px, expected 11px`,
      );
      assert(
        near(pop.paintedLineHeight, 16),
        `${engine} ${variant} populated label painted lineHeight=${pop.paintedLineHeight.toFixed(2)}px, expected 16px`,
      );
      const compat = await readLabel(variant, true, true);
      assert(near(compat.paintedFontSize, 12), `${engine} ${variant} 3.16 label keeps 12px`);
      if (variant === "outlined") {
        // Expressive outlined floats the label inside like filled: its 16px
        // line sits 8px down, centre 16px from the top. The 3.16 opt-in keeps
        // it centred on the top outline edge.
        assert(
          Math.abs(pop.labelCenterOffsetFromTop - 16) <= 1,
          `${engine} outlined populated label center offset=${pop.labelCenterOffsetFromTop.toFixed(2)}px, expected ~16px`,
        );
        assert(
          Math.abs(compat.labelCenterOffsetFromTop) <= 1,
          `${engine} outlined 3.16 label center offset=${compat.labelCenterOffsetFromTop.toFixed(2)}px, expected ~0px`,
        );
      }
    }
  } finally {
    await page.close();
  }
}

const chromium = await launchChromium();
try {
  await run(chromium, "chromium");
} finally {
  await chromium.close();
}

const skipMissingWebkit = process.argv.includes("--skip-missing-webkit");
let wk: Browser | null = null;
try {
  wk = await webkit.launch({ headless: true });
} catch (error) {
  if (!skipMissingWebkit) throw error;
  console.log("text-field-label-typography: WebKit not installed here, skipped by --skip-missing-webkit");
}
if (wk) {
  try {
    await run(wk, "webkit");
  } finally {
    await wk.close();
  }
}

console.log("Text field label typography check passed.");
