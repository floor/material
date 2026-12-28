/** What the fixtures give a converted check, in every engine. */
import assert from "node:assert/strict";
import { engines, test, type Page } from "./fixtures";

const width = (page: Page): Promise<number> => page.evaluate(() => innerWidth);
const reduced = (page: Page): Promise<boolean> =>
  page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches);

// `--bun` makes `node` on PATH mean Bun; the config takes that back, because a
// check that starts `node` tests under Node, as it did when run as a script.
test("a child process started as `node` is Node", () => {
  const ran = Bun.spawnSync(["node", "-p", "typeof Bun"]);
  assert.equal(ran.stdout.toString().trim(), "undefined");
});

test("launchBrowser: each page and context takes its own options", async ({ launchBrowser }) => {
  const browser = await launchBrowser();
  const narrow = await browser.newPage({ viewport: { width: 320, height: 600 } });
  const still = await browser.newPage({ viewport: { width: 900, height: 600 }, reducedMotion: "reduce" });
  assert.equal(await width(narrow), 320);
  assert.equal(await reduced(narrow), false);
  assert.equal(await width(still), 900);
  assert.equal(await reduced(still), true);
  const context = await browser.newContext({ viewport: { width: 500, height: 400 } });
  assert.equal(await width(await context.newPage()), 500);
});

test.describe("plainChromium", () => {
  test.use({ plainChromium: true, contextOptions: { viewport: { width: 640, height: 480 }, reducedMotion: "reduce" } });

  test("page: the first page of a new context, with the file's options", async ({ page, context }) => {
    assert.equal(await width(page), 640);
    assert.equal(await reduced(page), true);
    assert.equal(context.pages().length, 1);
  });
});

test.describe("the default", () => {
  test.use({ contextOptions: { viewport: { width: 640, height: 480 }, reducedMotion: "reduce" } });

  test("page: the file's options, in Chromium's worktree profile too", async ({ page }) => {
    assert.equal(await width(page), 640);
    assert.equal(await reduced(page), true);
  });
});

test.describe("engines", () => {
  engines("webkit");

  // A skipped project must not pay for the file's setup, or run a check an
  // imported function launches by itself.
  test.beforeAll(({ browserName }) => {
    assert.equal(browserName, "webkit", "beforeAll ran in a project the check is skipped in");
  });

  test("the check and its beforeAll run only in the engines named", ({ browserName }) => {
    assert.equal(browserName, "webkit");
  });
});

