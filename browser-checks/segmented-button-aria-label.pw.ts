// browser-checks/segmented-button-aria-label.pw.ts
/**
 * Check opt-in radio and checkbox roles and checked states, and verify
 * that `<m-segment aria-label="...">` forwards to the rendered segment
 * button's accessible name in Chromium and WebKit, matching the factory's
 * `ariaLabel` option, and that changing or removing `aria-label` updates the
 * button in place without dropping focus.
 *
 * Source: Material Design 3 — Segmented buttons accessibility, Labeling elements
 * (https://m3.material.io/components/segmented-buttons/accessibility, read 2026-12-10):
 * an icon-only segment's accessibility label must describe the option it
 * represents (for example, "Inexpensive" for a single currency icon).
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { engines, test, type Browser, type BrowserContext } from "./fixtures";

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string => compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
  logger: Logger.silent,
}).css;

const icon = '<svg viewBox="0 0 24 24"><path d="M12 2v20"/></svg>';
const entry = "segmented-button-aria-label-entry.ts";

let css: string;
let client: string;

const html = `<!doctype html>
<html lang="en" data-theme="baseline">
<meta charset="utf-8">
<body>
  <m-segmented-button id="element" aria-label="Price">
    <m-segment value="p1" icon='${icon}' aria-label="Inexpensive" selected></m-segment>
    <m-segment value="p2" icon='${icon}'></m-segment>
    <m-segment value="p3" icon='${icon}' aria-label="   "></m-segment>
    <m-segment value="p4">All</m-segment>
  </m-segmented-button>

  <m-segmented-button id="single-choice" aria-label="View" selection-semantics>
    <m-segment value="day" selected>Day</m-segment><m-segment value="week">Week</m-segment>
  </m-segmented-button>
  <m-segmented-button id="multi-choice" aria-label="Format" selection-semantics mode="multi">
    <m-segment value="bold" selected>Bold</m-segment><m-segment value="italic">Italic</m-segment>
  </m-segmented-button>
</body>
</html>`;

engines("chromium", "webkit");

test.beforeAll(async () => {
  const sheets = {
    "segmented-button": compile("components/segmented-button"),
    ripple: compile("utilities/ripple"),
  };
  css = [compile("themes/baseline"), compile("base/reset"), ...Object.values(sheets)].join("\n");

  const bundle = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "segmented-button-aria-label-fixture",
      setup(build) {
        build.onResolve({ filter: /^segmented-button-aria-label-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
        build.onLoad({ filter: /segmented-button-aria-label-entry\.ts$/ }, () => ({
          contents: `
            import { createSegmentedButton } from "./src/components/segmented-button";
            import { defineSegmentedButton } from "./src/components/segmented-button/element";
            import { registerStyles } from "./src/elements/styles";

            registerStyles(${JSON.stringify(sheets)});
            defineSegmentedButton();

            const icon = ${JSON.stringify(icon)};
            const factory = createSegmentedButton({
              segments: [
                { value: "p1", icon, ariaLabel: "Inexpensive", selected: true },
                { value: "p2", icon },
              ],
            });
            factory.element.id = "factory";
            document.body.append(factory.element);
          `,
          loader: "ts",
        }));
      },
    }],
  });
  assert.ok(bundle.success, String(bundle.logs));
  client = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
});

const check = async (context: Browser | BrowserContext, engine: string, failures: string[]) => {
  const page = await context.newPage();
  const pageErrors: Error[] = [];
  page.on("pageerror", error => pageErrors.push(error));
  try {
    page.setDefaultTimeout(5000);
    await page.setContent(html);
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: client });
    await page.waitForFunction(() => document.getElementById("element")?.shadowRoot?.querySelectorAll("button").length === 4);

    const factorySnapshot = await page.locator("#factory").ariaSnapshot();
    const elementSnapshot = await page.locator("#element").ariaSnapshot();
    console.log(`${engine} factory aria:\n${factorySnapshot}`);
    console.log(`${engine} element aria:\n${elementSnapshot}`);

    const factoryCount = await page.locator("#factory").getByRole("button", { name: "Inexpensive", exact: true }).count();
    if (factoryCount !== 1) {
      failures.push(`${engine} factory: expected 1 button named "Inexpensive", found ${factoryCount}`);
    }

    const elementCount = await page.locator("#element").getByRole("button", { name: "Inexpensive", exact: true }).count();
    if (elementCount !== 1) {
      const actual = await page.evaluate(() =>
        [...document.getElementById("element")!.shadowRoot!.querySelectorAll("button")].map(b => b.getAttribute("aria-label")),
      );
      failures.push(`${engine} element: expected button named "Inexpensive", got aria-labels ${JSON.stringify(actual)}`);
    }

    // Fallback when aria-label is absent or whitespace-only: named from value.
    const fallbackP2 = await page.locator("#element").getByRole("button", { name: "p2", exact: true }).count();
    const fallbackP3 = await page.locator("#element").getByRole("button", { name: "p3", exact: true }).count();
    if (fallbackP2 !== 1 || fallbackP3 !== 1) {
      failures.push(`${engine} element fallback: expected p2 (${fallbackP2}) and p3 (${fallbackP3}) to be named from value`);
    }

    // A text segment keeps its visible text as its accessible name with no aria-label attribute.
    const textCount = await page.locator("#element").getByRole("button", { name: "All", exact: true }).count();
    const textAriaLabel = await page.evaluate(() =>
      document.getElementById("element")!.shadowRoot!.querySelectorAll("button")[3]!.getAttribute("aria-label"),
    );
    if (textCount !== 1 || textAriaLabel !== null) {
      failures.push(`${engine} text segment: expected button named "All" with null aria-label, got count=${textCount} aria-label=${JSON.stringify(textAriaLabel)}`);
    }

    // Focus the p1 button and verify changing aria-label updates in place without dropping focus.
    await page.evaluate(() => {
      const host = document.getElementById("element")!;
      const btn = host.shadowRoot!.querySelectorAll("button")[0]!;
      (window as unknown as { __focusedButton: HTMLButtonElement }).__focusedButton = btn;
      btn.focus();
    });
    await page.waitForFunction(() => {
      const host = document.getElementById("element")!;
      return document.activeElement === host && host.shadowRoot?.activeElement === (window as unknown as { __focusedButton: HTMLButtonElement }).__focusedButton;
    });

    await page.evaluate(() => {
      document.querySelector('#element m-segment[value="p1"]')!.setAttribute("aria-label", "Budget");
    });
    try {
      await page.locator("#element").getByRole("button", { name: "Budget", exact: true }).waitFor({ timeout: 2000 });
    } catch {
      failures.push(`${engine} element dynamic update: button named "Budget" did not appear`);
    }
    const focusAfterChange = await page.evaluate(() => {
      const host = document.getElementById("element")!;
      const btn = (window as unknown as { __focusedButton: HTMLButtonElement }).__focusedButton;
      return document.activeElement === host && host.shadowRoot?.activeElement === btn;
    });
    if (!focusAfterChange) {
      failures.push(`${engine} element dynamic update: focus dropped from segment button after aria-label change`);
    }

    // Removing aria-label falls back to the value in place, still keeping focus on the same button.
    await page.evaluate(() => {
      document.querySelector('#element m-segment[value="p1"]')!.removeAttribute("aria-label");
    });
    try {
      await page.locator("#element").getByRole("button", { name: "p1", exact: true }).waitFor({ timeout: 2000 });
    } catch {
      failures.push(`${engine} element label removal: button did not fall back to value "p1"`);
    }
    const focusAfterRemove = await page.evaluate(() => {
      const host = document.getElementById("element")!;
      const btn = (window as unknown as { __focusedButton: HTMLButtonElement }).__focusedButton;
      return document.activeElement === host && host.shadowRoot?.activeElement === btn;
    });
    if (!focusAfterRemove) {
      failures.push(`${engine} element label removal: focus dropped from segment button after aria-label removal`);
    }

    const single = page.locator("#single-choice").getByRole("radiogroup", { name: "View" });
    const multi = page.locator("#multi-choice").getByRole("group", { name: "Format" });
    const radios = single.getByRole("radio");
    const checkboxes = multi.getByRole("checkbox");
    const initial = [await radios.count(), await checkboxes.count()];
    if (initial[0] !== 2 || initial[1] !== 2) {
      failures.push(`${engine} selection semantics: expected 2 radios and 2 checkboxes, found ${initial.join(" and ")}`);
    } else {
      assert.equal(await radios.nth(0).getAttribute("aria-checked"), "true");
      assert.equal(await checkboxes.nth(1).getAttribute("aria-checked"), "false");
      await radios.nth(1).click();
      await checkboxes.nth(1).click();
      for (const [controls, expected] of [[radios, ["false", "true"]], [checkboxes, ["true", "true"]]] as const) {
        const readings = await controls.evaluateAll(nodes => nodes.map(node => (
          [node.getAttribute("aria-checked"), node.getAttribute("aria-pressed")]
        )));
        assert.deepEqual(readings, expected.map(value => [value, null]));
      }
      const selectedButton = await radios.nth(1).elementHandle();
      await page.locator("#single-choice").evaluate(host => host.removeAttribute("selection-semantics"));
      assert.equal(await selectedButton?.getAttribute("role"), null);
      assert.equal(await selectedButton?.getAttribute("aria-pressed"), "true");
      assert.equal(await selectedButton?.getAttribute("aria-checked"), null);
      assert.equal(await selectedButton?.evaluate(button => button.isConnected), true);
      console.log(`${engine} selection semantics: 2 radios and 2 checkboxes, checked state follows clicks.`);
    }

    assert.deepEqual(pageErrors, []);
  } finally {
    await page.close();
  }
};

test("segmented button aria label", async ({ launch, browserName }) => {
  const failures: string[] = [];
  const context = await launch({ headless: true });
  try {
    await check(context, browserName, failures);
  } finally {
    await context.close();
  }
  assert.equal(failures.length, 0, `Segmented button aria-label failures:\n${failures.join("\n")}`);
  console.log(`Segmented button aria-label check passed in ${browserName}.`);
});
