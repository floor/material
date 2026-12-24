// browser-checks/ssr-security.pw.ts
// Reparse source SSR output in each browser engine; kept out of the browser-free bun suites.
//
// Converted from scripts/check-ssr-security.ts: the sink bundle runs before
// the test, and the browser block is the test. --engine= chose the engine, so
// the project is the engine; package.json runs the script bare, which is
// Chromium. The script took its page from the profile's browser,
// `(await launchChromium()).browser()!.newPage()`, so the test keeps those lines
// and replaces only the launch calls.
import assert from "node:assert/strict";
import "../scripts/fixtures/ssr-css";
import { configureHTML } from "../src/core/dom/html";
import { withServerScope } from "../src/ssr/server-dom";
import { serializeNode } from "../src/ssr/serialize";
import { renderElement } from "../src/ssr/index.ts";
import { resolve } from "node:path";
import { engines, test, type BrowserContext } from "./fixtures";

let sinkScript: string;

test.beforeAll(async () => {
  // The shared sink, for the pages below: bundled once, served to them as a file.
  const sinkBundle = await Bun.build({
    entrypoints: ["html-sink-entry.ts"], target: "browser", format: "iife",
    plugins: [{
      name: "html-sink-entry",
      setup(plugin) {
        plugin.onResolve({ filter: /^html-sink-entry\.ts$/ }, () => ({ path: resolve(import.meta.dir, "..", "html-sink-entry.ts") }));
        plugin.onLoad({ filter: /html-sink-entry\.ts$/ }, () => ({
          contents: `import { setHTML, configureHTML } from ${JSON.stringify(resolve(import.meta.dir, "..", "src/core/dom/html.ts"))};\nwindow.setHTML = setHTML;\nwindow.configureHTML = configureHTML;\n`,
          loader: "ts",
        }));
      },
    }],
  });
  assert(sinkBundle.success, String(sinkBundle.logs));
  sinkScript = await sinkBundle.outputs[0]!.text();
});

engines("chromium");

