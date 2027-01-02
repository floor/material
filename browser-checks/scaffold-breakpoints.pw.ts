// One width source for the Material 3 breakpoint profile (O6):
// - material/styles/breakpoints exposes --<prefix>-breakpoint-* on :root/:host
// - the scaffold sheet carries the same local values on the frame
// - presets, named defineLayout thresholds, numeric widths, drag, navigation
//   and the auto mode resolve through the local profile
// - 640/900/1280/1920 overrides drive sizes, margins, pane widths and resize
// - root/sheet replacement and independent roots keep their own profiles
// - inline and linked SSR match through upgrade without a jump
// References read 2026-12-23:
// https://m3.material.io/foundations/layout/breakpoints/overview
// https://m3.material.io/foundations/layout/breakpoints/compact
// https://m3.material.io/foundations/layout/breakpoints/medium
// https://m3.material.io/foundations/layout/breakpoints/expanded
// https://m3.material.io/foundations/layout/breakpoints/large-extra-large
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { renderScaffold } from "../src/components/scaffold/server";
import { scaffoldPageRules } from "../src/components/scaffold/element";
import { defineLayout } from "../src/components/scaffold";
import { registerStyles } from "../src/elements/styles";
import type { ScaffoldComponent } from "../src/core/layout/scaffold/types";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");
test.use({ plainChromium: true });

const root = resolve(import.meta.dir, "..");
const STYLES = resolve(root, "src/styles");
const CUSTOM_MAP = "('compact': 0, 'medium': 640px, 'expanded': 900px, 'large': 1280px, 'extra-large': 1920px)";
const CUSTOM_CONFIG = `@use "abstract/variables" with ($breakpoints: ${CUSTOM_MAP});`;
const HOST_STYLES = ":host{display:block;block-size:100%;min-block-size:0}";
const NAMES = ["compact", "medium", "expanded", "large", "extra-large"] as const;

interface ReadState {
  size: string;
  visible: string[];
  panes: Record<string, number | null>;
  leading: string | null;
  bottom: string | null;
  variables: Record<string, string>;
  handle: string | null;
  nav: string | null;
  layout: string | null;
  frameWidth: number;
}

declare global {
  interface Window {
    __bp: {
      createScaffold: typeof import("../src/components/scaffold").createScaffold;
      defineLayout: typeof import("../src/components/scaffold").defineLayout;
      geometryOf: typeof import("../src/core/layout/scaffold/controller").geometryOf;
      onBreakpointProfileChange: typeof import("../src/core/layout/scaffold/profile-events").onBreakpointProfileChange;
      defineScaffold: typeof import("../src/components/scaffold/element").defineScaffold;
      createAdaptiveNavigation: typeof import("../src/components/scaffold/navigation").createAdaptiveNavigation;
      registerStyles: typeof registerStyles;
      setPrefix: typeof import("../src/core/config").setPrefix;
      getPrefix: typeof import("../src/core/config").getPrefix;
      mounts: Record<string, ScaffoldComponent>;
      elements: Record<string, HTMLElement & { size: string; visible: string[] }>;
      wraps: Record<string, HTMLElement>;
      navs: Record<string, ReturnType<typeof import("../src/components/scaffold/navigation").createAdaptiveNavigation>>;
      mountPreset(id: string, wrapId: string, width: number, options?: Record<string, unknown>): void;
      mountLayout(id: string, wrapId: string, width: number, kind: string): void;
      mountElement(id: string, width: number, layout: unknown, attributes?: Record<string, string>): void;
      setElementWidth(id: string, width: number): void;
      setElementProfile(id: string, values: Record<string, string> | null): void;
      readElement(id: string): ReadState & { leadingInert: boolean; bottomInert: boolean };
      attachNav(id: string): void;
      mode(id: string): string;
      setWrap(id: string, width: number): void;
      read(id: string): ReadState;
      replaceScaffoldSheet(css: string): void;
    };
  }
}

const compile = (source: string): string =>
  sass.compileString(source, { loadPaths: [STYLES], style: "compressed", logger: sass.Logger.silent }).css;

let defaultCss = "";
let customCss = "";
let customBreakpointsCss = "";
let navCss = "";
let bundleJs = "";

const pageHtml = (head: string, body: string): string =>
  `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}</style>${head}</head><body>${body}</body></html>`;

const settle = (page: Page) => page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const attachBundle = async (page: Page): Promise<void> => {
  await page.addScriptTag({ content: bundleJs });
};

interface ElementState extends ReadState {
  leadingInert: boolean;
  bottomInert: boolean;
}

