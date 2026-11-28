import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, webkit } from "playwright";
import * as sass from "sass";
import type * as Material from "../src";

const root = resolve(import.meta.dir, "..");
const compile = (entry: string) => sass.compileString(`@use "${entry}";`, {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
const entry = `
import { createAppBar, createIconButton } from ${JSON.stringify(resolve(root, "src/index.ts"))};
import { defineAppBar, defineIconButton, registerStyles } from ${JSON.stringify(resolve(root, "src/elements/index.ts"))};
registerStyles({
  "top-app-bar": ${JSON.stringify(compile("components/top-app-bar"))},
  "icon-button": ${JSON.stringify(compile("components/icon-button"))},
});
defineAppBar();
defineIconButton();
window.appBarGeometry = { createAppBar, createIconButton };
`;
const build = await Bun.build({
  entrypoints: ["app-bar-geometry-entry.ts"], target: "browser", format: "iife",
  plugins: [{
    name: "app-bar-geometry",
    setup(plugin) {
      plugin.onResolve({ filter: /^app-bar-geometry-entry\.ts$/ }, () => ({ path: resolve(root, "app-bar-geometry-entry.ts") }));
      plugin.onLoad({ filter: /app-bar-geometry-entry\.ts$/ }, () => ({ contents: entry, loader: "ts" }));
    },
  }],
});
assert(build.success, String(build.logs));

type Result = {
  leadingSize: [number, number];
  trailingSize: [number, number];
  leadingSpace: number;
  trailingSpace: number;
  leadingGlyph: number;
  trailingGlyph: number;
  mediumTitle: number;
  largeTitle: number;
};

const engine = process.argv.includes("--webkit") ? webkit : chromium;
const browser = await engine.launch({ headless: true });
try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body></body></html>');
  await page.addStyleTag({ content: compile("main") });
  await page.addScriptTag({ content: await build.outputs[0]!.text() });
  const rows: Array<{ viewport: number; form: string; dir: string; legacy: boolean; result: Result }> = [];

  for (const viewport of [880, 480]) {
    await page.setViewportSize({ width: viewport, height: 600 });
    for (const form of ["factory", "element"] as const) {
      for (const dir of ["ltr", "rtl"] as const) {
        for (const legacy of [false, true]) {
          const result = await page.evaluate(({ form, dir, legacy }) => {
            const { createAppBar, createIconButton } = (window as unknown as {
              appBarGeometry: Pick<typeof Material, "createAppBar" | "createIconButton">;
            }).appBarGeometry;
            const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4z"/></svg>';
            document.documentElement.dir = dir;
            document.body.replaceChildren();

            const mount = (type: "small" | "medium" | "large", withIcons: boolean) => {
              if (form === "factory") {
                const bar = createAppBar({ title: "Trips", type, scrollable: false, legacyGeometry: legacy });
                const leading = createIconButton({ ariaLabel: "Navigate", icon }).element;
                const trailing = createIconButton({ ariaLabel: "More", icon }).element;
                if (withIcons) bar.addLeadingElement(leading).addTrailingElement(trailing);
                document.body.replaceChildren(bar.element);
                return { bar: bar.element, title: bar.getHeadlineElement(), leading, trailing };
              }

              const host = document.createElement("m-app-bar");
              host.setAttribute("type", type);
              host.setAttribute("headline", "Trips");
              host.setAttribute("no-scroll", "");
              host.toggleAttribute("legacy-geometry", legacy);
              const button = (slot: string) => {
                const edge = document.createElement("m-icon-button");
                edge.slot = slot;
                edge.setAttribute("aria-label", slot);
                edge.setAttribute("icon", icon);
                return edge;
              };
              const start = button("leading");
              const end = button("trailing");
              if (withIcons) host.append(start, end);
              document.body.replaceChildren(host);
              const shadow = host.shadowRoot!;
              const bar = shadow.querySelector<HTMLElement>(".mtrl-top-app-bar")!;
              const title = shadow.querySelector<HTMLElement>(".mtrl-top-app-bar__headline")!;
              return {
                bar, title,
                leading: start.shadowRoot?.querySelector("button"),
                trailing: end.shadowRoot?.querySelector("button"),
              };
            };

            const startSpace = (outer: DOMRect, inner: Element) => {
              const rect = inner.getBoundingClientRect();
              return dir === "rtl" ? outer.right - rect.right : rect.left - outer.left;
            };
            const endSpace = (outer: DOMRect, inner: Element) => {
              const rect = inner.getBoundingClientRect();
              return dir === "rtl" ? rect.left - outer.left : outer.right - rect.right;
            };
            const small = mount("small", true);
            const bar = small.bar.getBoundingClientRect();
            const leading = small.leading!;
            const trailing = small.trailing!;
            const size = (button: Element): [number, number] => {
              const { width, height } = button.getBoundingClientRect();
              return [width, height];
            };
            const leadingSize = size(leading);
            const trailingSize = size(trailing);
            const leadingSpace = startSpace(bar, leading);
            const trailingSpace = endSpace(bar, trailing);
            const leadingGlyph = startSpace(bar, leading.querySelector("svg")!);
            const trailingGlyph = endSpace(bar, trailing.querySelector("svg")!);
            const titleInset = (type: "medium" | "large") => {
              const mounted = mount(type, false);
              return startSpace(mounted.bar.getBoundingClientRect(), mounted.title);
            };
            return {
              leadingSize, trailingSize, leadingSpace, trailingSpace, leadingGlyph, trailingGlyph,
              mediumTitle: titleInset("medium"), largeTitle: titleInset("large"),
            };
          }, { form, dir, legacy });
          rows.push({ viewport, form, dir, legacy, result });
        }
      }
    }
  }

  // Changing the attribute on the last mounted element applies the new inset
  // without rebuilding its headline or requiring it to reconnect.
  const changedInset = await page.evaluate(() => {
    const host = document.querySelector("m-app-bar")!;
    const bar = host.shadowRoot!.querySelector(".mtrl-top-app-bar")!;
    const title = host.shadowRoot!.querySelector(".mtrl-top-app-bar__headline")!;
    host.removeAttribute("legacy-geometry");
    return bar.getBoundingClientRect().right - title.getBoundingClientRect().right;
  });
  assert.equal(changedInset, 16, "removing the live legacy geometry attribute");

  for (const row of rows) console.log(`${engine.name()} ${JSON.stringify(row)}`);
  const desired = { leadingSize: [48, 48], trailingSize: [48, 48], leadingSpace: 4, trailingSpace: 4,
    leadingGlyph: 16, trailingGlyph: 16, mediumTitle: 16, largeTitle: 16 };
  for (const row of rows) {
    const desktop = row.viewport === 880;
    const legacy = { leadingSize: [40, 40], trailingSize: [40, 40], leadingSpace: desktop ? 16 : 12, trailingSpace: desktop ? 16 : 12,
      leadingGlyph: desktop ? 24 : 20, trailingGlyph: desktop ? 24 : 20,
      mediumTitle: desktop ? 32 : 44, largeTitle: desktop ? 32 : 44 };
    assert.deepEqual(row.result, row.legacy ? legacy : desired, JSON.stringify(row));
  }
  console.log(`${engine.name()}: app bar geometry matches in all ${rows.length} cases`);
} finally {
  await browser.close();
}
