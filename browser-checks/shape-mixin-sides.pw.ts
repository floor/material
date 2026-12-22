// Three-engine browser check for Sass @mixin shape($size, $side: null) (#2095):
// verifies uniform, 'top', 'start', and 'end' logical corner forms in LTR,
// self dir="rtl", and inherited CSS direction: rtl in Chromium, Firefox, and
// WebKit (https://m3.material.io/styles/shape/corner-radius-scale, read 2026-12-22).
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { engines, test, type Browser, type BrowserContext } from "./fixtures";

engines("chromium", "firefox", "webkit");

const repoRoot = resolve(import.meta.dir, "..");
let css = "";

test.beforeAll(() => {
  const theme = compileString(`@use "themes/baseline";`, {
    loadPaths: [resolve(repoRoot, "src/styles")],
    style: "expanded",
  }).css;
  const shapes = compileString(
    `
@use "abstract/mixins" as m;
.box { width: 120px; height: 80px; }
.shape-uniform { @include m.shape('large'); }
.shape-top { @include m.shape('extra-large', 'top'); }
.shape-start { @include m.shape('large', 'start'); }
.shape-end { @include m.shape('large', 'end'); }
`,
    { loadPaths: [resolve(repoRoot, "src/styles")], style: "expanded" },
  ).css;
  css = `${theme}\n${shapes}`;
});

interface Corners {
  tl: string;
  tr: string;
  bl: string;
  br: string;
}

async function runInBrowser(browser: Browser) {
  const context: BrowserContext = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.setContent(`<!doctype html>
<html>
<head><style>${css}</style></head>
<body>
  <div id="ltr-uniform" class="box shape-uniform" dir="ltr"></div>
  <div id="ltr-top" class="box shape-top" dir="ltr"></div>
  <div id="ltr-start" class="box shape-start" dir="ltr"></div>
  <div id="ltr-end" class="box shape-end" dir="ltr"></div>

  <div id="self-rtl-top" class="box shape-top" dir="rtl"></div>
  <div id="self-rtl-start" class="box shape-start" dir="rtl"></div>
  <div id="self-rtl-end" class="box shape-end" dir="rtl"></div>

  <div style="direction: rtl">
    <div id="css-rtl-top" class="box shape-top"></div>
    <div id="css-rtl-start" class="box shape-start"></div>
    <div id="css-rtl-end" class="box shape-end"></div>
  </div>
</body>
</html>`);

    const read = (sel: string): Promise<Corners> =>
      page.evaluate((s) => {
        const cs = getComputedStyle(document.querySelector(s)!);
        return {
          tl: cs.borderTopLeftRadius,
          tr: cs.borderTopRightRadius,
          bl: cs.borderBottomLeftRadius,
          br: cs.borderBottomRightRadius,
        };
      }, sel);

    assert.deepEqual(await read("#ltr-uniform"), { tl: "16px", tr: "16px", bl: "16px", br: "16px" });
    assert.deepEqual(await read("#ltr-top"), { tl: "28px", tr: "28px", bl: "0px", br: "0px" });
    assert.deepEqual(await read("#ltr-start"), { tl: "16px", tr: "0px", bl: "16px", br: "0px" });
    assert.deepEqual(await read("#ltr-end"), { tl: "0px", tr: "16px", bl: "0px", br: "16px" });

    assert.deepEqual(await read("#self-rtl-top"), { tl: "28px", tr: "28px", bl: "0px", br: "0px" });
    assert.deepEqual(await read("#self-rtl-start"), { tl: "0px", tr: "16px", bl: "0px", br: "16px" });
    assert.deepEqual(await read("#self-rtl-end"), { tl: "16px", tr: "0px", bl: "16px", br: "0px" });

    assert.deepEqual(await read("#css-rtl-top"), { tl: "28px", tr: "28px", bl: "0px", br: "0px" });
    assert.deepEqual(await read("#css-rtl-start"), { tl: "0px", tr: "16px", bl: "0px", br: "16px" });
    assert.deepEqual(await read("#css-rtl-end"), { tl: "16px", tr: "0px", bl: "16px", br: "0px" });
  } finally {
    await context.close();
  }
}

test("Sass shape($size, $side) logical corner forms mirror in RTL", async ({ browser }) => {
  await runInBrowser(browser);
});
