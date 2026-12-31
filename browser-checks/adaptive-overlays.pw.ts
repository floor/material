import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import type { DialogComponent } from "../src/components/dialog";
import type { AdaptiveSelection } from "../src/components/menu/adaptive";
import { baseStyles, componentStyles, resolveStyleDependencies } from "../scripts/style-manifest";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");
test.describe.configure({ timeout: 20_000 });

type Lab = Window & {
  dialog: DialogComponent;
  selection: AdaptiveSelection;
  choices: string[];
  ready: boolean;
  firstShow?: { fullscreen: boolean; role: string | null; close: boolean; icon: boolean };
};

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  const entry = resolve("adaptive-overlays-fixture.ts");
  const script = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    plugins: [{
      name: "adaptive-overlays-fixture",
      setup(build) {
        build.onResolve({ filter: /adaptive-overlays-fixture\.ts$/ }, () => ({ path: entry }));
        build.onLoad({ filter: /adaptive-overlays-fixture\.ts$/ }, () => ({
          loader: "ts",
          contents: `
            import { createAdaptiveDialog } from "./src/components/dialog/adaptive";
            import { createAdaptiveSelection } from "./src/components/menu/adaptive";
            const params = new URLSearchParams(location.search);
            if (params.has("top")) {
              const showModal = HTMLDialogElement.prototype.showModal;
              HTMLDialogElement.prototype.showModal = function () {
                if (this.classList.contains("mtrl-dialog") && !window.firstShow) {
                  window.firstShow = {
                    fullscreen: this.classList.contains("mtrl-dialog--fullscreen"),
                    role: this.getAttribute("role"),
                    close: !!this.querySelector(".mtrl-dialog__header-close"),
                    icon: !!this.querySelector("#original-icon"),
                  };
                }
                showModal.call(this);
              };
            }
            const icon = document.createElement("span");
            icon.id = "original-icon";
            icon.textContent = "!";
            const explicit = params.has("explicit");
            const dialog = createAdaptiveDialog({
              title: "Edit profile", icon, animationDuration: 0,
              ...(params.has("top") ? { layer: "top", open: params.has("initial") } : {}),
              content: '<label>Display name <input id="name"></label>',
              ...(explicit ? { compactSize: "medium", role: "dialog", closeButton: true } : {}),
            });
            document.getElementById("dialog-opener").onclick = () => dialog.open();
            const choices = [];
            const selection = createAdaptiveSelection({
              opener: document.getElementById("selection-opener"),
              ariaLabel: "Account",
              items: [
                { id: "alpha", text: "Alpha" },
                { id: "disabled", text: "Unavailable", disabled: true },
                { id: "beta", text: "Beta" },
              ],
              onSelect: choice => choices.push(choice),
            });
            Object.assign(window, { dialog, selection, choices, ready: true });
          `,
        }));
      },
    }],
  });
  assert(script.success, String(script.logs));
  const module = await script.outputs[0]!.text();
  const components = resolveStyleDependencies(["dialog", "menu", "bottom-sheet", "list", "radios"]);
  const sheets = [...baseStyles, "breakpoints", ...components.map(name => componentStyles[name]!.source)];
  const css = compileString(sheets.map(path => `@use "${path}";`).join("\n"), {
    loadPaths: [resolve("src/styles")], logger: Logger.silent,
  }).css;
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/fixture.js") return new Response(module, { headers: { "content-type": "text/javascript" } });
    if (path === "/fixture.css") return new Response(css, { headers: { "content-type": "text/css" } });
    return new Response(`<!doctype html><link rel="stylesheet" href="/fixture.css">
      <button id="dialog-opener">Edit</button><button id="selection-opener">Choose account</button>
      <script type="module" src="/fixture.js"></script>`, { headers: { "content-type": "text/html" } });
  } });
});
test.afterAll(() => server?.stop());

const at = (page: Page, width: number) => page.setViewportSize({ width, height: 700 });
const visit = async (page: Page, explicit = false) => {
  await page.goto(new URL(explicit ? "?explicit" : ".", server.url).href);
  await page.waitForFunction(() => (window as unknown as Lab).ready);
};
const focused = (page: Page, id: string) => page.waitForFunction(id => document.activeElement?.id === id, id);
const choices = (page: Page) => page.evaluate(() => (window as unknown as Lab).choices);

test("an open dialog changes anatomy in place and preserves its form and focus", async ({ page }) => {
  await at(page, 600);
  await visit(page);
  assert.equal(await page.locator(".mtrl-dialog").count(), 0);
  await page.locator("#dialog-opener").press("Enter");
  const basic = page.getByRole("alertdialog", { name: "Edit profile" });
  await basic.waitFor();
  const input = page.locator("#name");
  await input.fill("Unsubmitted input");
  await input.focus();
  assert.equal(await basic.locator("#original-icon").count(), 1);
  assert.equal(await basic.getByRole("button", { name: "Close dialog" }).count(), 0);

  await at(page, 599);
  const full = page.getByRole("dialog", { name: "Edit profile" });
  await full.waitFor();
  assert.equal(await full.locator("#original-icon").count(), 0);
  const close = full.getByRole("button", { name: "Close dialog" });
  await close.waitFor();
  assert.equal(await input.inputValue(), "Unsubmitted input");
  await focused(page, "name");
  await close.focus();

  await at(page, 600);
  await basic.waitFor();
  assert.equal(await basic.locator("#original-icon").count(), 1);
  assert.equal(await input.inputValue(), "Unsubmitted input");
  assert(await page.evaluate(() => (window as unknown as Lab).dialog.element === document.querySelector(".mtrl-dialog")));
  await focused(page, "name");
  await page.keyboard.press("Escape");
  await focused(page, "dialog-opener");
  await page.evaluate(() => (window as unknown as Lab).dialog.destroy());
  assert.equal(await page.locator(".mtrl-dialog").count(), 0);
});

