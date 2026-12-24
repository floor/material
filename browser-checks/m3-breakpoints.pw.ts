// Verifies M3 window size classes / breakpoints (#1896):
// https://m3.material.io/foundations/layout/breakpoints/overview
// (read 2026-12-22, 2026-12-17 revision):
//   compact:     0 (< 600px)
//   medium:      600px (600–839px)
//   expanded:    840px (840–1199px)
//   large:       1200px (1200–1599px)
//   extra-large: 1600px (>= 1600px)
// The @media utility classes stay on sm/md/lg/xl at the M3 widths (M3 names
// are reserved for container-query utilities).
//
// Checks across Chromium, Firefox, and WebKit:
// - Compiled utilities CSS emits M3 min-width / not (width >=) queries (600/840/1200/1600),
//   no legacy M2 web widths (960/1280/1920), no max-width -1px dead zones, and
//   no M3-named viewport @media utility classes.
// - Visibility, layout container max-widths, and responsive spacing utilities
//   switch at 600/840/1200/1600 px and partition fractional widths cleanly.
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

test("responsive @media utilities switch at M3 breakpoints (600/840/1200/1600) on sm/md/lg/xl without emitting M3-named viewport classes", async ({ launchBrowser, browserName }) => {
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
      css.includes(`not (width >= ${m3})`) || css.includes(`not (width>=${m3})`),
      `${browserName}: negated range query not (width >= ${m3}) must appear for -down utilities`,
    );
  }
  for (const gap of ["599px", "839px", "1199px", "1599px"]) {
    assert.ok(
      !css.includes(`max-width:${gap}`) && !css.includes(`max-width: ${gap}`),
      `${browserName}: legacy max-width:${gap} leaves a fractional-pixel dead zone and must not appear`,
    );
  }
  // M3 class names are reserved for container queries, never emitted on @media utilities.
  for (const reserved of [".mtrl-layout--expanded", ".mtrl-show-expanded-up", ".mtrl-hide-expanded-down", ".mtrl-expanded\\:m-4"]) {
    assert.ok(
      !css.includes(reserved),
      `${browserName}: reserved M3 class ${reserved} must not be emitted on @media utilities`,
    );
  }

  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport: { width: 599, height: 600 } });
    const page = await context.newPage();
    await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body>
      <div id="hide-sm" class="mtrl-hide-sm-up">sm</div>
      <div id="hide-md" class="mtrl-hide-md-up">md</div>
      <div id="hide-lg" class="mtrl-hide-lg-up">lg</div>
      <div id="hide-xl" class="mtrl-hide-xl-up">xl</div>
      <div id="box-md" class="mtrl-layout mtrl-layout--md"></div>
      <div id="box-lg" class="mtrl-layout mtrl-layout--lg"></div>
      <div id="box-xl" class="mtrl-layout mtrl-layout--xl"></div>
      <div id="space-md" class="mtrl-md:m-4"></div>
    </body></html>`);

    const display = (id: string) =>
      page.evaluate((elId) => getComputedStyle(document.getElementById(elId)!).display, id);
    const maxWidth = (id: string) =>
      page.evaluate((elId) => getComputedStyle(document.getElementById(elId)!).maxWidth, id);
    const marginTop = (id: string) =>
      page.evaluate((elId) => getComputedStyle(document.getElementById(elId)!).marginTop, id);

    // Container max-widths match M3 breakpoints.
    assert.equal(await maxWidth("box-md"), "840px", `${browserName} .mtrl-layout--md`);
    assert.equal(await maxWidth("box-lg"), "1200px", `${browserName} .mtrl-layout--lg`);
    assert.equal(await maxWidth("box-xl"), "1600px", `${browserName} .mtrl-layout--xl`);

    // Compact (599px): none of the medium+ hide-*-up classes apply yet.
    assert.notEqual(await display("hide-sm"), "none", `${browserName} 599px hide-sm-up`);

    // Medium (600px): sm hides; md still visible.
    await page.setViewportSize({ width: 600, height: 600 });
    assert.equal(await display("hide-sm"), "none", `${browserName} 600px hide-sm-up`);
    assert.notEqual(await display("hide-md"), "none", `${browserName} 600px hide-md-up`);
    assert.equal(await marginTop("space-md"), "0px", `${browserName} 600px md:m-4`);

    // Expanded (840px): md hides and spacing activates (fails on M2 960px).
    await page.setViewportSize({ width: 840, height: 600 });
    assert.equal(await display("hide-md"), "none", `${browserName} 840px hide-md-up`);
    assert.equal(await marginTop("space-md"), "16px", `${browserName} 840px md:m-4`);
    assert.notEqual(await display("hide-lg"), "none", `${browserName} 840px hide-lg-up`);

    // Large (1200px): lg hides (fails on M2 1280px).
    await page.setViewportSize({ width: 1200, height: 600 });
    assert.equal(await display("hide-lg"), "none", `${browserName} 1200px hide-lg-up`);
    assert.notEqual(await display("hide-xl"), "none", `${browserName} 1200px hide-xl-up`);

    // Extra-large (1600px): xl hides (fails on M2 1920px).
    await page.setViewportSize({ width: 1600, height: 600 });
    assert.equal(await display("hide-xl"), "none", `${browserName} 1600px hide-xl-up`);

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
          <div id="hide-down" class="mtrl-hide-md-down">down</div>
          <div id="show-down" class="mtrl-show-md-down">down</div>
          <div id="hide-up" class="mtrl-hide-md-up">up</div>
          <div id="layout-down" class="mtrl-layout--hide-md-down">down</div>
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
      const downMatched = frac.hideDown === "none";
      const upMatched = frac.hideUp === "none";
      assert.notEqual(
        downMatched,
        upMatched,
        `${browserName} ${fracWidth}: -down and -up must partition cleanly (hideDown=${frac.hideDown}, hideUp=${frac.hideUp})`,
      );
      assert.equal(frac.showDown, downMatched ? "block" : "none", `${browserName} ${fracWidth} show-md-down`);
      assert.equal(frac.layoutDown, downMatched ? "none" : "block", `${browserName} ${fracWidth} layout--hide-md-down`);
    }

    await fracContext.close();
  } finally {
    await browser.close();
  }
});
