/**
 * Tabs: the bottom divider must not intercept pointer hits on the 48px tab row (#1471).
 *
 * The divider is absolutely positioned over the bottom pixel of the 48px tab row.
 * It must carry `pointer-events: none` so the bottom pixel of every tab stays
 * clickable in both Chromium and WebKit, LTR and RTL.
 *
 *   bun run scripts/check-tabs-divider-hit-target.ts
 *
 * Converted from that script: its run per engine is one test, with its own
 * context and pages, and only the launch replaced.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { engines, test, type Browser, type BrowserContext } from "./fixtures";

const root = resolve(import.meta.dir, "..");
let css: string;

test.beforeAll(() => {
  css = compileString('@use "components/tabs";', {
    loadPaths: [resolve(root, "src/styles")],
    style: "compressed",
  }).css;
});

// The script ran Chromium, then WebKit.
engines("chromium", "webkit");

test("tabs divider hit target", async ({ launch, browserName: engine }) => {
  const failures: string[] = [];
  let browser: Browser | undefined;
  const ctx: BrowserContext = engine === "chromium"
    ? await launch({ viewport: { width: 640, height: 480 } }) as BrowserContext
    : await (browser = await launch() as Browser).newContext({ viewport: { width: 640, height: 480 } });
  try {
    for (const dir of ["ltr", "rtl"] as const) {
      const page = await ctx.newPage();
      try {
        await page.setContent(
          `<!doctype html><html dir="${dir}"><head><style>${css}</style></head><body>` +
          '<div class="mtrl-tabs mtrl-tabs--primary" style="width:320px">' +
          '<button class="mtrl-button mtrl-tab" type="button"><span>Tab</span></button>' +
          '<div class="mtrl-tabs__divider"></div>' +
          "</div></body></html>",
        );
        const measured = await page.evaluate(() => {
          const row = document.querySelector(".mtrl-tabs") as HTMLElement;
          const tab = document.querySelector(".mtrl-tab") as HTMLElement;
          const rect = tab.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.bottom - 0.5) as Element | null;
          return {
            rowHeight: row.getBoundingClientRect().height,
            tabHeight: rect.height,
            hitTarget: hit?.closest(".mtrl-tab") ? "tab" : (hit?.className ?? "none"),
          };
        });
        console.log(`${engine} ${dir}: row=${measured.rowHeight}px tab=${measured.tabHeight}px bottomHit=${measured.hitTarget}`);
        if (measured.rowHeight !== 48) failures.push(`${engine} ${dir}: rowHeight=${measured.rowHeight}, expected 48`);
        if (measured.tabHeight !== 48) failures.push(`${engine} ${dir}: tabHeight=${measured.tabHeight}, expected 48`);
        if (measured.hitTarget !== "tab") failures.push(`${engine} ${dir}: bottom pixel hit ${JSON.stringify(measured.hitTarget)}, expected "tab"`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await ctx.close();
    if (browser) await browser.close();
  }

  for (const failure of failures) console.error(failure);
  assert.deepEqual(failures, [], `Tabs divider hit-target check: ${failures.length} failures`);
  console.log("Tabs divider hit-target check passed in Chromium and WebKit (LTR and RTL).");
});
