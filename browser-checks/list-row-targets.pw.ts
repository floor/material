/** Painted rows take precedence over a neighbouring 48px action extension. */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import type { Page } from "./fixtures";
import { compileString } from "sass";
import { engines, test } from "./fixtures";

engines("chromium", "webkit");
test.use({ contextOptions: { hasTouch: true } });

type Surface = "factory" | "element";
type Variant = "standard" | "segmented";
type Layout = "adjacent" | "divider" | "single" | "zero-gap" | "wide-gap";
type Fixture = Window & {
  mountList(surface: Surface, variant: Variant, density: number, layout: Layout): void;
};

const root = resolve(import.meta.dir, "..");
const compile = (source: string) => compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
}).css;
let list: string;
let css: string;
const entry = "list-row-targets-entry.ts";
let js: string;
test.beforeAll(async () => {
list = compile("components/list");
css = compile("themes/baseline") + list;
const bundle = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "list-row-targets-fixture",
    setup(build) {
      build.onResolve({ filter: /^list-row-targets-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
      build.onLoad({ filter: /list-row-targets-entry\.ts$/ }, () => ({
        contents: `
          import createList from "./src/components/list";
          import { defineList } from "./src/elements/list";
          import { registerStyles } from "./src/elements/styles";

          registerStyles({ list: ${JSON.stringify(list)} });
          defineList();
          window.mountList = (surface, variant, density, layout) => {
            const ids = layout === "single" ? ["first"] : ["first", "second"];
            const items = ids.map(id => ({ id, headline: id }));
            if (layout === "divider") items.splice(1, 0, { kind: "divider" });
            const host = surface === "factory"
              ? createList({ variant, items }).element
              : document.createElement("m-list");
            if (surface === "element") {
              host.setAttribute("variant", variant);
              for (const item of items) {
                const child = document.createElement("m-list-item");
                if (item.kind) child.setAttribute("kind", item.kind);
                else {
                  child.setAttribute("value", item.id);
                  child.textContent = item.headline;
                }
                host.append(child);
              }
            }
            host.id = "fixture";
            host.style.setProperty("--mtrl-density", String(density));
            if (layout === "zero-gap") host.style.setProperty("--mtrl-list-segmented-gap", "0px");
            if (layout === "wide-gap") host.style.setProperty("--mtrl-list-segmented-gap", "16px");
            document.body.replaceChildren(host);
          };
        `,
        loader: "ts",
      }));
    },
  }],
});
assert.ok(bundle.success, String(bundle.logs));
js = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
});

let failures: string[];
let passed: number;

async function check(page: Page, engine: string) {
  await page.setViewportSize({ width: 360, height: 240 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  page.on("pageerror", error => failures.push(`${engine}: ${error.message}`));
  try {
    await page.setContent('<!doctype html><html data-theme="baseline"><body></body></html>');
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: js });
    for (const surface of ["factory", "element"] as const) {
      for (const variant of ["standard", "segmented"] as const) {
        for (const dir of ["ltr", "rtl"] as const) {
          for (const density of [0, -5]) {
            const layouts: Layout[] = ["adjacent", "divider", "single"];
            if (variant === "segmented") layouts.push("zero-gap", "wide-gap");
            for (const layout of layouts) {
              const mount = () => page.evaluate(({ surface, variant, dir, density, layout }) => {
                document.documentElement.dir = dir;
                (window as unknown as Fixture).mountList(surface, variant, density, layout);
              }, { surface, variant, dir, density, layout });
              await mount();
              await page.locator('#fixture [data-id="first"] .mtrl-list__action').waitFor();
              const measured = await page.locator("#fixture").evaluate(host => {
                const tree = host.shadowRoot ?? document;
                const root = host.shadowRoot ?? host;
                const rows = [...root.querySelectorAll<HTMLElement>(".mtrl-list__item")];
                const divider = root.querySelector(".mtrl-list__divider")?.getBoundingClientRect();
                const targets = rows.map(row => {
                  const { top, bottom, left, width, height } = row.getBoundingClientRect();
                  const outset = Math.max(0, (48 - height) / 2);
                  return { top, bottom, height, x: left + width / 2, start: top - outset, end: bottom + outset,
                    action: row.querySelector(".mtrl-list__action") };
                });
                const hitCounts = targets.map(target => {
                  let painted = 0, open = 0, paintedSamples = 0, openSamples = 0;
                  for (let y = Math.ceil(target.start); y < target.end; y++) {
                    const hit = tree.elementFromPoint(target.x, y);
                    if (y >= target.top && y < target.bottom) {
                      paintedSamples++;
                      if (hit === target.action) painted++;
                    } else if (!targets.some(other => other !== target && y >= other.top && y < other.bottom)) {
                      if (divider && y >= divider.top && y < divider.bottom) continue;
                      // A shared gap can belong to either adjacent target.
                      openSamples++;
                      if (targets.some(other => hit === other.action && y >= other.start && y < other.end)) open++;
                    }
                  }
                  return { height: target.height, painted, paintedSamples, open, openSamples };
                });
                return { hitCounts, taps: targets.map(({ x, bottom }) => ({ x, y: bottom - 3 })) };
              });
              const hits: string[][] = [];
              for (const [index, { x, y }] of measured.taps.entries()) {
                if (index) await mount();
                await page.touchscreen.tap(x, y);
                hits.push(await page.locator("#fixture .mtrl-list__action[aria-pressed=true]").evaluateAll(
                  actions => actions.map(action => (action.parentElement as HTMLElement).dataset.id ?? ""),
                ));
              }
              const expectedRows = layout === "single" ? 1 : 2;
              const expectedHeight = density === 0 ? 56 : 36;
              if (measured.hitCounts.length === expectedRows &&
                  measured.hitCounts.every(row => row.height === expectedHeight &&
                    row.painted === row.paintedSamples && row.open === row.openSamples) &&
                  hits.every((selected, index) => selected.length === 1 && selected[0] === (index === 0 ? "first" : "second"))) {
                passed++;
              } else {
                failures.push(`${engine} ${surface} ${variant} ${dir} density ${density} ${layout}: ` +
                  `painted/open ${measured.hitCounts.map(row =>
                    `${row.height}px: ${row.painted}/${row.paintedSamples} and ${row.open}/${row.openSamples}`).join(", ")}, taps selected ${JSON.stringify(hits)}`);
              }
            }
          }
        }
      }
    }
  } finally {
    await page.close();
  }
}

test("list row targets", async ({ launch, browserName }) => {
  failures = [];
  passed = 0;
  const browser = await launch();
  const page = browserName === "chromium"
    ? await browser.newPage()
    : await (browser as import("./fixtures").Browser).newContext({ hasTouch: true }).then(c => c.newPage());
  await check(page, browserName);
  console.log(`List row targets: ${passed} passed, ${failures.length} failed.`);
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log("List row targets check passed.");
});
