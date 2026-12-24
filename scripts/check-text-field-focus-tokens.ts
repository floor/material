import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Browser, type BrowserContext } from "playwright";
import * as sass from "sass";
import type createTextField from "../src/components/text-field";
import type createSelect from "../src/components/select";
import { launchChromium } from "./browser-profile";
import { settle } from "./browser-settle";
import { baseStyles, componentStyles } from "./style-manifest";

type FieldWindow = Window & {
  core: {
    createTextField: typeof createTextField;
    createSelect: typeof createSelect;
  };
  field?: ReturnType<typeof createTextField>;
  select?: ReturnType<typeof createSelect>;
};

const tfBuilt = await Bun.build({
  entrypoints: [resolve("src/components/text-field/index.ts")],
  target: "browser",
});
assert(tfBuilt.success, String(tfBuilt.logs));
const tfDataUrl = `data:text/javascript;base64,${Buffer.from(await tfBuilt.outputs[0].text()).toString("base64")}`;

const selBuilt = await Bun.build({
  entrypoints: [resolve("src/components/select/index.ts")],
  target: "browser",
});
assert(selBuilt.success, String(selBuilt.logs));
const selDataUrl = `data:text/javascript;base64,${Buffer.from(await selBuilt.outputs[0].text()).toString("base64")}`;

const css = sass.compileString(
  [
    ...baseStyles,
    componentStyles["text-field"].source,
    componentStyles.menu.source,
    componentStyles.select.source,
  ]
    .map(s => `@use "${s}";`)
    .concat('@use "compat/3.16" as compatibility;')
    .join("\n"),
  { loadPaths: [resolve("src/styles")], logger: sass.Logger.silent },
).css;

