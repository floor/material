// Editable combobox, in the built factory and the element's own shadow tree.
// https://m3.material.io/components/text-fields/specs (filled and outlined autocomplete)
import assert from "node:assert/strict";
import { webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname.startsWith("/dist/")) return new Response(Bun.file(`.${pathname}`));
    const host = searchParams.has("element");
    const variant = searchParams.has("outlined") ? "outlined" : "filled";
    return new Response(`<!doctype html><html data-theme="baseline" dir="${host ? "rtl" : "ltr"}">
      <link rel="stylesheet" href="/dist/styles.css">
      <form style="width:260px; position:absolute; ${host ? "bottom" : "top"}:10px">
        <button id="after" type="button">After</button>
      </form>
      <script type="module">
        import { createTextField } from "/dist/components/text-field/index.js";
        import "/dist/elements/css/text-field.js";
        import { defineTextField } from "/dist/elements/text-field.js";
        const form = document.querySelector("form");
        const suggestions = [{text:"Alabama", disabled:true}, {text:"Alaska", value:"AK"}, "Alberta",
          ...Array.from({length:50}, (_,i) => "City " + i)];
        const config = { variant:"${variant}", label:"City", autocomplete:"address-level2", name:"city" };
        const element = ${host};
        const field = element ? Object.assign(document.createElement("m-text-field"), { suggestions })
          : createTextField({ ...config, suggestions });
        if (element) for (const [k,v] of Object.entries(config)) field.setAttribute(k, v);
        form.prepend(element ? field : field.element);
        defineTextField();
        form.onsubmit = e => { e.preventDefault(); form.dataset.submit = "yes"; };
        for (const type of ["input", "change"]) form.addEventListener(type, () => {
          form.dataset[type] = String(Number(form.dataset[type] || 0) + 1);
        });
        document.body.dataset.ready = "yes";
      </script>`, { headers: { "Content-Type": "text/html" } });
  },
});

async function check(page: Page, element: boolean, variant: string) {
  await page.goto(`${server.url}?${variant}${element ? "&element" : ""}`);
  await page.waitForSelector("body[data-ready]");
  const input = page.locator("input");
  assert.equal(await input.getAttribute("autocomplete"), "address-level2");
  assert.equal(await input.getAttribute("role"), "combobox");
  await input.focus();
  const popup = page.locator(".mtrl-text-field__suggestions");
  await popup.waitFor({ timeout: 3000 });
  const rows = popup.locator('[role="option"]');
  assert.equal(await rows.count(), 50);
  assert.match(await page.locator('[role="status"]').innerText(), /50 of 53/);
  const surface = await popup.boundingBox();
  const field = await page.locator(".mtrl-text-field__field").boundingBox();
  assert(surface && field && Math.abs(surface.width - field.width) < 1);
  assert(element ? surface.y + surface.height <= field.y + 1 : surface.y >= field.y + field.height - 1);
  assert.equal((await rows.first().boundingBox())?.height, 48);
  await input.fill("AL");
  assert.equal(await rows.count(), 3);
  assert.equal(await input.getAttribute("aria-controls"), await popup.locator('[role="listbox"]').getAttribute("id"));
  await input.press("ArrowDown");
  assert.equal(await input.getAttribute("aria-activedescendant"), await rows.nth(1).getAttribute("id"));
  // Native Home on macOS may scroll instead of moving the caret. Never consume it
  // or move the active option, regardless of the platform editing shortcut.
  assert(await input.evaluate(el => el.dispatchEvent(new KeyboardEvent("keydown", {
    key: "Home", bubbles: true, cancelable: true,
  }))));
  assert.equal(await input.getAttribute("aria-activedescendant"), await rows.nth(1).getAttribute("id"));
  await input.press("Enter");
  assert.equal(await input.inputValue(), "AK");
  assert.equal(await input.getAttribute("aria-expanded"), "false");
  assert.equal(await input.getAttribute("aria-activedescendant"), null);
  assert(await input.evaluate(el => el.matches(":focus")));
  const form = page.locator("form");
  assert.equal(await form.getAttribute("data-submit"), null);
  assert.equal(await form.getAttribute("data-input"), "2");
  assert.equal(await form.evaluate(el => new FormData(el as HTMLFormElement).get("city")), "AK");
  await input.press("Tab");
  assert.equal(await form.getAttribute("data-change"), "1");
  await input.fill("free");
  assert.match(await page.locator('[role="status"]').innerText(), /No results/);
  await input.press("Escape");
  assert.equal(await input.inputValue(), "free");
  await input.fill("Al");
  await rows.nth(2).click();
  assert.equal(await input.inputValue(), "Alberta");
  assert(await input.evaluate(el => el.matches(":focus")));
  await input.fill("City");
  await input.press("Escape");
  assert.equal(await input.getAttribute("aria-expanded"), "false");
  await input.press("Enter");
  await page.waitForSelector("form[data-submit]", { timeout: 3000 });
  if (element) {
    await page.evaluate(() => {
      const field = document.querySelector("m-text-field")!;
      field.suggestions = ["New choice"];
      field.closest("form")!.reset();
    });
    await input.focus();
    await rows.first().waitFor();
    assert.equal(await rows.count(), 1);
    assert.equal(await rows.first().innerText(), "New choice");
    await page.evaluate(() => { document.querySelector("m-text-field")!.suggestions = undefined; });
    assert.equal(await input.getAttribute("role"), null);
    assert.equal(await popup.count(), 0);
    assert.equal(await input.getAttribute("autocomplete"), "address-level2");
  }
}

try {
  for (const name of ["chromium", "webkit"]) {
    const browser = name === "chromium" ? await launchChromium({ headless: true }) : await webkit.launch();
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(5000);
      for (const element of [false, true]) for (const variant of ["filled", "outlined"]) {
        await check(page, element, variant);
        console.log(name, element ? "element" : "factory", variant, "passed");
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.stop(true);
}
