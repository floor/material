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

test("button styles survive round trips through a document without a window", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  await open(page);
  const result = await page.evaluate(() => {
    const other = new DOMParser().parseFromString("<!doctype html><body></body>", "text/html");
    const button = () => {
      const host = document.createElement("m-button");
      host.textContent = "Move me";
      return host;
    };
    const count = (host: HTMLElement) => ({
      adopted: host.shadowRoot?.adoptedStyleSheets.length ?? 0,
      fallback: host.shadowRoot?.querySelectorAll("style:not([data-authored])").length ?? 0,
    });
    const paints = (host: HTMLElement) => {
      const inner = host.shadowRoot?.querySelector("button");
      return getComputedStyle(host).display === "inline-flex"
        && !!inner && getComputedStyle(inner).display === "flex"
        && inner.getBoundingClientRect().height > 0;
    };

    const host = button();
    document.body.append(host);
    const freshWindowed = count(host);
    const authored = document.createElement("style");
    authored.dataset.authored = "";
    authored.textContent = ":host { --author-style: preserved; }";
    host.shadowRoot!.append(authored);

    const initiallyWindowless = button();
    other.body.append(initiallyWindowless);
    const freshWindowless = count(initiallyWindowless);
    document.body.append(initiallyWindowless);
    const promoted = count(initiallyWindowless);
    const promotedPaints = paints(initiallyWindowless);

    const visits = [];
    for (let index = 0; index < 2; index++) {
      other.body.append(host);
      const windowless = count(host);
      document.body.append(host);
      visits.push({
        windowless, windowed: count(host), painted: paints(host),
        authored: authored.parentNode === host.shadowRoot,
      });
    }

    const createdInWindowless = other.createElement("m-button");
    createdInWindowless.textContent = "Created without a window";
    document.body.append(createdInWindowless);
    return {
      isWindowless: other.defaultView === null, freshWindowed, freshWindowless,
      promoted, promotedPaints, visits,
      created: count(createdInWindowless), createdPaints: paints(createdInWindowless),
    };
  });

  console.log("windowless styles", JSON.stringify(result));
  assert.equal(result.isWindowless, true);
  assert(result.freshWindowed.adopted > 0);
  assert.equal(result.freshWindowed.fallback, 0);
  assert.deepEqual(result.freshWindowless, { adopted: 0, fallback: result.freshWindowed.adopted });
  assert.deepEqual(result.promoted, result.freshWindowed);
  assert.equal(result.promotedPaints, true);
  assert.deepEqual(result.created, result.freshWindowed);
  assert.equal(result.createdPaints, true);
  for (const visit of result.visits) {
    assert.deepEqual(visit.windowless, result.freshWindowless);
    assert.deepEqual(visit.windowed, result.freshWindowed);
    assert.equal(visit.painted, true);
    assert.equal(visit.authored, true);
  }
  assert.deepEqual(pageErrors, []);
});
