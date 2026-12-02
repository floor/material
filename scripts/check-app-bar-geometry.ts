import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium, webkit } from "playwright";
import * as sass from "sass";
import type * as Material from "../src";
import { settle } from "./browser-settle";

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
  const rows: Array<{ viewport: number; form: string; dir: string; wide: boolean; result: Result }> = [];

  for (const viewport of [880, 480]) {
    await page.setViewportSize({ width: viewport, height: 600 });
    for (const form of ["factory", "element"] as const) {
      for (const dir of ["ltr", "rtl"] as const) {
        for (const wide of [false, true]) {
          const result = await page.evaluate(({ form, dir, wide }) => {
            const { createAppBar, createIconButton } = (window as unknown as {
              appBarGeometry: Pick<typeof Material, "createAppBar" | "createIconButton">;
            }).appBarGeometry;
            const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4z"/></svg>';
            document.documentElement.dir = dir;
            document.body.replaceChildren();

            const mount = (type: "small" | "medium" | "large", withIcons: boolean) => {
              if (form === "factory") {
                const bar = createAppBar({ title: "Trips", type, scrollable: false, insetLayout: wide ? "wide" : undefined });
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
              if (wide) host.setAttribute("inset-layout", "wide");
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
          }, { form, dir, wide });
          rows.push({ viewport, form, dir, wide, result });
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

  for (const row of rows) console.log(`${engine.name()} ${JSON.stringify(row)}`);
  const desired = { leadingSize: [48, 48], trailingSize: [48, 48], leadingSpace: 4, trailingSpace: 4,
    leadingGlyph: 16, trailingGlyph: 16, mediumTitle: 16, largeTitle: 16 };
  for (const row of rows) {
    const desktop = row.viewport === 880;
    const wide = { leadingSize: [40, 40], trailingSize: [40, 40], leadingSpace: desktop ? 16 : 12, trailingSpace: desktop ? 16 : 12,
      leadingGlyph: desktop ? 24 : 20, trailingGlyph: desktop ? 24 : 20,
      mediumTitle: desktop ? 32 : 44, largeTitle: desktop ? 32 : 44 };
    assert.deepEqual(row.result, row.wide ? wide : desired, JSON.stringify(row));
  }
  console.log(`${engine.name()}: app bar geometry matches in all ${rows.length} cases`);

  const pictures = process.argv.find(arg => arg.startsWith("--pictures="))?.slice("--pictures=".length);
  if (pictures) await mkdir(pictures, { recursive: true });
  const failures: string[] = [];
  for (const viewport of [880, 480]) {
    await page.setViewportSize({ width: viewport, height: 600 });
    for (const form of ["factory", "element"] as const) {
      await page.evaluate(form => {
        document.documentElement.dir = "ltr";
        const leading = document.createElement("button");
        leading.type = "button";
        leading.setAttribute("aria-label", "Back");
        // Give the fixture the same target in both engines so this measures the wrapper gap.
        leading.style.cssText = "display:inline-grid;place-items:center;width:48px;height:48px;margin:0;padding:0;";
        leading.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.42-1.41L7.83 13H20z"/></svg>';
        if (form === "factory") {
          const { createAppBar } = (window as unknown as {
            appBarGeometry: Pick<typeof Material, "createAppBar">;
          }).appBarGeometry;
          const bar = createAppBar({ title: "Trips", scrollable: false });
          bar.addLeadingElement(leading);
          document.body.replaceChildren(bar.element);
        } else {
          const host = document.createElement("m-app-bar");
          host.setAttribute("headline", "Trips");
          host.setAttribute("no-scroll", "");
          leading.slot = "leading";
          host.append(leading);
          document.body.replaceChildren(host);
        }
      }, form);

      for (const [phase, dir] of [["initial", "ltr"], ["switched", "rtl"], ["restored", "ltr"]] as const) {
        await page.evaluate(dir => { document.documentElement.dir = dir; }, dir);
        await settle(page);
        const reading = await page.evaluate(() => {
          const host = document.querySelector("m-app-bar");
          const bar = (host?.shadowRoot ?? document).querySelector(".mtrl-top-app-bar")!;
          const button = document.querySelector<HTMLButtonElement>('button[aria-label="Back"]')!;
          const glyph = button.querySelector("svg")!;
          const wrapper = getComputedStyle(bar.querySelector(".mtrl-top-app-bar__leading")!);
          const outer = bar.getBoundingClientRect();
          const target = button.getBoundingClientRect();
          const glyphBox = glyph.getBoundingClientRect();
          const rtl = getComputedStyle(bar).direction === "rtl";
          const start = (box: DOMRect) => rtl ? outer.right - box.right : box.left - outer.left;
          return {
            dir: rtl ? "rtl" : "ltr",
            target: start(target),
            glyph: start(glyphBox),
            size: [target.width, target.height],
            margin: [wrapper.marginLeft, wrapper.marginRight],
          };
        });
        if (pictures && form === "element") {
          await page.locator("m-app-bar .mtrl-top-app-bar").screenshot({
            path: resolve(pictures, `${engine.name()}-${viewport}-${phase}.png`),
          });
        }
        const label = `${engine.name()} live direction ${viewport}px ${form} ${phase}`;
        console.log(`${label}: ${JSON.stringify(reading)}`);
        if (reading.dir !== dir || reading.target !== 4 || reading.glyph !== 16 || reading.size.some(size => size !== 48)) {
          failures.push(`${label}: expected ${dir}, 4px target inset, 16px glyph inset and a 48 × 48px target`);
        }
      }
    }
  }
  assert.deepEqual(failures, [], "Live direction switch geometry");
  console.log(`${engine.name()}: bare leading buttons keep their insets through live direction switches.`);

} finally {
  await browser.close();
}
