// Floating toolbar spacing (#2362): Material's toolbar measurements
// (https://m3.material.io/components/toolbars/specs, figure 11) give each
// floating toolbar item a 48px slot, 4px gaps and 8px inside each end, so
// icon buttons sit 52px apart in a 64px pill. A 40px icon button stays its
// own size, centred in the slot. Docked bars are unchanged here.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { baseStyles, componentStyles, resolveStyleDependencies } from "../scripts/style-manifest";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");
test.describe.configure({ timeout: 20_000 });

let server: ReturnType<typeof Bun.serve>;

const compileCss = (sources: readonly string[]): string =>
  compileString(sources.map(source => `@use "${source}";`).join("\n"), {
    loadPaths: [resolve("src/styles")],
    logger: Logger.silent,
  }).css;

test.beforeAll(async () => {
  const componentCss = (name: string): string => {
    const entry = componentStyles[name];
    assert.ok(entry, `unknown style entry ${name}`);
    return compileCss([entry.source]);
  };
  // The page's stylesheet: base, then the toolbar's dependencies and toolbar.
  const pageCss = compileCss([
    ...baseStyles,
    ...resolveStyleDependencies(["toolbar"]).map(name => componentStyles[name]!.source),
  ]);
  // The elements' shadow roots adopt their own component sheets and ripple.
  const registered: Record<string, string> = { ripple: compileCss(["utilities/ripple"]) };
  for (const name of ["toolbar", "button", "icon-button", "progress"]) {
    registered[name] = componentCss(name);
  }
  const entry = resolve("toolbar-floating-spacing-fixture.ts");
  const script = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    plugins: [{
      name: "toolbar-floating-spacing-fixture",
      setup(build) {
        build.onResolve({ filter: /toolbar-floating-spacing-fixture\.ts$/ }, () => ({ path: entry }));
        build.onLoad({ filter: /toolbar-floating-spacing-fixture\.ts$/ }, () => ({
          loader: "ts",
          contents: `
            import { defineToolbar } from "./src/elements/toolbar";
            import { defineIconButton } from "./src/elements/icon-button";
            import { registerStyles } from "./src/elements/styles";
            import createToolbar from "./src/components/toolbar/toolbar";

            registerStyles(${JSON.stringify(registered)});
            defineIconButton();
            defineToolbar();

            const ICON = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
            const labels = ["Bold", "Italic", "Underline", "Strike", "Text colour", "Highlight", "Align", "Link", "Share"];
            const mount = document.getElementById("mount");

            const factory = (id, count, overflow = false, orientation = "") => {
              const toolbar = createToolbar({
                variant: "floating",
                ...(orientation ? { orientation } : {}),
                ariaLabel: id,
                items: labels.slice(0, count).map((ariaLabel) => ({ icon: ICON, ariaLabel })),
                ...(overflow ? { overflow: () => null } : {}),
              });
              toolbar.element.id = id;
              mount.appendChild(toolbar.element);
            };

            const element = (id, count) => {
              const host = document.createElement("m-toolbar");
              host.id = id;
              host.setAttribute("variant", "floating");
              host.setAttribute("aria-label", id);
              for (const ariaLabel of labels.slice(0, count)) {
                const button = document.createElement("m-icon-button");
                button.setAttribute("aria-label", ariaLabel);
                button.setAttribute("icon", ICON);
                host.appendChild(button);
              }
              mount.appendChild(host);
            };

            factory("factory-nine", 9);
            factory("factory-five-overflow", 5, true);
            element("element-nine", 9);
            factory("vertical-four", 4, false, "vertical");
            window.ready = true;
          `,
        }));
      },
    }],
  });
  assert(script.success, String(script.logs));
  const module = await script.outputs[0]!.text();
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/fixture.js") return new Response(module, { headers: { "content-type": "text/javascript" } });
      if (path === "/fixture.css") return new Response(pageCss, { headers: { "content-type": "text/css" } });
      return new Response(`<!doctype html><html lang="en" data-theme="baseline">
        <head><link rel="stylesheet" href="/fixture.css"></head><body>
        <div id="mount"></div>
        <script type="module" src="/fixture.js"></script></body></html>`, { headers: { "content-type": "text/html" } });
    },
  });
});

test.afterAll(() => {
  server.stop(true);
});

type Box = { w: number; h: number; cx: number; cy: number };
type Measured = {
  width: number;
  height: number;
  padding: [string, string, string, string];
  gap: string;
  items: Box[];
};

const round = (value: number): number => Math.round(value * 100) / 100;