test.describe("worker-scoped browser sharing and per-test context isolation", () => {
  let server: ReturnType<typeof Bun.serve>;
  let firstWorkerBrowserId: number | null = null;

  test.beforeAll(() => {
    server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        return new Response("<!doctype html><html><body><div id='ok'>isolated</div></body></html>", {
          headers: { "Content-Type": "text/html" },
        });
      },
    });
  });

  test.afterAll(() => {
    server?.stop(true);
  });

  test("test 1 plants cookies, storage, IndexedDB, CacheStorage, globals, media and stray page", async ({ page, context, workerBrowserId }) => {
    firstWorkerBrowserId = workerBrowserId;
    await page.goto(server.url.href);
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce", forcedColors: "active" });
    await page.setViewportSize({ width: 321, height: 222 });
    await page.evaluate(async () => {
      document.cookie = "leaked=from-test-1; path=/";
      localStorage.setItem("leaked", "from-test-1");
      sessionStorage.setItem("leaked", "from-test-1");
      (window as unknown as Record<string, unknown>).__leakedGlobal = "from-test-1";
      customElements.define("m-leaked-fixture", class extends HTMLElement {});
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("leaked-db", 1);
        req.onupgradeneeded = () => { req.result.createObjectStore("items"); };
        req.onsuccess = () => {
          const tx = req.result.transaction("items", "readwrite");
          tx.objectStore("items").put("from-test-1", "k");
          tx.oncomplete = () => { req.result.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      });
      if ("caches" in window) {
        const cache = await caches.open("leaked-cache");
        await cache.put("/leaked-url", new Response("from-test-1"));
      }
    });
    // Positive control: a second page in the SAME context DOES see the planted
    // cookies, localStorage, IndexedDB, and CacheStorage, proving the plants are live.
    const sameCtxPage = await context.newPage();
    await sameCtxPage.goto(server.url.href);
    const sameCtxState = await sameCtxPage.evaluate(async () => {
      const idbVal = await new Promise<unknown>((resolve) => {
        const req = indexedDB.open("leaked-db", 1);
        req.onsuccess = () => {
          if (!req.result.objectStoreNames.contains("items")) { req.result.close(); resolve(null); return; }
          const tx = req.result.transaction("items", "readonly");
          const get = tx.objectStore("items").get("k");
          get.onsuccess = () => { const v = get.result; req.result.close(); resolve(v); };
        };
      });
      const hasCache = "caches" in window ? (await caches.keys()).includes("leaked-cache") : false;
      return {
        cookie: document.cookie,
        local: localStorage.getItem("leaked"),
        idbVal,
        hasCache,
      };
    });
    assert.ok(sameCtxState.cookie.includes("leaked=from-test-1"), "positive control: cookie visible in same context");
    assert.equal(sameCtxState.local, "from-test-1", "positive control: localStorage visible in same context");
    assert.equal(sameCtxState.idbVal, "from-test-1", "positive control: IndexedDB visible in same context");
    if (await sameCtxPage.evaluate(() => "caches" in window)) {
      assert.equal(sameCtxState.hasCache, true, "positive control: CacheStorage visible in same context");
    }
    // Intentionally leave sameCtxPage open to verify per-test context teardown.
  });

  test("test 2 shares the same worker browser and sees zero planted leaks from test 1", async ({ page, context, workerBrowserId }) => {
    assert.equal(workerBrowserId, firstWorkerBrowserId, "both tests must share the same worker browser");
    assert.equal(context.pages().length, 1, "stray page from test 1 must not leak into test 2");
    await page.goto(server.url.href);
    const state = await page.evaluate(async () => {
      const idbVal = await new Promise<unknown>((resolve) => {
        const req = indexedDB.open("leaked-db", 1);
        req.onupgradeneeded = () => { /* fresh db -> not leaked */ };
        req.onsuccess = () => {
          if (!req.result.objectStoreNames.contains("items")) { req.result.close(); resolve(null); return; }
          const tx = req.result.transaction("items", "readonly");
          const get = tx.objectStore("items").get("k");
          get.onsuccess = () => { const v = get.result ?? null; req.result.close(); resolve(v); };
        };
      });
      const cacheKeys = "caches" in window ? await caches.keys() : [];
      return {
        cookie: document.cookie,
        local: localStorage.getItem("leaked"),
        session: sessionStorage.getItem("leaked"),
        global: (window as unknown as Record<string, unknown>).__leakedGlobal ?? null,
        defined: customElements.get("m-leaked-fixture") !== undefined,
        idbVal,
        cacheKeys,
        reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
        dark: matchMedia("(prefers-color-scheme: dark)").matches,
        forced: matchMedia("(forced-colors: active)").matches,
        width: innerWidth,
      };
    });
    assert.equal(state.cookie, "", "cookie must not leak across contexts");
    assert.equal(state.local, null, "localStorage must not leak across contexts");
    assert.equal(state.session, null, "sessionStorage must not leak across contexts");
    assert.equal(state.global, null, "window global must not leak across contexts");
    assert.equal(state.defined, false, "customElements must not leak across contexts");
    assert.equal(state.idbVal, null, "IndexedDB must not leak across contexts");
    assert.deepEqual(state.cacheKeys, [], "CacheStorage must not leak across contexts");
    assert.equal(state.reduced, false, "reducedMotion emulation must not leak across contexts");
    assert.equal(state.dark, false, "colorScheme emulation must not leak across contexts");
    assert.equal(state.forced, false, "forcedColors emulation must not leak across contexts");
    assert.notEqual(state.width, 321, "viewport size must not leak across contexts");
  });

  test("closing launchBrowser() in one test does not close the shared worker browser for the next", async ({ launchBrowser }) => {
    const b1 = await launchBrowser();
    const p1 = await b1.newPage();
    await p1.setContent("<p>one</p>");
    await b1.close();
    const b2 = await launchBrowser();
    const p2 = await b2.newPage();
    await p2.setContent("<p>two</p>");
    assert.equal(await p2.locator("p").textContent(), "two");
    await b2.close();
  });
});

test.describe("isolatedBrowser opt-out for heap/memory checks", () => {
  test.use({ isolatedBrowser: true });

  test("launches a dedicated browser independent of the shared worker browser", async ({ launchBrowser }) => {
    const dedicated = await launchBrowser();
    const page = await dedicated.newPage();
    await page.setContent("<p>dedicated</p>");
    assert.equal(await page.locator("p").textContent(), "dedicated");
    await dedicated.close();
  });
});
