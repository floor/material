// Three-engine browser check for nested scaffolds (#2097):
// an outer list-detail scaffold at 1280px with safe areas (20px overrides) and
// an inner list-detail scaffold in its detail pane.
//
// Red on next (before #2110):
// - inner frame insets (20px -> 0px) and inner area outer margins (24px -> 0px)
//   in factory, pre-upgrade script-off first paint, and SSR script-off first paint
// - React, Vue, Solid, and Svelte adapter event isolation for `panechange`,
//   cancelable `panerequest`, and an inner scaffold inside another element's shadow root
//
// Guards (already hold on next, kept to prevent regressions):
// - explicit inner `--mtrl-scaffold-safe-area-top` override beats the inherited zero
// - inner `getSize()` matches its pane width (`medium`, not `large`)
// - outer detail pane does not scroll (`scrollHeight === clientHeight`) while
//   the inner detail pane scrolls (`scrollHeight > clientHeight`)
// - scaffold emits no `main` or `navigation` landmark roles
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { name as packageName } from "../package.json";

type ScaffoldElement = HTMLElement & { show(pane: string): boolean; pane: string };
type ScaffoldFactoryResult = { element: HTMLElement; show(pane: string): boolean; getSize(): string };
type NestedHarness = {
  createScaffold(config: Record<string, unknown>): ScaffoldFactoryResult;
  React: { createRef<T>(): { current: T | null }; createElement(...args: unknown[]): unknown };
  createRoot(el: Element | null): { render(node: unknown): void; unmount(): void };
  flushSync(fn: () => void): void;
  createApp(comp: Record<string, unknown>): { mount(el: Element | string): void; unmount(): void };
  vueH(...args: unknown[]): unknown;
  solidComp(...args: unknown[]): unknown;
  solidRender(fn: () => unknown, el: Element | null): () => void;
  defineScaffold(): void;
  scaffoldSpec: Record<string, unknown>;
  ReactScaffold: unknown;
  VueScaffold: unknown;
  SolidScaffold: unknown;
  createSvelteAdapter(spec: Record<string, unknown>, define: () => unknown, shadow?: boolean): {
    tag: string;
    action(el: HTMLElement, props: Record<string, unknown>): { destroy(): void };
  };
  reactAdapter(spec: Record<string, unknown>, define: () => string, name?: string): unknown;
  vueAdapter(spec: Record<string, unknown>, define: () => string, name?: string): unknown;
  solidAdapter(spec: Record<string, unknown>, define: () => string, name?: string): unknown;
  registerStyles(styles: Record<string, string>): void;
};
type NestedWindow = { __nested: NestedHarness };
import { engines, test, type Browser, type BrowserContext } from "./fixtures";
import { renderScaffold } from "../src/components/scaffold/server";
import { registerStyles } from "../src/elements/styles";

engines("chromium", "firefox", "webkit");

const repoRoot = resolve(import.meta.dir, "..");
let css = "";
let js = "";

