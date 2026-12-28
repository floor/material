/**
 * The fixtures every browser check imports instead of launching a browser
 * itself. The project (`--project=chromium|firefox|webkit`) chooses the engine.
 *
 * One browser process is launched per engine per Playwright worker (worker
 * scope), and every test receives a fresh, isolated `BrowserContext` on that
 * browser — keeping Chromium's user-data-dir inside `.chrome-profile/run-*`
 * via `launchChromium()` once per worker while avoiding per-test browser
 * process startup/teardown.
 *
 * - `page`, `context`: one fresh isolated context per test on the shared worker
 *   browser. The context takes `contextOptions` from `test.use(...)`.
 * - `launch`: for checks that open their own pages/contexts (Chromium returns a
 *   fresh `BrowserContext` whose `.browser()` points at a test-scoped handle;
 *   Firefox and WebKit return that test-scoped `Browser` handle).
 * - `launchBrowser`: returns a test-scoped `Browser` handle wrapping the shared
 *   worker browser; calling `.close()` on it closes only the contexts/pages
 *   opened by that test, leaving the worker browser alive for subsequent tests.
 * - Custom process-level launch options (e.g. `args`) or `test.use({
 *   isolatedBrowser: true })` (for heap/memory checks) launch a dedicated
 *   browser process closed at the end of that test.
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

export const guardContext = (context: BrowserContext, browserHandle?: Browser): BrowserContext => new Proxy(context, {
  get(target, property, receiver) {
    if (property === "newPage") {
      return async (...args: Parameters<BrowserContext["newPage"]>) => guardPage(await target.newPage(...args));
    }
    if (property === "pages") {
      return () => target.pages().map(guardPage);
    }
    if (property === "browser") {
      return () => {
        if (browserHandle) return browserHandle;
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

/**
 * Process-level launch options that require a dedicated browser rather than a
 * fresh context on the worker-shared browser. (`headless: true` is the default
 * of the worker browser itself.)
 */
const PROCESS_LAUNCH_KEYS = new Set([
  "args", "channel", "chromiumSandbox", "devtools", "downloadsPath", "env",
  "executablePath", "firefoxUserPrefs", "handleSIGHUP", "handleSIGINT",
  "handleSIGTERM", "ignoreAllDefaultArgs", "ignoreDefaultArgs", "proxy",
  "slowMo", "timeout", "tracesDir",
]);

const needsDedicatedBrowser = (options?: Record<string, unknown>): boolean => {
  if (!options) return false;
  if (options.headless === false) return true;
  return Object.entries(options).some(([key, value]) => PROCESS_LAUNCH_KEYS.has(key) && value !== undefined);
};

/** Extract BrowserContext options from a combined Launch+Context options bag. */
const extractContextOptions = (options?: Record<string, unknown>): Parameters<Browser["newContext"]>[0] | undefined => {
  if (!options) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(options)) {
    if (key === "headless" || PROCESS_LAUNCH_KEYS.has(key) || value === undefined) continue;
    out[key] = value;
  }
  return Object.keys(out).length ? (out as Parameters<Browser["newContext"]>[0]) : undefined;
};

/**
 * Wrap the worker-shared browser in a test-scoped handle: every context/page
 * opened through it is tracked and closed when either the test calls
 * `handle.close()` or the test finishes, without closing the underlying worker
 * browser.
 */
