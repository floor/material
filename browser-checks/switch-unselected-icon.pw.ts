// browser-checks/switch-unselected-icon.pw.ts
//
// The unselected handle icon (M3 "Switch" with icons on both states): a 24dp
// handle holding a 16dp icon, 28dp pressed, painted surface-container-highest
// and at 38% when disabled, mirrored in right-to-left, and reachable through
// the factory option, the element's `unselected-icon` attribute and the
// server-rendered markup. Run in Chromium and WebKit, light and dark, with a
// forced-colours pass.
//
//   bunx --bun playwright test browser-checks/switch-unselected-icon.pw.ts
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { parseColour } from "../scripts/conformance/matrix-colours";
import { directionArmsPrelude, sassOptions } from "../scripts/build-styles";
import { settle } from "../scripts/browser-settle";
import { registerStyles } from "../src/elements/styles";
import { renderElement } from "../src/ssr";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "webkit");

const root = resolve(import.meta.dir, "..");
const ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M4 7h8v2H4z"/></svg>';

const compile = (source: string): string =>
  sass.compileString(source, { ...sassOptions(), loadPaths: [resolve(root, "src/styles")] }).css;

let server: ReturnType<typeof Bun.serve>;
let script: string;
let ssrMarkup: string;
let ssrDisabledMarkup: string;

test.beforeAll(async () => {
  const switchCss = compile(`@use "components/switch";`);
  const rippleCss = compile(`@use "utilities/ripple";`);
  registerStyles({ switch: switchCss, ripple: rippleCss });

  ssrMarkup = renderElement("m-switch", { id: "ssr-off", "unselected-icon": ICON, icon: ICON, "aria-label": "SSR switch" }, "SSR switch");
  ssrDisabledMarkup = renderElement("m-switch", { id: "ssr-disabled", disabled: true, "unselected-icon": ICON, icon: ICON, "aria-label": "SSR disabled" }, "SSR disabled");
  for (const markup of [ssrMarkup, ssrDisabledMarkup]) {
    assert.match(markup, /mtrl-switch--icons/, "server markup carries the icons modifier");
    assert.match(markup, /mtrl-switch__thumb-icon--unselected/, "server markup carries the unselected icon");
    assert.match(markup, /data-mtrl-ssr/, "server markup is marked as rendered");
  }

  const pageStyle = sass.compileString(
    directionArmsPrelude() + (await Bun.file(resolve(root, "src/styles/main.scss")).text()),
    { ...sassOptions(), loadPaths: [resolve(root, "src/styles")] },
  ).css;

  const built = await Bun.build({
    target: "browser",
    format: "iife",
    minify: false,
    entrypoints: ["switch-unselected-icon-entry.ts"],
    plugins: [{
      name: "switch-unselected-icon-entry",
      setup(build) {
        build.onResolve({ filter: /^switch-unselected-icon-entry\.ts$/ }, () => ({
          path: resolve(root, "switch-unselected-icon-entry.ts"),
        }));
        build.onLoad({ filter: /switch-unselected-icon-entry\.ts$/ }, () => ({
          contents: `
            import createSwitch from ${JSON.stringify(resolve(root, "src/components/switch/index.ts"))};
            import { defineSwitch } from ${JSON.stringify(resolve(root, "src/elements/switch.ts"))};
            import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
            registerStyles({ switch: ${JSON.stringify(switchCss)}, ripple: ${JSON.stringify(rippleCss)} });
            window.mtrl = { createSwitch, defineSwitch };
          `,
          loader: "ts",
        }));
      },
    }],
  });
  assert(built.success, String(built.logs));
  script = await built.outputs[0]!.text();

  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      return new Response(`<!doctype html>
<html lang="en" data-theme="baseline">
<head><meta charset="utf-8"><style>${pageStyle}
  body { margin: 0; padding: 24px; width: 460px; font-family: sans-serif; }
  .row { display: flex; flex-wrap: wrap; gap: 24px; align-items: flex-start; }
</style></head>
<body>
<div id="factory-host" class="row"></div>
<div id="element-host" class="row"></div>
<div id="ssr-host" class="row">${ssrMarkup}${ssrDisabledMarkup}</div>
</body></html>`, { headers: { "Content-Type": "text/html" } });
    },
  });
});

test.afterAll(() => {
  server?.stop(true);
});

const open = async (page: Page): Promise<void> => {
  await page.goto(server.url.href);
  await page.addScriptTag({ content: script });
};

type Path = "factory" | "element" | "ssr";
const hostSelector = (path: Path, state: string): string =>
  path === "factory" ? `#fac-${state}` : path === "element" ? `#el-${state}` : `#ssr-${state}`;

