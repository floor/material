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