test.beforeAll(async () => {
  css = sass.compileString(`@use "components/scaffold";`, {
    loadPaths: [resolve(repoRoot, "src/styles")],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;

  const bundle = await Bun.build({
    entrypoints: ["scaffold-nested-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: new RegExp(`^${packageName}/elements/css/scaffold$`) }, () => ({
          path: resolve(repoRoot, "virtual-scaffold-css.ts"),
        }));
        build.onLoad({ filter: /virtual-scaffold-css\.ts$/ }, () => ({
          contents: `import { registerStyles } from ${JSON.stringify(resolve(repoRoot, "src/elements/styles.ts"))}; registerStyles({ scaffold: ${JSON.stringify(css)} });`,
          loader: "ts",
        }));
        build.onResolve({ filter: /^scaffold-nested-entry\.ts$/ }, () => ({
          path: resolve(repoRoot, "scaffold-nested-entry.ts"),
        }));
        build.onLoad({ filter: /scaffold-nested-entry\.ts$/ }, () => ({
          contents: `
import * as React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { createApp, h as vueH } from "vue";
import { createComponent as solidComp } from "solid-js";
import { render as solidRender } from "solid-js/web";
import createScaffold from ${JSON.stringify(resolve(repoRoot, "src/core/layout/scaffold/scaffold.ts"))};
import { defineScaffold, scaffoldSpec } from ${JSON.stringify(resolve(repoRoot, "src/components/scaffold/element.ts"))};
import { Scaffold as ReactScaffold } from ${JSON.stringify(resolve(repoRoot, "src/react/scaffold.ts"))};
import { MScaffold as VueScaffold } from ${JSON.stringify(resolve(repoRoot, "src/vue/scaffold.ts"))};
import { Scaffold as SolidScaffold } from ${JSON.stringify(resolve(repoRoot, "src/solid/scaffold.ts"))};
import { createComponent as reactAdapter } from ${JSON.stringify(resolve(repoRoot, "src/react/create.ts"))};
import { createComponent as vueAdapter } from ${JSON.stringify(resolve(repoRoot, "src/vue/create.ts"))};
import { createComponent as solidAdapter } from ${JSON.stringify(resolve(repoRoot, "src/solid/create.ts"))};
import { adapter as createSvelteAdapter } from ${JSON.stringify(resolve(repoRoot, "src/svelte/runtime.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(repoRoot, "src/elements/styles.ts"))};
(window as unknown as NestedWindow).__nested = {
  React, createRoot, flushSync,
  createApp, vueH,
  solidComp, solidRender,
  createScaffold, defineScaffold, scaffoldSpec,
  ReactScaffold, VueScaffold, SolidScaffold, createSvelteAdapter,
  reactAdapter, vueAdapter, solidAdapter,
  registerStyles,
};
`,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, bundle.logs.join("\n"));
  js = await bundle.outputs[0]!.text();
});

async function runInBrowser(browser: Browser) {
  // A. Script-off first paint (pre-upgrade hand-written <m-scaffold> AND SSR DSD)
  const noJsContext: BrowserContext = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    javaScriptEnabled: false,
  });
  try {
    const page = await noJsContext.newPage();

    // A1. Pre-upgrade hand-written <m-scaffold> (script off): both direct slot
    // (<m-scaffold slot="detail">) and wrapped (<div slot="detail"><m-scaffold>)
    await page.setContent(`<!doctype html>
<html>
<head><style>
  html, body { margin: 0; padding: 0; width: 1280px; height: 720px; }
  ${css}
</style></head>
<body>
  <m-scaffold id="pre-outer" layout="list-detail" safe-areas
    style="width:1280px;height:360px;--mtrl-scaffold-safe-area-top:20px;--mtrl-scaffold-safe-area-bottom:20px;--mtrl-scaffold-safe-area-left:20px;--mtrl-scaffold-safe-area-right:20px">
    <div id="pre-outer-list" slot="list">Outer list</div>
    <m-scaffold id="pre-inner-direct" slot="detail" layout="list-detail" safe-areas>
      <div id="pre-inner-direct-list" slot="list">Inner direct list</div>
      <div slot="detail">Inner direct detail</div>
    </m-scaffold>
  </m-scaffold>

  <m-scaffold id="pre-outer-wrap" layout="list-detail" safe-areas
    style="width:1280px;height:360px;--mtrl-scaffold-safe-area-top:20px;--mtrl-scaffold-safe-area-bottom:20px;--mtrl-scaffold-safe-area-left:20px;--mtrl-scaffold-safe-area-right:20px">
    <div slot="list">Outer list 2</div>
    <div id="pre-outer-detail-wrap" slot="detail" style="height:100%">
      <m-scaffold id="pre-inner-wrapped" layout="list-detail" safe-areas style="--mtrl-scaffold-safe-area-top:12px">
        <div id="pre-inner-wrapped-list" slot="list">Inner wrapped list</div>
        <div slot="detail">Inner wrapped detail</div>
      </m-scaffold>
    </div>
  </m-scaffold>
</body>
</html>`);

    const preResult = await page.evaluate(() => {
      const readPad = (el: Element) => {
        const s = getComputedStyle(el);
        return [s.paddingTop, s.paddingBottom, s.paddingLeft, s.paddingRight];
      };
      const readMargin = (el: Element) => {
        const s = getComputedStyle(el);
        return [s.marginInlineStart, s.marginInlineEnd];
      };
      return {
        outerInsets: readPad(document.getElementById("pre-outer")!),
        outerListMargins: readMargin(document.getElementById("pre-outer-list")!),
        outerDetailDirectMargins: readMargin(document.getElementById("pre-inner-direct")!),
        innerDirectInsets: readPad(document.getElementById("pre-inner-direct")!),
        innerDirectListMargins: readMargin(document.getElementById("pre-inner-direct-list")!),
        outerDetailWrapMargins: readMargin(document.getElementById("pre-outer-detail-wrap")!),
        innerWrappedInsets: readPad(document.getElementById("pre-inner-wrapped")!),
        innerWrappedListMargins: readMargin(document.getElementById("pre-inner-wrapped-list")!),
      };
    });

    assert.deepEqual(preResult.outerInsets, ["20px", "20px", "20px", "20px"], "pre-upgrade outer must keep 20px insets");
    assert.deepEqual(preResult.outerListMargins, ["24px", "24px"], "pre-upgrade outer list must keep 24px start and 24px gap");
    assert.deepEqual(preResult.outerDetailDirectMargins, ["0px", "24px"], "pre-upgrade direct nested scaffold must keep outer detail trailing 24px margin");
    assert.deepEqual(preResult.innerDirectInsets, ["0px", "0px", "0px", "0px"], "pre-upgrade inner scaffold must have 0px insets (script off)");
    assert.deepEqual(preResult.innerDirectListMargins, ["0px", "0px"], "pre-upgrade inner list must have 0px margins (no doubled margins, script off)");
    assert.deepEqual(preResult.outerDetailWrapMargins, ["0px", "24px"], "pre-upgrade wrapped outer detail must keep 24px trailing margin");
    assert.deepEqual(preResult.innerWrappedInsets, ["12px", "0px", "0px", "0px"], "pre-upgrade explicit inner safe-area-top override (12px) must still apply");
    assert.deepEqual(preResult.innerWrappedListMargins, ["0px", "0px"], "pre-upgrade wrapped inner list must have 0px margins (script off)");

    // A2. Server-rendered nested <m-scaffold> (DSD, script off): first paint before upgrade
    registerStyles({ scaffold: css });
    const innerHtml = renderScaffold(
      { layout: "list-detail", "safe-areas": true, slot: "detail" },
      '<div slot="list">Inner SSR list</div><div slot="detail">Inner SSR detail</div>',
    );
    const outerHtml = renderScaffold(
      {
        layout: "list-detail",
        "safe-areas": true,
        style: "width:1280px;height:720px;--mtrl-scaffold-safe-area-top:20px;--mtrl-scaffold-safe-area-bottom:20px;--mtrl-scaffold-safe-area-left:20px;--mtrl-scaffold-safe-area-right:20px",
      },
      `<div slot="list">Outer SSR list</div>${innerHtml}`,
    );

    await page.setContent(`<!doctype html><html><head><style>html,body{margin:0;padding:0;}</style></head><body>${outerHtml}</body></html>`);

    const ssrResult = await page.evaluate(() => {
      const outerEl = document.querySelector("m-scaffold")!;
      const innerEl = outerEl.querySelector("m-scaffold")!;
      const outerFrame = outerEl.shadowRoot!.querySelector(".mtrl-scaffold")!;
      const outerArea = outerFrame.querySelector(":scope > .mtrl-scaffold__area")!;
      const innerFrame = innerEl.shadowRoot!.querySelector(".mtrl-scaffold")!;
      const innerArea = innerFrame.querySelector(":scope > .mtrl-scaffold__area")!;
      const os = getComputedStyle(outerFrame);
      const oa = getComputedStyle(outerArea);
      const is = getComputedStyle(innerFrame);
      const ia = getComputedStyle(innerArea);
      return {
        outerInsets: [os.paddingTop, os.paddingBottom, os.paddingLeft, os.paddingRight],
        outerMargins: [oa.paddingInlineStart, oa.paddingInlineEnd],
        innerInsets: [is.paddingTop, is.paddingBottom, is.paddingLeft, is.paddingRight],
        innerMargins: [ia.paddingInlineStart, ia.paddingInlineEnd],
      };
    });

    assert.deepEqual(ssrResult.outerInsets, ["20px", "20px", "20px", "20px"], "SSR outer frame must keep 20px insets");
    assert.deepEqual(ssrResult.outerMargins, ["24px", "24px"], "SSR outer area must keep 24px margins");
    assert.deepEqual(ssrResult.innerInsets, ["0px", "0px", "0px", "0px"], "SSR inner frame must have 0px insets at first paint (script off)");
    assert.deepEqual(ssrResult.innerMargins, ["0px", "0px"], "SSR inner area must have 0px outer margins at first paint (script off)");
  } finally {
    await noJsContext.close();
  }

  // B. Interactive tests (factory + all four framework adapters)
  const context: BrowserContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  try {
    const page = await context.newPage();

    // B1. Factory nested scaffold at 1280px with 20px safe-area overrides + explicit inner override
    await page.setContent(`<!doctype html>
<html>
<head><style>
  html, body { margin: 0; padding: 0; width: 1280px; height: 720px; }
  ${css}
</style></head>
<body>
  <div id="host" style="width: 1280px; height: 720px;"></div>
</body>
</html>`);
    await page.addScriptTag({ content: js });

    const factoryResult = await page.evaluate(async () => {
      const { createScaffold } = (window as unknown as NestedWindow).__nested;
      const host = document.getElementById("host")!;

      const innerList = document.createElement("div");
      innerList.textContent = "Inner list";
      const innerDetail = document.createElement("div");
      innerDetail.style.height = "1600px";
      innerDetail.textContent = "Tall inner detail";

      const inner = createScaffold({
        layout: "list-detail",
        safeAreas: true,
        panes: { list: innerList, detail: innerDetail },
      });

      const outerList = document.createElement("div");
      outerList.textContent = "Outer list";

      const outer = createScaffold({
        layout: "list-detail",
        safeAreas: true,
        panes: { list: outerList, detail: inner.element },
        container: host,
      });

      outer.element.style.setProperty("--mtrl-scaffold-safe-area-top", "20px");
      outer.element.style.setProperty("--mtrl-scaffold-safe-area-bottom", "20px");
      outer.element.style.setProperty("--mtrl-scaffold-safe-area-left", "20px");
      outer.element.style.setProperty("--mtrl-scaffold-safe-area-right", "20px");

      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 40))));

      const outerStyle = getComputedStyle(outer.element);
      const outerAreaStyle = getComputedStyle(outer.element.querySelector(":scope > .mtrl-scaffold__area")!);
      const innerStyle = getComputedStyle(inner.element);
      const innerAreaStyle = getComputedStyle(inner.element.querySelector(":scope > .mtrl-scaffold__area")!);
      const innerDetailPane = inner.element.querySelector<HTMLElement>(":scope > .mtrl-scaffold__area .mtrl-scaffold__pane--detail")!;
      inner.show("detail");
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 20))));

      const outerDetailPane = outer.element.querySelector<HTMLElement>(":scope > .mtrl-scaffold__area .mtrl-scaffold__pane--detail")!;
      const landmarks = [...outer.element.querySelectorAll('[role="main"], [role="navigation"]')].length;

      const innerInsetsDefault = [innerStyle.paddingTop, innerStyle.paddingBottom, innerStyle.paddingLeft, innerStyle.paddingRight];

      // Explicit inner override beats the inherited 0px
      inner.element.style.setProperty("--mtrl-scaffold-safe-area-top", "12px");
      void inner.element.offsetHeight;
      const innerTopOverride = getComputedStyle(inner.element).paddingTop;

      return {
        outerSize: outer.getSize(),
        innerSize: inner.getSize(),
        outerInsets: [outerStyle.paddingTop, outerStyle.paddingBottom, outerStyle.paddingLeft, outerStyle.paddingRight],
        outerMargins: [outerAreaStyle.paddingInlineStart, outerAreaStyle.paddingInlineEnd],
        innerInsets: innerInsetsDefault,
        innerTopOverride,
        innerMargins: [innerAreaStyle.paddingInlineStart, innerAreaStyle.paddingInlineEnd],
        outerDetailScrollHeight: outerDetailPane.scrollHeight,
        outerDetailClientHeight: outerDetailPane.clientHeight,
        innerDetailScrollHeight: innerDetailPane.scrollHeight,
        innerDetailClientHeight: innerDetailPane.clientHeight,
        landmarks,
      };
    });

    assert.equal(factoryResult.outerSize, "large", "outer scaffold at 1280px should be large");
    assert.equal(factoryResult.innerSize, "medium", `inner scaffold should be medium (not large), got ${factoryResult.innerSize}`);
    assert.deepEqual(factoryResult.outerInsets, ["20px", "20px", "20px", "20px"], "outer frame must keep 20px insets");
    assert.deepEqual(factoryResult.outerMargins, ["24px", "24px"], "outer area must keep 24px margins");
    assert.deepEqual(factoryResult.innerInsets, ["0px", "0px", "0px", "0px"], "inner frame must have 0px insets");
    assert.equal(factoryResult.innerTopOverride, "12px", "explicit inner --mtrl-scaffold-safe-area-top must beat inherited 0px");
    assert.deepEqual(factoryResult.innerMargins, ["0px", "0px"], "inner area must have 0px outer margins");
    assert.equal(
      factoryResult.outerDetailScrollHeight,
      factoryResult.outerDetailClientHeight,
      `outer detail pane should not scroll (${factoryResult.outerDetailScrollHeight} !== ${factoryResult.outerDetailClientHeight})`,
    );
    assert(
      factoryResult.innerDetailScrollHeight > factoryResult.innerDetailClientHeight,
      `inner detail pane should scroll (${factoryResult.innerDetailScrollHeight} <= ${factoryResult.innerDetailClientHeight})`,
    );
    assert.equal(factoryResult.landmarks, 0, "scaffold must not emit main or navigation roles");

    // B2. All four framework adapters (React, Vue, Solid, Svelte):
    // - inner panechange does not reach outer handler
    // - outer panerequest calling preventDefault() does not cancel inner show()
    // - inner panerequest calling preventDefault() cancels only inner show()
    // - shadow-retargeted composed event (e.target === outer, composedPath()[0] === inner) is ignored by outer
    await page.setContent(`<!doctype html>
<html>
<head><style>html, body { margin: 0; padding: 0; width: 1280px; height: 720px; }</style></head>
<body>
  <div id="react-root" style="width: 1280px; height: 180px;"></div>
  <div id="vue-root" style="width: 1280px; height: 180px;"></div>
  <div id="solid-root" style="width: 1280px; height: 180px;"></div>
  <div id="svelte-root" style="width: 1280px; height: 180px;"></div>
</body>
</html>`);
    await page.addScriptTag({ content: js });

    const adapterResults = await page.evaluate(async (sheet) => {
      const {
        React, createRoot,
        createApp, vueH,
        solidComp, solidRender,
        defineScaffold, scaffoldSpec,
        ReactScaffold, VueScaffold, SolidScaffold, createSvelteAdapter,
        registerStyles,
      } = (window as unknown as NestedWindow).__nested;
      registerStyles({ scaffold: sheet });
      defineScaffold();

      const wait = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 40))));

      // Helper to test an inner <m-scaffold> inside another element's shadow
      // root slotted into the outer scaffold: its composed events retarget to
      // the shadow wrapper (not outerHost) and outer adapters must ignore them
      // while the inner panerequest still fires uncancelled and changes pane.
      const dispatchFromNestedShadow = (outerHost: HTMLElement) => {
        const wrapper = document.createElement("div");
        wrapper.slot = "detail";
        const sr = wrapper.attachShadow({ mode: "open" });
        const shadowInner = document.createElement("m-scaffold") as ScaffoldElement;
        shadowInner.setAttribute("layout", "list-detail");
        const l = document.createElement("div");
        l.slot = "list";
        const d = document.createElement("div");
        d.slot = "detail";
        shadowInner.append(l, d);
        sr.append(shadowInner);
        outerHost.append(wrapper);
        let fired = 0;
        let defaultPrevented = false;
        shadowInner.addEventListener("panerequest", (e: Event) => {
          fired++;
          defaultPrevented = e.defaultPrevented;
        });
        const ok = shadowInner.show("detail");
        const pane = shadowInner.pane;
        wrapper.remove();
        return { ok, fired, defaultPrevented, pane };
      };

      // 1. React
      let reactOuterChange = 0;
      let reactOuterReq = 0;
      let reactInnerChange = 0;
      let reactBlockInner = false;
      const reactOuterRef = React.createRef<ScaffoldElement>();
      const reactInnerRef = React.createRef<ScaffoldElement>();
      const reactRoot = createRoot(document.getElementById("react-root")!);
      reactRoot.render(
        React.createElement(
          ReactScaffold,
          {
            ref: reactOuterRef,
            layout: "list-detail",
            style: { width: "1280px", height: "180px" },
            onPanerequest: (e: Event) => { reactOuterReq++; e.preventDefault(); },
            onPanechange: () => { reactOuterChange++; },
          },
          React.createElement("div", { slot: "list" }, "Outer list"),
          React.createElement(
            ReactScaffold,
            {
              ref: reactInnerRef,
              slot: "detail",
              layout: "list-detail",
              onPanerequest: (e: Event) => { if (reactBlockInner) e.preventDefault(); },
              onPanechange: () => { reactInnerChange++; },
            },
            React.createElement("div", { slot: "list" }, "Inner list"),
            React.createElement("div", { slot: "detail" }, "Inner detail"),
          ),
        ),
      );
      await wait();
      const reactShowDetail = reactInnerRef.current!.show("detail");
      await wait();
      reactBlockInner = true;
      const reactShowListBlocked = reactInnerRef.current!.show("list");
      await wait();
      const reactShadow = dispatchFromNestedShadow(reactOuterRef.current!);
      await wait();
      const reactPaneAfterBlock = reactInnerRef.current!.pane;
      reactRoot.unmount();

      // 2. Vue
      let vueOuterChange = 0;
      let vueOuterReq = 0;
      let vueInnerChange = 0;
      let vueBlockInner = false;
      const vueHost = document.getElementById("vue-root")!;
      const vueApp = createApp({
        render() {
          return vueH(
            VueScaffold,
            {
              id: "vue-outer",
              layout: "list-detail",
              style: "width:1280px;height:180px",
              onPanerequest: (e: Event) => { vueOuterReq++; e.preventDefault(); },
              onPanechange: () => { vueOuterChange++; },
            },
            {
              default: () => [
                vueH("div", { slot: "list" }, "Outer list"),
                vueH(
                  VueScaffold,
                  {
                    id: "vue-inner",
                    slot: "detail",
                    layout: "list-detail",
                    onPanerequest: (e: Event) => { if (vueBlockInner) e.preventDefault(); },
                    onPanechange: () => { vueInnerChange++; },
                  },
                  {
                    default: () => [
                      vueH("div", { slot: "list" }, "Inner list"),
                      vueH("div", { slot: "detail" }, "Inner detail"),
                    ],
                  },
                ),
              ],
            },
          );
        },
      });
      vueApp.mount(vueHost);
      await wait();
      const vueOuterEl = document.getElementById("vue-outer") as ScaffoldElement;
      const vueInnerEl = document.getElementById("vue-inner") as ScaffoldElement;
      const vueShowDetail = vueInnerEl.show("detail");
      await wait();
      vueBlockInner = true;
      const vueShowListBlocked = vueInnerEl.show("list");
      await wait();
      const vueShadow = dispatchFromNestedShadow(vueOuterEl);
      await wait();
      const vuePaneAfterBlock = vueInnerEl.pane;
      vueApp.unmount();

      // 3. Solid
      let solidOuterChange = 0;
      let solidOuterReq = 0;
      let solidInnerChange = 0;
      let solidBlockInner = false;
      let solidOuterEl!: ScaffoldElement;
      let solidInnerEl!: ScaffoldElement;
      const solidDispose = solidRender(
        () =>
          solidComp(SolidScaffold, {
            ref: (el: ScaffoldElement) => { solidOuterEl = el; },
            layout: "list-detail",
            style: "width:1280px;height:180px",
            onPanerequest: (e: Event) => { solidOuterReq++; e.preventDefault(); },
            onPanechange: () => { solidOuterChange++; },
            get children() {
              const list = document.createElement("div");
              list.slot = "list";
              list.textContent = "Outer list";
              const inner = solidComp(SolidScaffold, {
                ref: (el: ScaffoldElement) => { solidInnerEl = el; },
                slot: "detail",
                layout: "list-detail",
                onPanerequest: (e: Event) => { if (solidBlockInner) e.preventDefault(); },
                onPanechange: () => { solidInnerChange++; },
                get children() {
                  const il = document.createElement("div");
                  il.slot = "list";
                  const id = document.createElement("div");
                  id.slot = "detail";
                  return [il, id];
                },
              });
              return [list, inner];
            },
          }),
        document.getElementById("solid-root")!,
      );
      await wait();
      const solidShowDetail = solidInnerEl.show("detail");
      await wait();
      solidBlockInner = true;
      const solidShowListBlocked = solidInnerEl.show("list");
      await wait();
      const solidShadow = dispatchFromNestedShadow(solidOuterEl);
      await wait();
      const solidPaneAfterBlock = solidInnerEl.pane;
      solidDispose();

      // 4. Svelte (adapter action runtime)
      let svelteOuterChange = 0;
      let svelteOuterReq = 0;
      let svelteInnerChange = 0;
      let svelteBlockInner = false;
      const svelteAdapter = createSvelteAdapter(scaffoldSpec, defineScaffold, true);
      const svelteRoot = document.getElementById("svelte-root")!;
      const svelteOuterEl = document.createElement(svelteAdapter.tag) as ScaffoldElement;
      svelteOuterEl.setAttribute("layout", "list-detail");
      svelteOuterEl.style.cssText = "width:1280px;height:180px";
      const svelteOuterList = document.createElement("div");
      svelteOuterList.slot = "list";
      const svelteInnerEl = document.createElement(svelteAdapter.tag) as ScaffoldElement;
      svelteInnerEl.slot = "detail";
      svelteInnerEl.setAttribute("layout", "list-detail");
      const svelteInnerList = document.createElement("div");
      svelteInnerList.slot = "list";
      const svelteInnerDetail = document.createElement("div");
      svelteInnerDetail.slot = "detail";
      svelteInnerEl.append(svelteInnerList, svelteInnerDetail);
      svelteOuterEl.append(svelteOuterList, svelteInnerEl);
      svelteRoot.append(svelteOuterEl);

      const svelteOuterAction = svelteAdapter.action(svelteOuterEl, {
        props: {
          onpanerequest: (e: Event) => { svelteOuterReq++; e.preventDefault(); },
          onpanechange: () => { svelteOuterChange++; },
        },
        live: {},
        set: {},
      });
      const svelteInnerAction = svelteAdapter.action(svelteInnerEl, {
        props: {
          onpanerequest: (e: Event) => { if (svelteBlockInner) e.preventDefault(); },
          onpanechange: () => { svelteInnerChange++; },
        },
        live: {},
        set: {},
      });
      await wait();
      const svelteShowDetail = svelteInnerEl.show("detail");
      await wait();
      svelteBlockInner = true;
      const svelteShowListBlocked = svelteInnerEl.show("list");
      await wait();
      const svelteShadow = dispatchFromNestedShadow(svelteOuterEl);
      await wait();
      const sveltePaneAfterBlock = svelteInnerEl.pane;
      svelteInnerAction?.destroy?.();
      svelteOuterAction?.destroy?.();

      return {
        react: { outerChange: reactOuterChange, outerReq: reactOuterReq, innerChange: reactInnerChange, showDetail: reactShowDetail, showListBlocked: reactShowListBlocked, pane: reactPaneAfterBlock, shadow: reactShadow },
        vue: { outerChange: vueOuterChange, outerReq: vueOuterReq, innerChange: vueInnerChange, showDetail: vueShowDetail, showListBlocked: vueShowListBlocked, pane: vuePaneAfterBlock, shadow: vueShadow },
        solid: { outerChange: solidOuterChange, outerReq: solidOuterReq, innerChange: solidInnerChange, showDetail: solidShowDetail, showListBlocked: solidShowListBlocked, pane: solidPaneAfterBlock, shadow: solidShadow },
        svelte: { outerChange: svelteOuterChange, outerReq: svelteOuterReq, innerChange: svelteInnerChange, showDetail: svelteShowDetail, showListBlocked: svelteShowListBlocked, pane: sveltePaneAfterBlock, shadow: svelteShadow },
      };
    }, css);

    for (const [name, res] of Object.entries(adapterResults)) {
      assert.equal(res.showDetail, true, `${name}: inner show("detail") must not be cancelled by outer onPanerequest`);
      assert.equal(res.showListBlocked, false, `${name}: inner onPanerequest preventDefault() must cancel inner show("list")`);
      assert.equal(res.pane, "detail", `${name}: inner pane must stay "detail" after inner cancel`);
      assert.equal(res.innerChange, 1, `${name}: inner onPanechange should fire once, got ${res.innerChange}`);
      assert.equal(res.shadow.fired, 1, `${name}: shadow-nested inner panerequest must fire once, got ${res.shadow.fired}`);
      assert.equal(res.shadow.defaultPrevented, false, `${name}: shadow-nested inner panerequest must not be cancelled by outer`);
      assert.equal(res.shadow.ok, true, `${name}: shadow-nested inner show("detail") must return true`);
      assert.equal(res.shadow.pane, "detail", `${name}: shadow-nested inner pane must change to "detail"`);
      assert.equal(res.outerChange, 0, `${name}: outer onPanechange must ignore inner & shadow-retargeted events, got ${res.outerChange}`);
      assert.equal(res.outerReq, 0, `${name}: outer onPanerequest must ignore inner panerequest, got ${res.outerReq}`);
    }
  } finally {
    await context.close();
  }
}