const mount = async (page: Page, states: readonly string[] = ["off", "disabled"]): Promise<void> => {
  await page.evaluate(({ icon, states }) => {
    const w = window as unknown as {
      mtrl: {
        createSwitch: (config: Record<string, unknown>) => { element: HTMLElement };
        defineSwitch: () => void;
      };
    };
    const factoryHost = document.getElementById("factory-host")!;
    for (const state of states) {
      const control = w.mtrl.createSwitch({
        ariaLabel: `Factory ${state}`,
        unselectedIcon: icon,
        ...(state === "disabled" ? { disabled: true } : {}),
      });
      control.element.id = `fac-${state}`;
      factoryHost.append(control.element);
    }
    const elementHost = document.getElementById("element-host")!;
    for (const state of states) {
      const host = document.createElement("m-switch") as HTMLElement;
      host.id = `el-${state}`;
      host.setAttribute("aria-label", `Element ${state}`);
      host.setAttribute("unselected-icon", icon);
      if (state === "disabled") host.setAttribute("disabled", "");
      elementHost.append(host);
    }
    w.mtrl.defineSwitch();
  }, { icon: ICON, states });
};

const parts = (page: Page, path: Path, state: string) => page.evaluate(({ host, shadow }) => {
  const root = shadow ? document.querySelector(host)!.shadowRoot! : document.querySelector(host)!;
  const thumb = root.querySelector(".mtrl-switch__thumb") as HTMLElement;
  const icon = root.querySelector(".mtrl-switch__thumb-icon--unselected") as HTMLElement;
  const svg = icon.querySelector("svg") as SVGElement;
  const track = root.querySelector(".mtrl-switch__track") as HTMLElement;
  const input = root.querySelector(".mtrl-switch__input") as HTMLInputElement;
  const box = (el: Element) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, width: r.width, height: r.height };
  };
  const probe = document.createElement("span");
  document.body.append(probe);
  const role = (name: string, alpha = 100) => {
    probe.style.color = alpha === 100
      ? `var(--mtrl-sys-color-${name})`
      : `color-mix(in srgb, var(--mtrl-sys-color-${name}) ${alpha}%, transparent)`;
    return getComputedStyle(probe).color;
  };
  const result = {
    thumb: box(thumb),
    track: box(track),
    svg: box(svg),
    iconOpacity: getComputedStyle(icon).opacity,
    iconColor: getComputedStyle(icon).color,
    thumbColor: getComputedStyle(thumb).backgroundColor,
    trackBorder: getComputedStyle(track).borderTopColor,
    trackBackground: getComputedStyle(track).backgroundColor,
    expected: {
      rest: role("surface-container-highest"),
      disabled: role("surface-container-highest", 38),
      onSurfaceDisabled: role("on-surface", 38),
    },
    direction: getComputedStyle(track).direction,
    disabled: input.disabled,
  };
  probe.remove();
  return result;
}, { host: hostSelector(path, state), shadow: path !== "factory" });

const fromStart = (track: { left: number; right: number }, thumb: { left: number; right: number; width: number }, dir: string) => {
  const centre = thumb.left + thumb.width / 2;
  return dir === "rtl" ? track.right - centre : centre - track.left;
};

const assertSameColour = (actual: string, expected: string, label: string): void => {
  const a = parseColour(actual);
  const e = parseColour(expected);
  assert.equal(a.hex, e.hex, `${label}: colour ${actual} != ${expected}`);
  assert.ok(Math.abs(a.opacity - e.opacity) < 0.01, `${label}: opacity ${a.opacity} != ${e.opacity}`);
};

test("factory, element and server-rendered markup show the unselected icon", async ({ page }) => {
  await open(page);
  // Before the element is defined the server-rendered shadow root already paints.
  const before = await parts(page, "ssr", "off");
  assert.equal(before.thumb.width, 24, "server-rendered handle is 24px");
  assert.equal(before.svg.width, 16, "server-rendered icon is 16px");
  await mount(page);
  await settle(page);
  for (const path of ["factory", "element", "ssr"] as const) {
    const off = await parts(page, path, "off");
    assert.equal(off.thumb.width, 24, `${path}: unselected handle is 24px`);
    assert.equal(off.thumb.height, 24, `${path}: unselected handle is 24px tall`);
    assert.equal(off.svg.width, 16, `${path}: unselected icon is 16px`);
    assert.equal(off.svg.height, 16, `${path}: unselected icon is 16px tall`);
    assert.equal(off.iconOpacity, "1", `${path}: unselected icon is visible`);
    assertSameColour(off.iconColor, off.expected.rest, `${path}: unselected icon colour`);
    assert.equal(off.disabled, false, `${path}: enabled by default`);
  }
});

