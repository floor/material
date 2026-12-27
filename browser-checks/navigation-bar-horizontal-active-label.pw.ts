/**
 * Navigation bar horizontal active label colour and contrast across Chromium,
 * Firefox and WebKit.
 *
 * In horizontal layout (>= 600px under `auto`, or forced `horizontal`), the
 * active label sits inside the `secondary-container` indicator pill beside the
 * active icon. Setting the horizontal active label to `on-secondary-container`
 * follows Compose Material 3 1.5.0 ShortNavigationBar.kt:295
 * (`selectedTextColorStartIconPosition = OnSecondaryContainer`) and matches
 * `navigation-rail--expanded`, avoiding the 2.30-2.34:1 medium-contrast and
 * 1.54-1.56:1 high-contrast rest failures (and 4.11:1 standard press drop)
 * caused by applying M3's single `md.comp.nav-bar.item.active.label-text.color`
 * (`Secondary`, read 2026-12-27 on https://m3.material.io/components/navigation-bar/specs)
 * inside the pill. Vertical items (label outside the pill) keep `Secondary`.
 */
import assert from "node:assert/strict";
import * as sass from "sass";
import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");
test.use({ viewport: { width: 800, height: 300 }, contextOptions: { reducedMotion: "reduce" } });

let css: string;
let factoryUri: string;
let elementUri: string;

test.beforeAll(async () => {
  css = sass.compileString(`
    @use 'themes/baseline';
    @use 'components/navigation-bar';
  `, { loadPaths: ["src/styles"], logger: sass.Logger.silent }).css;

  const bundle = await Bun.build({
    entrypoints: ["src/components/navigation-bar/index.ts", "src/elements/navigation-bar.ts"],
    naming: "[dir]/[name].[ext]",
    target: "browser",
  });
  assert(bundle.success, String(bundle.logs));
  const toDataUri = async (suffix: string): Promise<string> => {
    const output = bundle.outputs.find((file) => file.path.endsWith(suffix));
    assert(output, `Missing browser bundle: ${suffix}`);
    return `data:text/javascript;base64,${Buffer.from(await output.text()).toString("base64")}`;
  };
  factoryUri = await toDataUri("/components/navigation-bar/index.js");
  elementUri = await toDataUri("/elements/navigation-bar.js");
});

