import assert from "node:assert/strict";
import { compileString, Logger } from "sass";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");

const asset = "https://spacing.test/";
const customCss = compileString(`
  @use 'config' with ($prefix: 'app');
  @use 'space';
`, { loadPaths: ["src/styles"], style: "compressed", logger: Logger.silent }).css;

async function loadCards(page: Page, css: string, textSize: string) {
  await page.route(`${asset}**`, async route => {
    if (route.request().url().endsWith("/space.css")) {
      await route.fulfill({ contentType: "text/css", body: css });
      return;
    }
    await route.fulfill({ contentType: "text/html", body: `
      <!doctype html>
      <html><head>
      <link rel="stylesheet" href="space.css">
      <style>
        html { font-size: ${textSize}; }
        .card { --card-padding: var(--mtrl-space-125); padding: var(--card-padding, 1px); }
        .roomy { --card-padding: var(--mtrl-space-200); }
      </style></head>
      <body>
        <div id="default" class="card">Default</div>
        <div id="roomy" class="card roomy">Roomy</div>
        <space-card id="host"><template shadowrootmode="open">
          <style>${customCss}</style>
          <div id="shadow" style="padding: var(--app-space-125, 1px)">Host</div>
        </template></space-card>
      </body></html>
    ` });
  });
  await page.goto(asset);
}

const measure = (page: Page) => page.evaluate(() => ({
  font: getComputedStyle(document.documentElement).fontSize,
  defaultPadding: getComputedStyle(document.getElementById("default")!).paddingInlineStart,
  roomyPadding: getComputedStyle(document.getElementById("roomy")!).paddingInlineStart,
  shadowPadding: getComputedStyle(document.getElementById("host")!.shadowRoot!.getElementById("shadow")!).paddingInlineStart,
}));

test("linked spacing tokens paint before script and keep their pixel values at 200% text", async ({ launchBrowser, page }) => {
  const css = await Bun.file("dist/styles/space.css").text();
  const browser = await launchBrowser();
  const scriptless = await browser.newContext({ javaScriptEnabled: false });
  try {
    const firstPaint = await scriptless.newPage();
    await loadCards(firstPaint, css, "100%");
    assert.deepEqual(await measure(firstPaint), {
      font: "16px", defaultPadding: "10px", roomyPadding: "16px", shadowPadding: "10px",
    });
  } finally {
    await scriptless.close();
  }
  await loadCards(page, css, "200%");
  const enlarged = { font: "32px", defaultPadding: "10px", roomyPadding: "16px", shadowPadding: "10px" };
  assert.deepEqual(await measure(page), enlarged);
  await page.addScriptTag({ content: "customElements.define('space-card', class extends HTMLElement {})" });
  assert.deepEqual(await measure(page), enlarged);
});

test("logical utilities follow inherited direction and legacy utilities keep physical sides", async ({ page }) => {
  const [spacing, legacy] = await Promise.all([
    Bun.file("dist/styles/spacing.css").text(),
    Bun.file("dist/styles/utilities.css").text(),
  ]);
  await page.setViewportSize({ width: 900, height: 600 });
  await page.setContent(`<!doctype html><style>${spacing}</style><style>${legacy}</style>
    <div dir="rtl">
      <div id="logical-rtl" class="mtrl-margin-leading-100 mtrl-padding-trailing-125"></div>
      <div id="legacy-rtl" class="mtrl-ml-2 mtrl-pr-2"></div>
      <div id="responsive" class="mtrl-md:m-4"></div>
    </div>
    <div id="logical-ltr" class="mtrl-margin-leading-100 mtrl-padding-trailing-125"></div>
  `);
  const sides = (selector: string) => page.locator(selector).evaluate(node => {
    const { marginLeft, marginRight, paddingLeft, paddingRight } = getComputedStyle(node);
    return [marginLeft, marginRight, paddingLeft, paddingRight];
  });
  assert.deepEqual(await sides("#logical-rtl"), ["0px", "8px", "10px", "0px"]);
  assert.deepEqual(await sides("#logical-ltr"), ["8px", "0px", "0px", "10px"]);
  assert.deepEqual(await sides("#legacy-rtl"), ["8px", "0px", "0px", "8px"]);
  assert.deepEqual(await sides("#responsive"), ["16px", "16px", "0px", "0px"]);
});

test("one spacing sheet supplies flex and grid geometry and remaps only within a scope", async ({ launchBrowser }) => {
  const spacing = await Bun.file("dist/styles/spacing.css").text();
  const browser = await launchBrowser();
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.route(`${asset}**`, async route => {
      if (route.request().url().endsWith("/spacing.css")) {
        await route.fulfill({ contentType: "text/css", body: spacing });
        return;
      }
      const items = "<span></span><span></span><span></span>";
      await route.fulfill({ contentType: "text/html", body: `
        <!doctype html><link rel="stylesheet" href="spacing.css">
        <style>
          .grid { display: grid; grid-template-columns: repeat(2, 20px); }
          .flex { display: flex; flex-wrap: wrap; width: 56px; }
          .grid span, .flex span { inline-size: 20px; block-size: 20px; }
          .larger { --mtrl-space-100: var(--mtrl-space-200); }
        </style>
        <div class="grid mtrl-gap-100">${items}</div>
        <div class="flex mtrl-row-gap-100 mtrl-column-gap-200">${items}</div>
        <div id="regular" class="mtrl-padding-inline-100"></div>
        <section class="larger"><div id="larger" class="mtrl-padding-inline-100"></div></section>
      ` });
    });
    await page.goto(asset);
    const gutters = (selector: string) => page.locator(selector).evaluate(node => {
      const [first, second, third] = Array.from(node.children, child => child.getBoundingClientRect());
      return [second!.left - first!.right, third!.top - first!.bottom];
    });
    assert.deepEqual(await gutters(".grid"), [8, 8]);
    assert.deepEqual(await gutters(".flex"), [16, 8]);
    const padding = (selector: string) => page.locator(selector).evaluate(node => getComputedStyle(node).paddingInlineStart);
    assert.equal(await padding("#regular"), "8px");
    assert.equal(await padding("#larger"), "16px");
  } finally {
    await context.close();
  }
});
