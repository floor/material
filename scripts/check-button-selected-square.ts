import assert from "node:assert/strict";
import { resolve } from "node:path";
import { firefox, webkit, type Browser, type BrowserContext } from "playwright";
import { compileString } from "sass";
import type { createButton } from "../src/components/button";
import type { createButtonGroup } from "../src/components/button-group";
import { launchChromium } from "./browser-profile";

type FixtureWindow = Window & {
  createButton: typeof createButton;
  createButtonGroup: typeof createButtonGroup;
};

const root = resolve(import.meta.dir, "..");
const css = compileString(
  '@use "themes/baseline"; @use "components/button"; @use "components/button-group";',
  { loadPaths: [resolve(root, "src/styles")], logger: { warn() {} } },
).css;
const entry = "button-selected-square-entry";
const bundle = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  format: "iife",
  plugins: [{
    name: entry,
    setup(build) {
      build.onResolve({ filter: /^button-selected-square-entry$/ }, () => ({ path: entry, namespace: entry }));
      build.onLoad({ filter: /.*/, namespace: entry }, () => ({
        contents: `import { createButton } from "${root}/src/components/button";
import { createButtonGroup } from "${root}/src/components/button-group";
Object.assign(window, { createButton, createButtonGroup });`,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, bundle.logs.map(String).join("\n"));
const js = await bundle.outputs[0]!.text();
const sizes = ["xs", "s", "m", "l", "xl"] as const;
const expected = { xs: 16, s: 20, m: 28, l: 48, xl: 68 };
const engines = {
  chromium: () => launchChromium(),
  firefox: () => firefox.launch(),
  webkit: () => webkit.launch(),
} satisfies Record<string, () => Promise<Browser | BrowserContext>>;

const failures: string[] = [];
for (const [engine, launch] of Object.entries(engines)) {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setContent('<!doctype html><html data-theme="baseline"><body></body></html>');
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: js });
    const rows = await page.evaluate((sizes) => {
      const { createButton, createButtonGroup } = window as unknown as FixtureWindow;
      return sizes.flatMap((size) => {
        const button = createButton({ size, shape: "square", variant: "filled", text: "Save", toggle: true, selected: true });
        const group = createButtonGroup({
          kind: "standard", size, shape: "square", variant: "filled", selection: "single",
          buttons: [{ text: "Save", selected: true }, { text: "Share" }],
        });
        document.body.append(button.element, group.element);
        return ([
          ["standalone", button.element],
          ["standard group", group.element.querySelector("button")!],
        ] as const).map(([context, element]) => {
          const style = getComputedStyle(element);
          return {
            size, context, pressed: element.getAttribute("aria-pressed"),
            corners: [style.borderTopLeftRadius, style.borderTopRightRadius,
              style.borderBottomRightRadius, style.borderBottomLeftRadius],
          };
        });
      });
    }, sizes);
    for (const { size, context, corners, pressed } of rows) {
      const label = `${engine} ${context} ${size}`;
      const radius = `${expected[size]}px`;
      console.log(`${label}: ${corners.join(", ")} (aria-pressed=${pressed})`);
      if (pressed !== "true" || corners.some((corner) => corner !== radius)) {
        failures.push(`${label}: expected four ${radius} corners and aria-pressed=true`);
      }
    }
  } finally {
    await browser.close();
  }
}
assert.deepEqual(failures, [], "Selected square button corners");
console.log("Selected square button corners passed in Chromium, Firefox and WebKit.");
