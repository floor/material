import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import type { ScaffoldComponent } from "../src/components/scaffold/types";
import type { ScaffoldElement } from "../src/components/scaffold/element";

import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

const root = resolve(import.meta.dir, "..");
let css: string;
let js: string;
test.beforeAll(async () => {
css = sass.compileString('@use "components/scaffold";', {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
const build = await Bun.build({
  entrypoints: ["scaffold-frame-fixture.ts"], target: "browser", format: "iife",
  plugins: [{
    name: "scaffold-frame-fixture",
    setup(plugin) {
      plugin.onResolve({ filter: /^scaffold-frame-fixture\.ts$/ }, () => ({ path: resolve(root, "scaffold-frame-fixture.ts") }));
      plugin.onLoad({ filter: /scaffold-frame-fixture\.ts$/ }, () => ({
        contents: `
import { createScaffold } from "./src/components/scaffold";
import { defineScaffold } from "./src/components/scaffold/element";
import { registerStyles } from "./src/elements/styles";
registerStyles({ scaffold: ${JSON.stringify(css)} });
defineScaffold();
window.createFrameScaffold = createScaffold;
`,
        loader: "ts",
      }));
    },
  }],
});
assert(build.success, String(build.logs));
js = await build.outputs[0]!.text();
});

declare global {
  interface Window {
    createFrameScaffold: typeof import("../src/components/scaffold").createScaffold;
  }
}

const fixtureRules = (content: string): string => `
${content} {
  --mtrl-scaffold-frame-container-type: normal;
}
@container (width >= 600px) {
  ${content} {
    inline-size: calc(100% - 80px);
    margin-inline-start: 80px;
    --mtrl-scaffold-frame-leading-padding: 0px;
    --mtrl-scaffold-frame-leading-display: none;
  }
}
`;
const frameCss = "display:block;container-type:inline-size;container-name:mtrl-scaffold-frame;height:300px;width:600px";
test("scaffold frame", async ({ launchBrowser, browserName }) => {
const engine = { name: () => browserName };
const failures: string[] = [];
  const browser = await launchBrowser();
  try {
    for (const form of ["factory", "element"] as const) {
      const page = await browser.newPage({ viewport: { width: 1400, height: 600 }, reducedMotion: "reduce" });
      try {
        await page.setContent(`<!doctype html><style>${css}${fixtureRules("#frame > .mtrl-scaffold")}</style><div id="frame" style="${frameCss}"></div>`);
        await page.addScriptTag({ content: js });
        const observations = await page.evaluate(({ form, slottedRules }) => {
          const frame = document.querySelector<HTMLElement>("#frame")!;
          const nestedContent = document.createElement("div");
          nestedContent.style.inlineSize = "300px";
          const leading = document.createElement("button");
          leading.style.inlineSize = "76px";
          leading.textContent = "Leading region";
          let scaffold: ScaffoldElement | ScaffoldComponent;
          let nested: ScaffoldElement | ScaffoldComponent;
          if (form === "factory") {
            nested = window.createFrameScaffold({ layout: "feed", container: nestedContent });
            scaffold = window.createFrameScaffold({ leading, panes: { list: nestedContent }, container: frame });
          } else {
            const root = frame.attachShadow({ mode: "open" });
            const rules = document.createElement("style");
            rules.textContent = slottedRules;
            root.append(rules, document.createElement("slot"));
            nested = document.createElement("m-scaffold") as ScaffoldElement;
            nested.setAttribute("layout", "feed");
            nestedContent.append(nested);
            scaffold = document.createElement("m-scaffold") as ScaffoldElement;
            leading.slot = "leading";
            nestedContent.slot = "list";
            scaffold.append(leading, nestedContent);
            frame.append(scaffold);
          }
          const tree = (scaffold: ScaffoldElement | ScaffoldComponent): Element =>
            "element" in scaffold ? scaffold.element : scaffold.shadowRoot!.querySelector(".mtrl-scaffold")!;
          const area = (scaffold: ScaffoldElement | ScaffoldComponent) =>
            getComputedStyle(tree(scaffold).querySelector(":scope > .mtrl-scaffold__area")!);
          const size = (scaffold: ScaffoldElement | ScaffoldComponent) =>
            "element" in scaffold ? scaffold.getSize() : scaffold.size;
          const sample = () => {
            const geometry = area(scaffold);
            return {
              size: size(scaffold), nested: size(nested),
              padding: [geometry.paddingInlineStart, geometry.paddingInlineEnd],
              leading: leading.getClientRects().length > 0,
            };
          };
          const at600 = sample();
          frame.style.width = "840px";
          frame.style.setProperty("--mtrl-scaffold-margin-leading", "19px");
          const at840 = { ...sample(), nestedPadding: area(nested).paddingInlineStart };
          frame.style.width = "599px";
          frame.style.removeProperty("--mtrl-scaffold-margin-leading");
          return { at600, at840, at599: sample() };
        }, { form, slottedRules: fixtureRules("::slotted(m-scaffold)") });
        assert.deepEqual(observations.at600, { size: "medium", nested: "compact", padding: ["0px", "24px"], leading: false });
        assert.deepEqual(observations.at840, { size: "expanded", nested: "compact", padding: ["0px", "24px"], leading: false, nestedPadding: "19px" });
        assert.deepEqual(observations.at599, { size: "compact", nested: "compact", padding: ["16px", "16px"], leading: false });
        const geometry = await page.evaluate(async (form) => {
          const frame = document.querySelector<HTMLElement>("#frame")!;
          frame.style.inlineSize = "780px";
          frame.style.setProperty("--mtrl-scaffold-margin-leading", "0px");
          frame.style.setProperty("--mtrl-scaffold-margin-trailing", "0px");
          const result = [];
          for (const [outerOverride, innerOverride] of [[true, false], [false, true], [true, true]]) {
            frame.replaceChildren();
            const content = document.createElement("div");
            content.style.cssText = "inline-size:500px;block-size:200px";
            const make = (container: HTMLElement, override: boolean, min: number, fixed: number, main: HTMLElement) => {
              const supporting = document.createElement("div");
              if (form === "factory") return window.createFrameScaffold({
                container, layout: "supporting-pane", panes: { main, supporting },
                ...(override ? { twoPaneMinWidth: min, fixedPaneWidth: fixed } : {}),
              });
              const element = document.createElement("m-scaffold") as ScaffoldElement;
              element.layout = "supporting-pane";
              if (override) {
                element.twoPaneMinWidth = min;
                element.fixedPaneWidth = fixed;
              }
              main.slot = "main";
              supporting.slot = "supporting";
              element.append(main, supporting);
              container.append(element);
              return element;
            };
            const inner = make(content, !!innerOverride, 500, 156, document.createElement("div"));
            const outer = make(frame, !!outerOverride, 760, 160, content);
            await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
            const visible = (scaffold: ScaffoldElement | ScaffoldComponent): string[] =>
              "element" in scaffold ? scaffold.getVisible() : scaffold.visible;
            result.push([visible(outer), visible(inner)]);
            if ("element" in outer) outer.destroy();
            if ("element" in inner) inner.destroy();
          }
          return result;
        }, form);
        assert.deepEqual(geometry, [
          [["main", "supporting"], ["main"]],
          [["main"], ["main", "supporting"]],
          [["main", "supporting"], ["main", "supporting"]],
        ], "the frame gates the outer override and neither nested scaffold inherits the other's widths");
        console.log(`PASS ${engine.name()} scaffold frame ${form}`);
      } catch (error) {
        failures.push(`${engine.name()} ${form}: ${String(error)}`);
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
assert.deepEqual(failures, []);
});
