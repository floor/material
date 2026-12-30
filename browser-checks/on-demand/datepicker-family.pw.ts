// scripts/check-datepicker-family.ts
// Verifies the date-picker conformance family fixes (#1068, #1070, #1072, #1075)
// and #1071 target/paint retention in Chromium and WebKit, LTR and CSS-RTL.
//
// Converted from scripts/check-datepicker-family.ts: its loop over Chromium and
// WebKit is the project; it opened a page with options per direction, so it
// takes launchBrowser (the script called chromium.launch()). No package.json
// line runs the script: the engines are its bare command's.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { engines, test, type Browser, type Page } from "../fixtures";

const repoRoot = resolve(import.meta.dir, "../..");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, { loadPaths: [resolve(repoRoot, "src/styles")], style: "expanded" }).css;
let css: string;
let js: string;

const at = (path: string): string => JSON.stringify(resolve(repoRoot, path));

test.beforeAll(async () => {
  css = [
    compile("base/reset"),
    compile("themes/baseline"),
    // Ripple waves must stay out of hit testing when the mode toggle is pressed again.
    compile("utilities/ripple"),
    compile("components/button"),
    compile("components/datepicker"),
  ].join("\n");

  const bundle = await Bun.build({
    entrypoints: ["datepicker-family-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^datepicker-family-entry\.ts$/ }, () => ({
          path: resolve(repoRoot, "datepicker-family-entry.ts"),
        }));
        build.onLoad({ filter: /datepicker-family-entry\.ts$/ }, () => ({
          contents: `import createDatePicker from ${at("src/components/datepicker/index.ts")}; (window as unknown as { createDatePicker: typeof createDatePicker }).createDatePicker = createDatePicker;`,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

type FixtureWindow = Window & {
  createDatePicker: (config: Record<string, unknown>) => { element: HTMLElement; open(): void };
};

const failures: string[] = [];
let checks = 0;
const expectEq = (label: string, actual: unknown, expected: unknown): void => {
  checks++;
  if (actual !== expected) failures.push(`${label}: got ${String(actual)}, want ${String(expected)}`);
};

const settle = (page: Page) =>
  page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

engines("chromium", "webkit");

test("date picker family", async ({ launchBrowser, browserName }) => {
  const browser: Browser = await launchBrowser();
  try {
    for (const dir of ["ltr", "rtl"] as const) {
      const page = await browser.newPage({ viewport: { width: 900, height: 800 }, reducedMotion: "reduce" });
      const rtlStyle = dir === "rtl" ? `<style>#mount { direction: rtl; }</style>` : "";
      await page.setContent(`<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8">${rtlStyle}</head><body><div id="mount"></div></body></html>`);
      await page.addStyleTag({ content: css });
      await page.addScriptTag({ content: js });

      const tag = `${browserName}/${dir}`;

      // #1068: Unselected pressed state-layer = on-surface-variant @ 10% (docked & modal),
      // selected pressed state-layer = on-primary @ 10%.
      for (const variant of ["docked", "modal"] as const) {
        await page.evaluate((v) => {
          const mount = document.getElementById("mount")!;
          mount.replaceChildren();
          const picker = (window as unknown as FixtureWindow).createDatePicker({
            variant: v, selectionMode: "single", initialView: "day",
            value: new Date(2026, 5, 10), locale: "en-US", animate: false,
          });
          mount.append(picker.element);
          picker.open();
        }, variant);
        await settle(page);

        const daySel = ".mtrl-datepicker__calendar[open] .mtrl-datepicker__days:not([inert]) [data-date]:not([disabled],[aria-current],.mtrl-datepicker__day--selected,.mtrl-datepicker__day--outside)";
        const box = await page.locator(daySel).first().boundingBox();
        assert(box, `${tag}/${variant}: unselected day box missing`);
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await settle(page);

        const m = await page.evaluate((sel) => {
          const el = document.querySelector(sel)!;
          const probe = (expr: string) => {
            const d = document.createElement("div");
            d.style.backgroundColor = expr;
            document.body.append(d);
            const v = getComputedStyle(d).backgroundColor;
            d.remove();
            return v;
          };
          return {
            active: el.matches(":active"),
            actual: getComputedStyle(el, "::after").backgroundColor,
            want: probe("color-mix(in srgb, var(--mtrl-sys-color-on-surface-variant) 10%, transparent)"),
          };
        }, daySel);
        await page.mouse.up();

        expectEq(`${tag}/#1068/${variant}/active`, m.active, true);
        expectEq(`${tag}/#1068/${variant}/pressed-layer`, m.actual, m.want);

        // #1071 retention on modal: 48x48 hit target + 40x40 ::before & ::after.
        if (variant === "modal") {
          const d = await page.evaluate((sel) => {
            const el = document.querySelector(sel)!;
            const r = el.getBoundingClientRect();
            const b = getComputedStyle(el, "::before");
            const a = getComputedStyle(el, "::after");
            return {
              w: Math.round(r.width), h: Math.round(r.height),
              bw: b.width, bh: b.height, aw: a.width, ah: a.height,
            };
          }, daySel);
          expectEq(`${tag}/#1071/hit-width`, d.w, 48);
          expectEq(`${tag}/#1071/hit-height`, d.h, 48);
          expectEq(`${tag}/#1071/painted-width`, d.bw, "40px");
          expectEq(`${tag}/#1071/painted-height`, d.bh, "40px");
          expectEq(`${tag}/#1071/layer-width`, d.aw, "40px");
          expectEq(`${tag}/#1071/layer-height`, d.ah, "40px");
        }
      }

      // #1070: Modal input container = 328x512px, header width = 328px; also toggle calendar <-> input.
      await page.evaluate(() => {
        const mount = document.getElementById("mount")!;
        mount.replaceChildren();
        const picker = (window as unknown as FixtureWindow).createDatePicker({
          variant: "modal-input", selectionMode: "single", initialView: "day",
          value: new Date(2026, 5, 10), locale: "en-US", animate: false,
        });
        mount.append(picker.element);
        picker.open();
      });
      await settle(page);
      const inp = await page.evaluate(() => {
        const s = document.querySelector(".mtrl-datepicker__calendar[open]")!.getBoundingClientRect();
        const h = document.querySelector(".mtrl-datepicker__calendar[open] .mtrl-datepicker__modal-header")!.getBoundingClientRect();
        return { w: Math.round(s.width), h: Math.round(s.height), hw: Math.round(h.width) };
      });
      expectEq(`${tag}/#1070/input-width`, inp.w, 328);
      expectEq(`${tag}/#1070/input-height`, inp.h, 512);
      expectEq(`${tag}/#1070/input-header-width`, inp.hw, 328);

      // Toggle modal-input -> calendar -> modal-input to confirm --input class syncs.
      await page.click(".mtrl-datepicker__calendar[open] [data-action='toggle-mode']");
      await settle(page);
      const toggledCal = await page.evaluate(() => Math.round(document.querySelector(".mtrl-datepicker__calendar[open]")!.getBoundingClientRect().width));
      expectEq(`${tag}/#1070/toggled-to-calendar-width`, toggledCal, 360);
      await page.click(".mtrl-datepicker__calendar[open] [data-action='toggle-mode']");
      await settle(page);
      const toggledBack = await page.evaluate(() => {
        const s = document.querySelector(".mtrl-datepicker__calendar[open]")!.getBoundingClientRect();
        return { w: Math.round(s.width), h: Math.round(s.height) };
      });
      expectEq(`${tag}/#1070/toggled-back-input-width`, toggledBack.w, 328);
      expectEq(`${tag}/#1070/toggled-back-input-height`, toggledBack.h, 512);

      // #1072: Modal range header height = 128px with 2-line wrapped headline.
      await page.evaluate(() => {
        const mount = document.getElementById("mount")!;
        mount.replaceChildren();
        const picker = (window as unknown as FixtureWindow).createDatePicker({
          variant: "modal", selectionMode: "range", initialView: "day",
          value: [new Date(2026, 5, 10), new Date(2026, 5, 16)], locale: "en-US", animate: false,
        });
        mount.append(picker.element);
        picker.open();
      });
      await settle(page);
      const rh = await page.evaluate(() => Math.round(document.querySelector(".mtrl-datepicker__calendar[open] .mtrl-datepicker__modal-header")!.getBoundingClientRect().height));
      expectEq(`${tag}/#1072/range-header-height`, rh, 128);

      // #1075: Docked month & year menu unselected label = on-surface; selected label & leading <svg> icon = on-surface.
      for (const view of ["month", "year"] as const) {
        await page.evaluate((v) => {
          const mount = document.getElementById("mount")!;
          mount.replaceChildren();
          const picker = (window as unknown as FixtureWindow).createDatePicker({
            variant: "docked", selectionMode: "single", initialView: v,
            value: new Date(2026, 5, 10), locale: "en-US", animate: false,
          });
          mount.append(picker.element);
          picker.open();
        }, view);
        await settle(page);
        // Read the rest state with the pointer clear and focus taken off the open row.
        await page.mouse.move(890, 790);
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        const menu = await page.evaluate((v) => {
          const unsel = document.querySelector(`.mtrl-datepicker__calendar[open] .mtrl-datepicker__${v}[aria-pressed='false']`)!;
          const sel = document.querySelector(`.mtrl-datepicker__calendar[open] .mtrl-datepicker__${v}[aria-pressed='true']`)!;
          const icon = sel.querySelector("svg")!;
          const d = document.createElement("div");
          d.style.color = "var(--mtrl-sys-color-on-surface)";
          document.body.append(d);
          const onSurface = getComputedStyle(d).color;
          d.remove();
          return {
            unselColor: getComputedStyle(unsel).color,
            selColor: getComputedStyle(sel).color,
            iconColor: getComputedStyle(icon).color,
            iconWidth: getComputedStyle(icon).width,
            onSurface,
          };
        }, view);
        expectEq(`${tag}/#1075/${view}/unselected-label`, menu.unselColor, menu.onSurface);
        expectEq(`${tag}/#1075/${view}/selected-label`, menu.selColor, menu.onSurface);
        expectEq(`${tag}/#1075/${view}/selected-icon-color`, menu.iconColor, menu.onSurface);
        expectEq(`${tag}/#1075/${view}/selected-icon-width`, menu.iconWidth, "24px");
      }

      await page.close();
    }
  } finally {
    await browser.close();
  }

  console.log(`check-datepicker-family: ${checks - failures.length}/${checks} passed`);
  if (failures.length) {
    throw new Error(failures.join("\n"));
  }
});
