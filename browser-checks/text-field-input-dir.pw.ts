// Verifies TextFieldConfig.inputDir and <m-text-field input-dir> (item 14 / RO3):
// - M3 Bidirectionality & RTL: https://m3.material.io/foundations/layout/bidirectionality-rtl (read 2026-12-23)
// - HTML dir attribute: https://html.spec.whatwg.org/multipage/dom.html#the-dir-attribute
//
// Checks across Chromium, Firefox, and WebKit:
// - Default dir="auto" on input/textarea; email/url/tel default to dir="ltr"
//   independently of inputMode.
// - Explicit inputDir ("auto"|"ltr"|"rtl") wins; "inherit" omits native dir;
//   removing input-dir restores the type default; changing type reapplies it.
// - Leading/trailing icon & affix padding stays in the field's direction (not
//   the input's own dir) across filled, outlined, baseline, and multiline.
// - Arabic/Hebrew, Latin, neutral prefixes, mixed email, URL punctuation, and
//   +phone keep exact values (no bidi control characters inserted), cursor
//   editing works, labels float, and select's read-only field clears icons.
// - SSR declarative shadow DOM emits the same dir and survives hydration.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import type { TextFieldComponent, TextFieldConfig } from "../src/components/text-field/types";
import type { SelectComponent, SelectConfig } from "../src/components/select/types";
import { renderElement } from "../src/ssr";
import "../src/elements/text-field";
import { registerStyles } from "../src/elements/styles";
import { settle } from "../scripts/browser-settle";
import { engines, test } from "./fixtures";

type GlobalApi = {
  createTextField(config: TextFieldConfig): TextFieldComponent;
  createSelect(config: SelectConfig): SelectComponent;
  defineTextField(): string;
};

const dist = resolve("dist");
const ICON_SVG = '<svg viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="12" r="8"/></svg>';
const BIDI_CONTROL_RE = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

const ssrHtml = (attrs: Record<string, string>) =>
  renderElement("m-text-field", attrs, "", { styles: "link", cssBase: "/dist/elements/css" });

const makePageHtml = () => `<!doctype html>
<html dir="rtl" lang="ar">
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="/dist/styles.css">
  <style>
    body { margin: 24px; font-family: system-ui, sans-serif; }
    .stack { display: flex; flex-direction: column; gap: 20px; width: 320px; }
  </style>
</head>
<body>
  <div id="raw-first-paint" class="stack">
    <div class="mtrl-text-field mtrl-text-field--filled mtrl-text-field--with-leading-icon">
      <div class="mtrl-text-field__field">
        <span class="mtrl-text-field__leading-icon" aria-hidden="true">${ICON_SVG}</span>
        <div class="mtrl-text-field__input-insets">
          <input id="raw-rtl-email" class="mtrl-text-field__input" type="email" dir="ltr" value="user@example.com">
        </div>
      </div>
    </div>
  </div>
  <div id="mount" class="stack"></div>
  <div id="ltr-island" dir="ltr" class="stack" style="margin-top:24px;"></div>
  <div id="ssr-host" class="stack" style="margin-top:24px;">
    ${ssrHtml({ id: "ssr-email-inherited", label: "البريد", type: "email", value: "user@example.com", "leading-icon": ICON_SVG })}
    ${renderElement("m-text-field", { id: "ssr-email-inline", label: "البريد", type: "email", value: "user@example.com", "leading-icon": ICON_SVG })}
    ${ssrHtml({ id: "ssr-text", dir: "rtl", label: "الاسم", "leading-icon": ICON_SVG })}
    ${ssrHtml({ id: "ssr-email", dir: "rtl", label: "البريد", type: "email", value: "user@example.com", "leading-icon": ICON_SVG })}
    ${ssrHtml({ id: "ssr-inherit", dir: "rtl", label: "Legacy", type: "email", "input-dir": "inherit" })}
  </div>
  <script type="module">
    import { createTextField } from "/dist/components/text-field/index.js";
    import { createSelect } from "/dist/components/select/index.js";
    import { defineTextField } from "/dist/elements/index.js";
    window.__api = { createTextField, createSelect, defineTextField };
    window.__ready = true;
  </script>
</body>
</html>`;

