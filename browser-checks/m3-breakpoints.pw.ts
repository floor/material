// Verifies M3 window size classes / breakpoints (#1896):
// https://m3.material.io/foundations/layout/breakpoints/overview
// (read 2026-12-22, 2026-12-17 revision):
//   compact:     0 (< 600px)
//   medium:      600px (600–839px)
//   expanded:    840px (840–1199px)
//   large:       1200px (1200–1599px)
//   extra-large: 1600px (>= 1600px)
// Legacy xs/sm/md/lg/xl names remain as aliases of the M3 values.
//
// Checks across Chromium, Firefox, and WebKit:
// - Compiled utilities CSS emits M3 min-width media queries (600/840/1200/1600)
//   and no legacy M2 web widths (960/1280/1920).
// - Visibility, layout container max-widths, and responsive spacing utilities
//   switch at 600/840/1200/1600 px for both M3 names and sm/md/lg/xl aliases.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { engines, test } from "./fixtures";

const root = resolve(import.meta.dir, "..");

const compileUtilities = (): string =>
  sass.compileString(
    `@use "utilities/layout";\n@use "utilities/visibility";\n@use "utilities/spacing";`,
    {
      loadPaths: [resolve(root, "src/styles")],
      style: "compressed",
      logger: sass.Logger.silent,
    },
  ).css;

const css = compileUtilities();

engines("chromium", "firefox", "webkit");