const until = async (page: Page, id: string, predicate: (state: ReadState) => boolean, label: string): Promise<void> => {
  const deadline = Date.now() + 5000;
  for (;;) {
    await settle(page);
    const state = await page.evaluate((id) => window.__bp.read(id), id) as ReadState;
    if (predicate(state)) return;
    if (Date.now() > deadline) assert.fail(`${label}: last state ${JSON.stringify(state)}`);
    await page.waitForTimeout(25);
  }
};

const untilElement = async (page: Page, id: string, predicate: (state: ElementState) => boolean, label: string): Promise<void> => {
  const deadline = Date.now() + 5000;
  for (;;) {
    await settle(page);
    const state = await page.evaluate((id) => window.__bp.readElement(id), id) as ElementState;
    if (predicate(state)) return;
    if (Date.now() > deadline) assert.fail(`${label}: last state ${JSON.stringify(state)}`);
    await page.waitForTimeout(25);
  }
};

test.beforeAll(async () => {
  defaultCss = compile('@use "components/scaffold";');
  customCss = compile(`${CUSTOM_CONFIG}\n@use "components/scaffold";`);
  customBreakpointsCss = compile(`${CUSTOM_CONFIG}\n@use "breakpoints";`);
  navCss = compile('@use "components/navigation-bar"; @use "components/navigation-rail"; @use "utilities/ripple";');

  const entry = resolve(root, "scaffold-breakpoints-entry.ts");
  const build = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "scaffold-breakpoints-check",
      setup(plugin) {
        plugin.onResolve({ filter: /scaffold-breakpoints-entry\.ts$/ }, () => ({ path: entry }));
        plugin.onLoad({ filter: /scaffold-breakpoints-entry\.ts$/ }, () => ({
          contents: `
import { createScaffold, defineLayout } from ${JSON.stringify(resolve(root, "src/core/layout/scaffold/index.ts"))};
import { geometryOf } from ${JSON.stringify(resolve(root, "src/core/layout/scaffold/controller.ts"))};
import { onBreakpointProfileChange } from ${JSON.stringify(resolve(root, "src/core/layout/scaffold/profile-events.ts"))};
import { defineScaffold } from ${JSON.stringify(resolve(root, "src/components/scaffold/element.ts"))};
import { createAdaptiveNavigation } from ${JSON.stringify(resolve(root, "src/components/scaffold/navigation.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
import { setPrefix, getPrefix } from ${JSON.stringify(resolve(root, "src/core/config.ts"))};

const pane = (name) => {
  const node = document.createElement("div");
  node.textContent = name;
  node.style.height = "100%";
  return node;
};
const bp = {
  createScaffold, defineLayout, geometryOf, onBreakpointProfileChange, defineScaffold, createAdaptiveNavigation, registerStyles, setPrefix, getPrefix,
  mounts: {}, elements: {}, wraps: {}, navs: {},
  mountPreset(id, wrapId, width, options = {}) {
    const wrap = document.getElementById(wrapId);
    wrap.style.width = \`\${width}px\`;
    this.wraps[id] = wrap;
    const layout = options.layout ?? "list-detail";
    const names = layout === "split-pane" ? ["primary", "secondary"] : layout === "supporting-pane" ? ["main", "supporting"] : ["list", "detail"];
    const panes = Object.fromEntries(names.map(name => [name, pane(name)]));
    const config = { layout, panes, container: wrap };
    if (options.resizable) config.resizable = true;
    if (options.navigation) {
      config.navigation = "auto";
      const leading = document.createElement("div");
      leading.style.cssText = "width:80px;height:40px";
      const bottom = document.createElement("div");
      bottom.style.cssText = "height:40px";
      config.leading = leading;
      config.bottom = bottom;
    }
    this.mounts[id] = createScaffold(config);
  },
  mountLayout(id, wrapId, width, kind) {
    const wrap = document.getElementById(wrapId);
    wrap.style.width = \`\${width}px\`;
    this.wraps[id] = wrap;
    const definitions = {
      expanded: {
        panes: [{ name: "detail", width: 360 }, { name: "results", width: "flex" }],
        home: "results", shows: { two: "expanded" },
      },
      numeric: {
        panes: [{ name: "detail", width: 360 }, { name: "results", width: "flex" }],
        home: "results", shows: { two: 850 },
      },
      medium: {
        panes: [{ name: "inbox", width: 216 }, { name: "message", width: "flex" }],
        home: "message", shows: { two: "medium" },
      },
      nav: {
        panes: [{ name: "inbox", width: 216 }, { name: "message", width: "flex" }],
        home: "message", shows: { two: 700 },
      },
    };
    const definition = this.defineLayout(definitions[kind]);
    const panes = Object.fromEntries(definition.panes.map(p => [p.name, pane(p.name)]));
    this.mounts[id] = createScaffold({ layout: definition, panes, container: wrap });
  },
  mountElement(id, width, layout, attributes = {}) {
    const host = document.createElement("m-scaffold");
    host.id = id;
    host.style.cssText = \`width:\${width}px;height:260px\`;
    host.setAttribute("layout", typeof layout === "string" ? layout : JSON.stringify(layout));
    for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
    const slot = (name, css) => {
      const node = document.createElement("div");
      node.setAttribute("slot", name);
      node.textContent = name;
      node.style.cssText = css;
      return node;
    };
    host.append(slot("leading", "width:80px;height:40px"), slot("bottom", "height:40px"));
    const panes = typeof layout === "string"
      ? (layout === "split-pane" ? ["primary", "secondary"] : ["list", "detail"])
      : layout.panes.map(pane => pane.name);
    for (const name of panes) host.append(slot(name, "height:100%"));
    document.body.append(host);
    this.elements[id] = host;
  },
  setElementWidth(id, width) { this.elements[id].style.width = \`\${width}px\`; },
  setElementProfile(id, values) {
    const root = this.elements[id].shadowRoot.querySelector(\`.\${getPrefix()}-scaffold\`);
    for (const name of ${JSON.stringify(NAMES)}) {
      if (values) root.style.setProperty(\`--\${getPrefix()}-breakpoint-\${name}\`, values[name]);
      else root.style.removeProperty(\`--\${getPrefix()}-breakpoint-\${name}\`);
    }
  },
  readElement(id) {
    const host = this.elements[id];
    const root = host.shadowRoot.querySelector(\`.\${getPrefix()}-scaffold\`);
    const state = this.readRoot(host, root, host.size);
    const leading = host.querySelector(':scope > [slot="leading"]');
    const bottom = host.querySelector(':scope > [slot="bottom"]');
    return { ...state, leadingInert: leading ? leading.hasAttribute("inert") : false, bottomInert: bottom ? bottom.hasAttribute("inert") : false };
  },
  attachNav(id) {
    const items = [
      { id: "a", label: "A", icon: "<span>A</span>" },
      { id: "b", label: "B", icon: "<span>B</span>" },
    ];
    this.navs[id] = this.createAdaptiveNavigation(this.mounts[id], { items, active: "a" });
  },
  mode(id) { return this.navs[id].getMode(); },
  setWrap(id, width) { this.wraps[id].style.width = \`\${width}px\`; },
  replaceScaffoldSheet(css) { document.getElementById("scaffold-css").textContent = css; },
  readRoot(owner, root, size) {
    const prefix = getPrefix();
    const block = \`\${prefix}-scaffold\`;
    const names = ["list", "detail", "results", "inbox", "message", "primary", "secondary"];
    const panes = {};
    const cells = [...root.querySelectorAll(\`.\${block}__pane\`)];
    for (const name of names) {
      const cell = cells.find(node => node.getAttribute("data-scaffold-pane") === name || node.classList.contains(\`\${block}__pane--\${name}\`));
      if (!cell || !cell.getClientRects().length) {
        panes[name] = null;
        continue;
      }
      const width = cell.getBoundingClientRect().width;
      panes[name] = width > 0 ? Math.round(width * 10) / 10 : null;
    }
    const leadingNode = [...root.querySelectorAll(\`.\${block}__leading\`)].find(node => node.parentElement === root);
    const bottomNode = [...root.querySelectorAll(\`.\${block}__bottom\`)].find(node => node.parentElement === root);
    const frameStyle = getComputedStyle(root);
    const variables = {};
    for (const name of ${JSON.stringify(NAMES)}) {
      variables[name] = frameStyle.getPropertyValue(\`--\${prefix}-breakpoint-\${name}\`).trim();
    }
    const handle = root.querySelector('[role="separator"]');
    return {
      size,
      visible: owner.visible ?? (owner.getVisible ? owner.getVisible() : []),
      panes,
      leading: leadingNode ? getComputedStyle(leadingNode).display : null,
      bottom: bottomNode ? getComputedStyle(bottomNode).display : null,
      variables,
      handle: handle ? handle.getAttribute("aria-valuenow") : null,
      nav: root.getAttribute("data-navigation") ?? (typeof owner.getAttribute === "function" ? owner.getAttribute("navigation") : null),
      layout: root.getAttribute("data-layout"),
      frameWidth: Math.round(root.getBoundingClientRect().width * 10) / 10,
    };
  },
  read(id) {
    const scaffold = this.mounts[id];
    return this.readRoot(scaffold, scaffold.element, scaffold.getSize());
  },
};
window.__bp = bp;
`,
          loader: "ts",
        }));
      },
    }],
  });
  assert(build.success, String(build.logs));
  bundleJs = await build.outputs[0]!.text();
  registerStyles({ scaffold: defaultCss });
});

