// Verifies M3 text field accessibility ("Asterisks in required fields",
// https://m3.material.io/components/text-fields/accessibility, read 2026-12-22):
// "When using an asterisk in the label text, include it in the accessibility label."
//
// Checks across Chromium, Firefox, and WebKit:
// - Required text field (filled and outlined) has accessible name "Username*".
// - Required select has accessible name "Country*".
// - noAsterisk leaves a required text field with accessible name "Username".
// - Optional text field and select have no asterisk in their accessible names.
// - Label sizer includes the asterisk and outlined notch width keeps pace.
// - SSR markup for <m-text-field required> and <m-select required> exposes the
//   same accessible names as the client.
import assert from "node:assert/strict";
import { renderElement } from "../src/ssr";
import type { SelectComponent, SelectConfig } from "../src/components/select/types";
import type { TextFieldComponent, TextFieldConfig } from "../src/components/text-field/types";
import { settle } from "../scripts/browser-settle";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test } from "./fixtures";

type Fixture = Window & {
  mtrl: {
    createTextField: (config: TextFieldConfig) => TextFieldComponent;
    createSelect: (config: SelectConfig) => SelectComponent;
  };
};

engines("chromium", "firefox", "webkit");

test("required text field and select include the asterisk in their accessible name across client and SSR", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const harness = await createSpecHarness({ component: "text-field", packageEntry: true, engine }, await launchBrowser());
  try {
    const { page } = harness;
    await page.emulateMedia({ reducedMotion: "reduce" });

    // 1. Client factories: required filled, required outlined, noAsterisk, optional, required select, optional select.
    await page.evaluate(() => {
      const { createTextField, createSelect } = (window as unknown as Fixture).mtrl;
      const mount = document.querySelector("#mount")!;
      mount.innerHTML = "";
      const wrap = (id: string, el: HTMLElement) => {
        const div = document.createElement("div");
        div.id = id;
        div.style.width = "280px";
        div.style.marginBottom = "16px";
        div.append(el);
        mount.append(div);
      };

      wrap("tf-req-filled", createTextField({ label: "Username", variant: "filled", required: true }).element);
      wrap("tf-req-outlined", createTextField({ label: "Email", variant: "outlined", required: true, value: "a@b.c" }).element);
      wrap("tf-no-asterisk", createTextField({ label: "Code", variant: "filled", required: true, noAsterisk: true }).element);
      wrap("tf-optional", createTextField({ label: "Nickname", variant: "filled" }).element);
      wrap("sel-req", createSelect({
        label: "Country",
        required: true,
        options: [{ id: "fr", text: "France" }, { id: "jp", text: "Japan" }],
      }).element);
      wrap("sel-optional", createSelect({
        label: "Region",
        options: [{ id: "eu", text: "Europe" }, { id: "ap", text: "Asia-Pacific" }],
      }).element);
    });
    await settle(page, { target: "#mount" });

    const reqFilledSnap = await page.locator("#tf-req-filled").ariaSnapshot();
    assert.match(reqFilledSnap, /textbox "Username\*"/, `${engine} required filled text field: ${reqFilledSnap}`);

    const reqOutlinedSnap = await page.locator("#tf-req-outlined").ariaSnapshot();
    assert.match(reqOutlinedSnap, /textbox "Email\*"/, `${engine} required outlined text field: ${reqOutlinedSnap}`);

    const noAsteriskSnap = await page.locator("#tf-no-asterisk").ariaSnapshot();
    assert.match(noAsteriskSnap, /textbox "Code"/, `${engine} noAsterisk text field: ${noAsteriskSnap}`);
    assert.doesNotMatch(noAsteriskSnap, /Code\*/, `${engine} noAsterisk must omit asterisk: ${noAsteriskSnap}`);

    const optionalSnap = await page.locator("#tf-optional").ariaSnapshot();
    assert.match(optionalSnap, /textbox "Nickname"/, `${engine} optional text field: ${optionalSnap}`);
    assert.doesNotMatch(optionalSnap, /Nickname\*/, `${engine} optional must omit asterisk: ${optionalSnap}`);

    const selReqSnap = await page.locator("#sel-req").ariaSnapshot();
    assert.match(selReqSnap, /combobox "Country\*"/, `${engine} required select: ${selReqSnap}`);

    const selOptSnap = await page.locator("#sel-optional").ariaSnapshot();
    assert.match(selOptSnap, /combobox "Region"/, `${engine} optional select: ${selOptSnap}`);
    assert.doesNotMatch(selOptSnap, /Region\*/, `${engine} optional select must omit asterisk: ${selOptSnap}`);

    // 2. Sizer includes asterisk and outlined notch keeps its width.
    const geometry = await page.evaluate(() => {
      const root = document.querySelector("#tf-req-outlined")!;
      const label = root.querySelector<HTMLElement>(".mtrl-text-field__label")!;
      const sizer = root.querySelector<HTMLElement>(".mtrl-text-field__sizer");
      const notch = root.querySelector<HTMLElement>(".mtrl-text-field__outline-notch");
      const asterisk = root.querySelector<HTMLElement>(".mtrl-text-field__required");
      return {
        asteriskHidden: asterisk?.getAttribute("aria-hidden") ?? null,
        labelText: label.textContent,
        sizerText: sizer?.textContent ?? null,
        sizerWidth: sizer ? Math.round(sizer.getBoundingClientRect().width) : null,
        notchWidth: notch ? Math.round(notch.getBoundingClientRect().width) : null,
      };
    });
    assert.equal(geometry.asteriskHidden, null, `${engine} asterisk must not carry aria-hidden`);
    assert.equal(geometry.labelText, "Email*");
    if (geometry.sizerText !== null) {
      assert.equal(geometry.sizerText, "Email*", `${engine} sizer must include asterisk`);
    }
    if (geometry.notchWidth !== null && geometry.sizerWidth !== null) {
      assert.ok(geometry.notchWidth >= geometry.sizerWidth, `${engine} outlined notch (${geometry.notchWidth}px) must fit sizer (${geometry.sizerWidth}px)`);
    }

    // 3. SSR markup exposes the exact same accessible names as the client.
    const ssrOpts = { styles: "link" as const, cssBase: "/elements/css" };
    const ssrTf = renderElement("m-text-field", { label: "Username", required: true }, "", ssrOpts);
    const ssrSel = renderElement(
      "m-select",
      { label: "Country", required: true },
      '<m-option value="fr">France</m-option>',
      ssrOpts,
    );
    assert.ok(ssrTf.includes("mtrl-text-field__required"), "SSR text-field renders required asterisk");
    assert.ok(!ssrTf.includes('mtrl-text-field__required" aria-hidden'), "SSR text-field asterisk has no aria-hidden");
    assert.ok(ssrSel.includes("mtrl-text-field__required"), "SSR select renders required asterisk");
    assert.ok(!ssrSel.includes('mtrl-text-field__required" aria-hidden'), "SSR select asterisk has no aria-hidden");

    const stripLinks = (html: string) => html.replace(/<link\b[^>]*>/g, "");
    const ssrDoc = `<!doctype html><html><body><div id="ssr-tf">${stripLinks(ssrTf)}</div><div id="ssr-sel">${stripLinks(ssrSel)}</div></body></html>`;
    await page.goto(`data:text/html;charset=utf-8,${encodeURIComponent(ssrDoc)}`);

    const ssrTfSnap = await page.locator("#ssr-tf").ariaSnapshot();
    assert.match(ssrTfSnap, /textbox "Username\*"/, `${engine} SSR required text field: ${ssrTfSnap}`);

    const ssrSelSnap = await page.locator("#ssr-sel").ariaSnapshot();
    assert.match(ssrSelSnap, /combobox "Country\*"/, `${engine} SSR required select: ${ssrSelSnap}`);
  } finally {
    await harness.close();
  }
  console.log(`Required asterisk accessible name passed in ${engine}.`);
});
