/**
 * The fixtures every browser check imports instead of launching a browser
 * itself. The project (`--project=chromium|firefox|webkit`) chooses the engine.
 *
 * Chromium opens the way the script opened it. A script that called
 * `launchChromium()` gets that again, the persistent context whose profile
 * stays inside the worktree: this is the default. A script that called
 * `chromium.launch()` sets `test.use({ plainChromium: true })`, or takes
 * `launchBrowser`, and gets a plain browser.
 *
 * - `page`, `context`: one browser and one context per test. The context takes
 *   the library's defaults, plus whatever the file sets with
 *   `test.use({ launchOptions, contextOptions })`.
 * - `launch`: for a check that opens its own pages and called
 *   `launchChromium()`. Chromium gives the persistent context; Firefox and
 *   WebKit give a browser.
 * - `launchBrowser`: for a check that opens its own pages or contexts and
 *   called `chromium.launch()`. A browser in every engine, so
 *   `newPage(options)` and `newContext(options)` work as in the script.
 * - The fixtures close whatever a test left open.
 * - `engines(...)`: the engines the original script ran in. The check is
 *   skipped in the others.
 */
import { test as base, type Browser, type BrowserContext, type LaunchOptions, type Page } from "@playwright/test";
import { launchChromium } from "../scripts/browser-profile";

/** Bounds a single navigation or action well under the 30-minute lane timeout (#2079). */
export const DEFAULT_NAVIGATION_TIMEOUT = 30_000;
export const DEFAULT_ACTION_TIMEOUT = 30_000;

const guardedPages = new WeakSet<Page>();

/**
 * Guard a page opened by a browser check so a failing test server cannot stall
 * a worker until the 30-minute test timeout (#2079):
 *   1. Cap default navigation and action timeouts at 30 s (checks that need a
 *      longer timeout still call `page.setDefaultTimeout(...)` afterwards).
 *   2. Reject `page.goto()` immediately when the response status is 5xx (such
 *      as an uncaught throw in `Bun.serve`'s `fetch()` during SSR rendering).
 */
export const guardPage = (page: Page): Page => {
  if (guardedPages.has(page)) return page;
  guardedPages.add(page);
  page.setDefaultNavigationTimeout(DEFAULT_NAVIGATION_TIMEOUT);
  page.setDefaultTimeout(DEFAULT_ACTION_TIMEOUT);
  const originalGoto = page.goto.bind(page);
  page.goto = (async (url, options) => {
    const response = await originalGoto(url, options);
    if (response && response.status() >= 500) {
      throw new Error(`Server error ${response.status()} for ${response.url() || url}`);
    }
    return response;
  }) as Page["goto"];
  return page;
};

export const guardContext = (context: BrowserContext): BrowserContext => new Proxy(context, {
  get(target, property, receiver) {
    if (property === "newPage") {
      return async (...args: Parameters<BrowserContext["newPage"]>) => guardPage(await target.newPage(...args));
    }
    if (property === "pages") {
      return () => target.pages().map(guardPage);
    }
    if (property === "browser") {
      return () => {
        const browser = target.browser();
        return browser ? guardBrowser(browser) : null;
      };
    }
    const value = Reflect.get(target, property, receiver);
    return typeof value === "function" ? value.bind(target) : value;
  },
});

export const guardBrowser = (browser: Browser): Browser => new Proxy(browser, {
  get(target, property, receiver) {
    if (property === "newPage") {
      return async (...args: Parameters<Browser["newPage"]>) => guardPage(await target.newPage(...args));
    }
    if (property === "newContext") {
      return async (...args: Parameters<Browser["newContext"]>) => guardContext(await target.newContext(...args));
    }
    const value = Reflect.get(target, property, receiver);
    return typeof value === "function" ? value.bind(target) : value;
  },
});

type ChromiumOptions = NonNullable<Parameters<typeof launchChromium>[0]>;
type Launch = (options?: LaunchOptions & ChromiumOptions) => Promise<Browser | BrowserContext>;
type LaunchBrowser = (options?: LaunchOptions) => Promise<Browser>;

export const test = base.extend<{ plainChromium: boolean; launch: Launch; launchBrowser: LaunchBrowser }>({
  plainChromium: [false, { option: true }],

  launchBrowser: async ({ browserName, playwright }, use) => {
    const opened: Browser[] = [];
    await use(async (options) => {
      const browser = await playwright[browserName].launch(options);
      opened.push(browser);
      return guardBrowser(browser);
    });
    // Closing twice is harmless: a test that closed its browser is done here.
    for (const browser of opened) await browser.close().catch(() => {});
  },

  launch: async ({ browserName, launchBrowser }, use) => {
    const opened: BrowserContext[] = [];
    await use(async (options) => {
      if (browserName !== "chromium") return launchBrowser(options);
      const context = await launchChromium(options);
      opened.push(context);
      return guardContext(context);
    });
    for (const context of opened) await context.close().catch(() => {});
  },

  context: async ({ launch, launchBrowser, plainChromium, browserName, launchOptions, contextOptions }, use) => {
    if (browserName === "chromium" && !plainChromium) {
      // A persistent context is the browser and the context in one.
      await use(await launch({ ...launchOptions, ...contextOptions }) as BrowserContext);
    } else {
      const browser = await launchBrowser(launchOptions);
      await use(await browser.newContext(contextOptions));
    }
  },
});

export type Engine = "chromium" | "firefox" | "webkit";

/**
 * The engines the script ran in. At the margin of a file it is also read by
 * `playwright.config.ts`, which leaves the file out of every other engine, so
 * no hook of the file runs there. Inside a describe it only skips the tests:
 * the describe's afterAll still runs in the other engines, without its
 * beforeAll, and has to hold then.
 */
export const engines = (...ran: Engine[]): void => {
  test.skip(({ browserName }) => !ran.includes(browserName), `the script ran in ${ran.join(" and ")} only`);
};

export { expect } from "@playwright/test";
export type { Browser, BrowserContext, Page } from "@playwright/test";