test("custom 640/900/1280/1920 profile drives presets, drag and resize across the M3 classes", async ({ page }) => {
  await page.setContent(pageHtml(
    `<style id="scaffold-css">${customCss}</style><style id="breakpoint-css">${customBreakpointsCss}</style><style>.wrap{height:320px}</style>`,
    `<div id="wrap" class="wrap"></div>`,
  ));
  await attachBundle(page);
  await page.evaluate(() => window.__bp.mountPreset("preset", "wrap", 900, { resizable: true }));

  const rootVariables = await page.evaluate((names) => {
    const style = getComputedStyle(document.documentElement);
    return Object.fromEntries(names.map((name) => [name, style.getPropertyValue(`--mtrl-breakpoint-${name}`).trim()]));
  }, [...NAMES]) as Record<string, string>;
  assert.deepEqual(rootVariables, {
    compact: "0", medium: "640px", expanded: "900px", large: "1280px", "extra-large": "1920px",
  });

  const cases = [
    [639, "compact", { list: 607, detail: null }],
    [640, "medium", { list: 592, detail: null }],
    [899, "medium", { list: 851, detail: null }],
    [900, "expanded", { list: 360, detail: 468 }],
    [1279, "expanded", { list: 360, detail: 847 }],
    [1280, "large", { list: 412, detail: 796 }],
    [1919, "large", { list: 412, detail: 1435 }],
    [1920, "extra-large", { list: 412, detail: 1436 }],
  ] as const;
  for (const [width, size, panes] of cases) {
    await page.evaluate((width) => window.__bp.setWrap("preset", width), width);
    await until(page, "preset", state =>
      state.size === size && state.panes.list === panes.list && state.panes.detail === panes.detail,
      `${width}px ${size}`);
    const state = await page.evaluate(() => window.__bp.read("preset"));
    assert.deepEqual(state.variables, {
      compact: "0", medium: "640px", expanded: "900px", large: "1280px", "extra-large": "1920px",
    }, `${width}px frame variables`);
    assert.deepEqual(state.visible, panes.detail === null ? ["list"] : ["list", "detail"], `${width}px visible`);
    if (panes.detail !== null) assert.equal(Number(state.handle), panes.list, `${width}px handle width follows the custom large threshold`);
  }
});