const measure = (page: Page, id: string): Promise<Measured> =>
  page.evaluate((id) => {
    const node = document.getElementById(id) as HTMLElement & { shadowRoot: ShadowRoot | null };
    const root = (node.shadowRoot?.querySelector(".mtrl-toolbar") ?? node) as HTMLElement;
    const bar = root.querySelector(".mtrl-toolbar__bar") as HTMLElement;
    const strip = root.querySelector(".mtrl-toolbar__strip") as HTMLElement;
    const stripItems = Array.from(strip.children as HTMLCollectionOf<HTMLElement>).flatMap((child) =>
      child.localName === "slot"
        ? ((child as HTMLSlotElement).assignedElements({ flatten: true }) as HTMLElement[])
        : [child]
    );
    const more = bar.querySelector(":scope > .mtrl-toolbar__overflow") as HTMLElement | null;
    const items = [...stripItems, ...(more ? [more] : [])];
    const barBox = bar.getBoundingClientRect();
    const style = getComputedStyle(bar);
    const stripStyle = getComputedStyle(strip);
    return {
      width: barBox.width,
      height: barBox.height,
      padding: [style.paddingLeft, style.paddingRight, style.paddingTop, style.paddingBottom] as [string, string, string, string],
      gap: stripStyle.columnGap,
      items: items.map((item) => {
        const box = item.getBoundingClientRect();
        return {
          w: box.width,
          h: box.height,
          cx: box.left + box.width / 2 - barBox.left,
          cy: box.top + box.height / 2 - barBox.top,
        };
      }),
    };
  }, id);

const centres = (count: number): number[] =>
  Array.from({ length: count }, (_, index) => round(32 + 52 * index));

const visit = async (page: Page): Promise<void> => {
  await page.goto(server.url.href);
  await page.waitForFunction(() => Reflect.get(window, "ready") === true);
};

test("floating factory bar: 48px slots, 4px gaps, 8px ends, 52px icon centres", async ({ page }) => {
  await visit(page);
  const measured = await measure(page, "factory-nine");
  assert.equal(round(measured.width), 480, "nine items in 48px slots: 2×8 + 9×48 + 8×4");
  assert.equal(round(measured.height), 64, "the pill keeps its 64px height");
  assert.deepEqual(measured.padding, ["8px", "8px", "8px", "8px"]);
  assert.equal(measured.gap, "4px");
  assert.deepEqual(measured.items.map(item => round(item.w)), Array(9).fill(40), "the icon button stays 40px inside its slot");
  assert.deepEqual(measured.items.map(item => round(item.h)), Array(9).fill(40));
  assert.deepEqual(measured.items.map(item => round(item.cx)), centres(9), "centres are 32px in and 52px apart");
  assert.deepEqual(measured.items.map(item => round(item.cy)), Array(9).fill(32), "centred in the 64px pill");
});

test("floating factory bar: the More button takes one standard slot", async ({ page }) => {
  await visit(page);
  const measured = await measure(page, "factory-five-overflow");
  assert.equal(round(measured.width), 324, "five actions and More: 2×8 + 6×48 + 5×4");
  assert.equal(measured.items.length, 6);
  assert.deepEqual(measured.items.map(item => round(item.w)), Array(6).fill(40));
  assert.deepEqual(measured.items.map(item => round(item.cx)), centres(6));
});

test("floating element: slotted icon buttons take the same 48px slots", async ({ page }) => {
  await visit(page);
  const measured = await measure(page, "element-nine");
  assert.equal(round(measured.width), 480);
  assert.equal(round(measured.height), 64);
  assert.deepEqual(measured.padding, ["8px", "8px", "8px", "8px"]);
  assert.equal(measured.gap, "4px");
  assert.deepEqual(measured.items.map(item => round(item.w)), Array(9).fill(40));
  assert.deepEqual(measured.items.map(item => round(item.h)), Array(9).fill(40));
  assert.deepEqual(measured.items.map(item => round(item.cx)), centres(9));
  assert.deepEqual(measured.items.map(item => round(item.cy)), Array(9).fill(32));
});

test("vertical floating bar: 48px slots down the column, 52px centres", async ({ page }) => {
  await visit(page);
  const measured = await measure(page, "vertical-four");
  assert.equal(round(measured.width), 64, "8px padding each side of the 48px column");
  assert.equal(round(measured.height), 220, "four rows in 48px slots: 2×8 + 4×48 + 3×4");
  assert.deepEqual(measured.padding, ["8px", "8px", "8px", "8px"]);
  assert.equal(measured.gap, "4px");
  assert.deepEqual(measured.items.map(item => round(item.w)), Array(4).fill(40));
  assert.deepEqual(measured.items.map(item => round(item.h)), Array(4).fill(40));
  assert.deepEqual(measured.items.map(item => round(item.cx)), Array(4).fill(32));
  assert.deepEqual(measured.items.map(item => round(item.cy)), centres(4));
});
