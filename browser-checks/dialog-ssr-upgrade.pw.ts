/**
 * An open server-rendered m-dialog keeps its first modal frame when the
 * element upgrades, and dismisses as a client-opened one does, in Chromium and
 * WebKit.
 *
 * Converted from scripts/check-dialog-ssr-upgrade.ts: `measure` is unchanged;
 * the markup and the server start before the test. scripts/check-dialog-afteropen.ts
 * still imports the script, which stays as it was.
 */
import assert from "node:assert/strict";
import { engines, test, type Browser, type BrowserContext } from "./fixtures";
import { renderElement } from "../dist/ssr/index.js";

let markup: string;
let server: ReturnType<typeof Bun.serve>;

engines("chromium", "webkit");

test.beforeAll(async () => {
  markup = renderElement("m-dialog", { open: true, headline: "Discard draft?" },
    'Your changes will be lost.<button id="action" slot="actions" autofocus>Discard</button>');
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname.startsWith("/dist/")) return new Response(Bun.file("." + pathname));
      return new Response(
        `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/dist/styles.css"></head><body style="margin:0;background:#fff"><button id="behind">Behind</button>${markup}</body></html>`,
        { headers: { "content-type": "text/html" } },
      );
    },
  });
});

test.afterAll(() => {
  server.stop(true);
});

type Dismissal = "close()" | "Escape";

async function measure(browser: Browser, engine: string, dismissal: Dismissal) {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 }, reducedMotion: "no-preference" });
  try {
    await page.goto(server.url.href);
    const result = await page.evaluate(async () => {
      const host = document.querySelector<HTMLElement>("m-dialog")!;
      const behind = document.querySelector<HTMLElement>("#behind")!;
      const read = () => {
        const dialog = host.shadowRoot!.querySelector("dialog")!;
        const box = dialog.getBoundingClientRect();
        const style = getComputedStyle(dialog);
        return {
          x: box.x, y: box.y, width: box.width, height: box.height,
          opacity: style.opacity, transform: style.transform, modal: dialog.matches(":modal"),
          animations: dialog.getAnimations({ subtree: true }).filter(animation => animation.playState === "running").length,
        };
      };
      // Resolve and load the styles before the comparison. Define the element
      // between the two reads, then sample before the first post-upgrade paint.
      const elements = await import(location.origin + "/dist/elements/index.js");
      await import(location.origin + "/dist/elements/css/index.js");
      await document.fonts.ready;
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      const before = read();
      let opens = 0;
      host.addEventListener("open", () => { opens++; });
      host.addEventListener("close", () => { host.dataset.closeEvents = String(Number(host.dataset.closeEvents ?? 0) + 1); });
      host.addEventListener("cancel", () => { host.dataset.cancelEvents = String(Number(host.dataset.cancelEvents ?? 0) + 1); });
      elements.defineDialog();
      const immediate = read();
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      const firstFrame = read();
      const focused = document.activeElement?.id;
      behind.focus();
      return {
        before, immediate, firstFrame, opens, focused,
        backgroundFocused: document.activeElement === behind,
        reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      };
    });
    const dismiss = async () => {
      await page.evaluate(() => {
        const host = document.querySelector<HTMLElement & { close(): void }>("m-dialog")!;
        host.dataset.closeEvents = "0";
        host.dataset.cancelEvents = "0";
      });
      if (dismissal === "Escape") await page.keyboard.press("Escape");
      else await page.evaluate(() => document.querySelector<HTMLElement & { close(): void }>("m-dialog")!.close());
      return page.evaluate(async () => {
        const host = document.querySelector<HTMLElement>("m-dialog")!;
        const dialog = host.shadowRoot!.querySelector("dialog")!;
        await Promise.all(dialog.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})));
        return {
          hostOpen: host.hasAttribute("open"), nativeOpen: dialog.open, modal: dialog.matches(":modal"),
          closed: host.dataset.closeEvents, canceled: host.dataset.cancelEvents,
        };
      });
    };
    const adoptedDismissal = await dismiss();
    await page.evaluate(() => document.querySelector<HTMLElement & { show(): void }>("m-dialog")!.show());
    const clientDismissal = await dismiss();
    console.log(`${engine} open dialog first frame: ${JSON.stringify({ ...result, dismissal, adoptedDismissal, clientDismissal })}`);
    return { engine, dismissal, adoptedDismissal, clientDismissal, ...result };
  } finally {
    await page.close();
  }
}

test("server-rendered dialog upgrade", async ({ launch, browserName }) => {
  const rows = [];
  if (browserName === "chromium") {
    const chromium = await launch() as BrowserContext;
    for (const dismissal of ["close()", "Escape"] as const) rows.push(await measure(chromium.browser()!, "chromium", dismissal));
  } else {
    const safari = await launch() as Browser;
    for (const dismissal of ["close()", "Escape"] as const) rows.push(await measure(safari, "webkit", dismissal));
  }

  for (const row of rows) {
    const { engine, before, immediate, firstFrame, opens, focused, backgroundFocused, reducedMotion } = row;
    assert.equal(reducedMotion, false, engine);
    assert.deepEqual([before.opacity, before.transform, before.animations, before.modal], ["1", "none", 0, false], engine);
    for (const frame of [immediate, firstFrame]) {
      assert.deepEqual(frame, { ...before, modal: true }, `${engine}: upgrade preserves the open frame`);
    }
    assert.equal(opens, 0, `${engine}: adoption does not dispatch open`);
    assert.equal(focused, "action", `${engine}: focus lands in the modal`);
    assert.equal(backgroundFocused, false, `${engine}: background remains inert`);
    assert.deepEqual(row.adoptedDismissal, row.clientDismissal, `${engine}: ${row.dismissal} matches a client opening`);
    assert.deepEqual(row.adoptedDismissal, {
      hostOpen: false, nativeOpen: false, modal: false, closed: "1", canceled: row.dismissal === "Escape" ? "1" : "0",
    }, `${engine}: ${row.dismissal} dismisses the modal and reflects its state`);
  }
});