test("a named threshold updates the whole frame before notification and releases it before disconnection", async ({ page }) => {
  await page.setContent(pageHtml(
    `<style>${customCss}</style>`, '<div id="wrap" style="width:870px;height:300px"></div>',
  ));
  await attachBundle(page);
  const result = await page.evaluate(async () => {
    const { createScaffold, defineLayout, geometryOf, onBreakpointProfileChange } = window.__bp;
    const live = new Set<ResizeObserver | MutationObserver>();
    window.ResizeObserver = class extends ResizeObserver {
      observe(target: Element, options?: ResizeObserverOptions) {
        live.add(this);
        super.observe(target, options);
      }
      disconnect() { live.delete(this); super.disconnect(); }
    };
    window.MutationObserver = class extends MutationObserver {
      observe(target: Node, options?: MutationObserverInit) {
        // The shared direction watcher outlives individual frames. The frame's
        // profile watcher observes the document itself and must disconnect.
        if (target !== document.documentElement || options?.attributeFilter?.[0] !== "dir") live.add(this);
        super.observe(target, options);
      }
      disconnect() { live.delete(this); super.disconnect(); }
    };
    const sheets = () => document.adoptedStyleSheets;
    const initialSheets = sheets().length;
    const disconnected: unknown[] = [];
    customElements.define("trace-bar", class extends HTMLElement {
      disconnectedCallback() {
        disconnected.push({ role: this.getAttribute("role"), sheets: sheets().length - initialSheets, observers: live.size });
      }
    });
    const layout = defineLayout({
      panes: [{ name: "detail", width: 360 }, { name: "results", width: "flex" }],
      home: "results", shows: { two: "expanded" },
    });
    const frame = createScaffold({
      layout, resizable: true, container: document.getElementById("wrap")!,
      panes: { detail: document.createElement("div"), results: document.createElement("div") },
    });
    const root = frame.element;
    const before = frame.getVisible();
    const previous = sheets().at(-1);
    const handle = root.querySelector('[role="separator"]')!;
    const events: string[] = [];
    frame.on("sizechange", () => events.push("size")).on("panechange", () => events.push("pane"));
    const notifications: unknown[] = [];
    const stop = onBreakpointProfileChange(root, () => {
      notifications.push({
        threshold: geometryOf(root)?.twoPaneMin,
        replaced: !!previous && !sheets().includes(previous) && sheets().length === initialSheets + 1,
        handle: handle.getAttribute("aria-valuenow"),
        visible: root.querySelector('.mtrl-scaffold__pane[data-scaffold-pane="detail"]')!.getClientRects().length > 0,
      });
    });
    // A stale value distinguishes synchronous handle updates from a later resize callback.
    handle.setAttribute("aria-valuenow", "1");
    root.style.setProperty("--mtrl-breakpoint-expanded", "840px");
    const after = frame.getVisible();
    const bar = document.createElement("trace-bar");
    bar.setAttribute("role", "banner");
    frame.setPaneBar("results", "top", bar);
    const demoted = bar.getAttribute("role");
    bar.append(document.createElement("span"));
    const observers = live.size;
    frame.destroy();
    frame.lifecycle.destroy();
    await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    stop();
    return { before, after, notifications, demoted, observers, disconnected, events, attached: root.isConnected };
  });
  assert.deepEqual(result.before, ["results"]);
  assert.deepEqual(result.after, ["detail", "results"]);
  assert.deepEqual(result.notifications, [{ threshold: 840, replaced: true, handle: "360", visible: true }]);
  assert.equal(result.demoted, "group");
  assert(result.observers > 0);
  assert.deepEqual(result.disconnected, [{ role: "banner", sheets: 0, observers: 0 }]);
  assert.deepEqual(result.events, []);
  assert.equal(result.attached, false);
});

