#!/usr/bin/env bun
/** Browser check for the menu-owned icon-button opener (#1135). Run after build. */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

const bundle = await Bun.build({
  entrypoints: [resolve("src/components/menu/index.ts")],
  target: "browser",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
});
assert(bundle.success, String(bundle.logs));
const menuJs = await bundle.outputs[0].text();

const MORE_ICON = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm0 6a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm0 6a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"/></svg>';
const PLAIN_CIRCLE_ICON = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>';
const EXPLICIT_RED_ICON = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="rgb(255, 0, 0)"/></svg>';

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/menu.js") return new Response(menuJs, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/styles.css") return new Response(Bun.file("dist/styles.css"));
    if (path.startsWith("/dist/")) return new Response(Bun.file(path.slice(1)), { headers: { "Content-Type": "text/javascript" } });
    if (path === "/factory") {
      return new Response(`<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css"></head>
        <body>
          <div id="actions"></div>
          <div id="second-mount"></div>
          <div id="disabled-actions"></div>
          <div id="vibrant-actions"></div>
          <div id="explicit-fill-actions"></div>
          <a id="ext-disabled-link" href="#should-not-navigate" aria-disabled="true">External link</a>
          <script type="module">
            import createMenu from "/menu.js";
            const icon = ${JSON.stringify(MORE_ICON)};
            const plainCircle = ${JSON.stringify(PLAIN_CIRCLE_ICON)};
            const explicitRed = ${JSON.stringify(EXPLICIT_RED_ICON)};
            const items = [
              { id: "edit", text: "Edit" },
              { id: "delete", text: "Delete" },
            ];
            window.__menu = createMenu({
              opener: { kind: "icon-button", mount: document.getElementById("actions"), icon, label: "More actions", selected: false, disabled: false },
              items,
              color: "standard",
            });
            window.__disabledMenu = createMenu({
              opener: { kind: "icon-button", mount: document.getElementById("disabled-actions"), icon, label: "Disabled actions", disabled: true },
              items,
              color: "standard",
            });
            window.__vibrantMenu = createMenu({
              opener: { kind: "icon-button", mount: document.getElementById("vibrant-actions"), icon: plainCircle, label: "Vibrant actions", selected: true },
              items,
              color: "vibrant",
            });
            window.__explicitFillMenu = createMenu({
              opener: { kind: "icon-button", mount: document.getElementById("explicit-fill-actions"), icon: explicitRed, label: "Explicit fill", selected: true },
              items,
              color: "vibrant",
            });
            window.__extDisabledLinkMenu = createMenu({
              opener: document.getElementById("ext-disabled-link"),
              items,
            });
            window.__replaceOpener = () => {
              window.__menu.setOpener({
                kind: "icon-button",
                mount: document.getElementById("second-mount"),
                icon,
                label: "Replaced actions",
              });
            };
            window.__destroyAndSetOpener = () => {
              window.__disabledMenu.destroy();
              window.__disabledMenu.setOpener({
                kind: "icon-button",
                mount: document.getElementById("second-mount"),
                icon,
                label: "Orphan",
              });
            };
          </script>
        </body></html>`, { headers: { "Content-Type": "text/html" } });
    }
    if (path === "/element") {
      return new Response(`<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css"></head>
        <body>
          <button id="ext-anchor" type="button">External</button>
          <m-menu id="el-menu" anchor="ext-anchor">
            <m-menu-item value="edit">Edit</m-menu-item>
            <m-menu-item value="delete">Delete</m-menu-item>
          </m-menu>
          <script type="module">
            import "/dist/elements/css/menu.js";
            import { defineMenu } from "/dist/elements/index.js";
            defineMenu();
            const el = document.getElementById("el-menu");
            el.openerIconButton = { icon: ${JSON.stringify(MORE_ICON)}, label: "Element actions", selected: false, disabled: false };
            window.__el = el;
          </script>
        </body></html>`, { headers: { "Content-Type": "text/html" } });
    }
    return new Response("Not found", { status: 404 });
  },
});

const base = `http://127.0.0.1:${server.port}`;

