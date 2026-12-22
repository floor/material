// Verifies M3 text field accessibility ("Counters",
// https://m3.material.io/components/text-fields/accessibility, read 2026-12-22,
// 2026-12-17 revision):
// "The character counter's accessibility label tells people how many characters
// they can enter into the text field."
// Example: "Character count, 148 of 200 characters entered."
//
// Checks across Chromium, Firefox, and WebKit:
// - Visible counter renders "count/max" while the input's accessible
//   description announces "Character count, <count> of <max> characters entered".
// - Counter node carries an accessible label in the accessibility tree.
// - Typing and setValue update both the visible count and accessible label.
// - Supporting text and character counter both contribute to the input's
//   accessible description.
// - SSR <m-text-field maxlength> exposes the same accessible description and
//   counter label before upgrade.
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { registerStyles } from "../src/elements/styles";
import { renderElement } from "../src/ssr";
import type { TextFieldComponent, TextFieldConfig } from "../src/components/text-field/types";
import { settle } from "../scripts/browser-settle";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test } from "./fixtures";

type Fixture = Window & {
  mtrl: {
    createTextField: (config: TextFieldConfig) => TextFieldComponent;
  };
  counterField?: TextFieldComponent;
};

engines("chromium", "firefox", "webkit");

test("character counter exposes accessible label and description across client and SSR", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const harness = await createSpecHarness({ component: "text-field", packageEntry: true, engine }, await launchBrowser());
  try {
    const { page } = harness;
    await page.emulateMedia({ reducedMotion: "reduce" });

    // 1. Client factory: initial value, typing, setValue, and combined with supporting text.
    await page.evaluate(() => {
      const win = window as unknown as Fixture;
      const { createTextField } = win.mtrl;
      const mount = document.querySelector("#mount")!;
      mount.innerHTML = '<div id="basic" style="width:280px;margin-bottom:16px"></div><div id="with-helper" style="width:280px"></div>';

      const basic = createTextField({ label: "Nickname", value: "Ada", maxLength: 20 });
      win.counterField = basic;
      document.querySelector("#basic")!.append(basic.element);

      const withHelper = createTextField({
        label: "Bio",
        value: "Hi",
        maxLength: 50,
        supportingText: "Shown on your profile",
      });
      document.querySelector("#with-helper")!.append(withHelper.element);
    });
    await settle(page, { target: "#mount" });

    const basicInput = page.locator("#basic input");
    const basicCounter = page.locator("#basic .mtrl-text-field__counter");
    assert.equal((await basicCounter.textContent())?.trim(), "3/20", `${engine} visible counter`);
    await expect(basicInput).toHaveAccessibleDescription("Character count, 3 of 20 characters entered");

    const basicSnap = await page.locator("#basic").ariaSnapshot();
    assert.match(
      basicSnap,
      /note "Character count, 3 of 20 characters entered"/,
      `${engine} counter accessible label in tree: ${basicSnap}`,
    );

    // Typing updates both visible count and accessible description.
    await basicInput.fill("Ada!");
    assert.equal((await basicCounter.textContent())?.trim(), "4/20", `${engine} visible counter after typing`);
    await expect(basicInput).toHaveAccessibleDescription("Character count, 4 of 20 characters entered");

    // Programmatic setValue updates both visible count and accessible description.
    await page.evaluate(() => {
      (window as unknown as Fixture).counterField?.setValue("");
    });
    assert.equal((await basicCounter.textContent())?.trim(), "0/20", `${engine} visible counter after setValue`);
    await expect(basicInput).toHaveAccessibleDescription("Character count, 0 of 20 characters entered");

    // Combined with supporting text: both helper and counter label describe the input.
    const helperInput = page.locator("#with-helper input");
    await expect(helperInput).toHaveAccessibleDescription(
      "Shown on your profile Character count, 2 of 50 characters entered",
    );

    // 2. SSR declarative shadow DOM before upgrade matches client.
    registerStyles({ ripple: "", "text-field": "" });
    const ssrHtml = renderElement(
      "m-text-field",
      { label: "Nickname", value: "Ada", maxlength: "20" },
    );
    const ssrDoc = `<!doctype html><html><body><div id="ssr">${ssrHtml}</div></body></html>`;
    await page.goto(`data:text/html;charset=utf-8,${encodeURIComponent(ssrDoc)}`);
    const ssrInput = page.locator("#ssr input");
    const ssrCounter = page.locator("#ssr .mtrl-text-field__counter");
    assert.equal((await ssrCounter.textContent({ timeout: 5000 }))?.trim(), "3/20", `${engine} SSR visible counter`);
    await expect(ssrInput).toHaveAccessibleDescription("Character count, 3 of 20 characters entered");
    const ssrSnap = await page.locator("#ssr").ariaSnapshot();
    assert.match(
      ssrSnap,
      /note "Character count, 3 of 20 characters entered"/,
      `${engine} SSR counter accessible label in tree: ${ssrSnap}`,
    );
  } finally {
    await harness.close();
  }
});