function createScopedBrowser(workerBrowser: Browser): { handle: Browser; closeOpened: () => Promise<void> } {
  const ownedContexts = new Set<BrowserContext>();
  const closeOpened = async (): Promise<void> => {
    const toClose = [...ownedContexts];
    ownedContexts.clear();
    for (const ctx of toClose) {
      await ctx.close().catch(() => {});
    }
  };
  const handle: Browser = new Proxy(workerBrowser, {
    get(target, property, receiver) {
      if (property === "newContext") {
        return async (...args: Parameters<Browser["newContext"]>) => {
          const ctx = await target.newContext(...args);
          ownedContexts.add(ctx);
          return guardContext(ctx, handle);
        };
      }
      if (property === "newPage") {
        return async (...args: Parameters<Browser["newPage"]>) => {
          const page = await target.newPage(...args);
          ownedContexts.add(page.context());
          return guardPage(page);
        };
      }
      if (property === "contexts") {
        return () => [...ownedContexts].map((ctx) => guardContext(ctx, handle));
      }
      if (property === "close") {
        return closeOpened;
      }
      const value = Reflect.get(target, property, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { handle, closeOpened };
}

type ChromiumOptions = NonNullable<Parameters<typeof launchChromium>[0]>;
type Launch = (options?: LaunchOptions & ChromiumOptions) => Promise<Browser | BrowserContext>;
type LaunchBrowser = (options?: LaunchOptions) => Promise<Browser>;

interface WorkerBrowserHandle {
  browser: Browser;
  id: number;
}

let nextWorkerBrowserId = 1;

export const test = base.extend<
  { plainChromium: boolean; isolatedBrowser: boolean; launch: Launch; launchBrowser: LaunchBrowser; workerBrowserId: number },
  { workerBrowser: WorkerBrowserHandle }
>({
  plainChromium: [false, { option: true }],
  isolatedBrowser: [false, { option: true }],

  workerBrowser: [async ({ browserName, playwright }, use) => {
    const id = nextWorkerBrowserId++;
    if (browserName === "chromium") {
      // One worktree-profile Chromium process per worker; each test receives a
      // fresh isolated BrowserContext via workerBrowser.newContext().
      const persistent = await launchChromium();
      const browser = persistent.browser();
      if (!browser) {
        await persistent.close().catch(() => {});
        throw new Error("launchChromium() returned a persistent context without a Browser handle");
      }
      try {
        await use({ browser, id });
      } finally {
        await persistent.close().catch(() => {});
      }
      return;
    }
    const browser = await playwright[browserName].launch();
    try {
      await use({ browser, id });
    } finally {
      await browser.close().catch(() => {});
    }
  }, { scope: "worker" }],

  workerBrowserId: async ({ workerBrowser }, use) => {
    await use(workerBrowser.id);
  },

  launchBrowser: async ({ browserName, playwright, workerBrowser, isolatedBrowser }, use) => {
    const dedicatedBrowsers: Browser[] = [];
    const scopedCleanups: Array<() => Promise<void>> = [];
    await use(async (options) => {
      if (isolatedBrowser || needsDedicatedBrowser(options as Record<string, unknown> | undefined)) {
        const browser = await playwright[browserName].launch(options);
        dedicatedBrowsers.push(browser);
        return guardBrowser(browser);
      }
      const scoped = createScopedBrowser(workerBrowser.browser);
      scopedCleanups.push(scoped.closeOpened);
      return scoped.handle;
    });
    for (const cleanup of scopedCleanups) await cleanup();
    for (const browser of dedicatedBrowsers) await browser.close().catch(() => {});
  },

  launch: async ({ browserName, launchBrowser, workerBrowser, isolatedBrowser }, use) => {
    const dedicatedContexts: BrowserContext[] = [];
    const scopedCleanups: Array<() => Promise<void>> = [];
    await use(async (options) => {
      if (browserName !== "chromium") return launchBrowser(options);
      if (isolatedBrowser || needsDedicatedBrowser(options as Record<string, unknown> | undefined)) {
        const context = await launchChromium(options);
        dedicatedContexts.push(context);
        return guardContext(context);
      }
      const scoped = createScopedBrowser(workerBrowser.browser);
      scopedCleanups.push(scoped.closeOpened);
      const contextOpts = extractContextOptions(options as Record<string, unknown> | undefined);
      return scoped.handle.newContext(contextOpts);
    });
    for (const cleanup of scopedCleanups) await cleanup();
    for (const context of dedicatedContexts) await context.close().catch(() => {});
  },

  context: async ({ launch, launchBrowser, plainChromium, isolatedBrowser, browserName, launchOptions, contextOptions }, use) => {
    const customLaunch = isolatedBrowser || needsDedicatedBrowser(launchOptions as Record<string, unknown> | undefined);
    if (browserName === "chromium" && !plainChromium && customLaunch) {
      // Dedicated persistent context when isolatedBrowser or custom launch flags are requested.
      await use(await launch({ ...launchOptions, ...contextOptions }) as BrowserContext);
    } else if (customLaunch) {
      const browser = await launchBrowser(launchOptions);
      await use(await browser.newContext(contextOptions));
    } else {
      const browser = await launchBrowser();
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