async function verifyPage(page: Page, engine: string): Promise<void> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto(`${base}/factory`, { waitUntil: "load" });
  const btn = page.locator("#actions button");
  assert.equal(await btn.count(), 1, `${engine}: owned icon-button mounted in #actions`);
  assert.equal(await btn.getAttribute("aria-label"), "More actions", `${engine}: accessible label`);
  assert.equal(await btn.getAttribute("aria-haspopup"), "true", `${engine}: aria-haspopup`);
  assert.equal(await btn.getAttribute("aria-expanded"), "false", `${engine}: aria-expanded initial`);
  assert.equal(await btn.locator("svg").count(), 1, `${engine}: icon rendered`);

  // Pointer click opens menu and updates aria-expanded; icon stays intact
  await btn.click();
  await page.waitForTimeout(100);
  assert.equal(await btn.getAttribute("aria-expanded"), "true", `${engine}: aria-expanded after click`);
  assert.equal(await btn.locator("svg").count(), 1, `${engine}: icon intact while open`);

  // Escape closes menu and returns focus to the owned button
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  assert.equal(await btn.getAttribute("aria-expanded"), "false", `${engine}: aria-expanded after Escape`);
  const focusedLabel = await page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
  assert.equal(focusedLabel, "More actions", `${engine}: Escape returns focus to owned button`);

  // Keyboard Enter opens menu
  await page.keyboard.press("Enter");
  await page.waitForTimeout(100);
  assert.equal(await btn.getAttribute("aria-expanded"), "true", `${engine}: Enter opens menu`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);

  // Disabled owned button cannot open menu
  const disBtn = page.locator("#disabled-actions button");
  assert.equal(await disBtn.isDisabled(), true, `${engine}: disabled button is disabled`);
  await disBtn.click({ force: true });
  await page.waitForTimeout(100);
  assert.equal(await disBtn.getAttribute("aria-expanded"), "false", `${engine}: disabled button stays closed`);

  // Vibrant selected button paints plain SVG child with currentColor (white) and preserves explicit fills
  const vibBtn = page.locator("#vibrant-actions button");
  assert.equal(await vibBtn.count(), 1, `${engine}: vibrant selected button mounted`);
  const circlePaint = await page.evaluate(() => {
    const plainCircle = document.querySelector("#vibrant-actions button circle");
    const explicitCircle = document.querySelector("#explicit-fill-actions button circle");
    const iconWrap = document.querySelector("#vibrant-actions button .mtrl-menu__opener-icon");
    return {
      iconColor: iconWrap ? getComputedStyle(iconWrap).color : null,
      plainFill: plainCircle ? getComputedStyle(plainCircle).fill : null,
      explicitFill: explicitCircle ? getComputedStyle(explicitCircle).fill : null,
    };
  });
  assert.equal(circlePaint.plainFill, circlePaint.iconColor, `${engine}: plain SVG child inherits currentColor`);
  assert.equal(circlePaint.explicitFill, "rgb(255, 0, 0)", `${engine}: explicit SVG fill is preserved`);

  // External <a href="#should-not-navigate" aria-disabled="true"> opens menu without navigating
  const extLink = page.locator("#ext-disabled-link");
  const extBox = await extLink.boundingBox();
  assert(extBox, `${engine}: #ext-disabled-link boundingBox`);
  await page.mouse.click(extBox.x + extBox.width / 2, extBox.y + extBox.height / 2);
  await page.waitForTimeout(100);
  assert.equal(await extLink.getAttribute("aria-expanded"), "true", `${engine}: external aria-disabled link opens menu`);
  assert.equal(await page.evaluate(() => window.location.hash), "", `${engine}: external aria-disabled link does not navigate`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  await extLink.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(100);
  assert.equal(await extLink.getAttribute("aria-expanded"), "true", `${engine}: external aria-disabled link opens on Enter`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);

  // Replacing owned opener while open syncs aria-expanded, active class, and Escape focus return
  await btn.click();
  await page.waitForTimeout(100);
  await page.evaluate(() => (window as unknown as { __replaceOpener: () => void }).__replaceOpener());
  const replacedBtn = page.locator("#second-mount button");
  assert.equal(await btn.count(), 0, `${engine}: old owned button removed`);
  assert.equal(await replacedBtn.getAttribute("aria-expanded"), "true", `${engine}: replaced button inherits aria-expanded="true"`);
  assert.equal(await replacedBtn.evaluate((el) => el.classList.contains("mtrl-menu__opener--active")), true, `${engine}: replaced button inherits active class`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  assert.equal(await replacedBtn.getAttribute("aria-expanded"), "false", `${engine}: replaced button closes on Escape`);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Replaced actions", `${engine}: Escape focuses replaced button`);

  // setOpener after destroy mounts no orphan button
  await page.evaluate(() => (window as unknown as { __destroyAndSetOpener: () => void }).__destroyAndSetOpener());
  assert.equal(await page.locator("#second-mount button").count(), 1, `${engine}: setOpener after destroy mounts no orphan`);

  // Custom element <m-menu>.openerIconButton
  await page.goto(`${base}/element`, { waitUntil: "load" });
  const elState = await page.evaluate(() => {
    const el = document.getElementById("el-menu") as HTMLElement & { openerIconButton: unknown };
    const srBtn = el.shadowRoot?.querySelector("button");
    return {
      hasShadowBtn: !!srBtn,
      label: srBtn?.getAttribute("aria-label"),
      expanded: srBtn?.getAttribute("aria-expanded"),
      hasSvg: !!srBtn?.querySelector("svg"),
    };
  });
  assert.equal(elState.hasShadowBtn, true, `${engine}: element owned icon button mounted`);
  assert.equal(elState.label, "Element actions", `${engine}: element button label`);
  assert.equal(elState.expanded, "false", `${engine}: element button aria-expanded`);
  assert.equal(elState.hasSvg, true, `${engine}: element button svg`);

  // Replace openerIconButton while open, then clear back to external anchor while open
  await page.evaluate((icon) => {
    const el = document.getElementById("el-menu") as HTMLElement & { openerIconButton: unknown; show: () => void };
    el.show();
    el.openerIconButton = { icon, label: "Replaced element actions" };
  }, MORE_ICON);
  const replacedElState = await page.evaluate(() => {
    const el = document.getElementById("el-menu") as HTMLElement;
    const srBtn = el.shadowRoot?.querySelector("button");
    return {
      label: srBtn?.getAttribute("aria-label"),
      expanded: srBtn?.getAttribute("aria-expanded"),
      active: srBtn?.classList.contains("mtrl-menu__opener--active"),
    };
  });
  assert.equal(replacedElState.label, "Replaced element actions", `${engine}: replaced element button label`);
  assert.equal(replacedElState.expanded, "true", `${engine}: replaced element button stays expanded`);
  assert.equal(replacedElState.active, true, `${engine}: replaced element button keeps active class`);

  // Clearing openerIconButton while open restores external anchor with expanded=true, then Escape focuses anchor
  await page.evaluate(() => {
    const el = document.getElementById("el-menu") as HTMLElement & { openerIconButton: unknown };
    el.openerIconButton = null;
  });
  const afterClear = await page.evaluate(() => {
    const el = document.getElementById("el-menu") as HTMLElement & { anchor: HTMLElement | null };
    const ext = document.getElementById("ext-anchor");
    return {
      hasShadowBtn: !!el.shadowRoot?.querySelector("button"),
      anchorId: el.anchor?.id,
      extExpanded: ext?.getAttribute("aria-expanded"),
    };
  });
  assert.equal(afterClear.hasShadowBtn, false, `${engine}: clearing openerIconButton removes owned button`);
  assert.equal(afterClear.anchorId, "ext-anchor", `${engine}: clearing openerIconButton restores anchor`);
  assert.equal(afterClear.extExpanded, "true", `${engine}: restored anchor gets aria-expanded="true" while open`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => document.getElementById("ext-anchor")?.getAttribute("aria-expanded")), "false", `${engine}: restored anchor clears aria-expanded on Escape`);
  assert.equal(await page.evaluate(() => document.activeElement?.id), "ext-anchor", `${engine}: Escape returns focus to restored external anchor`);

  assert.deepEqual(errors, [], `${engine}: no page errors`);
  console.log(`${engine}: menu-owned icon-button opener passed`);
}

try {
  const failures: unknown[] = [];
  const chromium = await launchChromium();
  try {
    const page = await chromium.newPage();
    await verifyPage(page, "chromium");
  } catch (error) {
    failures.push(error);
  } finally {
    await chromium.close();
  }
  const wk = await webkit.launch({ headless: true });
  try {
    const page = await wk.newPage();
    await verifyPage(page, "webkit");
  } catch (error) {
    failures.push(error);
  } finally {
    await wk.close();
  }
  if (failures.length) {
    for (const err of failures) console.error(err);
    process.exit(1);
  }
} finally {
  server.stop();
}
