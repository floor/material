/**
 * The outlined select's hover state layer, light and dark, in Chromium, Firefox,
 * and WebKit.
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
  core: { createSelect: typeof createSelect; createTextField: typeof createTextField };
  control?: ReturnType<typeof createSelect> | ReturnType<typeof createTextField>;
};

type HoverFixture = {
  error?: boolean;
  disabled?: boolean;
  variant?: "baseline";
};

let selectUrl: string;
let textFieldUrl: string;
let css: string;

test.beforeAll(async () => {
  const bundle = async (component: string) => {
    const built = await Bun.build({
      entrypoints: [resolve(`src/components/${component}/index.ts`)],
      target: "browser",
    });
    assert(built.success, String(built.logs));
    return `data:text/javascript;base64,${Buffer.from(await built.outputs[0].text()).toString("base64")}`;
  };
  [selectUrl, textFieldUrl] = await Promise.all([bundle("select"), bundle("text-field")]);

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

async function run(browser: Browser | BrowserContext, engine: string) {
  const page = await browser.newPage();
  await page.setViewportSize({ width: 800, height: 600 });
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setContent(`<!doctype html><html data-theme="baseline" data-theme-mode="light"><body style="padding:32px"></body></html>`);
    await page.addStyleTag({ content: css });
    await page.evaluate(async ([select, textField]) => {
      (window as unknown as SelectWindow).core = {
        createSelect: (await import(select)).default,
        createTextField: (await import(textField)).default,
      };
    }, [selectUrl, textFieldUrl]);

    const mount = async (cfg: HoverFixture, kind: "select" | "text-field" = "select") => {
      await page.mouse.move(0, 0);
      await page.evaluate(({ config, kind }) => {
        const w = window as unknown as SelectWindow;
        w.control?.destroy();
        const field = { variant: "outlined", label: "Country", supportingText: "Choose one" } as const;
        w.control = kind === "select" ? w.core.createSelect({
          ...field,
          options: [{ id: "a", text: "Alpha" }, { id: "b", text: "Beta" }],
          ...config,
        }) : w.core.createTextField({ ...field, error: config?.error });
        document.body.replaceChildren(w.control.element);
      }, { config: cfg, kind });
    };

    const readLayer = () =>
      page.evaluate(() => {
        const probe = document.createElement("span");
        probe.style.color = "var(--mtrl-sys-color-on-surface)";
        document.body.append(probe);
        const onSurface = getComputedStyle(probe).color;
        probe.remove();
        const input = document.querySelector(".mtrl-text-field__input")!;
        const style = getComputedStyle(input);
        return {
          bgImage: style.backgroundImage,
          onSurface,
          outlinedErrorLayer: style.getPropertyValue("--mtrl-text-field-outlined-error-hover-layer").trim(),
        };
      });

    for (const mode of ["light", "dark"] as const) {
      await page.evaluate(m => document.documentElement.setAttribute("data-theme-mode", m), mode);

      // Rest: no state layer
      await mount({});
      await settle(page, { target: ".mtrl-select" });
      const rest = await readLayer();
      assert.equal(rest.bgImage, "none", `${engine} ${mode} outlined rest should have no hover state layer, got ${rest.bgImage}`);

      // Normal hover: TextField Expressive outlined draws OnSurface at 0.08.
      // Only outlined select also uses OnSurface 0.08 in error hover (md.comp.outlined-select.text-field.error.hover.
      // state-layer.color = on-surface, opacity 0.08, pinned catalogue).
      await mount({});
      await page.locator(".mtrl-select .mtrl-text-field__field").hover();
      await settle(page, { target: ".mtrl-select" });
      const hovered = await readLayer();
      const actual = parseColour(hovered.bgImage);
      const expectedRgb = parseColour(hovered.onSurface);
      assert(expectedRgb, `${engine} ${mode} failed to parse on-surface ${hovered.onSurface}`);
      assert(
        actual !== null,
        `${engine} ${mode} outlined hover expected OnSurface 0.08 state layer, got backgroundImage=${hovered.bgImage}`,
      );
      assert.deepEqual(
        actual.slice(0, 3),
        expectedRgb.slice(0, 3),
        `${engine} ${mode} outlined hover RGB mismatch: got ${actual.slice(0, 3)} vs expected ${expectedRgb.slice(0, 3)}`,
      );
      assert(
        Math.abs(actual[3] - 0.08) <= 0.005,
        `${engine} ${mode} outlined hover opacity mismatch: got ${actual[3]}, expected 0.08`,
      );

      await mount({ error: true });
      await page.locator(".mtrl-select .mtrl-text-field__field").hover();
      await settle(page, { target: ".mtrl-select" });
      const errorHover = await readLayer();
      const errorActual = parseColour(errorHover.bgImage);
      assert(
        errorActual !== null,
        `${engine} ${mode} outlined error hover expected OnSurface 0.08 state layer, got backgroundImage=${errorHover.bgImage}`,
      );
      assert.deepEqual(
        errorActual.slice(0, 3),
        parseColour(errorHover.onSurface)!.slice(0, 3),
        `${engine} ${mode} outlined error hover RGB mismatch: got ${errorActual.slice(0, 3)} vs expected ${parseColour(errorHover.onSurface)!.slice(0, 3)}`,
      );
      assert(
        Math.abs(errorActual[3] - 0.08) <= 0.005,
        `${engine} ${mode} outlined error hover opacity mismatch: got ${errorActual[3]}, expected 0.08`,
      );

      await mount({ error: true }, "text-field");
      await page.locator(".mtrl-text-field__field").hover();
      await settle(page, { target: ".mtrl-text-field" });
      const plainErrorHover = await readLayer();
      assert.equal(plainErrorHover.bgImage, "none", `${engine} ${mode} plain outlined text field error hover`);

      await mount({ variant: "baseline", error: true });
      await page.locator(".mtrl-select .mtrl-text-field__field").hover();
      await settle(page, { target: ".mtrl-select" });
      const baselineErrorHover = await readLayer();
      assert.equal(baselineErrorHover.outlinedErrorLayer, "", `${engine} ${mode} baseline must opt out of the outlined layer`);

      // Focused + hovered: no hover state layer
      await mount({});
      await page.locator(".mtrl-select .mtrl-text-field__input").focus();
      await page.locator(".mtrl-select .mtrl-text-field__field").hover();
      await settle(page, { target: ".mtrl-select" });
      const focusedHover = await readLayer();
      assert.equal(focusedHover.bgImage, "none", `${engine} ${mode} outlined focused+hover should not paint hover layer, got ${focusedHover.bgImage}`);

      // Disabled: no hover state layer
      await mount({ disabled: true });
      await settle(page, { target: ".mtrl-select" });
      const disabled = await readLayer();
      assert.equal(disabled.bgImage, "none", `${engine} ${mode} outlined disabled should not paint hover layer, got ${disabled.bgImage}`);
    }
  } finally {
    await page.close();
  }
}

engines("chromium", "firefox", "webkit");

test("select outlined hover layer", async ({ launch, browserName }) => {
  const browser = await launch();
  await run(browser, browserName);
});
