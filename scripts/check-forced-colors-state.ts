import assert from "node:assert/strict";
import { resolve, sep } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import { settle } from "./browser-settle";

const dist = resolve(process.env.FORCED_COLORS_DIST ?? "dist");
const fixture = "/test/pages/shared/forced-control-states.js";
const kinds = ["radios", "checkbox"] as const;
type Kind = typeof kinds[number];
type Surface = "factory" | "element";
type Box = { x: number; y: number; width: number; height: number };
const parts: Record<Kind, string> = { radios: ".mtrl-radios__circle", checkbox: ".mtrl-checkbox__icon" };
const labels: Record<Kind, string> = {
  radios: ".mtrl-radios__text",
  checkbox: ".mtrl-checkbox__label",
};
assert(await Bun.file(resolve(dist, "styles.css")).exists(), "run bun run build first");

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/") {
      return new Response(`<!doctype html><html data-theme="baseline"><meta charset="utf-8">
        <link rel="stylesheet" href="/dist/styles.css">
        <style>
          body { margin: 20px; background: Canvas; }
          main { display: grid; grid-template-columns: repeat(2, 270px); gap: 12px; }
          [data-paint] { padding: 8px; }
          .swatches { display: flex; }
          .swatches i { width: 16px; height: 16px; forced-color-adjust: none; }
        </style>
        <div class="swatches"><i id="canvas" style="background: Canvas"></i>
        <i id="ink" style="background: CanvasText"></i><i id="disabled" style="background: GrayText"></i></div>
        <button id="before">Before</button><main></main>`,
      { headers: { "Content-Type": "text/html" } });
    }
    if (pathname === fixture) return new Response(Bun.file(resolve("." + fixture)));
    const file = Bun.file(resolve(dist, pathname.slice("/dist/".length)));
    if (pathname.startsWith("/dist/") && file.name?.startsWith(dist + sep) && await file.exists()) {
      return new Response(file);
    }
    return new Response(null, { status: 404 });
  },
});

const surfaces = ["factory", "element"] as const;
const viewport = { width: 800, height: 960 };

async function mount(page: Page, palette: "light" | "dark", kind: Kind) {
  await page.emulateMedia({ forcedColors: "active", colorScheme: palette, reducedMotion: "reduce" });
  await page.goto(server.url.href);
  await page.evaluate(async ({ fixture, palette, kind, surfaces }) => {
    document.documentElement.dataset.themeMode = palette;
    const { mountControlStates } = await import(fixture);
    for (const surface of surfaces) await mountControlStates(document.querySelector("main"), kind, surface);
  }, { fixture, palette, kind, surfaces });
  assert(await page.evaluate(() => matchMedia("(forced-colors: active)").matches), "forced colours are active");
  await settle(page);
}

async function sample(page: Page, box: Box) {
  const shot = await page.screenshot();
  return page.evaluate(async ({ box, png }) => {
    const image = new Image();
    image.src = "data:image/png;base64," + png;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    const pixel = (x: number, y: number) => Array.from(ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data).slice(0, 3).join(",");
    const swatch = (id: string) => {
      const r = document.getElementById(id)!.getBoundingClientRect();
      return pixel(r.x + 8, r.y + 8);
    };
    const colours = { canvas: swatch("canvas"), ink: swatch("ink"), disabled: swatch("disabled") };
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    let ink = 0, disabled = 0, background = 0;
    for (let dy = -5; dy <= 5; dy++) {
      for (let dx = -5; dx <= 5; dx++) {
        const colour = pixel(x + dx, y + dy);
        if (colour === colours.ink) ink++;
        if (colour === colours.disabled) disabled++;
        if (colour === colours.canvas) background++;
      }
    }
    // Both samples come from this same frame. The inner mark and the 3 px
    // ring outside the 40 px focus layer must stay independently visible.
    const ring = Array.from({ length: 10 }, (_, i) => pixel(x - 26 + i, y));
    const edge = [pixel(x, box.y + 0.5), pixel(x, box.y + 1.5)];
    return { colours, edge, ink, disabled, background, ring };
  }, { box, png: shot.toString("base64") });
}