test("named and numeric defineLayout thresholds follow the profile, including root and sheet replacement", async ({ page }) => {
  await page.setContent(pageHtml(
    `<style id="scaffold-css">${customCss}</style><style id="breakpoint-css">${customBreakpointsCss}</style><style>.wrap{height:260px}</style>`,
    `<div id="named-wrap" class="wrap"></div><div id="numeric-wrap" class="wrap"></div><div id="medium-wrap" class="wrap"></div>`,
  ));
  await attachBundle(page);
  await page.evaluate(() => {
    window.__bp.mountLayout("named", "named-wrap", 899, "expanded");
    window.__bp.mountLayout("numeric", "numeric-wrap", 849, "numeric");
    window.__bp.mountLayout("medium", "medium-wrap", 639, "medium");
  });

  await until(page, "named", s => s.size === "medium" && s.panes.results === 851 && s.panes.detail === null, "named 899");
  await until(page, "numeric", s => s.size === "medium" && s.panes.results === 801 && s.panes.detail === null, "numeric 849");
  await until(page, "medium", s => s.size === "compact" && s.panes.message === 607 && s.panes.inbox === null, "medium 639");

  await page.evaluate(() => window.__bp.setWrap("named", 900));
  await until(page, "named", s => s.size === "expanded" && s.panes.detail === 360 && s.panes.results === 468, "named 900");

  await page.evaluate(() => window.__bp.setWrap("numeric", 850));
  await until(page, "numeric", s => s.size === "medium" && s.panes.detail === 360 && s.panes.results === 418, "numeric 850");

  await page.evaluate(() => window.__bp.setWrap("medium", 640));
  await until(page, "medium", s => s.size === "medium" && s.panes.inbox === 216 && s.panes.message === 352, "medium 640");

  // Root/frame profile replacement: the frame carries the default profile in
  // its inline custom properties at 870, where 840..899 differs from the custom 900.
  await page.evaluate(() => window.__bp.setWrap("named", 870));
  await until(page, "named", s => s.size === "medium" && s.panes.detail === null && s.panes.results === 822, "named 870 custom");
  await page.evaluate(() => {
    const style = window.__bp.mounts.named.element.style;
    style.setProperty("--mtrl-breakpoint-compact", "0");
    style.setProperty("--mtrl-breakpoint-medium", "600px");
    style.setProperty("--mtrl-breakpoint-expanded", "840px");
    style.setProperty("--mtrl-breakpoint-large", "1200px");
    style.setProperty("--mtrl-breakpoint-extra-large", "1600px");
  });
  await until(page, "named", s => s.panes.detail === 360 && s.panes.results === 438, "named 870 default profile");
  await page.evaluate(() => {
    const style = window.__bp.mounts.named.element.style;
    for (const name of ["compact", "medium", "expanded", "large", "extra-large"]) style.removeProperty(`--mtrl-breakpoint-${name}`);
  });
  await until(page, "named", s => s.panes.detail === null && s.panes.results === 822, "named 870 custom restored");

  // Sheet replacement: swapping the scaffold sheet moves the frame profile to
  // the default values, and restoring it moves back.
  await page.evaluate((css) => window.__bp.replaceScaffoldSheet(css), defaultCss);
  await until(page, "named", s => s.panes.detail === 360 && s.panes.results === 438, "named 870 swapped sheet");
  await page.evaluate((css) => window.__bp.replaceScaffoldSheet(css), customCss);
  await until(page, "named", s => s.panes.detail === null && s.panes.results === 822, "named 870 swapped back");
});

