/**
 * App bar edge geometry: leading and trailing action sizes, spaces and glyphs,
 * and the title inset, at two viewports, as a factory and as an element, in
 * both directions, standard, bare and wide.
 *
 * Converted from scripts/check-app-bar-geometry.ts. The script ran in Chromium,
 * or in WebKit with `--webkit` (`top-app-bar:check` runs both command lines):
 * the flag only chose the engine, so the two command lines are the two
 * projects here.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import type * as Material from "../src";
import { engines, test } from "./fixtures";

const root = resolve(import.meta.dir, "..");
const compile = (entry: string) => sass.compileString(`@use "${entry}";`, {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
let build: Awaited<ReturnType<typeof Bun.build>>;

test.beforeAll(async () => {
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
  build = await Bun.build({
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
});

type Result = {
  leadingSize: [number, number];
  trailingSize: [number, number];
  leadingSpace: number;
  trailingSpace: number;
  trailingGap: number;
  leadingGlyph: number;
  trailingGlyph: number;
  mediumTitle: number;
  largeTitle: number;
  hitCorners?: boolean;
};

engines("chromium", "webkit");

test.use({ plainChromium: true });

test.use({ contextOptions: { reducedMotion: "reduce" } });

test("app bar geometry", async ({ page, browserName }) => {
  await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body></body></html>');
  await page.addStyleTag({ content: compile("main") });
  await page.addScriptTag({ content: await build.outputs[0]!.text() });
  const rows: Array<{ viewport: number; form: string; dir: string; wide: boolean; bare: boolean; result: Result }> = [];

  for (const viewport of [880, 480]) {
    await page.setViewportSize({ width: viewport, height: 600 });
    for (const form of ["factory", "element"] as const) {
      for (const dir of ["ltr", "rtl"] as const) {
        for (const [wide, bare] of [[false, false], [false, true], [true, false]] as const) {
          const result = await page.evaluate(({ form, dir, wide, bare }) => {
            const { createAppBar, createIconButton } = (window as unknown as {
              appBarGeometry: Pick<typeof Material, "createAppBar" | "createIconButton">;
            }).appBarGeometry;
            const icon = '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4z"/></svg>';
            document.documentElement.dir = dir;
            document.body.replaceChildren();

            const nativeButton = (label: string) => {
              const button = document.createElement("button");
              button.type = "button";
              button.setAttribute("aria-label", label);
              button.innerHTML = icon;
              return button;
            };
            const mount = (type: "small" | "medium" | "large", withIcons: boolean) => {
              if (form === "factory") {
                const bar = createAppBar({ title: "Trips", type, scrollable: false, insetLayout: wide ? "wide" : undefined });
                const leading = bare ? nativeButton("Navigate") : createIconButton({ ariaLabel: "Navigate", icon }).element;
                const trailing = bare ? nativeButton("More") : createIconButton({ ariaLabel: "More", icon }).element;
                const inner = bare ? nativeButton("Search") : createIconButton({ ariaLabel: "Search", icon }).element;
                if (withIcons) bar.addLeadingElement(leading).addTrailingElement(inner).addTrailingElement(trailing);
                document.body.replaceChildren(bar.element);
                return { bar: bar.element, title: bar.getHeadlineElement(), leading, trailing, inner };
              }

              const host = document.createElement("m-app-bar");
              host.setAttribute("type", type);
              host.setAttribute("headline", "Trips");
              host.setAttribute("no-scroll", "");
              if (wide) host.setAttribute("inset-layout", "wide");
              const button = (slot: string) => {
                const edge = bare ? nativeButton(slot) : document.createElement("m-icon-button");
                edge.slot = slot;
                edge.setAttribute("aria-label", slot);
                edge.setAttribute("icon", icon);
                return edge;
              };
              const start = button("leading");
              const inner = button("trailing");
              inner.setAttribute("aria-label", "Search");
              const end = button("trailing");
              end.setAttribute("aria-label", "More");
              if (withIcons) host.append(start, inner, end);
              document.body.replaceChildren(host);
              const shadow = host.shadowRoot!;
              const bar = shadow.querySelector<HTMLElement>(".mtrl-top-app-bar")!;
              const title = shadow.querySelector<HTMLElement>(".mtrl-top-app-bar__headline")!;
              return {
                bar, title,
                leading: bare ? start : start.shadowRoot?.querySelector("button"),
                trailing: bare ? end : end.shadowRoot?.querySelector("button"),
                inner: bare ? inner : inner.shadowRoot?.querySelector("button"),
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
            const innerBox = small.inner!.getBoundingClientRect();
            const outerBox = trailing.getBoundingClientRect();
            const trailingGap = dir === "rtl" ? innerBox.left - outerBox.right : outerBox.left - innerBox.right;
            const leadingGlyph = startSpace(bar, leading.querySelector("svg")!);
            const trailingGlyph = endSpace(bar, trailing.querySelector("svg")!);
            const hitsCorners = (button: Element, left: number) => {
              const y = bar.top + (bar.height - 48) / 2;
              return [left + 1, left + 47].every(x =>
                [y + 1, y + 47].every(top => button.contains(document.elementFromPoint(x, top))));
            };
            const hitCorners = bare
              ? hitsCorners(dir === "rtl" ? trailing : leading, bar.left + 4)
                && hitsCorners(dir === "rtl" ? leading : trailing, bar.right - 52)
              : undefined;
            const titleInset = (type: "medium" | "large") => {
              const mounted = mount(type, false);
              return startSpace(mounted.bar.getBoundingClientRect(), mounted.title);
            };
            return {
              leadingSize, trailingSize, leadingSpace, trailingSpace, trailingGap, leadingGlyph, trailingGlyph,
              mediumTitle: titleInset("medium"), largeTitle: titleInset("large"),
              ...(bare ? { hitCorners } : {}),
            };
          }, { form, dir, wide, bare });
          rows.push({ viewport, form, dir, wide, bare, result });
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
    host.removeAttribute("inset-layout");
    return bar.getBoundingClientRect().right - title.getBoundingClientRect().right;
  });
  assert.equal(changedInset, 16, "removing the live wide geometry attribute");

  const iconChange = await page.evaluate(async () => {
    const afterSlotUpdate = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const host = document.createElement("m-app-bar");
    const button = document.createElement("button");
    button.slot = "leading";
    button.textContent = "Go";
    host.append(button);
    document.body.replaceChildren(host);
    await afterSlotUpdate();
    const width = () => button.getBoundingClientRect().width;
    const textWidth = width();
    button.innerHTML = '<svg width="24" height="24" aria-hidden="true"></svg>';
    await afterSlotUpdate();
    const iconWidth = width();
    button.textContent = "Go";
    await afterSlotUpdate();
    return { textWidth, iconWidth, restoredWidth: width() };
  });

  for (const row of rows) console.log(`${browserName} ${JSON.stringify(row)}`);
  const desired = { leadingSize: [48, 48], trailingSize: [48, 48], leadingSpace: 4, trailingSpace: 4, trailingGap: 0,
    leadingGlyph: 16, trailingGlyph: 16, mediumTitle: 16, largeTitle: 16 };
  for (const row of rows) {
    const desktop = row.viewport === 880;
    const wide = { leadingSize: [40, 40], trailingSize: [40, 40], leadingSpace: desktop ? 16 : 12, trailingSpace: desktop ? 16 : 12,
      trailingGap: desktop ? 8 : 4, leadingGlyph: desktop ? 24 : 20, trailingGlyph: desktop ? 24 : 20,
      mediumTitle: desktop ? 32 : 44, largeTitle: desktop ? 32 : 44 };
    const expected = row.wide ? wide : { ...desired, ...(row.bare ? { hitCorners: true } : {}) };
    assert.deepEqual(row.result, expected, JSON.stringify(row));
  }
  assert.ok(iconChange.textWidth < 48, "a slotted text button keeps its own width");
  assert.equal(iconChange.iconWidth, 48, "inserting an SVG earns the full edge target");
  assert.equal(iconChange.restoredWidth, iconChange.textWidth, "removing the SVG restores text-button sizing");
  console.log(`${browserName}: app bar geometry matches in all ${rows.length} cases`);
});
