import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { engines, expect, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");

type SearchHost = HTMLElement & { show(): void; close(): void };

let fixture: string;

test.beforeAll(async () => {
  const searchStyles = compileString('@use "components/search";', {
    loadPaths: [resolve("src/styles")],
    logger: Logger.silent,
  }).css;
  const entry = resolve("search-fullscreen-fixture.ts");
  const bundle = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "search-fullscreen-fixture",
      setup(plugin) {
        plugin.onResolve({ filter: /search-fullscreen-fixture\.ts$/ }, () => ({ path: entry }));
        plugin.onLoad({ filter: /search-fullscreen-fixture\.ts$/ }, () => ({
          loader: "ts",
          contents: `
            import { defineSearch } from "./src/elements/search";
            import { registerStyles } from "./src/elements/styles";
            registerStyles({ search: ${JSON.stringify(searchStyles)} });
            defineSearch();
          `,
        }));
      },
    }],
  });
  assert.ok(bundle.success, String(bundle.logs));
  fixture = await bundle.outputs[0]!.text();
});

async function checkCompactGeometry(page: Page, mode: "fullscreen" | "docked") {
  await page.setViewportSize({ width: 412, height: 800 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setContent('<!doctype html><body style="margin:0"><main style="margin-inline:12px"></main></body>');
  await page.addScriptTag({ content: fixture });

  for (const dir of ["ltr", "rtl"] as const) {
    for (const variant of ["divided", "contained"] as const) {
      for (const top of [8, 40]) {
        const label = `${variant}, ${dir}, bar at ${top}px`;
        await test.step(label, async () => {
          await page.evaluate(({ dir, mode, variant, top }) => {
            document.documentElement.dir = dir;
            const stage = document.querySelector("main")!;
            stage.style.paddingTop = `${top}px`;
            stage.innerHTML = `<m-search variant="${variant}" view-mode="${mode}" full-width no-collapse-on-blur></m-search>`;
          }, { dir, mode, variant, top });
          const input = page.locator("m-search input");
          await expect(input).toHaveAttribute("aria-expanded", "false");
          // Establish the starting style before changing the view.
          await input.boundingBox();

          for (const open of [true, false]) {
            const step = `${label}, ${open ? "opening" : "closing"}`;
            const reading = await page.evaluate(open => {
              const host = document.querySelector<SearchHost>("m-search")!;
              const tree = host.shadowRoot!;
              const input = tree.querySelector("input")!;
              const header = tree.querySelector<HTMLElement>(".mtrl-search__container")!;
              const surface = tree.querySelector<HTMLElement>(".mtrl-search__surface")!;
              const geometry = () => {
                const field = input.getBoundingClientRect();
                const bar = header.getBoundingClientRect();
                return {
                  centre: field.top + field.height / 2,
                  start: document.documentElement.dir === "rtl" ? innerWidth - field.right : field.left,
                  fieldWidth: field.width,
                  height: bar.height,
                  width: bar.width,
                  radius: getComputedStyle(header).borderTopLeftRadius,
                };
              };

              // Read once at the committed state, before seeking any transition.
              if (open) host.show();
              else {
                if (tree.activeElement instanceof HTMLElement) tree.activeElement.blur();
                host.close();
              }
              const immediate = geometry();
              const transitions = [...header.getAnimations(), ...surface.getAnimations()].filter(
                (animation): animation is CSSTransition => animation instanceof CSSTransition &&
                  /^(height|border-.*-radius|padding-.+)$/.test(animation.transitionProperty),
              );
              const running = transitions.map(animation => animation.transitionProperty);
              for (const transition of transitions) transition.finish();
              return {
                immediate,
                settled: geometry(),
                running,
                position: getComputedStyle(surface).position,
                expanded: input.getAttribute("aria-expanded"),
                properties: getComputedStyle(header).transitionProperty.split(/,\s*/),
              };
            }, open);

            const height = open && mode === "fullscreen" && variant === "divided" ? 72 : 56;
            const expectedCentre = (open ? variant === "contained" ? 12 : 0 : top) + height / 2;
            expect.soft(reading.expanded, step).toBe(String(open));
            expect.soft(reading.position, step).toBe(open ? "fixed" : "static");
            expect.soft(reading.immediate.centre, step).toBeCloseTo(expectedCentre, 1);
            expect.soft(reading.immediate.height, step).toBeCloseTo(height, 1);
            expect.soft(reading.immediate, step).toEqual(reading.settled);
            expect.soft(reading.running, step).toEqual([]);
            expect.soft(reading.properties, step).toEqual(["background-color"]);
          }
        });
      }
    }
  }
}

test("full-screen search changes position and header geometry together", ({ page }) =>
  checkCompactGeometry(page, "fullscreen"));

test("docked search at 412px changes position and header geometry together", ({ page }) =>
  checkCompactGeometry(page, "docked"));

test("wide docked search keeps its geometry and colour transitions", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 800 });
  await page.setContent('<!doctype html><m-search view-mode="docked" variant="divided"></m-search>');
  await page.addScriptTag({ content: fixture });
  const header = page.locator("m-search .mtrl-search__container");
  await expect(header).toHaveCSS("transition-property", "background-color, border-radius, height");
  await page.locator("m-search").evaluate(host => (host as SearchHost).show());
  await expect(header).toHaveCSS("transition-property", "background-color, border-radius, height");
});

test("focusing a closed contained search keeps its padding motion", async ({ page, browserName }) => {
  await page.setViewportSize({ width: 412, height: 800 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setContent('<!doctype html><m-search view-mode="fullscreen" full-width no-expand-on-focus></m-search>');
  await page.addScriptTag({ content: fixture });
  const input = page.locator("m-search input");
  await input.boundingBox();
  const reading = await input.evaluate(input => {
    const surface = input.closest("dialog")!;
    const before = parseFloat(getComputedStyle(surface).paddingInlineStart);
    input.focus();
    const style = getComputedStyle(surface);
    const property = style.transitionProperty;
    const duration = parseFloat(style.transitionDuration);
    const transitions = surface.getAnimations().filter(
      animation => animation instanceof CSSTransition && animation.transitionProperty.startsWith("padding-"),
    );
    for (const transition of transitions) transition.finish();
    return {
      before, after: parseFloat(getComputedStyle(surface).paddingInlineStart),
      property, duration, count: transitions.length,
    };
  });
  expect(reading.before - reading.after).toBeCloseTo(12, 1);
  expect(reading.property).toBe("padding-inline");
  expect(reading.duration).toBeGreaterThan(0);
  // WebKit snaps this logical-padding change even with the original declaration.
  if (browserName !== "webkit") expect(reading.count).toBeGreaterThan(0);
  await expect(input).toHaveAttribute("aria-expanded", "false");
});