test("responsive utilities switch at M3 breakpoints (600/840/1200/1600) with sm/md/lg/xl aliases", async ({ launchBrowser, browserName }) => {
  // 1. Compiled CSS uses M3 widths only — no M2 960/1280/1920 min-width queries.
  for (const legacy of ["960px", "1280px", "1920px"]) {
    assert.ok(
      !css.includes(`min-width:${legacy}`) && !css.includes(`min-width: ${legacy}`),
      `${browserName}: legacy M2 min-width:${legacy} must not appear in compiled utilities CSS`,
    );
  }
  for (const m3 of ["600px", "840px", "1200px", "1600px"]) {
    assert.ok(
      css.includes(`min-width:${m3}`) || css.includes(`min-width: ${m3}`),
      `${browserName}: M3 min-width:${m3} must appear in compiled utilities CSS`,
    );
    assert.ok(
      css.includes(`width < ${m3}`) || css.includes(`width<${m3}`),
      `${browserName}: range query (width < ${m3}) must appear for -down utilities`,
    );
  }
  for (const gap of ["599px", "839px", "1199px", "1599px"]) {
    assert.ok(
      !css.includes(`max-width:${gap}`) && !css.includes(`max-width: ${gap}`),
      `${browserName}: legacy max-width:${gap} leaves a fractional-pixel dead zone and must not appear`,
    );
  }

  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport: { width: 599, height: 600 } });
    const page = await context.newPage();
    await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body>
      <div id="hide-sm" class="mtrl-hide-sm-up">sm</div>
      <div id="hide-medium" class="mtrl-hide-medium-up">medium</div>
      <div id="hide-md" class="mtrl-hide-md-up">md</div>
      <div id="hide-expanded" class="mtrl-hide-expanded-up">expanded</div>
      <div id="hide-lg" class="mtrl-hide-lg-up">lg</div>
      <div id="hide-large" class="mtrl-hide-large-up">large</div>
      <div id="hide-xl" class="mtrl-hide-xl-up">xl</div>
      <div id="hide-extra-large" class="mtrl-hide-extra-large-up">extra-large</div>
      <div id="box-md" class="mtrl-layout mtrl-layout--md"></div>
      <div id="box-expanded" class="mtrl-layout mtrl-layout--expanded"></div>
      <div id="box-lg" class="mtrl-layout mtrl-layout--lg"></div>
      <div id="box-large" class="mtrl-layout mtrl-layout--large"></div>
      <div id="box-xl" class="mtrl-layout mtrl-layout--xl"></div>
      <div id="box-extra-large" class="mtrl-layout mtrl-layout--extra-large"></div>
      <div id="space-md" class="mtrl-md:m-4"></div>
      <div id="space-expanded" class="mtrl-expanded:m-4"></div>
    </body></html>`);

    const display = (id: string) =>
      page.evaluate((elId) => getComputedStyle(document.getElementById(elId)!).display, id);
    const maxWidth = (id: string) =>
      page.evaluate((elId) => getComputedStyle(document.getElementById(elId)!).maxWidth, id);
    const marginTop = (id: string) =>
      page.evaluate((elId) => getComputedStyle(document.getElementById(elId)!).marginTop, id);

    // Container max-widths match M3 breakpoints for both aliases and M3 names.
    assert.equal(await maxWidth("box-md"), "840px", `${browserName} .mtrl-layout--md`);
    assert.equal(await maxWidth("box-expanded"), "840px", `${browserName} .mtrl-layout--expanded`);
    assert.equal(await maxWidth("box-lg"), "1200px", `${browserName} .mtrl-layout--lg`);
    assert.equal(await maxWidth("box-large"), "1200px", `${browserName} .mtrl-layout--large`);
    assert.equal(await maxWidth("box-xl"), "1600px", `${browserName} .mtrl-layout--xl`);
    assert.equal(await maxWidth("box-extra-large"), "1600px", `${browserName} .mtrl-layout--extra-large`);

    // Compact (599px): none of the medium+ hide-*-up classes apply yet.
    assert.notEqual(await display("hide-sm"), "none", `${browserName} 599px hide-sm-up`);
    assert.notEqual(await display("hide-medium"), "none", `${browserName} 599px hide-medium-up`);

    // Medium (600px): sm/medium hide; md/expanded still visible.
    await page.setViewportSize({ width: 600, height: 600 });
    assert.equal(await display("hide-sm"), "none", `${browserName} 600px hide-sm-up`);
    assert.equal(await display("hide-medium"), "none", `${browserName} 600px hide-medium-up`);
    assert.notEqual(await display("hide-md"), "none", `${browserName} 600px hide-md-up`);
    assert.notEqual(await display("hide-expanded"), "none", `${browserName} 600px hide-expanded-up`);
    assert.equal(await marginTop("space-md"), "0px", `${browserName} 600px md:m-4`);

    // Expanded (840px): md/expanded hide and spacing activates (fails on M2 960px).
    await page.setViewportSize({ width: 840, height: 600 });
    assert.equal(await display("hide-md"), "none", `${browserName} 840px hide-md-up`);
    assert.equal(await display("hide-expanded"), "none", `${browserName} 840px hide-expanded-up`);
    assert.equal(await marginTop("space-md"), "16px", `${browserName} 840px md:m-4`);
    assert.equal(await marginTop("space-expanded"), "16px", `${browserName} 840px expanded:m-4`);
    assert.notEqual(await display("hide-lg"), "none", `${browserName} 840px hide-lg-up`);
    assert.notEqual(await display("hide-large"), "none", `${browserName} 840px hide-large-up`);

    // Large (1200px): lg/large hide (fails on M2 1280px).
    await page.setViewportSize({ width: 1200, height: 600 });
    assert.equal(await display("hide-lg"), "none", `${browserName} 1200px hide-lg-up`);
    assert.equal(await display("hide-large"), "none", `${browserName} 1200px hide-large-up`);
    assert.notEqual(await display("hide-xl"), "none", `${browserName} 1200px hide-xl-up`);
    assert.notEqual(await display("hide-extra-large"), "none", `${browserName} 1200px hide-extra-large-up`);

    // Extra-large (1600px): xl/extra-large hide (fails on M2 1920px).
    await page.setViewportSize({ width: 1600, height: 600 });
    assert.equal(await display("hide-xl"), "none", `${browserName} 1600px hide-xl-up`);
    assert.equal(await display("hide-extra-large"), "none", `${browserName} 1600px hide-extra-large-up`);

    await context.close();

    // Fractional width (839.4px and 839.5px at 2x DPR): -down (width < 840px)
    // and -up (min-width: 840px) partition cleanly with no dead zone.
    const fracContext = await browser.newContext({
      viewport: { width: 1000, height: 600 },
      deviceScaleFactor: 2,
    });
    const fracPage = await fracContext.newPage();
    for (const fracWidth of ["839.4px", "839.5px"]) {
      await fracPage.setContent(`<!doctype html><html><body style="margin:0"><iframe id="frac" style="width:${fracWidth};height:200px;border:0"></iframe></body></html>`);
      await fracPage.evaluate((styles) => {
        const iframe = document.getElementById("frac") as HTMLIFrameElement;
        const doc = iframe.contentDocument!;
        doc.open();
        doc.write(`<!doctype html><html><head><style>${styles}</style></head><body>
          <div id="hide-down" class="mtrl-hide-expanded-down">down</div>
          <div id="show-down" class="mtrl-show-expanded-down">down</div>
          <div id="hide-up" class="mtrl-hide-expanded-up">up</div>
          <div id="layout-down" class="mtrl-layout--hide-expanded-down">down</div>
        </body></html>`);
        doc.close();
      }, css);
      const frac = await fracPage.evaluate(() => {
        const doc = (document.getElementById("frac") as HTMLIFrameElement).contentDocument!;
        const win = doc.defaultView!;
        const d = (id: string) => win.getComputedStyle(doc.getElementById(id)!).display;
        return {
          hideDown: d("hide-down"),
          showDown: d("show-down"),
          hideUp: d("hide-up"),
          layoutDown: d("layout-down"),
        };
      });
      // Exactly one of -down or -up matches: never both visible (dead zone) and never both hidden.
      const downMatched = frac.hideDown === "none";
      const upMatched = frac.hideUp === "none";
      assert.notEqual(
        downMatched,
        upMatched,
        `${browserName} ${fracWidth}: -down and -up must partition cleanly (hideDown=${frac.hideDown}, hideUp=${frac.hideUp})`,
      );
      assert.equal(frac.showDown, downMatched ? "block" : "none", `${browserName} ${fracWidth} show-expanded-down`);
      assert.equal(frac.layoutDown, downMatched ? "none" : "block", `${browserName} ${fracWidth} layout--hide-expanded-down`);
    }

    await fracContext.close();
  } finally {
    await browser.close();
  }
});
