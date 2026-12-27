// Passing an option as undefined to createButton must keep its default
// (variant: filled, size: s, shape: round, type: button, ripple: true),
// matching the Material 3 default filled button container and 40dp height
// (https://m3.material.io/components/buttons/specs).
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
    compile("utilities/ripple"),
  ].join("\n");

  const bundle = await Bun.build({
    entrypoints: ["button-undefined-defaults-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^button-undefined-defaults-entry\.ts$/ }, () => ({
          path: resolve(repoRoot, "button-undefined-defaults-entry.ts"),
        }));
        build.onLoad({ filter: /button-undefined-defaults-entry\.ts$/ }, () => ({
          contents: `
import { createButton } from ${JSON.stringify(resolve(repoRoot, "src/components/button/index.ts"))};
window.createButton = createButton;
`,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

test("button keeps defaults when options are passed as undefined", async ({ launchBrowser, browserName }) => {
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
          createButton: (config: Record<string, unknown>) => { element: HTMLButtonElement };
        };
        const probe = document.createElement("span");
        probe.style.backgroundColor = "var(--mtrl-sys-color-primary)";
        probe.style.color = "var(--mtrl-sys-color-on-primary)";
        document.body.append(probe);
        const expectedBg = getComputedStyle(probe).backgroundColor;
        const expectedColor = getComputedStyle(probe).color;

        const undef = w.createButton({
          text: "Save",
          variant: undefined,
          size: undefined,
          shape: undefined,
          type: undefined,
          ripple: undefined,
        });
        const explicit = w.createButton({
          text: "Cancel",
          variant: "outlined",
          size: "m",
          shape: "square",
          type: "submit",
          ripple: false,
        });
        document.body.append(undef.element, explicit.element);

        const style = getComputedStyle(undef.element);
        return {
          expectedBg,
          expectedColor,
          undef: {
            classes: Array.from(undef.element.classList),
            type: undef.element.type,
            bg: style.backgroundColor,
            color: style.color,
            height: undef.element.getBoundingClientRect().height,
            hasRipple: Boolean(undef.element.querySelector(".mtrl-ripple")),
          },
          explicit: {
            classes: Array.from(explicit.element.classList),
            type: explicit.element.type,
            hasRipple: Boolean(explicit.element.querySelector(".mtrl-ripple")),
          },
        };
      });

      assert.deepEqual(errors, [], `${browserName}: unexpected page errors`);
      assert.ok(measured.undef.classes.includes("mtrl-button--filled"), `${browserName}: missing mtrl-button--filled, got ${measured.undef.classes.join(" ")}`);
      assert.ok(measured.undef.classes.includes("mtrl-button--s"), `${browserName}: missing mtrl-button--s, got ${measured.undef.classes.join(" ")}`);
      assert.ok(measured.undef.classes.includes("mtrl-button--round"), `${browserName}: missing mtrl-button--round, got ${measured.undef.classes.join(" ")}`);
      assert.equal(measured.undef.type, "button", `${browserName}: expected type=button`);
      assert.equal(measured.undef.bg, measured.expectedBg, `${browserName}: background ${measured.undef.bg} != primary ${measured.expectedBg}`);
      assert.equal(measured.undef.color, measured.expectedColor, `${browserName}: color ${measured.undef.color} != on-primary ${measured.expectedColor}`);
      assert.equal(Math.round(measured.undef.height), 40, `${browserName}: height ${measured.undef.height} != 40`);
      assert.equal(measured.undef.hasRipple, true, `${browserName}: ripple missing when ripple: undefined`);

      assert.ok(measured.explicit.classes.includes("mtrl-button--outlined"), `${browserName}: explicit variant lost`);
      assert.ok(measured.explicit.classes.includes("mtrl-button--m"), `${browserName}: explicit size lost`);
      assert.ok(measured.explicit.classes.includes("mtrl-button--square"), `${browserName}: explicit shape lost`);
      assert.equal(measured.explicit.type, "submit", `${browserName}: explicit type lost`);
      assert.equal(measured.explicit.hasRipple, false, `${browserName}: explicit ripple:false ignored`);
    } finally {
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
