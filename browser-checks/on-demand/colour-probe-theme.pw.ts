// The colour probe is runtime. The shipped button sheet already paints
// t.color('primary') as var(--mtrl-sys-color-primary). This check sets the
// probe custom properties on the page and reads the computed background back
// to that role. A color-mix of the same form as t.alpha is read the same way.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { applyColourProbe, colourProbeTheme, roleForProbeColour } from "../../scripts/conformance/colour-probe-theme";
import { engines, test, type BrowserContext } from "../fixtures";

const repoRoot = resolve(import.meta.dir, "../..");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, {
    loadPaths: [resolve(repoRoot, "src/styles")],
    style: "expanded",
  }).css;

let css: string;
let scriptText: string;

engines("chromium");

test.beforeAll(async () => {
  css = [compile("themes/baseline"), compile("components/button")].join("\n");
  const entrySource = `
import { createButton } from ${JSON.stringify(resolve(repoRoot, "src/index.ts"))};
window.createButton = createButton;
`;
  const bundle = await Bun.build({
    entrypoints: ["colour-probe-entry.ts"],
    target: "browser",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^colour-probe-entry\.ts$/ }, () => ({
          path: resolve(repoRoot, "colour-probe-entry.ts"),
        }));
        build.onLoad({ filter: /colour-probe-entry\.ts$/ }, () => ({ contents: entrySource, loader: "ts" }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  scriptText = await bundle.outputs[0]!.text();
});

test("colour probe theme", async ({ launch }) => {
  const browser = await launch() as BrowserContext;
  try {
    const page = await browser.browser()!.newPage({ viewport: { width: 480, height: 320 } });
    const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setContent(`<!doctype html><html lang="en" data-theme="baseline" data-theme-mode="light"><head><meta charset="utf-8"></head><body>
    <div id="mix" style="background-color: color-mix(in srgb, var(--mtrl-sys-color-on-primary) 12%, transparent)"></div>
  </body></html>`);
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: scriptText });
  const reading = await page.evaluate(declarations => {
    const root = document.documentElement;
    for (const line of declarations) {
      const [name, value] = line.split(": ");
      root.style.setProperty(name!, value!);
    }
    const button = (window as unknown as {
      createButton: (config: { text: string; variant: string }) => { element: HTMLElement };
    }).createButton({ text: "Save", variant: "filled" });
    document.body.append(button.element);
    const target = button.element.matches(".mtrl-button--filled")
      ? button.element
      : button.element.querySelector(".mtrl-button--filled") ?? button.element;
    return {
      background: getComputedStyle(target).backgroundColor,
      mix: getComputedStyle(document.getElementById("mix")!).backgroundColor,
    };
  }, colourProbeTheme.declarations.split("\n").map(line => line.replace(/;$/, "")));
  assert.deepEqual(errors, []);
  const container = roleForProbeColour(reading.background);
  assert.equal(container?.resolverRole, "Primary", `filled container computed ${reading.background}`);
  assert.equal(container?.opacity, 1);
  const mix = roleForProbeColour(reading.mix);
  assert.equal(mix?.resolverRole, "OnPrimary", `color-mix computed ${reading.mix}`);
  assert.ok(mix && Math.abs(mix.opacity - 0.12) < 0.02, `color-mix opacity ${mix?.opacity}`);
  // The apply helper and the declaration list name the same properties.
  const applied: string[] = [];
    applyColourProbe({ style: { setProperty: (name, value) => applied.push(`${name}:${value}`) } });
    assert.equal(applied.length, colourProbeTheme.declarations.split("\n").length);
    console.log("Colour probe theme check passed.");
  } finally {
    await browser.close();
  }
});
