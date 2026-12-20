/**
 * The fixtures every browser check imports instead of launching a browser
 * itself. The project (`--project=chromium|firefox|webkit`) chooses the engine.
 *
 * - `page`, `context`: one browser and one context per test, opened as the
 *   scripts opened theirs: Chromium through `launchChromium()` (its profile
 *   stays inside the worktree), Firefox and WebKit through `launch()`. The
 *   context takes the library's defaults, plus whatever the file sets with
 *   `test.use({ launchOptions, contextOptions })`.
 * - `launch`: for a check that opens its own contexts or pages. It returns
 *   what the script's launch call returned, for the project's engine, and the
 *   fixture closes whatever the test left open.
 * - `engines(...)`: the engines the original script ran in. The check is
 *   skipped in the others.
 */
import { test as base, type Browser, type BrowserContext, type LaunchOptions } from "@playwright/test";
import { launchChromium } from "../scripts/browser-profile";

type ChromiumOptions = NonNullable<Parameters<typeof launchChromium>[0]>;
type Launch = (options?: LaunchOptions & ChromiumOptions) => Promise<Browser | BrowserContext>;

export const test = base.extend<{ launch: Launch }>({
  launch: async ({ browserName, playwright }, use) => {
    const opened: (Browser | BrowserContext)[] = [];
    await use(async (options) => {
      const handle = browserName === "chromium"
        ? await launchChromium(options)
        : await playwright[browserName].launch(options);
      opened.push(handle);
      return handle;
    });
    // Closing twice is harmless: a test that closed its browser is done here.
    for (const handle of opened) await handle.close().catch(() => {});
  },

  context: async ({ launch, browserName, launchOptions, contextOptions }, use) => {
    if (browserName === "chromium") {
      // A persistent context is the browser and the context in one.
      await use(await launch({ ...launchOptions, ...contextOptions }) as BrowserContext);
    } else {
      const browser = await launch(launchOptions) as Browser;
      await use(await browser.newContext(contextOptions));
    }
  },
});

export type Engine = "chromium" | "firefox" | "webkit";

/** Skip every test of the file (or of the enclosing describe) outside the engines the script ran in. */
export const engines = (...ran: Engine[]): void => {
  test.skip(({ browserName }) => !ran.includes(browserName), `the script ran in ${ran.join(" and ")} only`);
};

export { expect } from "@playwright/test";
export type { Browser, BrowserContext, Page } from "@playwright/test";
