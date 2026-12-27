/**
 * Moving an `<m-button>` into a second document (a same-origin frame) must
 * not throw, and the button must still paint in that document.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { registerStyles } from "../src/elements/styles";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");

const root = resolve(import.meta.dir, "..");
let styles: Record<string, string>;
let js: string;

test.beforeAll(async () => {
  const options = { loadPaths: [resolve(root, "src/styles")], logger: sass.Logger.silent };
  const compile = (source: string) => sass.compileString(source, options).css;
  styles = {
    ripple: compile('@use "utilities/ripple";'),
    progress: compile('@use "components/progress";'),
    button: compile('@use "components/button";'),
  };
  registerStyles(styles);
  const bundle = await Bun.build({
    entrypoints: ["button-document-adopt-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "button-document-adopt-entry",
      setup(builder) {
        builder.onResolve({ filter: /^button-document-adopt-entry\.ts$/ }, () => ({
          path: "button-document-adopt-entry.ts",
          namespace: "button-document-adopt-entry",
        }));
        builder.onLoad({ filter: /.*/, namespace: "button-document-adopt-entry" }, () => ({
          contents: `
            import { defineButton } from ${JSON.stringify(resolve(root, "src/elements/button.ts"))};
            import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
            registerStyles(${JSON.stringify(styles)});
            defineButton();
            Object.assign(window, { __buttonReady: true });
          `,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

const open = async (page: Page): Promise<void> => {
  await page.setContent('<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body></body></html>');
  await page.addScriptTag({ content: js });
  await page.waitForFunction(() => Reflect.get(window, "__buttonReady") === true);
};

const readMoved = (page: Page, mode: "append" | "adoptNode" | "rebuild" | "fresh") => page.evaluate(async (mode) => {
  const host = document.createElement("m-button");
  host.textContent = "Move me";
  const fresh = mode === "fresh";
  if (!fresh) document.body.append(host);
  const beforeInner = host.shadowRoot?.querySelector("button.mtrl-button") as HTMLElement | null;
  const before = fresh ? null : {
    adopted: host.shadowRoot?.adoptedStyleSheets.length ?? 0,
    hostDisplay: getComputedStyle(host).display,
    innerDisplay: beforeInner ? getComputedStyle(beforeInner).display : null,
  };
  const frame = document.createElement("iframe");
  frame.style.cssText = "width:240px;height:96px;border:0";
  document.body.append(frame);
  const other = frame.contentDocument!;
  const otherWindow = frame.contentWindow!;
  let thrown = "";
  try {
    if (mode === "adoptNode") {
      const adopted = other.adoptNode(host);
      other.body.append(adopted);
    } else {
      other.body.append(host);
      if (mode === "rebuild") host.setAttribute("toggle", "");
    }
  } catch (error) {
    thrown = String(error);
  }
  await new Promise<void>((done) => otherWindow.requestAnimationFrame(() => otherWindow.requestAnimationFrame(() => done())));
  const inner = host.shadowRoot?.querySelector("button.mtrl-button") as HTMLElement | null;
  const outer = otherWindow.getComputedStyle(host);
  const innerStyle = inner ? otherWindow.getComputedStyle(inner) : null;
  const box = inner?.getBoundingClientRect();
  return {
    before,
    thrown,
    ownerDocument: host.ownerDocument === other,
    connected: host.isConnected,
    adopted: host.shadowRoot?.adoptedStyleSheets.length ?? 0,
    hostDisplay: outer.display,
    innerDisplay: innerStyle?.display ?? null,
    box: box ? [Math.round(box.width), Math.round(box.height)] : null,
    visible: innerStyle ? innerStyle.visibility !== "hidden" && innerStyle.display !== "none" : false,
  };
}, mode);

test("adopting a button into a second document", async ({ page, browserName }) => {
  const failures: string[] = [];
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  for (const mode of ["append", "adoptNode", "rebuild", "fresh"] as const) {
    pageErrors.length = 0;
    await open(page);
    const result = await readMoved(page, mode);
    console.log(`${browserName} ${mode} ${JSON.stringify(result)}`);
    if (result.before && (result.before.adopted === 0 || result.before.hostDisplay !== "inline-flex" || result.before.innerDisplay !== "flex")) {
      failures.push(`${browserName} ${mode}: button was not styled before the move ${JSON.stringify(result.before)}`);
    }
    if (pageErrors.length) failures.push(`${browserName} ${mode}: page errors ${pageErrors.join(" | ")}`);
    if (result.thrown !== "") failures.push(`${browserName} ${mode}: threw ${result.thrown}`);
    if (!result.ownerDocument || !result.connected) failures.push(`${browserName} ${mode}: not moved/connected ${JSON.stringify(result)}`);
    if (result.hostDisplay !== "inline-flex" || result.innerDisplay !== "flex") failures.push(`${browserName} ${mode}: styles not applied ${JSON.stringify(result)}`);
    if (!result.visible || !result.box || result.box[0] === 0 || result.box[1] === 0) failures.push(`${browserName} ${mode}: button does not paint ${JSON.stringify(result)}`);
  }
  assert.deepEqual(failures, [], `${browserName}: ${failures.length} document adoption failure(s)`);
});