async function run(browser: Browser | BrowserContext, engine: string) {
  const page = await browser.newPage();
  await page.setViewportSize({ width: 800, height: 600 });
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setContent(`<!doctype html><html data-theme="baseline" data-theme-mode="light"><body style="padding:32px"></body></html>`);
    await page.addStyleTag({ content: css });
    await page.evaluate(
      async ({ tfUrl, selUrl }) => {
        (window as unknown as FieldWindow).core = {
          createTextField: (await import(tfUrl)).default,
          createSelect: (await import(selUrl)).default,
        };
      },
      { tfUrl: tfDataUrl, selUrl: selDataUrl },
    );

    const mountField = async (variant: "filled" | "outlined" | "baseline", error = false) => {
      await page.evaluate(
        ({ variant, error }) => {
          const w = window as unknown as FieldWindow;
          w.field?.destroy();
          w.select?.destroy();
          document.body.replaceChildren();
          w.field = w.core.createTextField({
            variant,
            label: "Email",
            supportingText: "Helper",
            error,
          });
          document.body.append(w.field.element);
        },
        { variant, error },
      );
      // Park the pointer outside the field so a remounted field at the clicked
      // input's coordinates is measured at rest, not hovered.
      await page.mouse.move(0, 0);
    };

    // Outlined text field (Expressive): rest 1px, focused 1px in the same
    // outline-variant line (m3.material.io text fields state image; alpha02
    // tonalOutlinedTextFieldColors focusedIndicatorColor = OutlineVariant,
    // TextFieldDefaults.kt:1642). The baseline 3px FocusOutlineWidth stays
    // with the 3.16 opt-in and Select.
    for (const error of [false, true]) {
      await mountField("outlined", error);
      await settle(page, { target: ".mtrl-text-field" });
      const rest = await page.evaluate(() => {
        const style = getComputedStyle(document.querySelector(".mtrl-text-field__outline-notch")!);
        return { width: style.borderTopWidth, color: style.borderTopColor };
      });
      assert.equal(rest.width, "1px", `${engine} outlined ${error ? "error " : ""}rest outline width=${rest.width}, expected 1px`);

      await page.locator(".mtrl-text-field__input").click();
      await settle(page, { target: ".mtrl-text-field" });
      const focus = await page.evaluate(() => {
        const style = getComputedStyle(document.querySelector(".mtrl-text-field__outline-notch")!);
        return { width: style.borderTopWidth, color: style.borderTopColor };
      });
      assert.equal(
        focus.width,
        "1px",
        `${engine} outlined ${error ? "error " : ""}focused outline width=${focus.width}, expected 1px`,
      );
      assert.equal(
        focus.color,
        rest.color,
        `${engine} outlined ${error ? "error " : ""}focus keeps the rest outline colour (${rest.color}), got ${focus.color}`,
      );
    }

    // Expressive filled has no active indicator in any state.
    for (const error of [false, true]) {
      await mountField("filled", error);
      await page.locator(".mtrl-text-field__input").click();
      await settle(page, { target: ".mtrl-text-field" });
      const indicator = await page.evaluate(() => {
        const input = document.querySelector(".mtrl-text-field__input")!;
        const s = getComputedStyle(document.querySelector(".mtrl-text-field__field")!, "::before");
        return { inputBorder: getComputedStyle(input).borderBottomWidth, height: s.height, opacity: s.opacity };
      });
      assert.equal(indicator.inputBorder, "0px", `${engine} filled ${error ? "error " : ""}active indicator border=${indicator.inputBorder}, expected 0px`);
      assert.equal(indicator.height, "0px", `${engine} filled ${error ? "error " : ""}focused indicator pseudo height=${indicator.height}, expected 0px`);
    }

    // Baseline variant: 1px rest border, 2px focused indicator (Compose
    // FilledTextFieldTokens ActiveIndicatorHeight / FocusActiveIndicatorHeight).
    await mountField("baseline");
    await settle(page, { target: ".mtrl-text-field" });
    const baselineRest = await page.evaluate(() => {
      const input = getComputedStyle(document.querySelector(".mtrl-text-field__input")!);
      return { width: input.borderBottomWidth, color: input.borderBottomColor };
    });
    assert.equal(baselineRest.width, "1px", `${engine} baseline rest indicator width=${baselineRest.width}, expected 1px`);
    await page.locator(".mtrl-text-field__input").click();
    await settle(page, { target: ".mtrl-text-field" });
    const baselineFocus = await page.evaluate(() => {
      const s = getComputedStyle(document.querySelector(".mtrl-text-field__field")!, "::before");
      return { height: s.height, opacity: s.opacity, color: s.backgroundColor };
    });
    assert.equal(baselineFocus.height, "2px", `${engine} baseline focused indicator height=${baselineFocus.height}, expected 2px`);
    assert.equal(baselineFocus.opacity, "1", `${engine} baseline focused indicator opacity=${baselineFocus.opacity}, expected 1`);

    await page.evaluate(() => document.body.setAttribute("data-material-compat", "3.16"));
    await mountField("filled");
    await page.locator(".mtrl-text-field__input").click();
    await settle(page, { target: ".mtrl-text-field" });
    const compatHeight = await page.locator(".mtrl-text-field__field")
      .evaluate(field => getComputedStyle(field, "::before").height);
    assert.equal(compatHeight, "3px", `${engine} 3.16 opt-in keeps the previous underline height`);
    await mountField("outlined");
    await page.locator(".mtrl-text-field__input").click();
    await settle(page, { target: ".mtrl-text-field" });
    const compatOutlineWidth = await page.evaluate(() => getComputedStyle(document.querySelector(".mtrl-text-field__outline-leading")!).borderTopWidth);
    assert.equal(compatOutlineWidth, "3px", `${engine} 3.16 opt-in keeps the previous outlined focus width, got ${compatOutlineWidth}`);
    await page.evaluate(() => document.body.removeAttribute("data-material-compat"));

    // Filled select follows TextField's Expressive filled variant: no active
    // indicator, so the focused pseudo-element resolves to 0px.
    await page.evaluate(() => {
      const w = window as unknown as FieldWindow;
      w.field?.destroy();
      w.select?.destroy();
      document.body.replaceChildren();
      w.select = w.core.createSelect({
        variant: "filled",
        label: "Country",
        options: [{ id: "a", text: "Alpha" }],
      });
      document.body.append(w.select.element);
    });
    await page.locator(".mtrl-select .mtrl-text-field__input").focus();
    await settle(page, { target: ".mtrl-select" });
    const selectIndicator = await page.evaluate(() =>
      getComputedStyle(document.querySelector(".mtrl-select .mtrl-text-field__field")!, "::before").height,
    );
    assert.equal(selectIndicator, "0px", `${engine} filled select focused active indicator height=${selectIndicator}, expected 0px (Expressive filled)`);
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
  console.log("text-field-focus-tokens: WebKit not installed here, skipped by --skip-missing-webkit");
}
if (wk) {
  try {
    await run(wk, "webkit");
  } finally {
    await wk.close();
  }
}

console.log("Text field focus tokens check passed.");