test("independent roots, navigation and auto mode follow their own profiles", async ({ page }) => {
  await page.setContent(pageHtml(
    `<style id="scaffold-css">${customCss}</style><style id="breakpoint-css">${customBreakpointsCss}</style><style id="nav-css">${navCss}</style><style>.wrap{height:260px}</style>`,
    `<div id="a-wrap" class="wrap"></div><div id="b-wrap" class="wrap"></div>
     <div id="nav-wrap" class="wrap"></div><div id="split-wrap" class="wrap"></div>
     <div id="helper-wrap" class="wrap"></div>`,
  ));
  await attachBundle(page);
  await page.evaluate(() => {
    window.__bp.mountLayout("a", "a-wrap", 870, "expanded");
    window.__bp.mountLayout("b", "b-wrap", 870, "expanded");
  });
  await until(page, "a", s => s.panes.results === 822 && s.panes.detail === null, "root a custom");
  // The second root carries the default profile on its own frame only.
  await page.evaluate(() => {
    const style = window.__bp.mounts.b.element.style;
    style.setProperty("--mtrl-breakpoint-medium", "600px");
    style.setProperty("--mtrl-breakpoint-expanded", "840px");
    style.setProperty("--mtrl-breakpoint-large", "1200px");
    style.setProperty("--mtrl-breakpoint-extra-large", "1600px");
  });
  await until(page, "b", s => s.panes.detail === 360 && s.panes.results === 438, "root b default profile");
  const aStill = await page.evaluate(() => window.__bp.read("a"));
  assert.equal(aStill.panes.detail, null, "root a keeps its own local profile");
  await page.evaluate(() => window.__bp.setWrap("a", 900));
  await until(page, "a", s => s.panes.detail === 360 && s.panes.results === 468, "root a at 900");
  assert.equal((await page.evaluate(() => window.__bp.read("b"))).panes.detail, 360, "root b still uses its own profile");

  // Element auto mode: compact shows the bottom bar; medium single-pane shows
  // the collapsed rail; expanded shows the rail at the custom 900 boundary.
  await page.evaluate((css) => {
    window.__bp.registerStyles({ scaffold: css });
    window.__bp.defineScaffold();
    window.__bp.mountElement("nav-el", 639, "list-detail", { navigation: "auto" });
  }, customCss);
  await untilElement(page, "nav-el", s => s.size === "compact" && s.leading === "none" && s.bottom !== "none", "nav-el 639");
  await page.evaluate(() => window.__bp.setElementWidth("nav-el", 640));
  await untilElement(page, "nav-el", s => s.size === "medium" && s.leading !== "none" && s.bottom === "none" && s.bottomInert && !s.leadingInert, "nav-el 640");
  await page.evaluate(() => window.__bp.setElementWidth("nav-el", 899));
  await untilElement(page, "nav-el", s => s.size === "medium" && s.leading !== "none" && s.bottom === "none", "nav-el 899");
  await page.evaluate(() => window.__bp.setElementWidth("nav-el", 900));
  await untilElement(page, "nav-el", s => s.size === "expanded" && s.leading !== "none" && s.bottom === "none" && s.bottomInert && !s.leadingInert, "nav-el 900");

  // Split-pane medium two-pane uses the bottom bar; expanded moves to the rail.
  await page.evaluate(() => window.__bp.mountElement("split-el", 640, "split-pane", { navigation: "auto" }));
  await untilElement(page, "split-el", s => s.size === "medium" && s.leading === "none" && s.bottom !== "none" && s.leadingInert && !s.bottomInert, "split-el 640");
  await page.evaluate(() => window.__bp.setElementWidth("split-el", 900));
  await untilElement(page, "split-el", s => s.size === "expanded" && s.leading !== "none" && s.bottom === "none" && s.bottomInert && !s.leadingInert, "split-el 900");

  // Element auto mode follows a profile replacement on the frame without a resize.
  await page.evaluate(() => {
    window.__bp.mountElement("profile-el", 690, {
      panes: [{ name: "inbox", width: 216 }, { name: "message", width: "flex" }],
      home: "message",
      shows: { two: 700 },
    }, { navigation: "auto" });
  });
  await untilElement(page, "profile-el", s => s.size === "medium" && !s.leadingInert && s.bottomInert, "profile-el custom");
  await page.evaluate(() => window.__bp.setElementProfile("profile-el", {
    compact: "0", medium: "700px", expanded: "900px", large: "1280px", "extra-large": "1920px",
  }));
  await untilElement(page, "profile-el", s => s.leadingInert && !s.bottomInert, "profile-el medium 700");
  await page.evaluate(() => window.__bp.setElementProfile("profile-el", null));
  await untilElement(page, "profile-el", s => !s.leadingInert && s.bottomInert, "profile-el restored");

  // Adaptive navigation reads the resolved threshold and re-evaluates when
  // the frame profile is replaced without a resize.
  await page.evaluate(() => {
    window.__bp.mountLayout("helper", "helper-wrap", 690, "nav");
    window.__bp.attachNav("helper");
  });
  await until(page, "helper", s => s.size === "medium", "helper mounted");
  assert.equal(await page.evaluate(() => window.__bp.mode("helper")), "rail-collapsed", "threshold 700 in medium 640..899 is a rail");
  await page.evaluate(() => {
    const style = window.__bp.mounts.helper.element.style;
    style.setProperty("--mtrl-breakpoint-compact", "0");
    style.setProperty("--mtrl-breakpoint-medium", "700px");
    style.setProperty("--mtrl-breakpoint-expanded", "900px");
    style.setProperty("--mtrl-breakpoint-large", "1280px");
    style.setProperty("--mtrl-breakpoint-extra-large", "1920px");
  });
  await page.waitForFunction(() => window.__bp.mode("helper") === "bar");
  await page.evaluate(() => {
    const style = window.__bp.mounts.helper.element.style;
    for (const name of ["compact", "medium", "expanded", "large", "extra-large"]) style.removeProperty(`--mtrl-breakpoint-${name}`);
  });
  await page.waitForFunction(() => window.__bp.mode("helper") === "rail-collapsed");
});

