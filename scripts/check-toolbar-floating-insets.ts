// scripts/check-toolbar-floating-insets.ts
/**
 * The floating toolbar's insets, outside any site: `<m-toolbar variant="floating">`
 * and the factory, each with two icon buttons and two labelled buttons.
 *
 * The defaults are the Material sizes the sheet paints: 8px padding and a
 * 64px minimum height. A 40px item in that border-box bar sits 12px from the
 * top and bottom and 8px from the ends. Setting `--mtrl-toolbar-padding` and
 * `--mtrl-toolbar-min-height` on the host, or on the factory root, changes
 * the painted padding and minimum height.
 *
 *   bun run scripts/check-toolbar-floating-insets.ts
 *   bun run scripts/check-toolbar-floating-insets.ts --webkit
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as sass from "sass";
import { chromium, webkit, type Page } from "playwright";
import { directionArmsPrelude, sassOptions } from "./build-styles";
import { componentStyles, resolveStyleDependencies } from "./style-manifest";

const root = resolve(import.meta.dir, "..");
const engine = process.argv.includes("--webkit") ? "webkit" : "chromium";
const icon = `<svg viewBox="0 0 24 24" width="24" height="24"><path d="M4 4h16v16H4z"/></svg>`;

type Side = { top: number; right: number; bottom: number; left: number };
type Item = { kind: "icon" | "label"; label: string; host: { w: number; h: number }; inner: { w: number; h: number }; inset: Side };
type Mount = {
  padding: string[];
  minHeight: string;
  boxSizing: string;
  bar: { w: number; h: number };
  slotDisplay?: string;
  items: Item[];
  gaps: number[];
  override: { padding: string[]; minHeight: string };
};

const compile = (source: string): string => sass.compileString(source, sassOptions()).css;
const pageCss = compile(directionArmsPrelude() + readFileSync(resolve(root, "src/styles/main.scss"), "utf8"));
const shadow: Record<string, string> = { ripple: compile(`@use "utilities/ripple";`) };
for (const name of resolveStyleDependencies(["toolbar"])) {
  shadow[name] = compile(`@use "${componentStyles[name].source}";`);
}

const bundle = await Bun.build({
  entrypoints: [resolve(import.meta.dir, "fixtures/toolbar-floating-insets.ts")],
  target: "browser",
  format: "esm",
});
if (!bundle.success) throw new Error(bundle.logs.join("\n"));
const js = await bundle.outputs[0]!.text();

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/styles.css") return new Response(pageCss, { headers: { "Content-Type": "text/css" } });
    if (path === "/entry.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/shadow.json") return new Response(JSON.stringify(shadow), { headers: { "Content-Type": "application/json" } });
    return new Response(
      `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css">
<style>body{margin:0;padding:24px}</style></head>
<body><div id="mount"></div><script type="module" src="/entry.js"></script></body></html>`,
      { headers: { "Content-Type": "text/html" } },
    );
  },
});

const read = (page: Page): Promise<{ element: Mount; factory: Mount }> =>
  page.evaluate(async (iconMarkup) => {
    const round = (value: number) => Math.round(value * 100) / 100;
    const box = (node: Element) => {
      const rect = node.getBoundingClientRect();
      return { w: round(rect.width), h: round(rect.height) };
    };
    const sides = (bar: Element, node: Element) => {
      const outer = bar.getBoundingClientRect();
      const inner = node.getBoundingClientRect();
      return {
        top: round(inner.top - outer.top),
        right: round(outer.right - inner.right),
        bottom: round(outer.bottom - inner.bottom),
        left: round(inner.left - outer.left),
      };
    };
    const painted = (node: Element): Element => {
      if (node.matches(".mtrl-icon-button, .mtrl-button")) return node;
      return node.shadowRoot?.querySelector(".mtrl-icon-button, .mtrl-button")
        ?? node.querySelector(".mtrl-icon-button, .mtrl-button")
        ?? node;
    };
    const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(undefined))));
    const labels = [
      { kind: "icon" as const, label: "One" },
      { kind: "icon" as const, label: "Two" },
      { kind: "label" as const, label: "Stable" },
      { kind: "label" as const, label: "Preview" },
    ];
    const measure = (bar: Element, nodes: Element[], slot?: Element) => {
      const style = getComputedStyle(bar);
      const items = nodes.map((node, index) => {
        const face = painted(node);
        return { ...labels[index]!, host: box(node), inner: box(face), inset: sides(bar, face) };
      });
      const gaps = items.slice(1).map((item, index) => {
        const previous = nodes[index]!;
        const left = painted(previous).getBoundingClientRect();
        const right = painted(nodes[index + 1]!).getBoundingClientRect();
        return round(right.left - left.right);
      });
      return {
        padding: [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft],
        minHeight: style.minHeight,
        boxSizing: style.boxSizing,
        bar: box(bar),
        slotDisplay: slot ? getComputedStyle(slot).display : undefined,
        items,
        gaps,
      };
    };
    const overridden = (target: HTMLElement, bar: Element) => {
      // The bar's min-height transitions. Freeze it so the read is the target.
      const node = bar as HTMLElement;
      const transition = node.style.transition;
      node.style.transition = "none";
      target.style.setProperty("--mtrl-toolbar-padding", "20px");
      target.style.setProperty("--mtrl-toolbar-min-height", "80px");
      const style = getComputedStyle(bar);
      const reading = { padding: [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft], minHeight: style.minHeight };
      target.style.removeProperty("--mtrl-toolbar-padding");
      target.style.removeProperty("--mtrl-toolbar-min-height");
      node.style.transition = transition;
      return reading;
    };

    const mount = document.querySelector("#mount")!;
    const host = document.createElement("m-toolbar");
    host.setAttribute("variant", "floating");
    host.setAttribute("aria-label", "Floating");
    for (const { kind, label } of labels) {
      if (kind === "icon") {
        const button = document.createElement("m-icon-button");
        button.setAttribute("aria-label", label);
        button.setAttribute("icon", iconMarkup);
        host.append(button);
      } else {
        const button = document.createElement("m-button");
        button.textContent = label;
        host.append(button);
      }
    }
    mount.replaceChildren(host);
    await frames();
    const elementBar = host.shadowRoot!.querySelector(".mtrl-toolbar__bar")!;
    const slot = elementBar.querySelector("slot")!;
    const element = {
      ...measure(elementBar, [...slot.assignedElements()], slot),
      override: overridden(host, elementBar),
    };

    const toolbar = (window as unknown as { mtrl: { createToolbar(config: unknown): { element: HTMLElement } } }).mtrl.createToolbar({
      variant: "floating",
      ariaLabel: "Floating",
      items: [
        { icon: iconMarkup, ariaLabel: "One" },
        { icon: iconMarkup, ariaLabel: "Two" },
        { text: "Stable" },
        { text: "Preview" },
      ],
    });
    mount.replaceChildren(toolbar.element);
    await frames();
    const factoryBar = toolbar.element.querySelector(".mtrl-toolbar__bar")!;
    const factory = {
      ...measure(factoryBar, [...factoryBar.children], undefined),
      override: overridden(toolbar.element, factoryBar),
    };
    return { element, factory };
  }, icon);

const browser = await (engine === "webkit" ? webkit : chromium).launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  page.on("pageerror", (error) => console.error(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "warning" || message.type() === "error") console.log(`console.${message.type()}: ${message.text()}`);
  });
  await page.goto(`http://127.0.0.1:${server.port}`);
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  const reading = await read(page);
  for (const [kind, mount] of [["element", reading.element], ["factory", reading.factory]] as const) {
    console.log(`${engine} ${kind}: padding ${mount.padding.join(" ")} min-height ${mount.minHeight} box ${mount.boxSizing} bar ${mount.bar.w}x${mount.bar.h}${mount.slotDisplay ? ` slot ${mount.slotDisplay}` : ""}`);
    mount.items.forEach((item, index) => {
      const gap = index > 0 ? ` gap ${mount.gaps[index - 1]}` : "";
      console.log(`  ${item.kind} ${item.label}: host ${item.host.w}x${item.host.h} inner ${item.inner.w}x${item.inner.h} inset t${item.inset.top} r${item.inset.right} b${item.inset.bottom} l${item.inset.left}${gap}`);
    });
    console.log(`  override: padding ${mount.override.padding.join(" ")} min-height ${mount.override.minHeight}`);
    assert.deepEqual(mount.padding, ["8px", "8px", "8px", "8px"], `${engine} ${kind} padding`);
    assert.equal(mount.minHeight, "64px", `${engine} ${kind} min-height`);
    assert.equal(mount.boxSizing, "border-box", `${engine} ${kind} box`);
    assert.equal(mount.bar.h, 64, `${engine} ${kind} bar height`);
    assert.equal(mount.items.length, 4, `${engine} ${kind} items`);
    if (mount.slotDisplay) assert.equal(mount.slotDisplay, "contents", `${engine} ${kind} slot`);
    for (const item of mount.items) {
      assert.equal(item.inner.h, 40, `${engine} ${kind} ${item.label} height`);
      assert.equal(item.inset.top, 12, `${engine} ${kind} ${item.label} top inset`);
      assert.equal(item.inset.bottom, 12, `${engine} ${kind} ${item.label} bottom inset`);
    }
    assert.equal(mount.items[0]!.inner.w, 40, `${engine} ${kind} icon width`);
    assert.equal(mount.items[1]!.inner.w, 40, `${engine} ${kind} icon width`);
    assert.equal(mount.items[0]!.inset.left, 8, `${engine} ${kind} leading inset`);
    assert.equal(mount.items[3]!.inset.right, 8, `${engine} ${kind} trailing inset`);
    for (const gap of mount.gaps) assert.equal(gap, 4, `${engine} ${kind} gap`);
    assert.deepEqual(mount.override.padding, ["20px", "20px", "20px", "20px"], `${engine} ${kind} padding token`);
    assert.equal(mount.override.minHeight, "80px", `${engine} ${kind} min-height token`);
  }
  console.log(`Floating toolbar insets measured in ${engine}.`);
} finally {
  await browser.close();
  server.stop();
}