test("nested scaffold applies insets and margins once and isolates adapter events", async ({ browser }) => {
  await runInBrowser(browser);
});

for (const { layout, first, second, bar, position } of [
  { layout: "list-detail", first: "list", second: "detail", bar: "list-top" },
  { layout: "split-pane", first: "primary", second: "secondary" },
  { layout: "split-pane", first: "primary", second: "secondary", bar: "primary-top" },
  { layout: "supporting-pane", first: "main", second: "supporting", bar: "main-top" },
  { layout: "supporting-pane", first: "supporting", second: "main", bar: "main-top", position: "leading" },
]) {
  test(`nested script-off ${layout}${bar ? ` with ${bar}` : ""}${position ? ` (${position})` : ""} keeps only the pane gap`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1600, height: 720 }, javaScriptEnabled: false });
    try {
      const page = await context.newPage();
      await page.setContent(`<!doctype html>
        <style>body { margin: 0 } ${css}</style>
        <m-scaffold layout="list-detail" style="height:360px" fixed-pane-width="360">
          <div slot="list">Outer list</div>
          <m-scaffold id="preview" slot="detail" layout="${layout}" ${position ? `supporting-position="${position}"` : ""}>
            ${bar ? `<div slot="${bar}">Pane bar</div>` : ""}
            <div slot="${first}">First pane</div>
            <div slot="${second}">Second pane</div>
          </m-scaffold>
        </m-scaffold>`);
      const measured = await page.locator("#preview").evaluate((preview, { first, second, bar }) => {
        const bounds = preview.getBoundingClientRect();
        const firstPane = preview.querySelector(`[slot="${first}"]`)!.getBoundingClientRect();
        const secondPane = preview.querySelector(`[slot="${second}"]`)!.getBoundingClientRect();
        const barBounds = bar ? preview.querySelector(`[slot="${bar}"]`)!.getBoundingClientRect() : null;
        const barPane = bar?.startsWith(first + "-") ? firstPane : secondPane;
        return {
          edges: [firstPane.left - bounds.left, bounds.right - secondPane.right],
          gap: secondPane.left - firstPane.right,
          barEdges: barBounds ? [barBounds.left - barPane.left, barPane.right - barBounds.right] : null,
        };
      }, { first, second, bar });
      assert.deepEqual(measured, { edges: [0, 0], gap: 24, barEdges: bar ? [0, 0] : null });
    } finally {
      await context.close();
    }
  });
}

