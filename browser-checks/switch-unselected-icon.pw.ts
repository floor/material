// The unselected-handle icon on the switch factory, on `<m-switch>`, and in
// server-rendered markup: 24 px handle, 16 px icon, 28 px pressed, icon colour,
// disabled, forced colours, and right-to-left. Specs:
// https://m3.material.io/components/switch/specs (read 2026-12-27): handle with
// icon 24 dp, icon 16 dp, pressed 28 dp.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { parseColour } from "../scripts/conformance/matrix-colours";
import { directionArmsPrelude, sassOptions } from "../scripts/build-styles";
import { settle } from "../scripts/browser-settle";
import { registerStyles } from "../src/elements/styles";
import { renderElement } from "../src/ssr/index";
import { engines, test } from "./fixtures";

const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M5 11h14v2H5z"/></svg>';

type PathName = "factory" | "element" | "ssr" | "ssr-upgrade";

interface Measured {
  handleW: number;
  handleH: number;
  iconW: number;
  iconH: number;
  iconColour: string;
  handleCentre: number;
  trackCentre: number;
}

let js: string;
let pageCss: string;
let sheets: { switch: string; ripple: string };
let server: ReturnType<typeof Bun.serve>;
let ssrMarkup = "";

engines("chromium", "firefox", "webkit");

test.beforeAll(async () => {
  const bundle = await Bun.build({
    entrypoints: [resolve("scripts/fixtures/switch-unselected-icon-entry.ts")],
    target: "browser",
    format: "esm",
    minify: true,
  });
  assert(bundle.success, String(bundle.logs));
  js = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
  pageCss = sass.compileString(
    directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()),
    sassOptions(),
  ).css;
  sheets = {
    switch: sass.compileString(`@use "components/switch";`, sassOptions()).css,
    ripple: sass.compileString(`@use "utilities/ripple";`, sassOptions()).css,
  };
  registerStyles(sheets);
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/__app.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
      if (path === "/__styles.css") return new Response(pageCss, { headers: { "Content-Type": "text/css" } });
      const body = path === "/ssr"
        ? `${ssrMarkup}<script type="module" src="/__app.js"></script>`
        : `<div id="mount"></div><script type="module" src="/__app.js"></script>`;
      return new Response(
        `<!doctype html><html data-theme="baseline"><head>
<link rel="stylesheet" href="/__styles.css">
<style>body{margin:0;padding:24px;font-family:sans-serif}#mount{display:flex;gap:24px;align-items:center}</style>
</head><body>${body}</body></html>`,
        { headers: { "Content-Type": "text/html" } },
      );
    },
  });
});

test.afterAll(() => {
  server?.stop(true);
});