for (const initial of [false, true]) {
  test(`top-layer dialog is fullscreen when first shown at 599px (${initial ? "born open" : "triggered"})`, async ({ page }) => {
    await at(page, 599);
    await page.goto(new URL(initial ? "?top&initial" : "?top", server.url).href);
    await page.waitForFunction(() => (window as unknown as Lab).ready);
    if (!initial) await page.locator("#dialog-opener").press("Enter");
    assert.deepEqual(await page.evaluate(() => (window as unknown as Lab).firstShow), {
      fullscreen: true, role: "dialog", close: true, icon: false,
    });
    const firstPaint = page.getByRole("dialog", { name: "Edit profile" });
    assert.equal(await firstPaint.getByRole("button", { name: "Close dialog" }).count(), 1);
    assert.deepEqual(await firstPaint.evaluate(element => {
      const { width, height } = element.getBoundingClientRect();
      return { width, height };
    }), { width: 599, height: 700 });
  });
}

test("explicit dialog role, close affordance, and compact size are preserved", async ({ page }) => {
  await at(page, 599);
  await visit(page, true);
  await page.locator("#dialog-opener").press("Enter");
  const dialog = page.getByRole("dialog", { name: "Edit profile" });
  await dialog.getByRole("button", { name: "Close dialog" }).waitFor();
  assert.equal(await dialog.locator("#original-icon").count(), 1);
  await at(page, 600);
  assert.equal(await dialog.getByRole("button", { name: "Close dialog" }).count(), 1);
  assert.equal(await dialog.locator("#original-icon").count(), 1);
});

test("a live selection carries active focus in both directions and commits once", async ({ page }) => {
  await at(page, 600);
  await visit(page);
  const trigger = page.locator("#selection-opener");
  assert.equal(await page.locator(".mtrl-menu, .mtrl-bottom-sheet").count(), 0);
  await trigger.click();
  const menu = page.getByRole("menu", { name: "Account" });
  const beta = menu.getByRole("menuitemradio", { name: "Beta" });
  await beta.focus();
  assert.equal(await menu.getByRole("menuitemradio", { name: "Unavailable" }).getAttribute("aria-disabled"), "true");
  assert.equal(await beta.getAttribute("aria-checked"), "false");

  await at(page, 599);
  const sheet = page.getByRole("dialog", { name: "Account" });
  await sheet.waitFor();
  const radio = sheet.getByRole("radio", { name: "Beta" });
  await page.waitForFunction(() => document.activeElement?.matches('input[type="radio"][value="beta"]'));
  assert(await sheet.getByRole("radio", { name: "Unavailable" }).isDisabled());
  assert.equal(await radio.isChecked(), false);
  assert.equal(await menu.count(), 0);
  assert.deepEqual(await choices(page), []);

  await at(page, 600);
  await beta.waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute("data-id") === "beta");
  assert.equal(await sheet.count(), 0);
  await page.keyboard.press("Enter");
  await focused(page, "selection-opener");
  assert.deepEqual(await choices(page), ["beta"]);
  assert.equal(await page.evaluate(() => (window as unknown as Lab).selection.getValue()), "beta");
});

test("the sheet accepts one choice, Escape restores the opener, and destroy tears down", async ({ page }) => {
  await at(page, 599);
  await visit(page);
  const trigger = page.locator("#selection-opener");
  const sheet = page.getByRole("dialog", { name: "Account" });
  await trigger.click();
  await sheet.getByText("Alpha", { exact: true }).click();
  await focused(page, "selection-opener");
  assert.deepEqual(await choices(page), ["alpha"]);
  await page.evaluate(() => (window as unknown as Lab).selection.setValue("beta"));
  await trigger.click();
  assert(await sheet.getByRole("radio", { name: "Beta" }).isChecked());
  await page.keyboard.press("Escape");
  await focused(page, "selection-opener");
  assert.equal(await sheet.count(), 0);
  assert.deepEqual(await choices(page), ["alpha"]);
  await trigger.click();
  await sheet.waitFor();
  await page.evaluate(() => (window as unknown as Lab).selection.destroy());
  await at(page, 600);
  await trigger.click();
  assert.equal(await page.locator(".mtrl-menu, .mtrl-bottom-sheet").count(), 0);
  assert.equal(await trigger.getAttribute("aria-expanded"), null);
});