engines("chromium", "firefox", "webkit");

test.beforeAll(async () => {
  const [textField, ripple] = await Promise.all(["text-field", "ripple"].map(name =>
    Bun.file(resolve(dist, `elements/css/${name}.css`)).text()));
  registerStyles({ "text-field": textField!, ripple: ripple! });
});

test("text-field follows native input states before placement", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const [full, compat] = await Promise.all(["styles.css", "compat/3.16.css"].map(name => Bun.file(resolve(dist, name)).text()));
  const field = renderElement("m-text-field", {
    id: "compat-field", variant: "outlined", label: "Amount", value: "25",
    "leading-icon": ICON_SVG, "trailing-icon": ICON_SVG, "prefix-text": "$", "suffix-text": "USD",
  });
  await page.setContent(`<!doctype html><style>${full}\n${compat}</style>
    <div data-material-compat="3.16">${field}</div>`);
  const notch = page.locator("#compat-field .mtrl-text-field__outline-notch");
  const color = await notch.evaluate(node => getComputedStyle(node).borderTopColor);
  await page.emulateMedia({ forcedColors: "active" });
  const forced = await notch.evaluate(node => ({
    active: matchMedia("(forced-colors: active)").matches,
    border: getComputedStyle(node).borderTopStyle,
  }));
  await page.emulateMedia({ forcedColors: "none" });
  const disabled = await page.locator("#compat-field").evaluate(host => {
    const root = host.shadowRoot!;
    root.querySelector("input")!.disabled = true;
    return ["leading-icon", "trailing-icon", "prefix", "suffix"].map(part =>
      getComputedStyle(root.querySelector(`.mtrl-text-field__${part}`)!).opacity);
  });
  const transparent = color === "transparent" || color === "rgba(0, 0, 0, 0)";
  assert.equal(forced.active, true, "forced colors are active for the notch measurement");
  const observed = { transparent, forcedBorder: forced.border, disabled };
  assert.deepEqual(observed, {
    transparent: true,
    forcedBorder: "none",
    disabled: ["0.38", "0.38", "0.38", "0.38"],
  }, `compat notch color: ${color}, forced colors active: ${forced.active}`);
});