test("SSR security", async ({ launch, launchBrowser, browserName }) => {
  const engine: string = browserName;
  assert(engine === "chromium" || engine === "firefox" || engine === "webkit", `Unknown engine: ${engine}`);
  // Chromium keeps its profile inside the worktree (browser-profile.ts); the
  // other engines launch as before.
  const browser = engine === "chromium"
    ? (await launch() as BrowserContext).browser()!
    : await launchBrowser();
  try {
  const page = await browser.newPage();
  const load = async (html: string) => page.setContent(`<!doctype html><body>${html}</body>`);
  const check = async (name: string, run: () => Promise<void>) => {
    await run();
    console.log(`PASS ${name}`);
  };

  await check("attribute and text round trips cannot inject siblings or executable attributes", async () => {
    const hostile = `" ' & < > </template><img src=x onerror='window.pwned=1'>`;
    await load(renderElement("m-button", { label: hostile, title: hostile, "data-test": hostile }));
    const state = await page.evaluate(() => {
      const host = document.querySelector("m-button")!;
      return { title: host.getAttribute("title"), text: host.shadowRoot!.querySelector("slot")!.textContent,
        injected: document.querySelectorAll("img").length + host.shadowRoot!.querySelectorAll("img").length,
        count: document.body.children.length };
    });
    assert.deepEqual(state, { title: hostile, text: hostile, injected: 0, count: 1 });
  });
  await check("stylesheet URLs survive browser parsing", async () => {
    await load(renderElement("m-button", {}, "", { styles: "link", cssBase: "https://example.invalid/a&b" }));
    assert.deepEqual(await page.evaluate(() => Array.from(document.querySelector("m-button")!.shadowRoot!.querySelectorAll("link"), n => n.getAttribute("href"))), ["hosts/button", "ripple", "progress", "button"].map(p => `https://example.invalid/a&b/${p}.css`));
  });
  await check("textarea, title, pre, SVG casing and template contexts round trip", async () => {
    const text = '\n</textarea><img onerror="bad()"> & spaces  stay';
    const nodes = withServerScope(({ document }) => {
      const textarea = document.createElement("textarea"); textarea.value = text;
      const title = document.createElement("title"); title.textContent = text;
      const pre = document.createElement("pre"); pre.textContent = text;
      return [textarea, title, pre].map(n => serializeNode(n, () => undefined)).join("");
    });
    await load(renderElement("m-card", {}, nodes + '<svg viewBox="0 0 24 24"><linearGradient id="gradient"></linearGradient></svg><template><m-button>inert</m-button></template>'));
    assert.deepEqual(await page.evaluate(() => ({
      value: document.querySelector("textarea")!.value, title: document.querySelector("title")!.textContent,
      pre: document.querySelector("pre")!.textContent, injected: document.querySelectorAll("img").length,
      viewBox: document.querySelector("svg")!.getAttribute("viewBox"), gradient: !!document.querySelector("linearGradient"),
      inert: document.querySelector<HTMLTemplateElement>("m-card > template")!.content.querySelector("m-button")!.shadowRoot === null,
    })), { value: text, title: text, pre: text, injected: 0, viewBox: "0 0 24 24", gradient: true, inert: true });
  });
  await check("vetted comments, raw text and nested templates survive browser parsing", async () => {
    await load(renderElement("m-card", {}, '<!-- safe --><style>.x{content:"a&b"}</style><script type="application/json">{"x":"a&b"}</script><template><template><b>inert</b></template></template>'));
    assert.deepEqual(await page.evaluate(() => document.querySelector("m-card > style")!.textContent), '.x{content:"a&b"}');
    assert.deepEqual(await page.evaluate(() => document.querySelector("m-card > script")!.textContent), '{"x":"a&b"}');
    assert.deepEqual(await page.evaluate(() => document.querySelector<HTMLTemplateElement>("m-card > template")!.content.querySelector<HTMLTemplateElement>("template")!.content.textContent), "inert");
  });
  await check("children and nested HTML-valued icons use the same policy once per sink", async () => {
    const calls: string[] = [];
    configureHTML({ sanitize(html) { calls.push(html); return html.replace(/onload="bad\(\)"/g, "data-clean=\"yes\""); } });
    let output: string;
    const children = '<m-button icon="&lt;svg onload=&quot;bad()&quot;&gt;&lt;/svg&gt;">Nested</m-button>';
    try { output = renderElement("m-toolbar", {}, children); } finally { configureHTML(null); }
    assert.equal(calls.filter(c => c === children).length, 1);
    assert(calls.includes('<svg onload="bad()"></svg>'));
    await load(output!);
    assert.deepEqual(await page.evaluate(() => document.querySelector("m-button")!.shadowRoot!.querySelector("svg")!.hasAttribute("onload")), false);
  });
  await check("identity policy explicitly passes approved child HTML through", async () => {
    await load(renderElement("m-card", {}, '<svg onclick="window.pwned=1"></svg>'));
    assert.equal(await page.locator("m-card > svg").getAttribute("onclick"), "window.pwned=1");
  });
  await check("two instances preserve unique generated IDs and local references", async () => {
    await load(renderElement("m-switch", { "supporting-text": "Help" }, "One") + renderElement("m-switch", { "supporting-text": "Help" }, "Two"));
    const state = await page.evaluate(() => {
      const ids: string[] = [];
      let references = 0;
      for (const host of Array.from(document.querySelectorAll("m-switch"))) {
        const root = host.shadowRoot!;
        ids.push(...Array.from(root.querySelectorAll("[id]"), n => n.id));
        for (const node of Array.from(root.querySelectorAll("[for], [aria-describedby], [aria-labelledby]"))) {
          for (const attr of ["for", "aria-describedby", "aria-labelledby"]) for (const id of (node.getAttribute(attr) ?? "").split(/\s+/).filter(Boolean)) {
            if (!root.getElementById(id)) throw new Error(`Broken reference ${id}`);
            references++;
          }
        }
      }
      return { unique: new Set(ids).size === ids.length, references };
    });
    assert.equal(state.unique, true);
    assert(state.references > 0);
  });
  await check("a named element that wins the trustedTypes lookup is not a brand check", async () => {
    // The native factory wins the named lookup, so each page removes it and
    // requires the element to be what the lookup returns. A div or an embed
    // with that id, then a form whose isHTML control is an input, an image or
    // an object.
    for (const markup of [
      '<div id="trustedTypes"></div>',
      '<embed id="trustedTypes">',
      '<form id="trustedTypes"><input name="isHTML"></form>',
      '<form id="trustedTypes"><img name="isHTML"></form>',
      '<form id="trustedTypes"><object name="isHTML"></object></form>',
    ]) {
      await load(markup);
      await page.addScriptTag({ content: sinkScript });
      const state = await page.evaluate(() => {
        let owner: object | null = window;
        while (owner && !Object.prototype.hasOwnProperty.call(owner, "trustedTypes")) owner = Object.getPrototypeOf(owner);
        const descriptor = owner ? Object.getOwnPropertyDescriptor(owner, "trustedTypes") : undefined;
        const removed = !!(owner && descriptor?.configurable && Reflect.deleteProperty(owner, "trustedTypes"));
        try {
          const named = document.getElementById("trustedTypes");
          const lookedUp = (window as unknown as { trustedTypes?: { isHTML?: unknown } }).trustedTypes;
          const control = named?.querySelector("[name=isHTML]") ?? null;
          const controlWon = control === null || lookedUp?.isHTML === control;
          let conversions = 0;
          const lookalike = { toString: () => { conversions += 1; return "<span>MARK</span>"; } };
          const w = window as unknown as { setHTML: (element: Element, html: unknown) => void; configureHTML: (p: unknown) => void };
          const seen: string[] = [];
          w.configureHTML({ sanitize: (html: string) => { seen.push(html); return html; } });
          const host = document.createElement("div");
          w.setHTML(host, lookalike);
          w.configureHTML(null);
          return { won: lookedUp === named && named !== null && controlWon, conversions, calls: seen.length, text: host.textContent };
        } finally {
          if (removed && owner && descriptor) Object.defineProperty(owner, "trustedTypes", descriptor);
        }
      });
      assert.equal(state.won, true, `${markup}: the named element won the lookup`);
      assert.equal(state.conversions, 1, `${markup}: one conversion`);
      assert.equal(state.calls, 1, `${markup}: one policy call`);
      assert.equal(state.text, "MARK", `${markup}: the text is what is written`);
    }
  });

  // A same-origin frame's TrustedHTML, created in the parent page from the
  // frame's own policy, against a same-realm TrustedHTML and the same text as
  // a string. A counting policy is set. Under require-trusted-types-for
  // 'script', both branded values assign with no policy call; the string makes
  // one call and throws a TypeError.
  await check("a same-origin frame's TrustedHTML assigns in the parent under the CSP", async () => {
    // Under require-trusted-types-for 'script' in both documents. The three
    // values are the same text.
    const csp = { "Content-Security-Policy": "require-trusted-types-for 'script'; trusted-types probe" };
    await page.route("http://tt.local/**", async (route) => {
      const url = route.request().url();
      if (url.endsWith("/frame")) {
        await route.fulfill({ contentType: "text/html", headers: csp, body: '<!doctype html><body><script>window.framePolicy = trustedTypes.createPolicy("probe", { createHTML: (html) => html });</script></body>' });
      } else if (url.endsWith("/sink.js")) {
        await route.fulfill({ contentType: "text/javascript", headers: csp, body: sinkScript });
      } else {
        await route.fulfill({ contentType: "text/html", headers: csp, body: '<!doctype html><body><iframe src="/frame"></iframe><script src="/sink.js"></script><script>window.ownPolicy = trustedTypes.createPolicy("probe", { createHTML: (html) => html });</script></body>' });
      }
    });
    await page.goto("http://tt.local/parent");
    const hasTrustedTypes = await page.evaluate(() => typeof (globalThis as unknown as { trustedTypes?: unknown }).trustedTypes === "object");
    if (!hasTrustedTypes) {
      console.log(`  ${engine}: no Trusted Types, the frame case does not apply`);
    } else {
      // Both values are created inside the parent page: a value handed out of a
      // frame through evaluate is serialised and would lose its brand.
      const text = "<i>SAME</i>";
      const state = await page.evaluate((text) => {
        const w = window as unknown as { setHTML: (element: Element, html: unknown) => void; configureHTML: (p: unknown) => void };
        const seen: string[] = [];
        w.configureHTML({ sanitize: (html: string) => { seen.push(html); return html; } });
        const frameWindow = document.querySelector("iframe")!.contentWindow as unknown as { framePolicy: { createHTML: (html: string) => unknown } };
        const fromFrame = frameWindow.framePolicy.createHTML(text);
        const own = (window as unknown as { ownPolicy: { createHTML: (html: string) => unknown } }).ownPolicy.createHTML(text);
        const types = (globalThis as unknown as { trustedTypes?: { isHTML?: (value: unknown) => boolean } }).trustedTypes;
        const write = (value: unknown): { error: string | null; html: string; calls: number } => {
          const host = document.createElement("div");
          seen.length = 0;
          let error: string | null = null;
          try { w.setHTML(host, value); } catch (caught) { error = caught instanceof Error ? caught.name : "thrown"; }
          return { error, html: host.innerHTML, calls: seen.length };
        };
        const result = {
          string: write(text),
          sameRealm: write(own),
          frame: write(fromFrame),
          frameIsHTML: types?.isHTML ? types.isHTML(fromFrame) : null,
          sameIsHTML: types?.isHTML ? types.isHTML(own) : null,
        };
        w.configureHTML(null);
        return result;
      }, text);
      assert.deepEqual(state.string, { error: "TypeError", html: "", calls: 1 }, `${engine}: the string makes one policy call and throws a TypeError`);
      assert.deepEqual([state.sameIsHTML, state.sameRealm.error, state.sameRealm.html, state.sameRealm.calls], [true, null, text, 0], `${engine}: a same-realm TrustedHTML assigns with no policy call`);
      assert.deepEqual([state.frameIsHTML, state.frame.error, state.frame.html, state.frame.calls], [true, null, text, 0], `${engine}: the frame's TrustedHTML assigns with no policy call`);
      console.log(`  ${engine} frame value: isHTML ${state.frameIsHTML}, assignment ${state.frame.error ?? "no throw"}, calls ${state.frame.calls}; string ${state.string.error}, calls ${state.string.calls}`);
    }
    await page.unroute("http://tt.local/**");
  });

  console.log(`SSR security ${engine}: 9 equal, 0 exceptions, 0 failures`);
  } finally { await browser.close(); }
});
