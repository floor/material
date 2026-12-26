/**
 * The outlined select's hover state layer, light and dark, in Chromium and
 * WebKit.
 *
 * Converted from scripts/check-select-outlined-hover-layer.ts: the bundle and
 * the Sass compile run before the tests; `run` is unchanged and takes what the
 * script's launch returned. package.json runs it without --skip-missing-webkit,
 * so a missing WebKit fails, as it did there.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import type createSelect from "../src/components/select";
import type createTextField from "../src/components/text-field";
import { settle } from "../scripts/browser-settle";
import { baseStyles, componentStyles } from "../scripts/style-manifest";
import { engines, test, type Browser, type BrowserContext } from "./fixtures";

type SelectWindow = Window & {
  core: {
    createSelect: typeof createSelect;
    createTextField: typeof createTextField;
  };
  mounted?: { destroy(): void; element: HTMLElement };
};

let selectEntryDataUrl: string;
let textFieldEntryDataUrl: string;
let css: string;

test.beforeAll(async () => {
  const [selectBuilt, textFieldBuilt] = await Promise.all([
    Bun.build({
      entrypoints: [resolve("src/components/select/index.ts")],
      target: "browser",
    }),
    Bun.build({
      entrypoints: [resolve("src/components/text-field/index.ts")],
      target: "browser",
    }),
  ]);
  assert(selectBuilt.success, String(selectBuilt.logs));
  assert(textFieldBuilt.success, String(textFieldBuilt.logs));
  selectEntryDataUrl = `data:text/javascript;base64,${Buffer.from(await selectBuilt.outputs[0].text()).toString("base64")}`;
  textFieldEntryDataUrl = `data:text/javascript;base64,${Buffer.from(await textFieldBuilt.outputs[0].text()).toString("base64")}`;

  css = sass.compileString(
    [
      ...baseStyles,
      componentStyles["text-field"].source,
      componentStyles.menu.source,
      componentStyles.select.source,
    ]
      .map(s => `@use "${s}";`)
      .join("\n"),
    { loadPaths: [resolve("src/styles")], logger: sass.Logger.silent },
  ).css;
});

const parseColour = (value: string): [number, number, number, number] | null => {
  const srgb = /color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)/i.exec(value);
  if (srgb) {
    return [
      Math.round(Number(srgb[1]) * 255),
      Math.round(Number(srgb[2]) * 255),
      Math.round(Number(srgb[3]) * 255),
      srgb[4] === undefined ? 1 : Number(srgb[4]),
    ];
  }
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)/i.exec(value);
  if (!m) return null;
  return [Math.round(Number(m[1])), Math.round(Number(m[2])), Math.round(Number(m[3])), m[4] === undefined ? 1 : Number(m[4])];
};

const assertOnSurfaceHoverLayer = (
  bgImage: string,
  onSurface: string,
  label: string,
) => {
  const actual = parseColour(bgImage);
  const expectedRgb = parseColour(onSurface);
  assert(expectedRgb, `${label} failed to parse on-surface ${onSurface}`);
  assert(
    actual !== null,
    `${label} expected OnSurface 0.08 state layer, got backgroundImage=${bgImage}`,
  );
  assert.deepEqual(
    actual.slice(0, 3),
    expectedRgb.slice(0, 3),
    `${label} RGB mismatch: got ${actual.slice(0, 3)} vs expected ${expectedRgb.slice(0, 3)}`,
  );
  assert(
    Math.abs(actual[3] - 0.08) <= 0.005,
    `${label} opacity mismatch: got ${actual[3]}, expected 0.08`,
  );
};

async function run(browser: Browser | BrowserContext, engine: string) {
  const page = await browser.newPage();
  await page.setViewportSize({ width: 800, height: 600 });
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setContent(`<!doctype html><html data-theme="baseline" data-theme-mode="light"><body style="padding:32px"></body></html>`);
    await page.addStyleTag({ content: css });
    await page.evaluate(async ([selUrl, tfUrl]) => {
      (window as unknown as SelectWindow).core = {
        createSelect: (await import(selUrl)).default,
        createTextField: (await import(tfUrl)).default,
      };
    }, [selectEntryDataUrl, textFieldEntryDataUrl] as const);

    const mount = async (kind: "select" | "text-field", cfg: Record<string, unknown>) => {
      await page.mouse.move(0, 0);
      await page.evaluate(([k, config]) => {
        const w = window as unknown as SelectWindow;
        w.mounted?.destroy();
        document.body.replaceChildren();
        w.mounted = k === "select"
          ? w.core.createSelect({
            variant: "outlined",
            label: "Country",
            supportingText: "Choose one",
            options: [{ id: "a", text: "Alpha" }, { id: "b", text: "Beta" }],
            ...config,
          } as Parameters<typeof createSelect>[0])
          : w.core.createTextField({
            variant: "outlined",
            label: "Country",
            supportingText: "Choose one",
            ...config,
          } as Parameters<typeof createTextField>[0]);
        document.body.append(w.mounted.element);
      }, [kind, cfg] as const);
    };

    const readLayer = () =>
      page.evaluate(() => {
        const probeColor = (expr: string) => {
          const probe = document.createElement("span");
          probe.style.color = expr;
          document.body.append(probe);
          const color = getComputedStyle(probe).color;
          probe.remove();
          return color;
        };
        const root = document.querySelector(".mtrl-text-field")!;
        const input = root.querySelector(".mtrl-text-field__input")!;
        const label = root.querySelector(".mtrl-text-field__label")!;
        const outlineVar = getComputedStyle(root).getPropertyValue("--mtrl-text-field-outline-color").trim();
        return {
          bgImage: getComputedStyle(input).backgroundImage,
          labelColor: getComputedStyle(label).color,
          outlineColor: outlineVar ? probeColor(outlineVar) : "",
          onSurface: probeColor("var(--mtrl-sys-color-on-surface)"),
          errorColor: probeColor("var(--mtrl-sys-color-error)"),
          onErrorContainer: probeColor("var(--mtrl-sys-color-on-error-container)"),
        };
      });

    for (const mode of ["light", "dark"] as const) {
      await page.evaluate(m => document.documentElement.setAttribute("data-theme-mode", m), mode);

      for (const kind of ["select", "text-field"] as const) {
        const prefix = `${engine} ${mode} ${kind} outlined`;

        // Rest: no state layer
        await mount(kind, {});
        await settle(page, { target: ".mtrl-text-field" });
        const rest = await readLayer();
        assert.equal(rest.bgImage, "none", `${prefix} rest should have no hover state layer, got ${rest.bgImage}`);

        // Normal hover: OnSurface at 0.08
        await mount(kind, {});
        await page.locator(".mtrl-text-field__field").hover();
        await settle(page, { target: ".mtrl-text-field" });
        const hovered = await readLayer();
        assertOnSurfaceHoverLayer(hovered.bgImage, hovered.onSurface, `${prefix} hover`);

        // Error hover (#2311): OnSurface at 0.08 while keeping on-error-container label and outline
        await mount(kind, { error: true });
        await page.locator(".mtrl-text-field__field").hover();
        await settle(page, { target: ".mtrl-text-field" });
        const errorHover = await readLayer();
        assertOnSurfaceHoverLayer(errorHover.bgImage, errorHover.onSurface, `${prefix} error hover`);
        assert.equal(
          errorHover.labelColor,
          errorHover.onErrorContainer,
          `${prefix} error hover label should stay on-error-container (${errorHover.onErrorContainer}), got ${errorHover.labelColor}`,
        );
        assert.equal(
          errorHover.outlineColor,
          errorHover.onErrorContainer,
          `${prefix} error hover outline should stay on-error-container (${errorHover.onErrorContainer}), got ${errorHover.outlineColor}`,
        );

        // Focused + hovered: no hover state layer
        await mount(kind, {});
        await page.locator(".mtrl-text-field__input").focus();
        await page.locator(".mtrl-text-field__field").hover();
        await settle(page, { target: ".mtrl-text-field" });
        const focusedHover = await readLayer();
        assert.equal(focusedHover.bgImage, "none", `${prefix} focused+hover should not paint hover layer, got ${focusedHover.bgImage}`);

        // Error + focused + hovered: no hover state layer
        await mount(kind, { error: true });
        await page.locator(".mtrl-text-field__input").focus();
        await page.locator(".mtrl-text-field__field").hover();
        await settle(page, { target: ".mtrl-text-field" });
        const errorFocusedHover = await readLayer();
        assert.equal(errorFocusedHover.bgImage, "none", `${prefix} error focused+hover should not paint hover layer, got ${errorFocusedHover.bgImage}`);

        // Disabled: no hover state layer
        await mount(kind, { disabled: true });
        await settle(page, { target: ".mtrl-text-field" });
        const disabled = await readLayer();
        assert.equal(disabled.bgImage, "none", `${prefix} disabled should not paint hover layer, got ${disabled.bgImage}`);
      }
    }
  } finally {
    await page.close();
  }
}

engines("chromium", "webkit");

test("select outlined hover layer", async ({ launch, browserName }) => {
  const browser = await launch();
  await run(browser, browserName);
});