test("inline and linked SSR match through upgrade without a jump and paint with JS off", async ({ page, launchBrowser }) => {
  const layout = defineLayout({
    panes: [{ name: "inbox", width: 216 }, { name: "message", width: "flex" }],
    home: "message",
    shows: { two: "medium" },
  });
  const children = '<div slot="inbox"><input id="inbox-input" aria-label="Inbox"></div><div slot="message"><div style="height:400px">Message</div></div>';
  const inline = renderScaffold({ id: "inline", layout, pane: "message", style: "width:900px;height:300px" }, children);
  const generated = new Map<string, string>();
  const linked = renderScaffold({ id: "linked", layout, pane: "message", style: "width:900px;height:300px" }, children, {
    styles: "link", cssBase: "/css", stylesheetUrl: (css, scope) => {
      const path = `/generated-${scope}.css`;
      generated.set(path, css);
      return path;
    },
  });
  const html = pageHtml("", `${inline}${linked}`);
  const route = async (target: Page) => {
    await target.route("http://scaffold-bp.local/**", route2 => {
      const path = new URL(route2.request().url()).pathname;
      if (path === "/css/hosts/scaffold.css") return route2.fulfill({ contentType: "text/css", body: HOST_STYLES });
      if (path === "/css/scaffold.css") return route2.fulfill({ contentType: "text/css", body: defaultCss });
      if (path === "/css/scaffold-page.css") return route2.fulfill({ contentType: "text/css", body: scaffoldPageRules(undefined, undefined, true) });
      if (generated.has(path)) return route2.fulfill({ contentType: "text/css", body: generated.get(path)! });
      return route2.fulfill({ contentType: "text/html", body: html });
    });
    await target.goto("http://scaffold-bp.local/");
  };
  const measure = async (target: Page) => {
    const read = async (id: string) => {
      const host = await target.locator(`#${id}`).boundingBox();
      const inbox = await target.locator(`#${id} [data-scaffold-pane="inbox"]`).boundingBox();
      const message = await target.locator(`#${id} [data-scaffold-pane="message"]`).boundingBox();
      const relative = (box: typeof host) => box && host ? [box.x - host.x, box.y - host.y, box.width, box.height].map(value => Math.round(value * 10) / 10) : null;
      return { own: host && [host.width, host.height], inbox: relative(inbox), message: relative(message) };
    };
    return { inline: await read("inline"), linked: await read("linked") };
  };

  const browser = await launchBrowser();
  const scriptless = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 1200, height: 700 } });
  await route(scriptless);
  const scriptlessMeasure = await measure(scriptless);
  await scriptless.close();
  for (const measured of [scriptlessMeasure.inline, scriptlessMeasure.linked]) {
    assert(measured?.inbox && measured?.message, "both panes paint with JS off");
    assert.equal(measured.inbox[2], 216, "fixed pane width with JS off");
    assert.equal(measured.message[2], 612, "flex pane width with JS off");
  }
  assert.deepEqual(scriptlessMeasure.linked, scriptlessMeasure.inline, "linked and inline first paint match");

  await route(page);
  const before = await measure(page);
  await page.evaluate(() => {
    const store = window as unknown as Record<string, unknown>;
    for (const id of ["inline", "linked"]) {
      store[`__before_${id}`] = document.getElementById(id)!.shadowRoot!.querySelector('[data-scaffold-pane="message"]');
    }
  });
  await attachBundle(page);
  await page.evaluate((css) => window.__bp.registerStyles({ scaffold: css }), defaultCss);
  await page.evaluate(() => window.__bp.defineScaffold());
  const after = await measure(page);
  assert.deepEqual(after, before, "upgrade keeps the served geometry");
  const identities = await page.evaluate(() => {
    const store = window as unknown as Record<string, unknown>;
    return ["inline", "linked"].every(id => {
      const sr = document.getElementById(id)!.shadowRoot!;
      return store[`__before_${id}`] === sr.querySelector('[data-scaffold-pane="message"]');
    });
  });
  assert.equal(identities, true, "upgraded server cells are kept");
  assert.deepEqual(await measure(page), scriptlessMeasure, "SSR upgrade stays identical to first paint");
});