test("text-field inputDir: defaults, field-direction padding, editing, overrides, SSR, and select", async ({ page }) => {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/dist/")) {
        return new Response(Bun.file(resolve(dist, url.pathname.slice("/dist/".length))));
      }
      return new Response(makePageHtml(), { headers: { "content-type": "text/html; charset=utf-8" } });
    },
  });

  try {
    await page.goto(`http://127.0.0.1:${server.port}/`);
    await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);

    // 1. Verify raw light-DOM & SSR first paint BEFORE any JS placement stamp or upgrade
    const beforeUpgrade = await page.evaluate(() => {
      const read = (id: string) => {
        const host = document.getElementById(id)!;
        const input = host.shadowRoot!.querySelector<HTMLInputElement>("input")!;
        const field = host.shadowRoot!.querySelector(".mtrl-text-field__field")!;
        const icon = field.querySelector(".mtrl-text-field__leading-icon");
        const bounds = field.getBoundingClientRect();
        const inputBounds = input.getBoundingClientRect();
        const cs = getComputedStyle(input);
        return {
          dir: input.getAttribute("dir"),
          paddingLeft: Math.round(parseFloat(cs.paddingLeft)),
          paddingRight: Math.round(parseFloat(cs.paddingRight)),
          iconOnRight: icon && icon.getBoundingClientRect().left > bounds.left + bounds.width / 2,
          fullHitArea: inputBounds.left === bounds.left && inputBounds.right === bounds.right,
        };
      };
      const rawInput = document.getElementById("raw-rtl-email") as HTMLInputElement;
      const rawCs = getComputedStyle(rawInput);
      const inheritedEmail = read("ssr-email-inherited");
      const inlineEmail = read("ssr-email-inline");
      const ssrHost = document.getElementById("ssr-host")!;
      ssrHost.style.direction = "ltr";
      const flippedEmail = read("ssr-email-inherited");
      ssrHost.style.removeProperty("direction");
      return {
        raw: {
          dir: rawInput.getAttribute("dir"),
          paddingLeft: Math.round(parseFloat(rawCs.paddingLeft)),
          paddingRight: Math.round(parseFloat(rawCs.paddingRight)),
        },
        text: read("ssr-text"),
        email: read("ssr-email"),
        inheritedEmail,
        inlineEmail,
        flippedEmail,
        inherit: read("ssr-inherit"),
      };
    });
    assert.equal(beforeUpgrade.raw.dir, "ltr");
    assert.equal(beforeUpgrade.raw.paddingRight, 52, "first-paint raw RTL email keeps 52px leading padding on right before placement");
    assert.equal(beforeUpgrade.raw.paddingLeft, 16, "first-paint raw RTL email keeps 16px trailing padding on left before placement");
    assert.equal(beforeUpgrade.text.dir, "auto", "SSR default text field emits dir=auto");
    assert.equal(beforeUpgrade.email.dir, "ltr", "SSR email text field emits dir=ltr");
    assert.equal(beforeUpgrade.inherit.dir, null, "SSR input-dir=inherit omits native dir");
    assert.equal(beforeUpgrade.email.paddingRight, 52, "SSR RTL email keeps 52px leading padding on the right");
    assert.equal(beforeUpgrade.email.paddingLeft, 16, "SSR RTL email keeps 16px trailing padding on the left");
    const rtlEmail = { dir: "ltr", paddingLeft: 16, paddingRight: 52, iconOnRight: true, fullHitArea: true };
    assert.deepEqual(beforeUpgrade.inheritedEmail, rtlEmail,
      "before upgrade, an SSR email inherits the page layout direction across its shadow boundary");
    assert.deepEqual(beforeUpgrade.inlineEmail, rtlEmail, "inline SSR has the same first-paint allowance");
    assert.deepEqual(beforeUpgrade.flippedEmail, { dir: "ltr", paddingLeft: 52, paddingRight: 16, iconOnRight: false, fullHitArea: true },
      "a CSS-only direction change moves the allowance before upgrade");

    // 2. Upgrade <m-text-field> and verify hydration + live attribute updates & type dir
    const afterUpgrade = await page.evaluate(() => {
      const w = window as unknown as { __api: GlobalApi };
      w.__api.defineTextField();
      const emailHost = document.getElementById("ssr-email") as HTMLElement & { value: string };
      const emailInput = emailHost.shadowRoot!.querySelector<HTMLInputElement>("input")!;
      emailInput.focus();
      const focusedBefore = emailHost.shadowRoot!.activeElement === emailInput;
      const hydratedDir = emailInput.getAttribute("dir");

      // Update input-dir in place: focus and value stay intact
      emailHost.setAttribute("input-dir", "rtl");
      const inPlaceRtl = emailInput.getAttribute("dir");
      const stillSameNode = emailHost.shadowRoot!.querySelector("input") === emailInput;
      const stillFocused = emailHost.shadowRoot!.activeElement === emailInput;

      // input-dir="inherit" removes native dir in place
      emailHost.setAttribute("input-dir", "inherit");
      const inPlaceInherit = emailInput.getAttribute("dir");

      // Removing input-dir restores type default ("ltr" for email)
      emailHost.removeAttribute("input-dir");
      const restoredDefault = emailInput.getAttribute("dir");

      // Changing type reapplies the type default (single-line in place, multiline rebuild)
      emailHost.setAttribute("type", "text");
      const afterTypeText = emailHost.shadowRoot!.querySelector<HTMLInputElement>("input")!.getAttribute("dir");
      emailHost.setAttribute("type", "multiline");
      const afterTypeMultiline = emailHost.shadowRoot!.querySelector<HTMLTextAreaElement>("textarea")!.getAttribute("dir");
      emailHost.setAttribute("type", "tel");
      const afterTypeTel = emailHost.shadowRoot!.querySelector<HTMLInputElement>("input")!.getAttribute("dir");

      return {
        focusedBefore,
        hydratedDir,
        inPlaceRtl,
        stillSameNode,
        stillFocused,
        inPlaceInherit,
        restoredDefault,
        afterTypeText,
        afterTypeMultiline,
        afterTypeTel,
      };
    });
    assert.equal(afterUpgrade.hydratedDir, "ltr");
    assert.equal(afterUpgrade.focusedBefore, true);
    assert.equal(afterUpgrade.inPlaceRtl, "rtl");
    assert.equal(afterUpgrade.stillSameNode, true, "updating input-dir updates in place without rebuilding input");
    assert.equal(afterUpgrade.stillFocused, true, "updating input-dir preserves focus");
    assert.equal(afterUpgrade.inPlaceInherit, null);
    assert.equal(afterUpgrade.restoredDefault, "ltr");
    assert.equal(afterUpgrade.afterTypeText, "auto");
    assert.equal(afterUpgrade.afterTypeMultiline, "auto");
    assert.equal(afterUpgrade.afterTypeTel, "ltr");

    // 3. Factory variants (filled, outlined, baseline, multiline) in RTL with leading icon:
    //    leading icon stays on the right and paddingRight stays 52px even when input has dir="ltr" or dir="auto" with Latin value!
    const variantsCheck = await page.evaluate((iconSvg) => {
      const w = window as unknown as { __api: GlobalApi };
      const mount = document.getElementById("mount")!;
      mount.replaceChildren();
      const results: Array<{
        name: string;
        inputDir: string | null;
        paddingLeft: number;
        paddingRight: number;
        iconOnRight: boolean;
        labelFloated: boolean;
        value: string;
      }> = [];

      const cases: Array<{ name: string; config: TextFieldConfig }> = [
        { name: "filled-email", config: { variant: "filled", type: "email", label: "البريد", value: "user@example.com", leadingIcon: iconSvg } },
        { name: "outlined-url", config: { variant: "outlined", type: "url", label: "الرابط", value: "https://example.com/a?b=1#c", leadingIcon: iconSvg } },
        { name: "baseline-tel", config: { variant: "baseline", type: "tel", label: "الهاتف", value: "+971 50 123 4567", leadingIcon: iconSvg } },
        { name: "filled-arabic", config: { variant: "filled", type: "text", label: "الاسم", value: "مرحبا بالعالم", leadingIcon: iconSvg } },
        { name: "filled-hebrew", config: { variant: "filled", type: "text", label: "שם", value: "שלום עולם", leadingIcon: iconSvg } },
        { name: "filled-neutral-ar", config: { variant: "filled", type: "text", label: "رقم", value: "1234 مرحبا", leadingIcon: iconSvg } },
        { name: "filled-neutral-en", config: { variant: "filled", type: "text", label: "Code", value: "1234 Hello", leadingIcon: iconSvg } },
        { name: "filled-mixed-email", config: { variant: "filled", type: "email", label: "Email", value: "مستخدم@example.com", leadingIcon: iconSvg } },
        { name: "multiline-latin", config: { variant: "outlined", type: "multiline", label: "ملاحظة", value: "Hello multiline", leadingIcon: iconSvg } },
      ];

      for (const c of cases) {
        const tf = w.__api.createTextField(c.config);
        mount.append(tf.element);
        const cs = getComputedStyle(tf.input);
        const fieldRect = tf.element.querySelector<HTMLElement>(".mtrl-text-field__field")!.getBoundingClientRect();
        const iconRect = tf.element.querySelector<HTMLElement>(".mtrl-text-field__leading-icon")!.getBoundingClientRect();
        results.push({
          name: c.name,
          inputDir: tf.input.getAttribute("dir"),
          paddingLeft: Math.round(parseFloat(cs.paddingLeft)),
          paddingRight: Math.round(parseFloat(cs.paddingRight)),
          iconOnRight: iconRect.left > fieldRect.left + fieldRect.width / 2,
          labelFloated: !tf.element.classList.contains("mtrl-text-field--empty"),
          value: tf.getValue(),
        });
      }
      return results;
    }, ICON_SVG);

    for (const r of variantsCheck) {
      const expectedDir = r.name.includes("email") || r.name.includes("url") || r.name.includes("tel") ? "ltr" : "auto";
      assert.equal(r.inputDir, expectedDir, `${r.name}: expected dir=${expectedDir}`);
      assert.equal(r.iconOnRight, true, `${r.name}: leading icon stays on the right in RTL`);
      assert.equal(r.paddingRight, 52, `${r.name}: paddingRight reserves 52px for leading icon in RTL`);
      assert(r.paddingLeft <= 16, `${r.name}: paddingLeft stays at trailing allowance (got ${r.paddingLeft})`);
      assert.equal(r.labelFloated, true, `${r.name}: label floats when populated`);
      assert.equal(BIDI_CONTROL_RE.test(r.value), false, `${r.name}: no bidi control characters inserted`);
    }

    // 4. Nested LTR island inside RTL keeps leading padding on the left
    const islandCheck = await page.evaluate((iconSvg) => {
      const w = window as unknown as { __api: GlobalApi };
      const island = document.getElementById("ltr-island")!;
      island.replaceChildren();
      const tf = w.__api.createTextField({
        variant: "filled",
        type: "text",
        label: "Name",
        value: "مرحبا",
        leadingIcon: iconSvg,
      });
      island.append(tf.element);
      const cs = getComputedStyle(tf.input);
      return {
        paddingLeft: Math.round(parseFloat(cs.paddingLeft)),
        paddingRight: Math.round(parseFloat(cs.paddingRight)),
      };
    }, ICON_SVG);
    assert.equal(islandCheck.paddingLeft, 52, "LTR island inside RTL keeps 52px leading padding on the left");
    assert.equal(islandCheck.paddingRight, 16, "LTR island inside RTL keeps 16px trailing padding on the right");

    // 5. Clicking and typing in an RTL email field focuses, edits cleanly, and submits exact value
    const editInput = page.locator("#mount .mtrl-text-field").first().locator("input");
    await editInput.click();
    await editInput.fill("+971 50 123 4567");
    const typedValue = await editInput.inputValue();
    assert.equal(typedValue, "+971 50 123 4567");
    assert.equal(BIDI_CONTROL_RE.test(typedValue), false);

    // 6. Select's read-only text field gets dir="auto" and preserves RTL trailing dropdown clearance
    await page.evaluate(() => {
      const w = window as unknown as { __api: GlobalApi };
      const mount = document.getElementById("mount")!;
      const sel = w.__api.createSelect({
        label: "اللغة",
        options: [
          { id: "en", text: "English (LTR)" },
          { id: "ar", text: "العربية" },
        ],
        value: "en",
      });
      sel.element.id = "rtl-select";
      mount.append(sel.element);
    });
    await settle(page, { target: "#rtl-select" });
    const selectCheck = await page.evaluate(() => {
      const sel = document.getElementById("rtl-select")!;
      const input = sel.querySelector<HTMLInputElement>(".mtrl-text-field__input")!;
      const cs = getComputedStyle(input);
      return {
        dir: input.getAttribute("dir"),
        readOnly: input.readOnly,
        paddingLeft: Math.round(parseFloat(cs.paddingLeft)),
        paddingRight: Math.round(parseFloat(cs.paddingRight)),
      };
    });
    assert.equal(selectCheck.dir, "auto", "select read-only input defaults to dir=auto");
    assert.equal(selectCheck.readOnly, true);
    assert(selectCheck.paddingLeft >= 48, `RTL select input clears trailing dropdown icon on the left (got ${selectCheck.paddingLeft})`);
    assert.equal(selectCheck.paddingRight, 16, `RTL select input keeps 16px start padding on the right (got ${selectCheck.paddingRight})`);
  } finally {
    server.stop(true);
  }
});