const parseRgb = (rgb: string): [number, number, number] => {
  const match = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  assert(match, `Unexpected RGB string: ${rgb}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
};

const blend = (
  fg: [number, number, number],
  bg: [number, number, number],
  alpha: number,
): [number, number, number] => [
  fg[0] * alpha + bg[0] * (1 - alpha),
  fg[1] * alpha + bg[1] * (1 - alpha),
  fg[2] * alpha + bg[2] * (1 - alpha),
];

const luminance = ([r, g, b]: [number, number, number]): number => {
  const [lr, lg, lb] = [r / 255, g / 255, b / 255].map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * lr! + 0.7152 * lg! + 0.0722 * lb!;
};

const contrastRatio = (a: [number, number, number], b: [number, number, number]): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

test("horizontal active label uses on-secondary-container and meets rest contrast across contrast modes", async ({ page, browserName }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.setContent("<!doctype html><html><body style='margin:0'><div id='host'></div></body></html>");
  await page.addStyleTag({ content: css });
  await page.evaluate(async ({ factoryUri, elementUri, css }) => {
    const factoryMod = await import(factoryUri) as typeof import("../src/components/navigation-bar");
    const elementMod = await import(elementUri) as typeof import("../src/elements/navigation-bar");
    elementMod.defineNavigationBar();
    const w = window as unknown as Record<string, unknown>;
    w.__createNavigationBar = factoryMod.default;
    w.__navCss = css;
  }, { factoryUri, elementUri, css });

  const measure = async (opts: {
    api: "factory" | "element";
    itemLayout: "auto" | "horizontal" | "vertical";
    width: number;
    mode: "light" | "dark";
    contrast: "" | "medium" | "high";
  }) => {
    return await page.evaluate(async ({ api, itemLayout, width, mode, contrast }) => {
      const rootDoc = document.documentElement;
      rootDoc.setAttribute("data-theme", "baseline");
      if (mode === "dark") rootDoc.setAttribute("data-theme-mode", "dark");
      else rootDoc.removeAttribute("data-theme-mode");
      if (contrast) rootDoc.setAttribute("data-theme-contrast", contrast);
      else rootDoc.removeAttribute("data-theme-contrast");

      const w = window as unknown as {
        __createNavigationBar: typeof import("../src/components/navigation-bar").default;
        __navCss: string;
        __cleanup?: () => void;
      };
      w.__cleanup?.();
      const host = document.getElementById("host")!;
      host.replaceChildren();
      host.style.width = `${width}px`;

      const icon = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
      let navRoot: HTMLElement;
      if (api === "factory") {
        const bar = w.__createNavigationBar({
          itemLayout,
          ripple: false,
          items: [
            { id: "home", label: "Home", icon, active: true },
            { id: "trips", label: "Trips", icon },
            { id: "saved", label: "Saved", icon },
          ],
        });
        host.append(bar.element);
        navRoot = bar.element;
        w.__cleanup = () => bar.destroy();
      } else {
        const el = document.createElement("m-navigation-bar");
        el.setAttribute("item-layout", itemLayout);
        el.setAttribute("value", "home");
        el.innerHTML = [
          `<m-navigation-bar-item value="home" icon='${icon}'>Home</m-navigation-bar-item>`,
          `<m-navigation-bar-item value="trips" icon='${icon}'>Trips</m-navigation-bar-item>`,
          `<m-navigation-bar-item value="saved" icon='${icon}'>Saved</m-navigation-bar-item>`,
        ].join("");
        host.append(el);
        const style = document.createElement("style");
        style.textContent = w.__navCss;
        el.shadowRoot!.append(style);
        navRoot = el.shadowRoot!.querySelector(".mtrl-navigation-bar") as HTMLElement;
        w.__cleanup = () => el.remove();
      }

      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

      const role = (name: string): string => {
        const probe = document.createElement("span");
        probe.style.color = `var(--mtrl-sys-color-${name})`;
        document.body.append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      };

      const activeItem = navRoot.querySelector<HTMLElement>(".mtrl-navigation-bar__item--active")!;
      const label = activeItem.querySelector<HTMLElement>(".mtrl-navigation-bar__label")!;
      const indicator = activeItem.querySelector<HTMLElement>(".mtrl-navigation-bar__indicator")!;
      return {
        labelColor: getComputedStyle(label).color,
        pillColor: getComputedStyle(indicator, "::before").backgroundColor,
        layerColor: getComputedStyle(indicator, "::after").backgroundColor,
        onSecondaryContainer: role("on-secondary-container"),
        secondary: role("secondary"),
      };
    }, opts);
  };

  const failures: string[] = [];
  const check = (cond: boolean, msg: string) => {
    if (!cond) failures.push(msg);
  };

  for (const mode of ["light", "dark"] as const) {
    for (const contrast of ["", "medium", "high"] as const) {
      const restFloor = contrast === "high" ? 7.0 : 4.5;
      for (const api of ["factory", "element"] as const) {
        for (const itemLayout of ["auto", "horizontal"] as const) {
          const m = await measure({ api, itemLayout, width: 660, mode, contrast });
          const id = `${browserName} ${contrast || "standard"}/${mode} ${api} ${itemLayout} 660px`;
          check(
            m.labelColor === m.onSecondaryContainer,
            `${id}: expected active label ${m.onSecondaryContainer} (on-secondary-container), got ${m.labelColor}`,
          );
          const fg = parseRgb(m.labelColor);
          const bg = parseRgb(m.pillColor);
          const layer = parseRgb(m.layerColor);
          const rest = contrastRatio(fg, bg);
          const pressed = contrastRatio(fg, blend(layer, bg, 0.10));
          check(rest >= restFloor, `${id}: rest contrast ${rest.toFixed(2)}:1 < ${restFloor}:1`);
          if (contrast === "") {
            check(pressed >= 4.5, `${id}: standard pressed contrast ${pressed.toFixed(2)}:1 < 4.5:1`);
          }
        }
      }

      // Vertical layout stays outside the pill and keeps secondary
      const v = await measure({ api: "factory", itemLayout: "auto", width: 400, mode, contrast });
      check(
        v.labelColor === v.secondary,
        `${browserName} ${contrast || "standard"}/${mode} vertical 400px: expected secondary (${v.secondary}), got ${v.labelColor}`,
      );
    }
  }

  assert.equal(errors.length, 0, `${browserName} pageerror: ${errors.join("\n")}`);
  assert.equal(failures.length, 0, `${browserName} failures (${failures.length}):\n${failures.slice(0, 8).join("\n")}`);
  console.log(`${browserName}: horizontal active label uses on-secondary-container across standard/medium/high light & dark ok`);
});
