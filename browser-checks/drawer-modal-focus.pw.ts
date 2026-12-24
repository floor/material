/**
 * Browser check for #1511 (Chromium, Firefox, WebKit):
 * A modal navigation drawer holding a material custom element (<m-button>) and
 * a slotted link visits every tab stop in DOM order on Tab / Shift+Tab and
 * wraps cleanly at both ends without skipping or yanking focus.
 *
 * Converted from scripts/check-drawer-modal-focus.ts: its loop over Chromium,
 * Firefox and WebKit is gone, and each project runs the body once. Its build
 * and its server start in `beforeAll`; the server stops in `afterAll`.
 */
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { rm, writeFile } from "node:fs/promises";
import { engines, test, type Page } from "./fixtures";

const entry = ".tmp-check-drawer-modal-focus.ts";
let js: string;
let server: Server;
let port: number;

engines("chromium", "firefox", "webkit");

test.use({ plainChromium: true });

test.beforeAll(async () => {
  await writeFile(
    entry,
    `
import { createNavigationDrawer } from "./src/components/drawer/index.ts";
import { defineButton } from "./src/elements/button.ts";

defineButton();

// A shadow host with a <slot> placed inside the drawer so the link is slotted
// across a shadow boundary (light-DOM child of the host, rendered via <slot>).
class SlotBox extends HTMLElement {
  constructor() {
    super();
    const sr = this.attachShadow({ mode: "open" });
    const slot = document.createElement("slot");
    sr.append(slot);
  }
}
if (!customElements.get("test-slot-box")) customElements.define("test-slot-box", SlotBox);

const outside = document.createElement("button");
outside.id = "outside";
outside.textContent = "Outside";
document.body.append(outside);

// First stop: <m-button> (focusable inside open shadow root).
// Middle stop: standard drawer item ("Inbox").
// Last stop: slotted <a href="#slotted"> inside <test-slot-box>.
const header = document.createElement("div");
const firstBtn = document.createElement("m-button");
firstBtn.id = "shadow-btn";
firstBtn.textContent = "Compose";
header.append(firstBtn);

const footer = document.createElement("test-slot-box");
const slottedLink = document.createElement("a");
slottedLink.id = "slotted-link";
slottedLink.href = "#slotted";
slottedLink.textContent = "Help";
footer.append(slottedLink);

const drawer = createNavigationDrawer({
  variant: "modal",
  headline: "Mail",
  items: [{ id: "inbox", label: "Inbox" }],
});
drawer.element.prepend(header);
drawer.element.append(footer);
document.body.append(drawer.element);

drawer.open();

const deepActive = () => {
  let el: Element | null = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
};

const activeTag = () => {
  const el = deepActive();
  if (!el) return "none";
  if (el.id) return el.id;
  const host = (el.getRootNode() as ShadowRoot).host;
  if (host?.id) return host.id;
  return el.getAttribute("data-id") || el.textContent?.trim() || el.tagName;
};

(window as unknown as Record<string, unknown>).__activeTag = activeTag;
(window as unknown as Record<string, unknown>).__drawerReady = () =>
  drawer.element.getAttribute("aria-hidden") !== "true" && activeTag() !== "none";
`,
  );

  const built = await Bun.build({ entrypoints: [entry], target: "browser" });
  await rm(entry, { force: true });
  if (!built.success) {
    console.error(built.logs);
    throw new Error(String(built.logs));
  }
  js = await built.outputs[0]!.text();

  server = createServer((req, res) => {
    if (req.url === "/app.js") {
      res.writeHead(200, { "content-type": "application/javascript" });
      res.end(js);
      return;
    }
    res.writeHead(200, { "content-type": "text/html" });
    res.end('<!doctype html><html><body><script type="module" src="/app.js"></script></body></html>');
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as { port: number }).port;
});

test.afterAll(() => {
  server.close();
});

const active = (page: Page) =>
  page.evaluate(() => (window as unknown as { __activeTag: () => string }).__activeTag());

test("drawer modal focus", async ({ page, browserName }) => {
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction(() => (window as unknown as { __drawerReady?: () => boolean }).__drawerReady?.() === true);
  await page.waitForTimeout(100);

  // Initial focus must land on the first tab stop: <m-button id="shadow-btn">
  assert.equal(await active(page), "shadow-btn", `${browserName}: initial focus should land on shadow-btn`);

  // Tab forward: shadow-btn -> inbox -> slotted-link -> wraps to shadow-btn
  await page.keyboard.press("Tab");
  assert.equal(await active(page), "inbox", `${browserName}: Tab 1 should reach inbox`);

  await page.keyboard.press("Tab");
  assert.equal(await active(page), "slotted-link", `${browserName}: Tab 2 should reach slotted-link`);

  await page.keyboard.press("Tab");
  assert.equal(await active(page), "shadow-btn", `${browserName}: Tab 3 should wrap to shadow-btn`);

  // Shift+Tab backward: shadow-btn -> wraps to slotted-link -> Inbox -> shadow-btn
  await page.keyboard.press("Shift+Tab");
  assert.equal(await active(page), "slotted-link", `${browserName}: Shift+Tab 1 should wrap to slotted-link`);

  await page.keyboard.press("Shift+Tab");
  assert.equal(await active(page), "inbox", `${browserName}: Shift+Tab 2 should reach inbox`);

  await page.keyboard.press("Shift+Tab");
  assert.equal(await active(page), "shadow-btn", `${browserName}: Shift+Tab 3 should reach shadow-btn`);

  console.log(`check-drawer-modal-focus: ${browserName} pass`);
});
