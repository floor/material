// Creating a connected app bar or bottom app bar must not flush layout once
// per instance. One hundred of each kind, then one app bar on a page that is
// already scrolled.
//
// Chromium only: the count is a devtools timeline Layout event. The scrolled
// page is read on the frame after the bar is added.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { engines, test } from "./fixtures";

const repoRoot = resolve(import.meta.dir, "..");
const stylesRoot = resolve(repoRoot, "src/styles");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, {
    loadPaths: [stylesRoot],
    style: "expanded",
    logger: Logger.silent,
  }).css;

type TraceEvent = { name?: string };

engines("chromium");
test.use({ contextOptions: { viewport: { width: 1280, height: 900 } } });

let topCss: string;
let bottomCss: string;
let themeCss: string;
let js: string;

test.beforeAll(async () => {
  topCss = compile("components/top-app-bar");
  bottomCss = compile("components/bottom-app-bar");
  themeCss = compile("themes/baseline");

  const bundle = await Bun.build({
    entrypoints: ["app-bar-scroll-layout-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^app-bar-scroll-layout-entry\.ts$/ }, () => ({
          path: resolve(repoRoot, "app-bar-scroll-layout-entry.ts"),
        }));
        build.onLoad({ filter: /app-bar-scroll-layout-entry\.ts$/ }, () => ({
          loader: "ts",
          contents: `
import { registerStyles } from ${JSON.stringify(resolve(repoRoot, "src/elements/styles.ts"))};
import { defineAppBar } from ${JSON.stringify(resolve(repoRoot, "src/elements/app-bar.ts"))};
import { defineBottomAppBar } from ${JSON.stringify(resolve(repoRoot, "src/elements/bottom-app-bar.ts"))};
registerStyles({
  "top-app-bar": ${JSON.stringify(topCss)},
  "bottom-app-bar": ${JSON.stringify(bottomCss)},
});
defineAppBar();
defineBottomAppBar();
`,
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

test("app bar scroll layout", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setContent("<!doctype html><html><head></head><body></body></html>");
  await page.addStyleTag({ content: `${themeCss}\n${topCss}\n${bottomCss}` });
  await page.addScriptTag({ content: js });

  const layoutsDuring = async (prepare: string): Promise<number> => {
    const client = await page.context().newCDPSession(page);
    const events: TraceEvent[] = [];
    const done = new Promise<void>((resolve) => client.once("Tracing.tracingComplete", () => resolve()));
    client.on("Tracing.dataCollected", (payload: { value?: TraceEvent[] }) => {
      for (const event of payload.value ?? []) events.push(event);
    });
    await client.send("Tracing.start", {
      traceConfig: { includedCategories: ["disabled-by-default-devtools.timeline", "devtools.timeline"] },
    });
    await page.evaluate(prepare);
    await client.send("Tracing.end");
    await done;
    await client.detach();
    return events.filter((event) => event.name === "Layout").length;
  };

  const bottom = await layoutsDuring(`
    document.body.replaceChildren();
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < 100; i++) fragment.append(document.createElement("m-bottom-app-bar"));
    document.body.append(fragment);
  `);
  const appBar = await layoutsDuring(`
    document.body.replaceChildren();
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < 100; i++) fragment.append(document.createElement("m-app-bar"));
    document.body.append(fragment);
  `);
  console.log(`bottom app bar layouts ${bottom}`);
  console.log(`app bar layouts ${appBar}`);
  assert.equal(errors.length, 0, errors.join("\n"));
  assert.ok(bottom <= 1, `bottom app bar laid out ${bottom} times for 100 upgrades`);
  assert.ok(appBar <= 1, `app bar laid out ${appBar} times for 100 upgrades`);

  await page.evaluate(() => {
    document.body.replaceChildren();
    document.body.style.minHeight = "4000px";
    window.scrollTo(0, 400);
  });
  const scrolled = await page.evaluate(async () => {
    document.body.append(document.createElement("m-app-bar"));
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const host = document.querySelector("m-app-bar");
    return host?.shadowRoot?.querySelector("[class*='--scrolled']") != null;
  });
  assert.equal(scrolled, true, "a page that loads already scrolled leaves the app bar unscrolled on the first frame");
  console.log("App bar scroll layout check passed.");
});
