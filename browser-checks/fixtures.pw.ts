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