test("the unselected icon mirrors in right-to-left and the handle grows to 28px pressed", async ({ page }) => {
  await open(page);
  await mount(page, ["off", "press"]);
  await settle(page);
  for (const dir of ["ltr", "rtl"] as const) {
    await page.evaluate((dir) => { document.documentElement.dir = dir; }, dir);
    await settle(page);
    for (const path of ["factory", "element", "ssr"] as const) {
      const off = await parts(page, path, "off");
      assert.equal(off.direction, dir, `${path} ${dir}: direction`);
      assert.equal(fromStart(off.track, off.thumb, dir), 16, `${path} ${dir}: unselected handle centre 16px from the start edge`);
    }
  }
  await page.evaluate(() => { document.documentElement.dir = "ltr"; });
  await settle(page);
  for (const path of ["factory", "element"] as const) {
    const host = hostSelector(path, "press");
    const track = await page.evaluate((host) => {
      const root = host.startsWith("#fac")
        ? document.querySelector(host)!
        : document.querySelector(host)!.shadowRoot!;
      const r = root.querySelector(".mtrl-switch__track")!.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, host);
    await page.mouse.move(track.x, track.y);
    await page.mouse.down();
    await settle(page);
    const pressed = await parts(page, path, "press");
    assert.equal(pressed.thumb.width, 28, `${path}: pressed handle is 28px`);
    assert.equal(pressed.thumb.height, 28, `${path}: pressed handle is 28px tall`);
    assert.equal(pressed.svg.width, 16, `${path}: pressed icon stays 16px`);
    await page.mouse.up();
    await settle(page);
    await page.mouse.move(0, 0);
    await settle(page);
  }
});

test("the unselected icon colour follows the theme and the disabled state, light and dark", async ({ page }) => {
  await open(page);
  await mount(page);
  for (const mode of ["light", "dark"] as const) {
    await page.evaluate((mode) => { document.documentElement.dataset.themeMode = mode; }, mode);
    await settle(page);
    for (const path of ["factory", "element", "ssr"] as const) {
      const off = await parts(page, path, "off");
      assertSameColour(off.iconColor, off.expected.rest, `${path} ${mode}: unselected icon colour`);
      const disabled = await parts(page, path, "disabled");
      assert.equal(disabled.disabled, true, `${path} ${mode}: disabled control`);
      assert.equal(disabled.thumb.width, 24, `${path} ${mode}: disabled unselected handle stays 24px`);
      assert.equal(disabled.svg.width, 16, `${path} ${mode}: disabled unselected icon stays 16px`);
      assert.equal(disabled.iconOpacity, "1", `${path} ${mode}: disabled unselected icon is visible`);
      assertSameColour(disabled.iconColor, disabled.expected.disabled, `${path} ${mode}: disabled unselected icon colour`);
      assertSameColour(disabled.thumbColor, disabled.expected.onSurfaceDisabled, `${path} ${mode}: disabled handle colour`);
    }
  }
});

test("the unselected icon survives forced colours", async ({ page }) => {
  for (const palette of ["light", "dark"] as const) {
    await page.emulateMedia({ forcedColors: "active", colorScheme: palette, reducedMotion: "reduce" });
    await open(page);
    assert(await page.evaluate(() => matchMedia("(forced-colors: active)").matches), "forced colours are active");
    await mount(page);
    await settle(page);
    const expected = await page.evaluate(() => {
      const probe = document.createElement("span");
      document.body.append(probe);
      const read = (property: string, value: string) => {
        probe.style.setProperty("forced-color-adjust", "none");
        probe.style.setProperty(property, value);
        return getComputedStyle(probe).getPropertyValue(property);
      };
      const result = {
        canvas: read("color", "Canvas"),
        canvasText: read("color", "CanvasText"),
        grayText: read("color", "GrayText"),
      };
      probe.remove();
      return result;
    });
    for (const path of ["factory", "element", "ssr"] as const) {
      const off = await parts(page, path, "off");
      assert.equal(off.thumb.width, 24, `${palette}/${path}: forced-colours handle 24px`);
      assert.equal(off.svg.width, 16, `${palette}/${path}: forced-colours icon 16px`);
      assertSameColour(off.iconColor, expected.canvas, `${palette}/${path}: forced-colours unselected icon Canvas`);
      assertSameColour(off.thumbColor, expected.canvasText, `${palette}/${path}: forced-colours unselected handle CanvasText`);
      assertSameColour(off.trackBackground, expected.canvas, `${palette}/${path}: forced-colours track Canvas`);
      assertSameColour(off.trackBorder, expected.canvasText, `${palette}/${path}: forced-colours track border CanvasText`);
      const disabled = await parts(page, path, "disabled");
      assertSameColour(disabled.iconColor, expected.canvas, `${palette}/${path}: forced-colours disabled icon Canvas`);
      assertSameColour(disabled.thumbColor, expected.grayText, `${palette}/${path}: forced-colours disabled handle GrayText`);
      assertSameColour(disabled.trackBorder, expected.grayText, `${palette}/${path}: forced-colours disabled track border GrayText`);
    }
  }
});
