import assert from "node:assert/strict";
import { resolve } from "node:path";
import type { Page } from "playwright";

/** A classic script that can define elements before the parser sees a host. */
export const directionDefinitions = async (dist: string, definitions: Record<string, string>): Promise<string> => {
  const source = Object.entries(definitions).map(([element, define]) => `
import ${JSON.stringify(resolve(dist, `elements/css/${element}.js`))};
import { ${define} } from ${JSON.stringify(resolve(dist, `elements/${element}.js`))};
${define}();`).join("\n");
  const bundle = await Bun.build({
    entrypoints: ["direction-check-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "direction-check-entry",
      setup(build) {
        build.onResolve({ filter: /^direction-check-entry\.ts$/ }, () => ({ path: resolve("direction-check-entry.ts") }));
        build.onLoad({ filter: /direction-check-entry\.ts$/ }, () => ({ contents: source, loader: "ts" }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  return bundle.outputs[0].text();
};

export const directionEdits = ["delete/insert", "replaceSync", "style.direction", "selectorText", "@media", "@supports"] as const;

/** Keep the top-level rule count fixed, both across batches and within a single connect batch. */
export const checkDirectionEdit = async (page: Page, edit: typeof directionEdits[number]): Promise<void> => {
  const result = await page.evaluate(async (change) => {
    window.defineDirectionDivider();
    const sheet = new CSSStyleSheet();
    const rtl = ".edited { direction: rtl }";
    const seed = change === "@media" ? "@media all {}"
      : change === "@supports" ? "@supports (display: block) {}"
      : change === "selectorText" ? ".other { direction: rtl }" : ".edited {}";
    sheet.replaceSync(seed);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    const connect = (): HTMLElement => {
      const host = document.createElement("m-divider");
      host.className = "edited";
      document.body.append(host);
      return host;
    };
    const warm = connect();
    await window.settleDirection();
    const initial = warm.classList.contains("mtrl-rtl");
    const pending = connect();
    const rule = sheet.cssRules[0];
    switch (change) {
      case "delete/insert":
        sheet.deleteRule(0);
        sheet.insertRule(rtl);
        break;
      case "replaceSync": sheet.replaceSync(rtl); break;
      case "style.direction": (rule as CSSStyleRule).style.direction = "rtl"; break;
      case "selectorText": (rule as CSSStyleRule).selectorText = ".edited"; break;
      default: (rule as CSSGroupingRule).insertRule(rtl);
    }
    const next = connect();
    await window.settleDirection();
    const read = (host: HTMLElement) => [getComputedStyle(host).direction, host.classList.contains("mtrl-rtl")];
    return { initial, count: sheet.cssRules.length, pending: read(pending), next: read(next) };
  }, edit);
  assert.deepEqual(result, { initial: false, count: 1, pending: ["rtl", true], next: ["rtl", true] });
};
