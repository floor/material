import assert from "node:assert/strict";
import * as sass from "sass";
import { webkit } from "playwright";
import { launchChromium } from "./browser-profile";

const css = sass.compileString('@use "components/bottom-sheet";', { loadPaths: ["src/styles"] }).css;
const bundle = await Bun.build({
  entrypoints: ["src/components/bottom-sheet/index.ts", "src/elements/bottom-sheet.ts"],
  naming: "[dir]/[name].[ext]",
  target: "browser",
});
assert(bundle.success, String(bundle.logs));
const source = async (suffix: string) => {
  const output = bundle.outputs.find(file => file.path.endsWith(suffix));
  assert(output, `Missing browser bundle: ${suffix}`);
  return `data:text/javascript;base64,${Buffer.from(await output.text()).toString("base64")}`;
};
const factory = await source("/components/bottom-sheet/index.js");
const element = await source("/elements/bottom-sheet.js");
const measurements = [];

for (const engine of ["Chromium", "WebKit"] as const) {
  const webkitBrowser = engine === "WebKit" ? await webkit.launch({ headless: true }) : undefined;
  const contextOptions = { reducedMotion: "reduce" as const };
  const context = webkitBrowser ? await webkitBrowser.newContext(contextOptions)
    : await launchChromium({ headless: true, ...contextOptions });
  try {
    const page = await context.newPage();
    await page.setContent("<!doctype html><html><body></body></html>");
    await page.addStyleTag({ content: css });
    const rows = await page.evaluate(async ({ factory, element, css }) => {
      const { createBottomSheet } = await import(factory) as typeof import("../src/components/bottom-sheet");
      const { defineBottomSheet } = await import(element) as typeof import("../src/elements/bottom-sheet");
      defineBottomSheet();
      const rows = [];
      for (const api of ["factory", "element"]) {
        for (const headline of [true, false]) {
          for (const handle of [false, true]) {
            const content = document.createElement("div");
            content.textContent = "Sheet content";
            let root: ParentNode;
            let cleanup: () => void;
            if (api === "factory") {
              const sheet = createBottomSheet({
                title: headline ? "Sheet headline" : undefined,
                content: headline ? undefined : content,
                dragHandle: handle,
                variant: "standard",
                ariaLabel: "Sheet",
              });
              document.body.append(sheet.element);
              sheet.expand();
              root = sheet.element;
              cleanup = () => sheet.destroy();
            } else {
              const host = document.createElement("m-bottom-sheet");
              host.toggleAttribute("no-drag-handle", !handle);
              if (headline) host.setAttribute("headline", "Sheet headline");
              else host.append(content);
              document.body.append(host);
              const style = document.createElement("style");
              style.textContent = css;
              host.shadowRoot!.append(style);
              host.setAttribute("expanded", "");
              host.setAttribute("open", "");
              root = host.shadowRoot!;
              cleanup = () => host.remove();
            }
            const container = root.querySelector(".mtrl-bottom-sheet__container")!;
            const first = headline ? root.querySelector(".mtrl-bottom-sheet__title")! : content;
            const handleBox = root.querySelector(".mtrl-bottom-sheet__handle")?.getBoundingClientRect();
            rows.push({
              api, headline, handle,
              inset: first.getBoundingClientRect().top - container.getBoundingClientRect().top,
              handleHeight: handleBox?.height ?? 0,
              handleTop: handleBox ? handleBox.top - container.getBoundingClientRect().top : 0,
            });
            cleanup();
          }
        }
      }
      return rows;
    }, { factory, element, css });
    for (const row of rows) {
      const label = `${engine} ${row.api} ${row.headline ? "headline" : "content"}, handle ${row.handle ? "on" : "off"}`;
      console.log(`${label}: ${row.inset} px inset, ${row.handleHeight} px handle at ${row.handleTop} px`);
      measurements.push({ label, ...row });
    }
  } finally {
    await context.close();
    await webkitBrowser?.close();
  }
}

assert.deepEqual(
  measurements.map(({ label, inset, handleHeight, handleTop }) => [label, inset, handleHeight, handleTop]),
  measurements.map(({ label, handle }) => [label, handle ? 48 : 24, handle ? 48 : 0, 0]),
  "First content has a 24 px inset without a handle. The 48 px handle keeps its original position.",
);