test("a class on the directly slotted scaffold overrides its script-off inset reset", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.setContent(`<!doctype html>
      <style>.inner-inset { --mtrl-scaffold-safe-area-top: 12px } ${css}</style>
      <m-scaffold layout="list-detail" pane="detail" safe-areas style="--mtrl-scaffold-safe-area-top:20px">
        <m-scaffold id="preview" class="inner-inset" slot="detail" safe-areas>
          <div slot="list">Inner list</div>
        </m-scaffold>
      </m-scaffold>`);
    const padding = await page.locator("#preview").evaluate((preview) => getComputedStyle(preview).paddingTop);
    assert.equal(padding, "12px");
  } finally {
    await context.close();
  }
});

for (const mode of ["preview", "server", "factory"] as const) {
  test(`${mode}: an inner scaffold can opt into insets when the outer scaffold did not`, async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: mode === "factory" });
    try {
      const page = await context.newPage();
      const panes = '<div slot="list">Inner list</div><div slot="detail">Inner detail</div>';
      let markup = "";
      if (mode === "preview") {
        markup = `<m-scaffold pane="detail" layout="list-detail">
          <m-scaffold id="inset-opt-in" slot="detail" safe-areas>${panes}</m-scaffold>
        </m-scaffold>`;
      } else if (mode === "server") {
        registerStyles({ scaffold: css });
        const inner = renderScaffold({ id: "inset-opt-in", slot: "detail", "safe-areas": true }, panes);
        markup = renderScaffold({ layout: "list-detail", pane: "detail" }, inner);
      }
      await page.setContent(`<!doctype html><style>${css}</style>
        <main style="width:720px;height:400px;--mtrl-scaffold-safe-area-top:20px;--mtrl-scaffold-safe-area-left:8px">${markup}</main>`);
      if (mode === "factory") {
        await page.addScriptTag({ content: js });
        await page.evaluate(() => {
          const { createScaffold } = (window as unknown as NestedWindow).__nested;
          const inner = createScaffold({ safeAreas: true });
          inner.element.id = "inset-opt-in";
          createScaffold({
            layout: "list-detail",
            pane: "detail",
            panes: { detail: inner.element },
            container: document.querySelector("main"),
          });
        });
      }
      const padding = await page.locator("#inset-opt-in").evaluate((inner) => {
        const frame = inner.shadowRoot?.querySelector(".mtrl-scaffold") ?? inner;
        const style = getComputedStyle(frame);
        return [style.paddingTop, style.paddingLeft];
      });
      assert.deepEqual(padding, ["20px", "8px"]);
    } finally {
      await context.close();
    }
  });
}

