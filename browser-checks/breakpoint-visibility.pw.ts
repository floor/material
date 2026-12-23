import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";

import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");

const root = resolve(import.meta.dir, "..");
const names = ["medium", "expanded", "large", "extra-large"];
const floors = [600, 840, 1200, 1600];
const aliases = ["sm", "md", "lg", "xl"];
const viewportRules = ["hide-up", "hide-down", "show-up", "show-down"];
const paneRules = ["hide-up", "hide-down"];
let shipped: string;
let minified: string;

test.beforeAll(async () => {
  const built = resolve(root, "dist/styles/breakpoints.css");
  shipped = await Bun.file(built).text();
  const result = await Bun.build({ entrypoints: [built], format: "esm", target: "browser", minify: true });
  assert(result.success, String(result.logs));
  const output = result.outputs.find(item => item.path.endsWith(".css"));
  assert(output, "minified breakpoint sheet was produced");
  minified = await output.text();
});

function markers(prefix: string, name: string, rules: readonly string[]): string {
  return rules.map(rule => {
    const [action, direction] = rule.split("-");
    return `<span class="probe ${prefix}-${action}-${name}-${direction}">${rule}</span>`;
  }).join("");
}

const html = (css: string, body: string) => `<!doctype html><meta charset="utf-8">
<style>html, body { margin: 0; } .probe { display: inline-flex; } ${css}</style>${body}`;

function displays(page: Page, group: string) {
  return page.locator(`#${group} .probe`).evaluateAll(nodes => nodes.map(node => getComputedStyle(node).display));
}

function viewportDisplay(above: boolean): string[] {
  return above ? ["none", "inline-flex", "block", "none"] : ["inline-flex", "none", "none", "block"];
}

for (const label of ["shipped", "minified"] as const) {
  test(`${label} viewport utilities partition every floor without changing a visible hide target`, async ({ page }) => {
    const css = label === "shipped" ? shipped : minified;
    for (const [index, name] of names.entries()) {
      const floor = floors[index]!;
      const body = markers("mtrl", name, viewportRules);
      for (const width of [floor - 1, floor - 0.25, floor, floor + 0.25, floor + 1]) {
        await page.setContent(`<!doctype html><iframe title="Test viewport" style="width:${width}px;height:80px;border:0"></iframe>`);
        await page.locator("iframe").evaluate((node, source) => {
          (node as HTMLIFrameElement).srcdoc = source;
        }, html(css, body));
        assert.equal(await page.locator("iframe").evaluate(node => node.getBoundingClientRect().width), width);
        const probes = page.frameLocator("iframe").locator(".probe");
        await probes.first().waitFor({ state: "attached" });
        const measured = await probes.evaluateAll((nodes, boundary) => ({
          above: matchMedia(`(min-width: ${boundary}px)`).matches,
          displays: nodes.map(node => getComputedStyle(node).display),
        }), floor);
        // An iframe's CSS box can be fractional even when its viewport is
        // rounded to a whole CSS pixel. Container sizes retain the fraction.
        if (Number.isInteger(width)) assert.equal(measured.above, width >= floor);
        assert.deepEqual(measured.displays, viewportDisplay(measured.above), `${name} at ${width}px`);
      }
    }
  });

  test(`${label} pane utilities query the closest named pane and leave unscoped content visible`, async ({ page }) => {
    const css = label === "shipped" ? shipped : minified;
    await page.setViewportSize({ width: 2000, height: 720 });
    const pane = "container: mtrl-scaffold-pane / inline-size";
    for (const [index, name] of names.entries()) {
      const floor = floors[index]!;
      const choices = markers("mtrl-pane", name, paneRules);
      await page.setContent(html(css, `
        <div id="outside" style="container: unrelated / inline-size; width: 350px">${choices}</div>
        <section style="${pane}; width: 1800px">
          <div id="outer" style="container: unrelated / inline-size; width: 350px">${choices}</div>
          <div id="inner" style="${pane}; width: ${floor - 0.25}px">${choices}</div>
        </section>`));
      assert.deepEqual(await displays(page, "outside"), ["inline-flex", "inline-flex"], `${name}: no scaffold pane`);
      assert.deepEqual(await displays(page, "outer"), ["none", "inline-flex"], `${name}: unrelated container ignored`);
      assert.deepEqual(await displays(page, "inner"), ["inline-flex", "none"], `${name}: narrower named pane`);
      await page.locator("#inner").evaluate((node, width) => {
        (node as HTMLElement).style.width = `${width}px`;
      }, floor);
      assert.deepEqual(await displays(page, "inner"), ["none", "inline-flex"], `${name}: named pane at the floor`);
    }
  });
}

test("a replacement 900px profile aligns legacy aliases, named viewport classes and pane classes", async ({ page }) => {
  const defaultCss = await Bun.file(resolve(root, "dist/styles.css")).text();
  for (const name of names) {
    for (const rule of viewportRules) {
      const [action, direction] = rule.split("-");
      assert(!defaultCss.includes(`.mtrl-${action}-${name}-${direction}`), "full CSS excludes optional visibility classes");
    }
    assert(!defaultCss.includes(`.mtrl-pane-hide-${name}-`), "full CSS excludes optional pane classes");
  }
  for (const alias of aliases) {
    assert(defaultCss.includes(`.mtrl-hide-${alias}-up`), "full CSS still contains legacy aliases");
  }

  const custom = sass.compileString(`
    @use "config" with ($prefix: trial);
    @use "abstract/variables" with ($breakpoints: (
      compact: 0, medium: 600px, expanded: 900px, large: 1200px, extra-large: 1600px
    ));
    @use "breakpoints";
    @use "utilities/visibility";
  `, { loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent }).css;
  assert(!custom.includes(".mtrl-hide-expanded-up"), "custom build uses its configured prefix");

  await page.setContent(html(custom, `
    <div id="modern">${markers("trial", "expanded", viewportRules)}</div>
    <div id="legacy">${markers("trial", "md", viewportRules)}</div>
    <div id="pane" style="container: trial-scaffold-pane / inline-size">${markers("trial-pane", "expanded", paneRules)}</div>`));
  for (const width of [840, 899, 900]) {
    const above = width >= 900;
    await page.setViewportSize({ width, height: 200 });
    assert.deepEqual(await displays(page, "modern"), viewportDisplay(above), `named utilities at ${width}px`);
    assert.deepEqual(await displays(page, "legacy"), viewportDisplay(above), `legacy utilities at ${width}px`);
    assert.deepEqual(await displays(page, "pane"), above ? ["none", "inline-flex"] : ["inline-flex", "none"], `pane utilities at ${width}px`);
  }
});