async function check(page: Page, kind: Kind, surface: Surface, state: string, disabled: boolean, focus: boolean, engine: string) {
  const row = page.locator(`[data-paint="${kind}-${surface}-${state}-${disabled ? "disabled" : "enabled"}"]`);
  const input = row.locator("input");
  const inputState = await input.evaluate(node => {
    const { checked, indeterminate, disabled } = node as HTMLInputElement;
    return { checked, indeterminate, disabled };
  });
  assert.deepEqual(inputState, { checked: state === "on", indeterminate: state === "mixed", disabled });
  if (focus) {
    // Tab establishes keyboard modality. WebKit's sequential navigation can
    // skip form controls under its default keyboard navigation setting.
    await page.locator("#before").focus();
    await page.keyboard.press("Tab");
    await input.focus();
    assert(await input.evaluate(node => node.matches(":focus-visible")), "keyboard focus reached the control");
    await settle(page);
  }
  const box = await row.locator(parts[kind]).boundingBox();
  assert(box, "the state mark has a box");
  const paint = await sample(page, box);
  if (disabled) {
    assert(paint.edge.includes(paint.colours.disabled), `the disabled edge must use GrayText: ${paint.edge}`);
  }
  if (state === "off" && !disabled && !focus) {
    assert(paint.edge.some(pixel => pixel !== paint.colours.disabled && pixel !== paint.colours.canvas),
      `the enabled off edge must differ from the disabled edge and Canvas: ${paint.edge}`);
  }
  if (disabled || state === "off") {
    const name = row.locator(labels[kind]);
    const label = await name.evaluate(node => ({
      colour: getComputedStyle(node).color,
      gray: getComputedStyle(document.getElementById("disabled")!).backgroundColor,
    }));
    assert.equal(label.colour === label.gray, disabled, "only the disabled label uses GrayText");
  }
  if (state === "off") {
    assert.equal(paint.ink + paint.disabled, 0, "the unselected centre is empty");
  } else {
    assert((disabled ? paint.disabled : paint.ink) >= 6,
      `missing ${disabled ? "GrayText" : "CanvasText"} ${state} mark: ${JSON.stringify(paint)}`);
  }
  if (focus) {
    const ring = engine === "webkit"
      ? paint.ring.filter(colour => colour !== paint.colours.canvas)
      : paint.ring.filter(colour => colour === paint.colours.ink);
    assert(ring.length >= 2, `the focus ring must survive beside the state mark: ${JSON.stringify(paint)}`);
    await input.blur();
  }
}

const errors: string[] = [];
let passed = 0;
try {
  for (const engine of [chromium, firefox, webkit]) for (const palette of ["light", "dark"] as const) {
    const browser = await engine.launch(engine === firefox && palette === "dark" ? { firefoxUserPrefs: {
      "browser.display.document_color_use": 2,
      "browser.display.background_color": "#000000",
      "browser.display.foreground_color": "#ffffff",
      "ui.use_standins_for_native_colors": false,
    } } : {});
    try {
      const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
      for (const kind of kinds) {
        await mount(page, palette, kind);
        for (const surface of surfaces) for (const disabled of [false, true]) {
          const states = kind === "checkbox" ? ["off", "on", "mixed"] : ["off", "on"];
          for (const state of states) {
            const focus = !disabled && state !== "off";
            const name = [engine.name(), palette, kind, surface, state, disabled ? "disabled" : focus ? "focused" : "rest"].join(" / ");
            try {
              await check(page, kind, surface, state, disabled, focus, engine.name());
              passed++;
            } catch (error) {
              errors.push(`${name}: ${error}`);
              await page.locator("#before").focus();
            }
          }
        }
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.stop(true);
}
console.log(`${passed} passed, ${errors.length} failed`);
assert.equal(errors.length, 0, errors.join("\n"));
