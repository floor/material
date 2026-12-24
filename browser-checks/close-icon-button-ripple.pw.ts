// Converted from scripts/check-close-icon-button-ripple.ts
// Verifies that the dialog header close button and the side-sheet close button
// are real IconButtons (variant: standard, size: s) that produce one
// .mtrl-ripple-wave on press in both factory and custom-element forms, across
// Chromium and WebKit.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { settle } from "../scripts/browser-settle";
import { engines, test, type Browser, type BrowserContext, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");

let scratch: string;
let bundleJs: string;
let fullCss: string;
let server: ReturnType<typeof Bun.serve>;

engines("chromium", "webkit");
test.use({ contextOptions: { viewport: { width: 900, height: 900 } } });

test.beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), "mtrl-close-ripple-"));
  const entry = join(scratch, "entry.js");
  writeFileSync(
    entry,
    [
      `import createDialog from ${JSON.stringify(resolve(root, "dist/components/dialog/index.js"))};`,
      `import createSideSheet from ${JSON.stringify(resolve(root, "dist/components/side-sheet/index.js"))};`,
      `import ${JSON.stringify(resolve(root, "dist/elements/css/dialog.js"))};`,
      `import ${JSON.stringify(resolve(root, "dist/elements/css/side-sheet.js"))};`,
      `import { defineDialog } from ${JSON.stringify(resolve(root, "dist/elements/dialog.js"))};`,
      `import { defineSideSheet } from ${JSON.stringify(resolve(root, "dist/elements/side-sheet.js"))};`,
      `defineDialog();`,
      `defineSideSheet();`,
      `window.__mtrl = { createDialog, createSideSheet };`,
    ].join("\n"),
  );

  const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm" });
  assert.ok(built.success, String(built.logs));
  bundleJs = await built.outputs[0]!.text();
  fullCss = await Bun.file(resolve(root, "dist/styles.css")).text();

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<link rel="stylesheet" href="/styles.css" />
</head>
<body>
<div id="mount"></div>
<script type="module" src="/bundle.js"></script>
</body>
</html>`;

  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const p = new URL(req.url).pathname;
      if (p === "/bundle.js") return new Response(bundleJs, { headers: { "content-type": "text/javascript; charset=utf-8" } });
      if (p === "/styles.css") return new Response(fullCss, { headers: { "content-type": "text/css; charset=utf-8" } });
      return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
    },
  });
});

test.afterAll(() => {
  server.stop(true);
  rmSync(scratch, { recursive: true, force: true });
});

async function pressAndMeasure(page: Page, find: () => { x: number; y: number; isIconButton: boolean } | null, countWaves: () => number) {
  const info = await page.evaluate(find);
  if (!info) return { found: false, isIconButton: false, waves: 0 };
  await page.mouse.move(info.x, info.y);
  await page.mouse.down();
  const waves = await page.evaluate(countWaves);
  await page.mouse.up();
  return { found: true, isIconButton: info.isIconButton, waves };
}

test("close icon-button ripple", async ({ launch, launchBrowser, browserName }) => {
  const engine = browserName;
  // The script launched Chromium with launchChromium() (the persistent context)
  // and WebKit with webkit.launch().
  const browser: Browser | BrowserContext = engine === "chromium" ? await launch() : await launchBrowser();
  const failures: string[] = [];
  try {
    const page = await browser.newPage();
    await page.goto(server.url.href);
    await page.waitForFunction(() => Boolean((window as unknown as { __mtrl?: unknown }).__mtrl));

    // 1. Factory dialog with closeButton: true
    await page.evaluate(() => {
      const { createDialog } = (window as unknown as { __mtrl: { createDialog: (c: Record<string, unknown>) => { open(): void; destroy(): void } } }).__mtrl;
      const d = createDialog({ title: "Dialog title", content: "Body", closeButton: true });
      (window as unknown as { __d?: typeof d }).__d = d;
      d.open();
    });
    await page.waitForSelector(".mtrl-dialog__header-close", { state: "visible" });
    // The dialog moves while it opens: a press at a place read before that misses the button.
    await settle(page);
    const dFactory = await pressAndMeasure(
      page,
      () => {
        const el = document.querySelector<HTMLElement>(".mtrl-dialog__header-close");
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, isIconButton: el.classList.contains("mtrl-icon-button") };
      },
      () => document.querySelectorAll(".mtrl-dialog__header-close .mtrl-ripple-wave").length,
    );
    console.log(`${engine} dialog factory: isIconButton=${dFactory.isIconButton} waves=${dFactory.waves}`);
    if (!dFactory.isIconButton || dFactory.waves !== 1) {
      failures.push(`${engine} dialog factory: expected isIconButton=true waves=1, got ${JSON.stringify(dFactory)}`);
    }
    await page.evaluate(() => (window as unknown as { __d?: { destroy(): void } }).__d?.destroy());

    // 2. <m-dialog> custom element with close-button
    await page.evaluate(() => {
      const el = document.createElement("m-dialog");
      el.setAttribute("title", "Element dialog");
      el.setAttribute("close-button", "");
      el.setAttribute("open", "");
      el.textContent = "Body";
      document.body.append(el);
    });
    await page.waitForFunction(() => {
      const btn = document.querySelector("m-dialog")?.shadowRoot?.querySelector<HTMLElement>(".mtrl-dialog__header-close");
      return Boolean(btn && btn.getBoundingClientRect().width > 0);
    });
    await settle(page);
    const dEl = await pressAndMeasure(
      page,
      () => {
        const el = document.querySelector("m-dialog")?.shadowRoot?.querySelector<HTMLElement>(".mtrl-dialog__header-close");
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, isIconButton: el.classList.contains("mtrl-icon-button") };
      },
      () => document.querySelector("m-dialog")?.shadowRoot?.querySelectorAll(".mtrl-dialog__header-close .mtrl-ripple-wave").length ?? 0,
    );
    console.log(`${engine} <m-dialog>: isIconButton=${dEl.isIconButton} waves=${dEl.waves}`);
    if (!dEl.isIconButton || dEl.waves !== 1) {
      failures.push(`${engine} <m-dialog>: expected isIconButton=true waves=1, got ${JSON.stringify(dEl)}`);
    }
    await page.evaluate(() => document.querySelector("m-dialog")?.remove());

    // 3. Factory side-sheet with closeButton: true
    await page.evaluate(() => {
      const { createSideSheet } = (window as unknown as { __mtrl: { createSideSheet: (c: Record<string, unknown>) => { open(): void; destroy(): void } } }).__mtrl;
      const s = createSideSheet({ title: "Sheet title", content: "Body", closeButton: true, variant: "modal" });
      (window as unknown as { __s?: typeof s }).__s = s;
      s.open();
    });
    await page.waitForSelector(".mtrl-side-sheet__close", { state: "visible" });
    await settle(page);
    const sFactory = await pressAndMeasure(
      page,
      () => {
        const el = document.querySelector<HTMLElement>(".mtrl-side-sheet__close");
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, isIconButton: el.classList.contains("mtrl-icon-button") };
      },
      () => document.querySelectorAll(".mtrl-side-sheet__close .mtrl-ripple-wave").length,
    );
    console.log(`${engine} side-sheet factory: isIconButton=${sFactory.isIconButton} waves=${sFactory.waves}`);
    if (!sFactory.isIconButton || sFactory.waves !== 1) {
      failures.push(`${engine} side-sheet factory: expected isIconButton=true waves=1, got ${JSON.stringify(sFactory)}`);
    }
    await page.evaluate(() => (window as unknown as { __s?: { destroy(): void } }).__s?.destroy());

    // 4. <m-side-sheet> custom element with close-button
    await page.evaluate(() => {
      const el = document.createElement("m-side-sheet");
      el.setAttribute("title", "Element sheet");
      el.setAttribute("variant", "modal");
      el.setAttribute("close-button", "");
      el.setAttribute("open", "");
      el.textContent = "Body";
      document.body.append(el);
    });
    await page.waitForFunction(() => {
      const btn = document.querySelector("m-side-sheet")?.shadowRoot?.querySelector<HTMLElement>(".mtrl-side-sheet__close");
      return Boolean(btn && btn.getBoundingClientRect().width > 0);
    });
    await settle(page);
    const sEl = await pressAndMeasure(
      page,
      () => {
        const el = document.querySelector("m-side-sheet")?.shadowRoot?.querySelector<HTMLElement>(".mtrl-side-sheet__close");
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, isIconButton: el.classList.contains("mtrl-icon-button") };
      },
      () => document.querySelector("m-side-sheet")?.shadowRoot?.querySelectorAll(".mtrl-side-sheet__close .mtrl-ripple-wave").length ?? 0,
    );
    console.log(`${engine} <m-side-sheet>: isIconButton=${sEl.isIconButton} waves=${sEl.waves}`);
    if (!sEl.isIconButton || sEl.waves !== 1) {
      failures.push(`${engine} <m-side-sheet>: expected isIconButton=true waves=1, got ${JSON.stringify(sEl)}`);
    }
    await page.evaluate(() => document.querySelector("m-side-sheet")?.remove());
  } finally {
    await browser.close();
  }
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log("Dialog and side-sheet close icon-button ripple passed in Chromium and WebKit.");
});
