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

test("1. Labeling elements: accessible name equals label text and role is textbox", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const harness = await createSpecHarness({ component: "text-field", packageEntry: true, engine }, await launchBrowser());
  try {
    const { page } = harness;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => {
      const { createTextField } = (window as unknown as Fixture).mtrl;
      const mount = document.querySelector("#mount")!;
      mount.innerHTML = '<div id="filled" style="width:280px;margin-bottom:16px"></div><div id="outlined" style="width:280px"></div>';
      document.querySelector("#filled")!.append(createTextField({ label: "Full name", variant: "filled" }).element);
      document.querySelector("#outlined")!.append(createTextField({ label: "Email address", variant: "outlined" }).element);
    });
    await settle(page, { target: "#mount" });

    const filledSnap = await page.locator("#filled").ariaSnapshot();
    assert.match(filledSnap, /textbox "Full name"/, `${engine} filled label: ${filledSnap}`);
    const outlinedSnap = await page.locator("#outlined").ariaSnapshot();
    assert.match(outlinedSnap, /textbox "Email address"/, `${engine} outlined label: ${outlinedSnap}`);
  } finally {
    await harness.close();
  }
});

test("2. Asterisks in required fields: required text field and select include the asterisk in their accessible name across client and SSR", async ({ launchBrowser, browserName }) => {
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

test("3. Supporting text: exposed as description via aria-describedby, not in the accessible name", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const harness = await createSpecHarness({ component: "text-field", packageEntry: true, engine }, await launchBrowser());
  try {
    const { page } = harness;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => {
      const { createTextField } = (window as unknown as Fixture).mtrl;
      const mount = document.querySelector("#mount")!;
      mount.innerHTML = '<div id="host" style="width:280px"></div>';
      document.querySelector("#host")!.append(
        createTextField({ label: "Phone", supportingText: "Include country code" }).element,
      );
    });
    await settle(page, { target: "#host" });

    const snap = await page.locator("#host").ariaSnapshot();
    assert.match(snap, /textbox "Phone"/, `${engine} supporting text must not pollute accessible name: ${snap}`);
    assert.doesNotMatch(snap, /textbox "Phone.*Include country code/, `${engine} supporting text leaked into name: ${snap}`);

    const described = await page.locator("#host").evaluate((host) => {
      const input = host.querySelector<HTMLInputElement>("input")!;
      const helper = host.querySelector<HTMLElement>(".mtrl-text-field__helper")!;
      const ids = (input.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
      return {
        linked: ids.includes(helper.id),
        helperText: helper.textContent,
        role: helper.getAttribute("role"),
      };
    });
    assert.equal(described.linked, true, `${engine} input aria-describedby must reference helper`);
    assert.equal(described.helperText, "Include country code");
    assert.equal(described.role, null, `${engine} non-error supporting text must not carry role=alert`);
  } finally {
    await harness.close();
  }
});

test("4. Errors: error message replaces supporting text as description and is announced with role=alert", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const harness = await createSpecHarness({ component: "text-field", packageEntry: true, engine }, await launchBrowser());
  try {
    const { page } = harness;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => {
      const { createTextField } = (window as unknown as Fixture).mtrl;
      const mount = document.querySelector("#mount")!;
      mount.innerHTML = '<div id="host" style="width:280px"></div>';
      const tf = createTextField({ label: "Email", supportingText: "Work email" });
      (window as unknown as { __tf?: TextFieldComponent }).__tf = tf;
      document.querySelector("#host")!.append(tf.element);
      tf.setError(true, "Enter a valid email");
    });
    await settle(page, { target: "#host" });

    const errSnap = await page.locator("#host").ariaSnapshot();
    assert.match(errSnap, /alert: Enter a valid email/, `${engine} error must be exposed with role=alert: ${errSnap}`);
    assert.doesNotMatch(errSnap, /Work email/, `${engine} error must replace supporting text: ${errSnap}`);

    const errMeta = await page.locator("#host").evaluate((host) => {
      const input = host.querySelector<HTMLInputElement>("input")!;
      const helper = host.querySelector<HTMLElement>(".mtrl-text-field__helper")!;
      const ids = (input.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
      return {
        linked: ids.includes(helper.id),
        invalid: input.getAttribute("aria-invalid"),
        role: helper.getAttribute("role"),
        text: helper.textContent,
      };
    });
    assert.equal(errMeta.linked, true, `${engine} error alert must be referenced by aria-describedby`);
    assert.equal(errMeta.invalid, "true");
    assert.equal(errMeta.role, "alert");
    assert.equal(errMeta.text, "Enter a valid email");

    // Clearing error restores supporting text and drops role=alert.
    await page.evaluate(() => {
      (window as unknown as { __tf?: TextFieldComponent }).__tf!.setError(false);
    });
    await settle(page, { target: "#host" });
    const clearedSnap = await page.locator("#host").ariaSnapshot();
    assert.doesNotMatch(clearedSnap, /alert:/, `${engine} cleared error must drop role=alert: ${clearedSnap}`);
    assert.match(clearedSnap, /Work email/, `${engine} cleared error must restore supporting text: ${clearedSnap}`);
  } finally {
    await harness.close();
  }
});

test("5. Icons & buttons: action button label switches with state, status icon is labelled as img, decorative icons are hidden", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const harness = await createSpecHarness({ component: "text-field", packageEntry: true, engine }, await launchBrowser());
  try {
    const { page } = harness;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => {
      const { createTextField } = (window as unknown as Fixture).mtrl;
      const ICON = '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';
      const mount = document.querySelector("#mount")!;
      mount.innerHTML = [
        '<div id="password" style="width:280px;margin-bottom:16px"></div>',
        '<div id="status" style="width:280px;margin-bottom:16px"></div>',
        '<div id="decorative" style="width:280px"></div>',
      ].join("");

      // Action button: Show password -> Hide password on click
      let visible = false;
      const pw = createTextField({
        label: "Password",
        type: "password",
        trailingIcon: ICON,
        trailingIconLabel: "Show password",
        onTrailingClick: () => {
          visible = !visible;
          (pw.input as HTMLInputElement).type = visible ? "text" : "password";
          pw.setTrailingIcon(ICON, visible ? "Hide password" : "Show password");
        },
      });
      document.querySelector("#password")!.append(pw.element);

      // Non-button status icon (e.g. error icon labelled "Error")
      const statusField = createTextField({
        label: "Username",
        error: true,
        supportingText: "Required",
        trailingIcon: ICON,
        trailingIconStatus: "Error",
      } as TextFieldConfig);
      document.querySelector("#status")!.append(statusField.element);

      // Decorative leading and trailing icons (no label, no status)
      const decoField = createTextField({
        label: "Search",
        leadingIcon: ICON,
        trailingIcon: ICON,
      });
      document.querySelector("#decorative")!.append(decoField.element);
    });
    await settle(page, { target: "#mount" });

    // Action button starts as "Show password", switches to "Hide password" on activation.
    const pwBefore = await page.locator("#password").ariaSnapshot();
    assert.match(pwBefore, /button "Show password"/, `${engine} password toggle before click: ${pwBefore}`);
    await page.locator('#password button[aria-label="Show password"]').click();
    await settle(page, { target: "#password" });
    const pwAfter = await page.locator("#password").ariaSnapshot();
    assert.match(pwAfter, /button "Hide password"/, `${engine} password toggle after click: ${pwAfter}`);

    // Status icon is exposed as img "Error" (not a button, not aria-hidden).
    const statusSnap = await page.locator("#status").ariaSnapshot();
    assert.match(statusSnap, /img "Error"/, `${engine} error status icon must be exposed as img "Error": ${statusSnap}`);
    assert.doesNotMatch(statusSnap, /button "Error"/, `${engine} status icon must not be a button: ${statusSnap}`);

    // Decorative icons are hidden from the accessibility tree.
    const decoSnap = await page.locator("#decorative").ariaSnapshot();
    assert.doesNotMatch(decoSnap, /button|img/, `${engine} decorative icons must stay hidden: ${decoSnap}`);

    // SSR <m-text-field trailing-icon-status="Error"> exposes the same img "Error" without aria-hidden.
    const ssrStatus = renderElement(
      "m-text-field",
      {
        label: "Username",
        error: true,
        "supporting-text": "Required",
        "trailing-icon": '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>',
        "trailing-icon-status": "Error",
      },
      "",
      { styles: "link", cssBase: "/elements/css" },
    );
    assert.ok(ssrStatus.includes('role="img"') && ssrStatus.includes('aria-label="Error"'), "SSR trailing-icon-status emits role=img and aria-label");
    const stripLinks = (html: string) => html.replace(/<link\b[^>]*>/g, "");
    const ssrDoc = `<!doctype html><html><body><div id="ssr-status">${stripLinks(ssrStatus)}</div></body></html>`;
    await page.goto(`data:text/html;charset=utf-8,${encodeURIComponent(ssrDoc)}`);
    const ssrStatusSnap = await page.locator("#ssr-status").ariaSnapshot();
    assert.match(ssrStatusSnap, /img "Error"/, `${engine} SSR trailing-icon-status must expose img "Error": ${ssrStatusSnap}`);
  } finally {
    await harness.close();
  }
});