test("development diagnostics report invalid and mismatched profiles", async ({ page }) => {
  const warnings: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "warning") warnings.push(message.text());
  });
  await page.setContent(pageHtml(
    `<style id="scaffold-css">${customCss}</style><style id="breakpoint-css">${customBreakpointsCss}</style><style>.wrap{height:260px}</style>`,
    `<div id="wrap" class="wrap"></div>`,
  ));
  await page.evaluate(() => { (window as unknown as { process: unknown }).process = { env: { NODE_ENV: "development" } }; });
  await attachBundle(page);
  await page.evaluate(() => window.__bp.mountPreset("profile", "wrap", 900));
  await until(page, "profile", s => s.size === "expanded" && s.panes.list === 360 && s.panes.detail === 468, "profile mounted");
  await page.evaluate(() => {
    const style = window.__bp.mounts.profile.element.style;
    style.setProperty("--mtrl-breakpoint-compact", "0");
    style.setProperty("--mtrl-breakpoint-medium", "900px");
    style.setProperty("--mtrl-breakpoint-expanded", "640px");
    style.setProperty("--mtrl-breakpoint-large", "1280px");
    style.setProperty("--mtrl-breakpoint-extra-large", "1920px");
  });
  const deadline = Date.now() + 3000;
  while (!warnings.some(text => text.includes("ascending finite px")) && Date.now() < deadline) await page.waitForTimeout(25);
  assert(warnings.some(text => text.includes("ascending finite px")), `invalid profile warning: ${warnings.join(" | ")}`);
  await page.evaluate(() => {
    const style = window.__bp.mounts.profile.element.style;
    style.setProperty("--mtrl-breakpoint-compact", "0");
    style.setProperty("--mtrl-breakpoint-medium", "600px");
    style.setProperty("--mtrl-breakpoint-expanded", "840px");
    style.setProperty("--mtrl-breakpoint-large", "1200px");
    style.setProperty("--mtrl-breakpoint-extra-large", "1600px");
  });
  const mismatchDeadline = Date.now() + 3000;
  while (!warnings.some(text => text.includes("differs from the document root")) && Date.now() < mismatchDeadline) await page.waitForTimeout(25);
  assert(warnings.some(text => text.includes("differs from the document root")), `mismatch warning: ${warnings.join(" | ")}`);
  await page.evaluate(() => {
    const style = window.__bp.mounts.profile.element.style;
    for (const name of ["compact", "medium", "expanded", "large", "extra-large"]) style.removeProperty(`--mtrl-breakpoint-${name}`);
  });
  await until(page, "profile", s => s.variables.expanded === "900px", "profile restored");
});

test("configured prefix carries the variables and runtime profile through the scaffold", async ({ page }) => {
  const xCss = compile(`@use "config" with ($prefix: "x");
@use "abstract/variables" with ($breakpoints: ${CUSTOM_MAP});
@use "components/scaffold";
@use "breakpoints";`);
  await page.setContent(pageHtml(`<style>${xCss}</style><style>.wrap{height:260px}</style>`, `<div id="wrap" class="wrap"></div>`));
  await attachBundle(page);
  await page.evaluate(() => {
    window.__bp.setPrefix("x");
    window.__bp.mountPreset("x", "wrap", 900);
  });
  await until(page, "x", s => s.size === "expanded" && s.panes.list === 360 && s.panes.detail === 468, "x prefix 900");
  const variables = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const frame = getComputedStyle(window.__bp.mounts.x.element);
    return {
      root: Object.fromEntries(["compact", "medium", "expanded", "large", "extra-large"].map(name => [name, root.getPropertyValue(`--x-breakpoint-${name}`).trim()])),
      frame: Object.fromEntries(["compact", "medium", "expanded", "large", "extra-large"].map(name => [name, frame.getPropertyValue(`--x-breakpoint-${name}`).trim()])),
      mtrl: frame.getPropertyValue("--mtrl-breakpoint-expanded").trim(),
    };
  }) as { root: Record<string, string>; frame: Record<string, string>; mtrl: string };
  assert.deepEqual(variables.root, {
    compact: "0", medium: "640px", expanded: "900px", large: "1280px", "extra-large": "1920px",
  });
  assert.deepEqual(variables.frame, variables.root);
  assert.equal(variables.mtrl, "");
});
