/**
 * Hit-test dense drawer destinations and their sibling section toggles.
 *
 * Converted from scripts/check-drawer-dense-section-target.ts.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { settle } from "../scripts/browser-settle";
import { engines, test, type BrowserContext } from "./fixtures";

engines("chromium", "webkit");

test.use({
  contextOptions: {
    viewport: { width: 900, height: 640 },
    reducedMotion: "reduce",
  },
});

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string => compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
}).css;
const entry = "drawer-dense-section-target-entry.ts";

type Surface = "factory" | "element";
type Fixture = Window & { mountDenseDrawer(surface: Surface): void };

let css: string;
let client: string;

test.beforeAll(async () => {
  const sheets = { drawer: compile("components/drawer"), ripple: compile("utilities/ripple") };
  css = [compile("themes/baseline"), sheets.drawer, sheets.ripple].join("\n");
  const bundle = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "drawer-dense-section-target-fixture",
      setup(build) {
        build.onResolve({ filter: /^drawer-dense-section-target-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
        build.onLoad({ filter: /drawer-dense-section-target-entry\.ts$/ }, () => ({
          contents: `
            import { createNavigationDrawer } from "./src/components/drawer";
            import { defineNavigationDrawer } from "./src/elements/navigation-drawer";
            import { registerStyles } from "./src/elements/styles";

            registerStyles(${JSON.stringify(sheets)});
            defineNavigationDrawer();
            // Keep the 48px bands clear of adjacent rows.
            const divider = { type: "divider" };
            window.mountDenseDrawer = surface => {
              const fixture = document.querySelector("#fixture");
              if (surface === "factory") {
                const drawer = createNavigationDrawer({ open: true, dense: true, items: [
                  divider, { id: "plain", label: "Overview" }, divider,
                  { id: "selectable", label: "Architecture", selectable: true,
                    items: [{ id: "architecture-child", label: "Components" }] },
                  divider,
                  { id: "href", label: "Frameworks", href: "#frameworks",
                    items: [{ id: "frameworks-child", label: "React" }] },
                  divider,
                  { id: "header", label: "Resources", items: [{ id: "resource-child", label: "Guides" }] },
                  divider,
                ] });
                fixture.append(drawer.element);
                return;
              }
              const drawer = document.createElement("m-navigation-drawer");
              drawer.setAttribute("open", "");
              drawer.setAttribute("dense", "");
              drawer.innerHTML = \`
                <m-navigation-drawer-item type="divider"></m-navigation-drawer-item>
                <m-navigation-drawer-item value="plain">Overview</m-navigation-drawer-item>
                <m-navigation-drawer-item type="divider"></m-navigation-drawer-item>
                <m-navigation-drawer-item value="selectable" label="Architecture" selectable>
                  <m-navigation-drawer-item value="architecture-child">Components</m-navigation-drawer-item>
                </m-navigation-drawer-item>
                <m-navigation-drawer-item type="divider"></m-navigation-drawer-item>
                <m-navigation-drawer-item value="href" label="Frameworks" href="#frameworks">
                  <m-navigation-drawer-item value="frameworks-child">React</m-navigation-drawer-item>
                </m-navigation-drawer-item>
                <m-navigation-drawer-item type="divider"></m-navigation-drawer-item>
                <m-navigation-drawer-item value="header" label="Resources">
                  <m-navigation-drawer-item value="resource-child">Guides</m-navigation-drawer-item>
                </m-navigation-drawer-item>
                <m-navigation-drawer-item type="divider"></m-navigation-drawer-item>\`;
              fixture.append(drawer);
            };
          `,
          loader: "ts",
        }));
      },
    }],
  });
  assert.ok(bundle.success, String(bundle.logs));
  client = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
});

const check = async (context: BrowserContext, engine: string, failures: string[]) => {
  for (const surface of ["factory", "element"] as const) {
    for (const dir of ["ltr", "rtl"] as const) {
      const page = await context.newPage();
      const pageErrors: Error[] = [];
      page.on("pageerror", error => pageErrors.push(error));
      try {
        page.setDefaultTimeout(5000);
        await page.setContent(`<!doctype html><html lang="en" dir="${dir}" data-theme="baseline">
          <meta charset="utf-8"><body style="margin:0">
          <main id="fixture" style="position:relative;height:560px"></main></body></html>`);
        await page.addStyleTag({ content: css });
        await page.addScriptTag({ content: client });
        await page.evaluate(surface => (window as unknown as Fixture).mountDenseDrawer(surface), surface);
        const item = (id: string) => page.locator(`.mtrl-drawer__item[data-id="${id}"]`);
        await item("href").waitFor();
        await settle(page);

        for (const id of ["plain", "selectable", "href"] as const) {
          const label = `${engine} ${surface} ${dir} ${id}`;
          const reading = await item(id).evaluate((row, id) => {
            const root = row.getRootNode() as Document | ShadowRoot;
            const rect = row.getBoundingClientRect();
            const text = row.querySelector(".mtrl-drawer__item-label")!.getBoundingClientRect();
            const toggle = row.parentElement!.querySelector(`.mtrl-drawer__item-toggle[data-id="${id}"]`);
            const toggleBox = toggle?.getBoundingClientRect();
            const bandTop = rect.top + rect.height / 2 - 24;
            const hit = (x: number, y: number) => root.elementFromPoint(x, y);
            let labelHits = 0;
            let lostToggleHits = 0;
            let labelOutsetHitsInToggleLane = 0;

            for (let dy = 0.5; dy < 48; dy++) {
              const y = bandTop + dy;
              if (row.contains(hit(text.left + text.width / 2, y))) labelHits++;
              if (!toggle || !toggleBox) continue;
              const insideToggleHeight = y >= toggleBox.top && y < toggleBox.bottom;
              // The toggle's horizontal touch target is 48px even when its
              // button is smaller. Its lane must stay clear of the label outset.
              for (let dx = -23.5; dx < 24; dx++) {
                const target = hit(toggleBox.left + toggleBox.width / 2 + dx, y);
                if (insideToggleHeight && !toggle.contains(target)) lostToggleHits++;
                if (!insideToggleHeight && row.contains(target)) labelOutsetHitsInToggleLane++;
              }
            }
            return {
              height: rect.height, labelHits, toggleHeight: toggleBox?.height,
              lostToggleHits, labelOutsetHitsInToggleLane, after: getComputedStyle(row, "::after").content,
            };
          }, id);
          console.log(`${label}: row ${reading.height}px, label ${reading.labelHits}/48 samples (::after ${reading.after})`);
          if (reading.height !== 36) failures.push(`${label}: expected a 36px dense row, measured ${reading.height}px`);
          if (reading.labelHits !== 48) failures.push(`${label}: expected all 48 label samples to hit, got ${reading.labelHits}`);
          if (id !== "plain" && !reading.toggleHeight) failures.push(`${label}: no toggle target`);
          if (reading.lostToggleHits || reading.labelOutsetHitsInToggleLane) {
            failures.push(`${label}: ${reading.lostToggleHits} lost toggle hits and ${reading.labelOutsetHitsInToggleLane} label hits in the toggle lane`);
          }
        }
        const header = await item("header").evaluate(row => ({
          height: row.getBoundingClientRect().height,
          after: getComputedStyle(row, "::after").content,
        }));
        assert.deepEqual(header, { height: 36, after: "none" }, `${engine} ${surface} ${dir}: header keeps its dense row and hit area`);

        const removedDivider = await item("href").evaluate(row => {
          const divider = row.closest(".mtrl-drawer__group")?.previousElementSibling;
          if (!divider?.classList.contains("mtrl-drawer__divider")) return false;
          divider.remove();
          return true;
        });
        assert(removedDivider, "the adjacency fixture has a divider to remove");
        await settle(page);
        for (const id of ["selectable", "href"] as const) {
          const reading = await item(id).evaluate(row => {
            const root = row.getRootNode() as Document | ShadowRoot;
            const rect = row.getBoundingClientRect();
            const text = row.querySelector(".mtrl-drawer__item-label")!.getBoundingClientRect();
            const x = text.left + text.width / 2;
            let bandHits = 0;
            let fractionalHits = 0;
            let paintedHits = 0;
            // Use whole CSS-pixel coordinates so a query on the last pixel
            // of a row does not straddle the shared edge.
            for (let dy = -24; dy < 24; dy++) {
              const y = rect.top + rect.height / 2 + dy;
              if (row.contains(root.elementFromPoint(x, y + 0.5))) fractionalHits++;
              if (!row.contains(root.elementFromPoint(x, y))) continue;
              bandHits++;
              if (y >= rect.top && y < rect.bottom) paintedHits++;
            }
            return { bandHits, fractionalHits, paintedHits };
          });
          const label = `${engine} ${surface} ${dir} adjacent ${id}`;
          console.log(`${label}: ${reading.paintedHits}/36 painted samples, ${reading.bandHits}/48 band samples, ${reading.fractionalHits}/48 fractional samples`);
          if (reading.paintedHits !== 36 || reading.bandHits !== 42 || reading.fractionalHits < 41) {
            failures.push(`${label}: expected 36 painted hits and the 6 clear pixels of the extension`);
          }
        }
        assert.deepEqual(pageErrors, []);
      } finally { await page.close(); }
    }
  }
};

test("dense drawer section target", async ({ context, browserName }) => {
  const failures: string[] = [];
  await check(context, browserName, failures);
  assert.equal(failures.length, 0, `Drawer dense target failures:\n${failures.join("\n")}`);
  console.log("Dense drawer section target check passed in Chromium and WebKit.");
});