test("a nested resizable scaffold keeps its own width through an outer collapse", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1580, height: 720 } });
  try {
    const page = await context.newPage();
    await page.setContent(`<!doctype html><style>body { margin: 0 } ${css}</style>`);
    await page.addScriptTag({ content: js });
    await page.evaluate(() => {
      const { createScaffold } = (window as unknown as NestedWindow).__nested;
      const inner = createScaffold({
        layout: "list-detail",
        resizable: true,
        panes: { list: document.createElement("div"), detail: document.createElement("div") },
      });
      inner.element.id = "inner-width";
      const outer = createScaffold({
        layout: "list-detail",
        resizable: true,
        paneWidth: 500,
        panes: { list: document.createElement("div"), detail: inner.element },
        container: document.body,
      });
      outer.element.id = "outer-width";
      outer.element.style.height = "600px";
      outer.element.style.setProperty("--mtrl-scaffold-split-secondary", "300px");
    });
    const outerList = page.locator("#outer-width > .mtrl-scaffold__area .mtrl-scaffold__pane--list").first();
    const innerList = page.locator("#inner-width .mtrl-scaffold__pane--list");
    const innerSplit = await page.locator("#inner-width").evaluate(
      (inner) => getComputedStyle(inner).getPropertyValue("--mtrl-scaffold-split-secondary"),
    );
    const before = [(await outerList.boundingBox())?.width, (await innerList.boundingBox())?.width];
    await page.locator("#outer-width .mtrl-scaffold__handle").first().press("Home");
    await outerList.waitFor({ state: "hidden" });
    const after = (await innerList.boundingBox())?.width;
    assert.deepEqual({ before, after, innerSplit }, { before: [500, 360], after: 412, innerSplit: "" });
  } finally {
    await context.close();
  }
});

