// Passing an option as undefined to component factories must keep built-in
// defaults (issue #1458) across components with different config merges:
// button, text-field, slider, and dialog.
// Material 3 reference: https://m3.material.io/components/buttons/specs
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
    compile("components/button"),
    compile("components/text-field"),
    compile("components/slider"),
    compile("components/dialog"),
    compile("utilities/ripple"),
  ].join("\n");

  const bundle = await Bun.build({
    entrypoints: ["undefined-defaults-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^undefined-defaults-entry\.ts$/ }, () => ({
          path: resolve(repoRoot, "undefined-defaults-entry.ts"),
        }));
        build.onLoad({ filter: /undefined-defaults-entry\.ts$/ }, () => ({
          contents: `
import { createButton } from ${JSON.stringify(resolve(repoRoot, "src/components/button/index.ts"))};
import { createTextField } from ${JSON.stringify(resolve(repoRoot, "src/components/text-field/index.ts"))};
import { createSlider } from ${JSON.stringify(resolve(repoRoot, "src/components/slider/index.ts"))};
import { createDialog } from ${JSON.stringify(resolve(repoRoot, "src/components/dialog/index.ts"))};
window.__mtrl = { createButton, createTextField, createSlider, createDialog };
`,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

test("button, text-field, slider and dialog keep defaults when options are undefined", async ({ launchBrowser, browserName }) => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    try {
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.setContent(`<!doctype html><html lang="en" data-theme="baseline" data-theme-mode="light"><head><meta charset="utf-8"></head><body></body></html>`);
      await page.addStyleTag({ content: css });
      await page.addScriptTag({ content: js });

      const measured = await page.evaluate(() => {
        const w = window as unknown as {
          __mtrl: {
            createButton: (config: Record<string, unknown>) => { element: HTMLButtonElement };
            createTextField: (config: Record<string, unknown>) => { element: HTMLElement; input: HTMLInputElement };
            createSlider: (config: Record<string, unknown>) => { element: HTMLElement; getValue: () => number; getMin: () => number; getMax: () => number };
            createDialog: (config: Record<string, unknown>) => { element: HTMLElement; open: () => void; isOpen: () => boolean };
          };
        };

        const probe = document.createElement("span");
        probe.style.backgroundColor = "var(--mtrl-sys-color-primary)";
        probe.style.color = "var(--mtrl-sys-color-on-primary)";
        document.body.append(probe);
        const expectedBg = getComputedStyle(probe).backgroundColor;
        const expectedColor = getComputedStyle(probe).color;

        // 1. Button
        const btnUndef = w.__mtrl.createButton({
          text: "Save",
          variant: undefined,
          size: undefined,
          shape: undefined,
          type: undefined,
          ripple: undefined,
        });
        const btnExplicit = w.__mtrl.createButton({
          text: "Cancel",
          variant: "outlined",
          size: "m",
          shape: "square",
          type: "submit",
          ripple: false,
        });
        document.body.append(btnUndef.element, btnExplicit.element);
        const btnStyle = getComputedStyle(btnUndef.element);

        // 2. TextField
        const tfUndef = w.__mtrl.createTextField({
          label: "Name",
          variant: undefined,
          type: undefined,
        });
        const tfExplicit = w.__mtrl.createTextField({
          label: "Email",
          variant: "outlined",
          type: "email",
        });
        document.body.append(tfUndef.element, tfExplicit.element);

        // 3. Slider
        const slUndef = w.__mtrl.createSlider({
          min: undefined,
          max: undefined,
          value: undefined,
          step: undefined,
          size: undefined,
          color: undefined,
        });
        const slExplicit = w.__mtrl.createSlider({
          min: 10,
          max: 50,
          value: 25,
          step: 5,
        });
        document.body.append(slUndef.element, slExplicit.element);

        // 4. Dialog
        const dlg = w.__mtrl.createDialog({
          title: "Confirm",
          content: "Proceed?",
          size: undefined,
          modal: undefined,
          closeOnEscape: undefined,
          footerAlignment: undefined,
          autofocus: undefined,
          trapFocus: undefined,
        });
        dlg.open();
        const dlgBeforeEsc = {
          classes: Array.from(dlg.element.classList),
          role: dlg.element.getAttribute("role"),
          ariaModal: dlg.element.getAttribute("aria-modal"),
          open: dlg.isOpen(),
        };
        (window as unknown as { __dlg: typeof dlg }).__dlg = dlg;

        return {
          expectedBg,
          expectedColor,
          btnUndef: {
            classes: Array.from(btnUndef.element.classList),
            type: btnUndef.element.type,
            bg: btnStyle.backgroundColor,
            color: btnStyle.color,
            height: btnUndef.element.getBoundingClientRect().height,
            hasRipple: Boolean(btnUndef.element.querySelector(".mtrl-ripple")),
          },
          btnExplicit: {
            classes: Array.from(btnExplicit.element.classList),
            type: btnExplicit.element.type,
            hasRipple: Boolean(btnExplicit.element.querySelector(".mtrl-ripple")),
          },
          tfUndef: {
            classes: Array.from(tfUndef.element.classList),
            type: tfUndef.input.type,
          },
          tfExplicit: {
            classes: Array.from(tfExplicit.element.classList),
            type: tfExplicit.input.type,
          },
          slUndef: {
            min: slUndef.getMin(),
            max: slUndef.getMax(),
            value: slUndef.getValue(),
          },
          slExplicit: {
            min: slExplicit.getMin(),
            max: slExplicit.getMax(),
            value: slExplicit.getValue(),
          },
          dlgBeforeEsc,
        };
      });

      await page.keyboard.press("Escape");
      const dlgOpenAfterEsc = await page.evaluate(() =>
        (window as unknown as { __dlg: { isOpen: () => boolean } }).__dlg.isOpen(),
      );

      assert.deepEqual(errors, [], `${browserName}: unexpected page errors`);

      // Button assertions
      assert.ok(measured.btnUndef.classes.includes("mtrl-button--filled"), `${browserName}: button missing mtrl-button--filled`);
      assert.ok(measured.btnUndef.classes.includes("mtrl-button--s"), `${browserName}: button missing mtrl-button--s`);
      assert.ok(measured.btnUndef.classes.includes("mtrl-button--round"), `${browserName}: button missing mtrl-button--round`);
      assert.equal(measured.btnUndef.type, "button", `${browserName}: button type`);
      assert.equal(measured.btnUndef.bg, measured.expectedBg, `${browserName}: button bg`);
      assert.equal(measured.btnUndef.color, measured.expectedColor, `${browserName}: button color`);
      assert.equal(Math.round(measured.btnUndef.height), 40, `${browserName}: button height`);
      assert.equal(measured.btnUndef.hasRipple, true, `${browserName}: button ripple`);
      assert.ok(measured.btnExplicit.classes.includes("mtrl-button--outlined"), `${browserName}: explicit button variant`);
      assert.equal(measured.btnExplicit.type, "submit", `${browserName}: explicit button type`);
      assert.equal(measured.btnExplicit.hasRipple, false, `${browserName}: explicit button ripple:false`);

      // TextField assertions
      assert.ok(measured.tfUndef.classes.includes("mtrl-text-field--filled"), `${browserName}: text-field missing mtrl-text-field--filled, got ${measured.tfUndef.classes.join(" ")}`);
      assert.equal(measured.tfUndef.type, "text", `${browserName}: text-field type`);
      assert.ok(measured.tfExplicit.classes.includes("mtrl-text-field--outlined"), `${browserName}: explicit text-field variant`);
      assert.equal(measured.tfExplicit.type, "email", `${browserName}: explicit text-field type`);

      // Slider assertions
      assert.equal(measured.slUndef.min, 0, `${browserName}: slider default min`);
      assert.equal(measured.slUndef.max, 100, `${browserName}: slider default max`);
      assert.equal(measured.slUndef.value, 0, `${browserName}: slider default value`);
      assert.equal(measured.slExplicit.min, 10, `${browserName}: explicit slider min`);
      assert.equal(measured.slExplicit.max, 50, `${browserName}: explicit slider max`);
      assert.equal(measured.slExplicit.value, 25, `${browserName}: explicit slider value`);

      // Dialog assertions
      assert.ok(measured.dlgBeforeEsc.classes.includes("mtrl-dialog"), `${browserName}: dialog missing mtrl-dialog, got ${measured.dlgBeforeEsc.classes.join(" ")}`);
      assert.equal(measured.dlgBeforeEsc.role, "alertdialog", `${browserName}: dialog default role`);
      assert.equal(measured.dlgBeforeEsc.ariaModal, "true", `${browserName}: dialog default aria-modal`);
      assert.equal(measured.dlgBeforeEsc.open, true, `${browserName}: dialog opened`);
      assert.equal(dlgOpenAfterEsc, false, `${browserName}: dialog closeOnEscape default failed`);
    } finally {
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
