import { resolve } from "node:path";
import * as sass from "sass";
import { engines, expect, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

const root = resolve(".");
const fixtureUrl = "http://scaffold-motion.test/";
let css: string;
let js: string;

test.beforeAll(async () => {
  css = sass.compileString('@use "components/scaffold";', {
    loadPaths: [resolve(root, "src/styles")],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;
  const bundle = await Bun.build({
    entrypoints: ["scaffold-back-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "scaffold-back-entry",
      setup(plugin) {
        plugin.onResolve({ filter: /^scaffold-back-entry\.ts$/ }, () => ({ path: resolve(root, "scaffold-back-entry.ts") }));
        plugin.onLoad({ filter: /scaffold-back-entry\.ts$/ }, () => ({
          contents: `import { createScaffold } from ${JSON.stringify(resolve(root, "src/core/layout/scaffold/index.ts"))};\nwindow.createScaffold = createScaffold;`,
          loader: "ts",
        }));
      },
    }],
  });
  js = await bundle.outputs[0]!.text();
});

for (const [direction, end, start] of [["ltr", 100, -100], ["rtl", -100, 100]] as const) {
  test(`compact list-detail reverses its entering pane on Back in ${direction}`, async ({ page, browserName }) => {
    await page.route(fixtureUrl, (route) => route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html dir="${direction}"><head><meta charset="utf-8"><style>${css}
        body { margin: 0 }
        #fixture { width: 400px; height: 320px }
      </style></head><body><main id="fixture"></main></body></html>`,
    }));
    await page.goto(fixtureUrl);
    await page.addScriptTag({ content: js });
    const trace = await page.evaluate(async () => {
      const { createScaffold } = window as unknown as { createScaffold: typeof import("../src/components/scaffold").createScaffold };
      const list = document.createElement("div");
      const detail = document.createElement("div");
      list.textContent = "List";
      detail.textContent = "Detail";
      const scaffold = createScaffold({
        layout: "list-detail",
        container: document.querySelector<HTMLElement>("#fixture")!,
        panes: { list, detail },
      });
      // Let the initial pane establish its before-change style.
      await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

      const entry = async (pane: "list" | "detail") => {
        const cell = scaffold.element.querySelector<HTMLElement>(`.mtrl-scaffold__pane--${pane}`)!;
        void cell.offsetWidth;
        const transition = cell.getAnimations().find((animation) => (animation as CSSTransition).transitionProperty === "translate");
        const frames = (transition?.effect as KeyframeEffect | undefined)?.getKeyframes();
        const from = Number.parseFloat(String(frames?.[0]?.translate));
        await transition?.finished;
        return from;
      };

      scaffold.show("detail");
      const forward = await entry("detail");
      scaffold.dismiss();
      const dismiss = await entry("list");

      // An application synchronizes pane selection with browser history using
      // the existing setPane API.
      history.replaceState({ pane: "list" }, "", "#list");
      history.pushState({ pane: "detail" }, "", "#detail");
      scaffold.show("detail");
      const forwardAgain = await entry("detail");
      const pop = new Promise<number>((resolve, reject) => {
        window.addEventListener("popstate", (event) => {
          scaffold.setPane(event.state.pane);
          entry("list").then(resolve, reject);
        }, { once: true });
      });
      history.back();
      return { size: scaffold.getSize(), forward, dismiss, forwardAgain, pop: await pop, pane: scaffold.getPane() };
    });
    console.log(`${browserName} ${direction} entry offsets (%): ${JSON.stringify(trace)}`);
    expect(trace).toEqual({ size: "compact", forward: end, dismiss: start, forwardAgain: end, pop: start, pane: "list" });
  });
}