test("switch unselected icon", async ({ launchBrowser, browserName }) => {
  const browser = await launchBrowser();
  const page = await browser.newPage();
  const failures: string[] = [];
  const origin = `http://127.0.0.1:${server.port}`;

  const mount = async (path: PathName, options: { disabled?: boolean; rtl?: boolean; theme?: "light" | "dark" }) => {
    if (path === "ssr" || path === "ssr-upgrade") {
      ssrMarkup = renderElement("m-switch", {
        id: "sw",
        "unselected-icon": ICON,
        "aria-label": "Off",
        disabled: !!options.disabled,
      });
      await page.goto(`${origin}/ssr`);
      if (path === "ssr-upgrade") {
        await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
        await page.evaluate((sheets) => {
          const w = window as unknown as {
            defineSwitch: () => void;
            registerStyles: (css: Record<string, string>) => void;
          };
          w.registerStyles(sheets);
          w.defineSwitch();
        }, sheets);
        await page.waitForFunction(() => {
          const host = document.querySelector("#sw") as HTMLElement & { component?: unknown };
          return !!host?.component && !!host.shadowRoot?.querySelector(".mtrl-switch__thumb-icon--unselected");
        });
      }
    } else {
      await page.goto(origin);
      await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
      await page.evaluate(({ path, options, icon, sheets }) => {
        const w = window as unknown as {
          createSwitch: (config: Record<string, unknown>) => { element: HTMLElement };
          defineSwitch: () => void;
          registerStyles: (css: Record<string, string>) => void;
        };
        const host = document.querySelector("#mount")!;
        host.replaceChildren();
        if (path === "factory") {
          const sw = w.createSwitch({
            ariaLabel: "Off",
            unselectedIcon: icon,
            disabled: !!options.disabled,
          });
          sw.element.id = "sw";
          host.append(sw.element);
          return;
        }
        w.registerStyles(sheets);
        w.defineSwitch();
        const el = document.createElement("m-switch");
        el.id = "sw";
        el.setAttribute("aria-label", "Off");
        el.setAttribute("unselected-icon", icon);
        if (options.disabled) el.setAttribute("disabled", "");
        host.append(el);
      }, { path, options, icon: ICON, sheets });
    }
    await page.evaluate(({ theme, rtl }) => {
      document.documentElement.dataset.themeMode = theme ?? "light";
      document.documentElement.dir = rtl ? "rtl" : "ltr";
    }, { theme: options.theme, rtl: options.rtl });
    await page.waitForFunction((path) => {
      const host = document.querySelector("#sw");
      if (!host) return false;
      if (path === "factory") return !!host.querySelector(".mtrl-switch__thumb-icon--unselected");
      return !!host.shadowRoot?.querySelector(".mtrl-switch__thumb-icon--unselected");
    }, path);
    await settle(page);
  };

  const read = async (path: PathName): Promise<Measured> => page.evaluate((path) => {
    const host = document.querySelector("#sw")!;
    const root = path === "factory" ? host : (host as HTMLElement).shadowRoot!;
    const handle = root.querySelector(".mtrl-switch__thumb") as HTMLElement;
    const icon = root.querySelector(".mtrl-switch__thumb-icon--unselected") as HTMLElement;
    const svg = icon.querySelector("svg") as SVGElement;
    const track = root.querySelector(".mtrl-switch__track") as HTMLElement;
    const handleBox = handle.getBoundingClientRect();
    const iconBox = svg.getBoundingClientRect();
    const trackBox = track.getBoundingClientRect();
    return {
      handleW: handleBox.width,
      handleH: handleBox.height,
      iconW: iconBox.width,
      iconH: iconBox.height,
      iconColour: getComputedStyle(icon).color,
      handleCentre: handleBox.left + handleBox.width / 2,
      trackCentre: trackBox.left + trackBox.width / 2,
    };
  }, path);

  const expectedColour = async (css: string): Promise<string> => page.evaluate((css) => {
    const probe = document.createElement("span");
    probe.style.color = css;
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, css);

  const sameColour = (actual: string, expected: string, label: string) => {
    const a = parseColour(actual);
    const e = parseColour(expected);
    if (a.hex !== e.hex || a.opacity !== e.opacity) {
      failures.push(`${browserName} ${label} measured ${a.hex} at ${a.opacity}, expected ${e.hex} at ${e.opacity}`);
    }
  };

  const near = (actual: number, expected: number, label: string) => {
    if (Math.abs(actual - expected) > 0.5) failures.push(`${browserName} ${label} measured ${actual}, expected ${expected}`);
  };

  try {
    for (const path of ["factory", "element", "ssr", "ssr-upgrade"] as const) {
      for (const theme of ["light", "dark"] as const) {
        await mount(path, { theme });
        const rest = await read(path);
        near(rest.handleW, 24, `${path} ${theme} handle width`);
        near(rest.handleH, 24, `${path} ${theme} handle height`);
        near(rest.iconW, 16, `${path} ${theme} icon width`);
        near(rest.iconH, 16, `${path} ${theme} icon height`);
        sameColour(rest.iconColour, await expectedColour("var(--mtrl-sys-color-surface-container-highest)"), `${path} ${theme} icon colour`);
        if (!(rest.handleCentre < rest.trackCentre)) {
          failures.push(`${browserName} ${path} ${theme} LTR unselected handle centre ${rest.handleCentre} is not left of track centre ${rest.trackCentre}`);
        }

        const box = await page.evaluate((path) => {
          const host = document.querySelector("#sw")!;
          const root = path === "factory" ? host : (host as HTMLElement).shadowRoot!;
          const input = root.querySelector(".mtrl-switch__input") as HTMLElement;
          const rect = input.getBoundingClientRect();
          return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
        }, path);
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await settle(page);
        const pressed = await read(path);
        near(pressed.handleW, 28, `${path} ${theme} pressed handle width`);
        near(pressed.handleH, 28, `${path} ${theme} pressed handle height`);
        await page.mouse.up();
      }

      await mount(path, { disabled: true });
      const disabled = await read(path);
      sameColour(
        disabled.iconColour,
        await expectedColour("color-mix(in srgb, var(--mtrl-sys-color-surface-container-highest) 38%, transparent)"),
        `${path} disabled icon colour`,
      );

      await page.emulateMedia({ forcedColors: "active" });
      await mount(path, {});
      const forced = await read(path);
      sameColour(forced.iconColour, await expectedColour("Canvas"), `${path} forced-colours icon colour`);
      await page.emulateMedia({ forcedColors: "none" });

      await mount(path, { rtl: true });
      const rtl = await read(path);
      near(rtl.handleW, 24, `${path} RTL handle width`);
      near(rtl.handleH, 24, `${path} RTL handle height`);
      near(rtl.iconW, 16, `${path} RTL icon width`);
      near(rtl.iconH, 16, `${path} RTL icon height`);
      if (!(rtl.handleCentre > rtl.trackCentre)) {
        failures.push(`${browserName} ${path} RTL unselected handle centre ${rtl.handleCentre} is not right of track centre ${rtl.trackCentre}`);
      }
    }
  } finally {
    await page.close();
  }

  assert.equal(failures.length, 0, failures.join("\n"));
  console.log("Switch unselected icon check passed.");
});