test("nested resizable scaffold widths are isolated at server first paint", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1580, height: 720 }, javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    registerStyles({ scaffold: css });
    const panes = '<div slot="list">List</div><div slot="detail">Detail</div>';
    for (const width of [undefined, 430]) {
      const inner = renderScaffold({ id: "inner", layout: "list-detail", slot: "detail", resizable: true, "pane-width": width }, panes);
      const outer = renderScaffold(
        { id: "outer", layout: "list-detail", resizable: true, "pane-width": 500, style: "width:1580px;height:720px" },
        `<div slot="list">Outer list</div>${inner}`,
      );
      await page.setContent(`<!doctype html><style>body { margin: 0 }</style>${outer}`);
      const readList = (id: string) => page.locator(id).evaluate(
        (host) => host.shadowRoot!.querySelector(".mtrl-scaffold__pane--list")!.getBoundingClientRect().width,
      );
      assert.deepEqual([await readList("#outer"), await readList("#inner")], [500, width ?? 360]);
    }
  } finally {
    await context.close();
  }
});

test("non-scaffold adapters forward configured events from descendants", async ({ page }) => {
  await page.setContent("<main><div id='react'></div><div id='vue'></div><div id='solid'></div><div id='svelte'></div></main>");
  await page.addScriptTag({ content: js });
  const calls = await page.evaluate(() => {
    const {
      React, createRoot, flushSync, createApp, vueH, solidComp, solidRender,
      reactAdapter, vueAdapter, solidAdapter, createSvelteAdapter, scaffoldSpec,
    } = (window as unknown as NestedWindow).__nested;
    const spec = { ...scaffoldSpec, name: "event-fixture" };
    const define = () => {
      if (!customElements.get("m-event-fixture")) customElements.define("m-event-fixture", class extends HTMLElement {});
      return "m-event-fixture";
    };
    const seen: string[] = [];
    const handler = (framework: string) => () => seen.push(framework);
    const root = createRoot(document.querySelector("#react"));
    flushSync(() => root.render(
      React.createElement(reactAdapter(spec, define, "EventFixture"), { onPanechange: handler("react") }),
    ));
    createApp({
      render: () => vueH(vueAdapter(spec, define, "EventFixture"), { onPanechange: handler("vue") }),
    }).mount("#vue");
    solidRender(() => solidComp(solidAdapter(spec, define), { onPanechange: handler("solid") }), document.querySelector("#solid"));
    const svelte = createSvelteAdapter(spec, define);
    const node = document.createElement(svelte.tag);
    document.querySelector("#svelte")!.append(node);
    svelte.action(node, { props: { onpanechange: handler("svelte") }, live: {}, set: {} });

    for (const host of document.querySelectorAll("m-event-fixture")) {
      const child = host.appendChild(document.createElement("span"));
      child.dispatchEvent(new Event("panechange", { bubbles: true }));
    }
    return seen.sort();
  });
  assert.deepEqual(calls, ["react", "solid", "svelte", "vue"]);
});
