/** Build first. Optional --reference=/path with slider.js and styles.css from the canvas build. */
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";

import { measureSlider } from "../scripts/size-fixtures";
import type { SliderConfig, SliderComponent } from "../src/components/slider/types";
import { checkSliderNames } from "../scripts/fixtures/slider-names";
import { settle } from "../scripts/browser-settle";
import { engines, test, type BrowserContext } from "./fixtures";

engines("chromium", "firefox", "webkit");

interface CenteredFrame {
  handleCenter: number;
  fillWidth: number;
  centerDrift: number;
  gap: number;
  overlap: number;
  settling: boolean;
}

declare global {
  interface Window {
    ready: boolean;
    elementReady: boolean;
    slider: SliderComponent;
    mount: (config: SliderConfig, width: number, theme: string, mode: string) => void;
    tapTrace: { began: number | null; samples: [number, number][] };
    centeredSettleFrames: Promise<CenteredFrame[]>;
  }
}

const reference = undefined;
const dpr = 2;
let js: string;
let size: Awaited<ReturnType<typeof measureSlider>>["size"];
let server: ReturnType<typeof Bun.serve>;
test.beforeAll(async () => {
({ js, size } = await measureSlider());
server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
  const url = new URL(request.url);
  if (url.pathname === "/slider.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
  if (url.pathname === "/styles.css") return new Response(Bun.file("dist/styles.css"));
  if (reference && url.pathname === "/reference.js") return new Response(Bun.file(resolve(reference, "slider.js")), { headers: { "Content-Type": "text/javascript" } });
  if (reference && url.pathname === "/reference.css") return new Response(Bun.file(resolve(reference, "styles.css")));
  // The element path: the page's dir sits outside the shadow root, where the
  // slider reads its direction. Same 600px page as the issue's measurement.
  if (url.pathname === "/element") {
    const dir = url.searchParams.get("dir") === "rtl" ? "rtl" : "ltr";
    return new Response(`<!doctype html><html dir="${dir}"><head><link rel="stylesheet" href="/styles.css">
  <style>body{margin:0;padding:0}#host{width:600px}</style></head><body><div id="host"><m-slider value="40" aria-label="Volume"></m-slider></div>
  <script type="module">import "/dist/elements/css/index.js";import {defineAll} from "/dist/elements/index.js";defineAll();window.elementReady=true;</script></body></html>`, { headers: { "Content-Type": "text/html" } });
  }
  if (url.pathname === "/centered-element") {
    return new Response(`<!doctype html><html><head>
      <style>#host{width:320px}</style></head>
      <body><div id="host"><m-slider centered min="-50" max="50" value="20" size="M" aria-label="Volume"></m-slider></div>
      <script type="module">import "/dist/elements/css/index.js";import {defineAll} from "/dist/elements/index.js";defineAll();window.elementReady=true;</script>
      </body></html>`, { headers: { "Content-Type": "text/html" } });
  }
  if (url.pathname.startsWith("/dist/")) return new Response(Bun.file(`.${url.pathname}`));
  const old = url.searchParams.has("reference");
  // ?motion keeps the slider's own transitions, for the spring check below.
  const still = url.searchParams.has("motion") ? "" : ".mtrl-slider *{transition:none!important}";
  return new Response(`<!doctype html><html><head><link rel="stylesheet" href="/${old ? "reference" : "styles"}.css">
  <style>body{margin:0;padding:24px}#host{width:320px}${still}</style></head><body><div id="host"></div>
  <script type="module">import ${old ? "{createSlider}" : "createSlider"} from '/${old ? "reference" : "slider"}.js';
  window.mount = (config, width, theme, mode) => {
    window.slider?.destroy(); const host=document.querySelector('#host'); host.replaceChildren();host.style.width=width+'px';
    document.documentElement.dataset.theme=theme;document.documentElement.dataset.themeMode=mode;
    window.slider=createSlider(config);host.append(window.slider.element);
  };window.ready=true;</script></body></html>`, { headers: { "Content-Type": "text/html" } });
} });
});
test.afterAll(() => { server.stop(true); });

const readSliderStops = (page: Page, direction: "ltr" | "rtl") => page.evaluate(direction => {
  const track = document.querySelector(".mtrl-slider__track")!.getBoundingClientRect();
  const logicalStart = (box: DOMRect) => direction === "rtl" ? track.right - box.right : box.left - track.left;
  const icon = document.querySelector<HTMLElement>(".mtrl-slider__inset-icon:not([hidden])");
  return {
    stops: Array.from(document.querySelectorAll<HTMLElement>(".mtrl-slider__dot:not([hidden])"), dot => {
      const box = dot.getBoundingClientRect();
      return [Math.round(logicalStart(box)), box.width, box.height];
    }),
    icon: icon && {
      start: Math.round(logicalStart(icon.getBoundingClientRect())),
      inactive: icon.classList.contains("mtrl-slider__inset-icon--inactive"),
    },
  };
}, direction);

test("vertical track presses keep the full handle length from the first frame through release", async ({ page }) => {
  await page.goto(`http://127.0.0.1:${server.port}/?motion`);
  await page.waitForFunction(() => window.ready);
  const cases: SliderConfig[] = [
    ...(["XS", "S", "M", "L", "XL"] as const).map(size => ({ size })),
    { centered: true, min: -50, max: 50, value: -20 },
    { range: true, secondValue: 80 },
    { variant: "baseline" },
  ];
  for (const topToBottom of [false, true]) {
    for (const config of cases) {
      const name = JSON.stringify({ ...config, topToBottom });
      await page.evaluate(json => {
        window.mount(JSON.parse(json), 160, "baseline", "light");
        window.slider.element.style.height = "360px";
      }, JSON.stringify({ value: 20, orientation: "vertical", topToBottom, showValue: false, ...config }));
      await settle(page);
      const track = await page.locator(".mtrl-slider__track").boundingBox();
      assert(track, name);
      const x = track.x + track.width / 2;
      const y = (fraction: number) => track.y + track.height * (topToBottom ? fraction : 1 - fraction);
      await page.mouse.move(x, y(0.55));
      const rest = await page.evaluate(() => {
        const handles = [...document.querySelectorAll<HTMLElement>(".mtrl-slider__handle")];
        const read = () => handles.map(handle => {
          const bar = getComputedStyle(handle, "::before");
          return [parseFloat(bar.width), parseFloat(bar.height)];
        });
        const frames: number[][][] = [];
        let frame = 0;
        const sample = () => { frames.push(read()); frame = requestAnimationFrame(sample); };
        window.addEventListener("mousedown", () => {
          frame = requestAnimationFrame(sample);
          window.addEventListener("mouseup", () => {
            cancelAnimationFrame(frame);
            frames.push(read());
          }, { capture: true, once: true });
        }, { capture: true, once: true });
        Object.assign(window, { handleTrace: { frames, read } });
        return { bars: read(), widths: handles.map(handle => handle.getBoundingClientRect().width) };
      });
      await page.mouse.down();
      try {
        await settle(page);
        await page.mouse.move(x, y(0.65), { steps: 4 });
        await settle(page);
      } finally {
        await page.mouse.up();
      }
      await settle(page);
      const { frames, released } = await page.evaluate(() => {
        const trace = (window as unknown as { handleTrace: { frames: number[][][]; read(): number[][] } }).handleTrace;
        return { frames: trace.frames, released: trace.read() };
      });
      const count = config.range ? 2 : 1;
      assert.equal(rest.bars.length, count, name);
      const expected = rest.widths.map(width => [width, config.variant === "baseline" ? width : 2]);
      assert.deepEqual(rest.bars, rest.widths.map(width => [width, config.variant === "baseline" ? width : 4]), name);
      assert(frames.length >= 3, `${name}: sampled the held press and release`);
      for (const [index, bars] of frames.entries()) assert.deepEqual(bars, expected, `${name} frame ${index}`);
      assert.deepEqual(released, rest.bars, `${name}: restored dimensions`);
    }
  }
});

for (const direction of ["ltr", "rtl"] as const) {
  for (const withIcon of [false, true]) {
    test(`standard slider stops in ${direction} ${withIcon ? "with" : "without"} an inset icon`, async ({ page }) => {
      await page.goto(`http://127.0.0.1:${server.port}`);
      await page.waitForFunction(() => window.ready);
      const scales = [
        { value: 5 }, { value: 60 }, { value: 100 },
        { value: 6, max: 10, step: 1 },
        { value: 60, max: 100, step: 10 },
        { value: 0.6, max: 1, step: 0.01 },
      ];
      const measurements = [];
      for (const scale of scales) {
        await page.evaluate(({ direction, scale, withIcon }) => {
          document.documentElement.dir = direction;
          window.mount({
            size: "M", ...scale, label: "Volume",
            ...(withIcon && { insetIcon: '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>' }),
          }, 320, "baseline", "light");
        }, { direction, scale, withIcon });
        await settle(page);
        measurements.push({ scale, ...await readSliderStops(page, direction) });
      }
      assert.deepEqual(measurements.map(({ scale, stops }) => ({ scale, stops })), [
        { scale: { value: 5 }, stops: [[312, 4, 4]] },
        { scale: { value: 60 }, stops: [[312, 4, 4]] },
        { scale: { value: 100 }, stops: [] },
        { scale: { value: 6, max: 10, step: 1 }, stops: [[312, 4, 4]] },
        { scale: { value: 60, max: 100, step: 10 }, stops: [[312, 4, 4]] },
        { scale: { value: 0.6, max: 1, step: 0.01 }, stops: [[312, 4, 4]] },
      ]);
      if (withIcon) {
        assert.equal(measurements[0]!.icon?.inactive, true, "at a low value the icon moves to the inactive track");
        assert.deepEqual(measurements[1]!.icon, { start: 6, inactive: false });
      }
    });
  }

  for (const { variant, config, offsets } of [
    { variant: "standard", config: { value: 40 }, offsets: [312] },
    { variant: "centered", config: { centered: true, min: -50, max: 50, value: 20 }, offsets: [4, 312] },
    { variant: "range", config: { range: true, value: 20, secondValue: 70 }, offsets: [4, 312] },
  ]) {
    test(`slider variant stops for ${variant} in ${direction}`, async ({ page }) => {
      await page.goto(`http://127.0.0.1:${server.port}`);
      await page.waitForFunction(() => window.ready);
      await page.evaluate(({ direction, config }) => {
        document.documentElement.dir = direction;
        window.mount({ ...config, size: "M", label: "Volume" }, 320, "baseline", "light");
      }, { direction, config });
      await settle(page);
      assert.deepEqual((await readSliderStops(page, direction)).stops, offsets.map(offset => [offset, 4, 4]));
    });
  }
}

for (const mode of ["light", "dark"] as const) {
  for (const disabled of [false, true]) {
    test(`selected tick paint in ${mode}, ${disabled ? "disabled" : "enabled"}`, async ({ page }) => {
      await page.goto(`http://127.0.0.1:${server.port}`);
      await page.waitForFunction(() => window.ready);
      const measurements = await page.evaluate(({ mode, disabled }) => {
        const configurations = [
          { value: 60 },
          { value: 60, centered: true, min: -100 },
          { value: 20, range: true, secondValue: 80 },
        ];
        return configurations.map(config => {
          window.mount({ ...config, size: "M", ticks: true, step: 10, disabled, label: "Volume" }, 320, "baseline", mode);
          const layer = document.querySelector<HTMLElement>(".mtrl-slider__ticks--active:not([hidden])")!;
          const path = layer.querySelector("svg path")!;
          return {
            drawn: layer.getBoundingClientRect().width > 0,
            stroke: getComputedStyle(path).stroke,
            opacity: getComputedStyle(layer).opacity,
          };
        });
      }, { mode, disabled });
      const stroke = disabled
        ? mode === "light" ? "rgb(245, 239, 247)" : "rgb(50, 47, 53)"
        : mode === "light" ? "rgb(255, 255, 255)" : "rgb(56, 30, 114)";
      const expected = { drawn: true, stroke, opacity: disabled ? "0.12" : "1" };
      assert.deepEqual(measurements, [expected, expected, expected], "standard, centered and range selected tick paint");
    });
  }
}

interface CenteredScenario {
  name: string;
  rtl?: boolean;
  vertical?: boolean;
  topToBottom?: boolean;
  shadow?: boolean;
  retarget?: boolean;
  reduced?: boolean;
  reduceInFlight?: boolean;
  unregistered?: boolean;
}

const centeredScenarios: readonly CenteredScenario[] = [
  { name: "the factory" },
  { name: "inherited RTL", rtl: true },
  { name: "vertical", vertical: true },
  { name: "top-to-bottom vertical", vertical: true, topToBottom: true },
  { name: "shadow-only styles", shadow: true },
  { name: "retargeting in flight", retarget: true },
  { name: "reduced motion", reduced: true },
  { name: "reduction in flight", reduceInFlight: true },
  { name: "without property registration", unregistered: true },
];

for (const options of centeredScenarios) {
  test(`centered slider keeps its fill anchored during a cross-center settle for ${options.name}`, async ({ page }) => {
    if (options.unregistered) await page.addInitScript(() => Object.defineProperty(CSS, "registerProperty", { value: undefined }));
    await page.emulateMedia({ reducedMotion: options.reduced ? "reduce" : "no-preference" });
    await page.goto(`http://127.0.0.1:${server.port}/${options.shadow ? "centered-element" : "?motion"}`);
    if (options.shadow) {
      await page.waitForFunction(() => window.elementReady);
    } else {
      await page.waitForFunction(() => window.ready);
      await page.evaluate(({ rtl, vertical, topToBottom }) => {
        if (rtl) document.documentElement.style.direction = "rtl";
        window.mount({
          centered: true, min: -50, max: 50, value: 20, size: "M", showValue: false, ariaLabel: "Volume",
          orientation: vertical ? "vertical" : "horizontal", topToBottom,
        }, 320, "baseline", "light");
        if (vertical) window.slider.element.style.height = "320px";
      }, options);
    }
    await settle(page);
    const track = await page.locator(".mtrl-slider__track").boundingBox();
    assert(track);
    const along = (options.vertical ? track.height : track.width) - 12;
    const offset = 6 + along * 0.21;
    const x = options.vertical ? track.x + track.width / 2 : options.rtl ? track.x + track.width - offset : track.x + offset;
    const y = !options.vertical ? track.y + track.height / 2 : options.topToBottom ? track.y + offset : track.y + track.height - offset;
    await page.mouse.move(x, y);
    await page.evaluate(({ shadow, vertical }) => {
      const root = shadow ? document.querySelector("m-slider")!.shadowRoot! : document;
      const slider = root.querySelector(".mtrl-slider")!;
      const track = root.querySelector(".mtrl-slider__track")!.getBoundingClientRect();
      const center = vertical ? track.y + track.height / 2 : track.x + track.width / 2;
      const fill = root.querySelector(".mtrl-slider__segment--active")!;
      const handle = root.querySelector(".mtrl-slider__handle")!;
      window.centeredSettleFrames = new Promise(resolve => {
        document.addEventListener("pointerdown", () => {
          const start = performance.now();
          const frames: CenteredFrame[] = [];
          const sample = () => {
            const fillBox = fill.getBoundingClientRect();
            const handleBox = handle.getBoundingClientRect();
            const handleCenter = vertical ? handleBox.y + handleBox.height / 2 : handleBox.x + handleBox.width / 2;
            const bar = getComputedStyle(handle, "::before");
            const halfBar = parseFloat(vertical ? bar.height : bar.width) / 2;
            const barStart = handleCenter - halfBar;
            const barEnd = handleCenter + halfBar;
            const fillStart = vertical ? fillBox.top : fillBox.left;
            const fillEnd = vertical ? fillBox.bottom : fillBox.right;
            frames.push({
              handleCenter: handleCenter - center,
              fillWidth: fillEnd - fillStart,
              centerDrift: Math.min(Math.abs(fillStart - center), Math.abs(fillEnd - center)),
              gap: Math.max(0, barStart - fillEnd, fillStart - barEnd),
              overlap: Math.max(0, Math.min(barEnd, fillEnd) - Math.max(barStart, fillStart)),
              settling: slider.classList.contains("mtrl-slider--settling"),
            });
            if (performance.now() - start < 650) requestAnimationFrame(sample);
            else resolve(frames);
          };
          requestAnimationFrame(sample);
        }, { capture: true, once: true });
      });
    }, options);
    await page.mouse.down();
    if (options.retarget || options.reduceInFlight) {
      if (options.retarget) {
        const retarget = await page.evaluate(() => {
          const handle = window.slider.element.querySelector(".mtrl-slider__handle")!;
          const container = window.slider.element.querySelector(".mtrl-slider__container")!;
          const positionSpring = () => container.getAnimations().find(animation =>
            animation instanceof CSSTransition && animation.transitionProperty === "--mtrl-slider-centered-position");
          const first = positionSpring();
          if (!first || first.playState !== "running") throw new Error("Missing first centered position transition");
          // Firefox can read the last painted frame but retarget from the
          // spring's later position. Compare both positions at the same time.
          first.pause();
          first.currentTime = 100;
          const previous = handle.getBoundingClientRect().x;
          window.slider.setValue(32);
          const moved = Math.abs(handle.getBoundingClientRect().x - previous);
          const second = positionSpring();
          return { moved, resumed: second !== first && second?.playState === "running" };
        });
        assert(retarget.moved <= 0.5, `retarget moved ${retarget.moved}px at the same spring time`);
        assert(retarget.resumed, "retarget starts a new position transition");
      } else {
        await page.waitForTimeout(100); // Interrupt the first spring while it is still running.
        await page.emulateMedia({ reducedMotion: "reduce" });
        assert.equal(await page.locator(".mtrl-slider__container").evaluate(container => container.getAnimations().length), 0);
      }
      await page.waitForTimeout(150);
    } else {
      await page.waitForTimeout(250); // Reproduce the pointer hold before release.
    }
    await page.mouse.up();
    const frames = await page.evaluate(() => window.centeredSettleFrames);
    assert.equal(await page.getByRole("slider").getAttribute("aria-valuenow"), options.retarget ? "32" : "-29");
    if (options.retarget) {
      assert(Math.abs(frames.at(-1)!.handleCenter - along * 0.32) <= 0.5, "retarget reaches the new value");
    }
    const moving = frames.filter(frame => frame.settling);
    const filled = moving.filter(frame => frame.fillWidth > 0.5);
    const positions = new Set(moving.map(frame => Math.round(frame.handleCenter))).size;
    if (options.reduced || options.unregistered) assert.equal(positions, 1, "the geometry snaps together");
    else assert(positions > 3, "the trace captures the handle in motion");
    assert(filled.length > 0, "the trace captures visible fill while settling");
    const tolerance = 0.5;
    assert.deepEqual({
      anchored: filled.every(frame => frame.centerDrift <= tolerance),
      maintainsGap: filled.every(frame => frame.gap >= 6 - tolerance),
      clearsHandle: filled.every(frame => frame.overlap <= tolerance),
      collapsesNearCenter: moving.every(frame => Math.abs(frame.handleCenter) >= 6 || frame.fillWidth <= tolerance),
    }, {
      anchored: true, maintainsGap: true, clearsHandle: true, collapsesNearCenter: true,
    });
  });
}

test("slider", async ({ launch, browserName }) => {
const engine = browserName;
const artifacts = resolve(engine === "chromium" ? "analysis/slider-dom" : `analysis/slider-dom-${engine}`);
await mkdir(artifacts, { recursive: true });
const context = engine === "chromium" ? await launch() as BrowserContext : null;
const browser = context?.browser() ?? await launch();
  const page = await browser.newPage({ viewport: { width: 600, height: 250 }, reducedMotion: "reduce" });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.port}`);
  await page.waitForFunction(() => window.ready);
  // The computed accessibility names fixture uses CDP and is run in Chromium.
  if (engine === "chromium") await checkSliderNames(page, artifacts);
  const old = reference ? await browser.newPage({ viewport: { width: 600, height: 250 }, reducedMotion: "reduce" }) : null;
  if (old) { await old.goto(`http://127.0.0.1:${server.port}/?reference`); await old.waitForFunction(() => window.ready); }
  const scenarios: (SliderConfig & { name: string })[] = [
    { name: "single", value: 35 }, { name: "minimum", value: 0 }, { name: "maximum", value: 100 },
    { name: "range", range: true, value: 20, secondValue: 80 },
    { name: "close-range", range: true, value: 49, secondValue: 51 },
    { name: "center-positive", centered: true, min: -100, value: 35 },
    { name: "center-negative", centered: true, min: -100, value: -35 },
    { name: "center-zero", centered: true, min: -100, value: 0 },
    { name: "ticks", ticks: true, step: 10, value: 30 },
    { name: "disabled-ticks", ticks: true, step: 10, value: 30, disabled: true },
  ];
  const comparisons: { name: string; changedPixels: number; pixels: number; percent: number }[] = [];
  for (const size of ["XS", "S", "M", "L", "XL"]) for (const width of [96, 320]) for (const scenario of scenarios) {
    const name = `${scenario.name}-${size}-${width}`;
    const theme = width === 96 ? "highcontrast" : "baseline", mode = width === 96 ? "dark" : "light";
    for (const target of [page, ...(old ? [old] : [])]) {
      await target.evaluate(({ config, width, theme, mode }) => window.mount(JSON.parse(config), width, theme, mode), { config: JSON.stringify({ ...scenario, size, label: "Volume" }), width, theme, mode });
      await settle(target);
    }
    assert.equal(await page.locator("canvas").count(), 0);
    const handles = page.getByRole("slider");
    assert.equal(await handles.count(), scenario.range ? 2 : 1);
    assert.equal(await handles.first().getAttribute("aria-valuenow"), String(scenario.value));
    const geometry = await page.evaluate(() => {
      const centers = [...document.querySelectorAll('[role="slider"]')].map(handle => {
        const rect = handle.getBoundingClientRect(); return rect.x + rect.width / 2;
      });
      return [...document.querySelectorAll('.mtrl-slider__segment')].every(segment => {
        const rect = segment.getBoundingClientRect();
        return rect.width < 0.1 || centers.every(center => rect.right <= center - 5.8 || rect.left >= center + 5.8);
      });
    });
    assert(geometry, `${name}: track intrudes into the handle gap`);
    const png = await page.locator("#host").screenshot({ path: `${artifacts}/${name}.png` });
    if (old) {
      const before = await old.locator("#host").screenshot({ path: `${artifacts}/${name}-canvas.png` });
      const result = await page.evaluate(async ({ a, b }) => {
        const decode = async (data: string) => { const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode(); const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height; const ctx = canvas.getContext("2d")!; ctx.drawImage(image, 0, 0); return { width: image.width, height: image.height, data: ctx.getImageData(0, 0, image.width, image.height).data }; };
        const [first, second] = await Promise.all([decode(a), decode(b)]);
        if (first.width !== second.width || first.height !== second.height) throw new Error("Slider bounds changed");
        let changedPixels = 0;
        for (let i = 0; i < first.data.length; i += 4) {
          if ([0, 1, 2].some(c => Math.abs(first.data[i + c] - second.data[i + c]) > 12)) changedPixels++;
        }
        return { changedPixels, pixels: first.width * first.height, percent: changedPixels / (first.width * first.height) * 100 };
      }, { a: before.toString("base64"), b: png.toString("base64") });
      comparisons.push({ name, ...result });
    }
  }
  // Real API, keyboard, pointer, resizing and lifecycle checks.
  await page.evaluate(() => window.mount({ value: 20, step: 10, label: "Volume" }, 320, "baseline", "light"));
  await settle(page);
  const handle = page.getByRole("slider");
  await handle.focus(); await page.keyboard.press("ArrowRight");
  assert.equal(await handle.getAttribute("aria-valuenow"), "30");
  await page.keyboard.press("End"); assert.equal(await handle.getAttribute("aria-valuenow"), "100");
  await page.keyboard.press("Home"); assert.equal(await handle.getAttribute("aria-valuenow"), "0");
  const box = await page.locator(".mtrl-slider__container").boundingBox(); assert(box);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  assert.equal(await handle.getAttribute("aria-valuenow"), "50");
  await page.evaluate(() => { const s = window.slider; s.setColor("secondary"); s.setSize("XL"); s.showTicks(true); s.setStep(5); });
  assert(await page.locator(".mtrl-slider__ticks").first().isVisible());
  await page.evaluate(() => { (document.querySelector("#host") as HTMLElement).style.width = "96px"; });
  await settle(page);
  const resized = await handle.boundingBox(); assert(resized);
  assert(Math.abs(resized.x + resized.width / 2 - (24 + 48)) < 1, "Handle lost alignment after resize");
  await page.evaluate(() => { const s = window.slider; s.disable(); });
  assert.equal(await handle.getAttribute("aria-disabled"), "true");
  await page.evaluate(() => { const s = window.slider; s.enable(); s.destroy(); });
  assert.equal(await page.getByRole("slider").count(), 0);

  // M3 conformance, measured on the painted page. Positions are
  // relative to the track, in CSS pixels; the host is 320px wide.
  const paint = async (config: SliderConfig, height = 0) => {
    // As a JSON string, like the scenarios above: SliderConfig is too deep a type to
    // cross page.evaluate's serialisation types.
    await page.evaluate(({ config, height }) => {
      window.mount(JSON.parse(config), 320, "baseline", "light");
      (document.querySelector("#host") as HTMLElement).style.height = height ? `${height}px` : "";
    }, { config: JSON.stringify(config), height });
    await settle(page);
    return page.evaluate(() => {
      const trackElement = document.querySelector<HTMLElement>(".mtrl-slider__track")!;
      const track = trackElement.getBoundingClientRect();
      const centre = (el: Element) => { const b = el.getBoundingClientRect(); return { x: b.x + b.width / 2 - track.x, y: b.y + b.height / 2 - track.y }; };
      const icon = document.querySelector<HTMLElement>(".mtrl-slider__inset-icon");
      const iconBox = icon && !icon.hidden ? icon.getBoundingClientRect() : null;
      return {
        track: { width: track.width, height: track.height },
        // What the track does to its pieces, and what each piece carries at its ends.
        clip: { overflow: getComputedStyle(trackElement).overflow, radius: getComputedStyle(trackElement).borderTopLeftRadius },
        segments: [...document.querySelectorAll<HTMLElement>(".mtrl-slider__segment")].map(segment => {
          const box = segment.getBoundingClientRect();
          const style = getComputedStyle(segment);
          return {
            x: box.x - track.x,
            width: box.width,
            radius: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius],
          };
        }),
        handles: [...document.querySelectorAll('[role="slider"]')].map(h => ({ ...centre(h), orientation: h.getAttribute("aria-orientation") })),
        dots: [...document.querySelectorAll<HTMLElement>(".mtrl-slider__dot")].filter(dot => !dot.hidden).map(dot => {
          const style = getComputedStyle(dot);
          return {
            ...centre(dot),
            active: dot.classList.contains("mtrl-slider__dot--active"),
            background: style.backgroundColor,
            opacity: style.opacity,
          };
        }),
        icon: iconBox && { x: iconBox.x - track.x, y: iconBox.y - track.y, size: iconBox.width, inactive: icon!.classList.contains("mtrl-slider__inset-icon--inactive") },
      };
    });
  };
  const near = (actual: number, expected: number, what: string) =>
    assert(Math.abs(actual - expected) < 1, `${what}: ${actual} where M3 puts ${expected}`);
  // The standard slider marks only the inactive end, 6px from the track end.
  let shown = await paint({ value: 50, label: "Volume" });
  near(shown.handles[0]!.x, 160, "standard handle");
  assert.deepEqual(shown.dots.map(dot => [Math.round(dot.x), dot.active]), [[314, false]], "standard inactive stop");
  assert.equal(shown.dots[0]!.background, "rgb(29, 25, 43)", "enabled inactive stop on-secondary-container");
  assert.equal(shown.dots[0]!.opacity, "1", "enabled inactive stop opacity");
  const disabledStandard = await paint({ value: 50, disabled: true, label: "Volume" });
  assert.deepEqual(disabledStandard.dots.map(dot => [Math.round(dot.x), dot.active]), [[314, false]], "disabled standard inactive stop");
  assert.equal(disabledStandard.dots[0]!.background, "rgb(29, 27, 32)", "disabled inactive stop on-surface");
  assert.equal(disabledStandard.dots[0]!.opacity, "0.38", "disabled inactive stop opacity");

  shown = await paint({ step: 10, ticks: true, value: 50, label: "Volume" });
  assert.deepEqual(shown.dots, [], "discrete tick marks replace the separate stops");
  // Range and centred sliders are inactive at both ends, so both carry an inactive stop.
  for (const config of [{ range: true, value: 20, secondValue: 80 }, { centered: true, min: -50, max: 50, value: 25 }]) {
    shown = await paint({ ...config, label: "Volume" });
    assert.deepEqual(shown.dots.map(dot => Math.round(dot.x)), [6, 314], `stops of ${JSON.stringify(config)}`);
    assert.deepEqual(shown.dots.map(dot => dot.active), [false, false], `inactive stops of ${JSON.stringify(config)}`);
  }
  // The ends of the track, at the values that used to lose them. Each piece owns
  // both of its ends: the outer corner of its size where it reaches an end of the
  // slider and the 2dp inside corner (TrackInsideCornerSize) at a handle gap. Nothing
  // clips the track, so a piece shorter than the corner keeps its own end. Before,
  // 10% of an L slider showed no active track and 90% no trailing one, a short piece
  // at an end was cut flat by the track's radius, and the stop sat a whole corner in.
  const outerCorners = { L: 16, XL: 28 } as const, GAP = 8, WIDTH = 320, END_INSET = 6;
  for (const named of ["L", "XL"] as const) {
    const corner = outerCorners[named];
    for (const value of [0, 5, 10, 50, 90, 95, 100]) {
      shown = await paint({ size: named, value, label: "Volume" });
      const name = `${named} slider at ${value}%`;
      assert.equal(shown.clip.overflow, "visible", `${name}: the track clips its pieces`);
      assert.equal(shown.clip.radius, "0px", `${name}: the track carries a corner`);
      // Positions in CSS pixels from the track's start. The front is where the
      // handle is drawn — the fraction plus the 6 px end inset — and the trailing
      // piece runs to the track's end; both stop one gap from the handle, and a
      // piece that would only fill an end's inset is dropped.
      const fraction = value / 100;
      const front = WIDTH * fraction + END_INSET * (1 - 2 * fraction), [, active, trailing] = shown.segments;
      const activeLength = front - GAP <= END_INSET ? 0 : front - GAP;
      near(active!.x, 0, `${name}: active track start`);
      near(active!.width, activeLength, `${name}: active track length`);
      // Top-left, top-right, bottom-right, bottom-left: a standard slider runs left
      // to right, so the outer corner is on its outer side and 2px at the gap.
      if (active!.width > 0) assert.deepEqual(active!.radius, [`${corner}px`, "2px", "2px", `${corner}px`], `${name}: active track corners`);
      if (trailing!.width > 0) {
        near(trailing!.x, front + GAP, `${name}: trailing track start`);
        near(trailing!.x + trailing!.width, WIDTH, `${name}: trailing track end`);
        assert.deepEqual(trailing!.radius, ["2px", `${corner}px`, `${corner}px`, "2px"], `${name}: trailing track corners`);
      } else assert(value === 0 || value === 100, `${name}: the trailing track is missing`);
      // The inactive stop is 6px from the end, while that track piece is drawn.
      assert.deepEqual(shown.dots.map(dot => [Math.round(dot.x), dot.active]),
        trailing!.width > 0 ? [[WIDTH - 6, false]] : [], `${name}: inactive end stop`);
    }
  }
  // Every value: both pieces sit inside the track, they stop one gap from the
  // handle, and neither is missing while it has room. A piece shorter than the
  // corner used to be collapsed to nothing, which is the bug this keeps out.
  const swept = await page.evaluate(() => {
    window.mount({ size: "XL", value: 0, label: "Volume" }, 320, "baseline", "light");
    const missing: number[] = [];
    for (let value = 0; value <= 100; value++) {
      window.slider.setValue(value);
      const track = document.querySelector(".mtrl-slider__track")!.getBoundingClientRect();
      const [active, trailing] = [...document.querySelectorAll(".mtrl-slider__segment")].slice(1).map(segment => segment.getBoundingClientRect());
      // When a piece is drawn it reaches its end of the track. It is dropped only
      // where the 6 px end inset leaves it no room past the end (values 0 to 2
      // and 98 to 100 on an XL slider, in place of a stub).
      if (active!.width > 0.1 && active!.left - track.left > 0.5) missing.push(value);
      if (trailing!.width > 0.1 && track.right - trailing!.right > 0.5) missing.push(value);
      if (value >= 5 && value <= 95 && (active!.width < 0.1 || trailing!.width < 0.1)) missing.push(value);
    }
    return missing;
  });
  assert.deepEqual(swept, [], "values at which a piece of track is missing or short of its end");
  // The inset icon: 24px on M, 6px into the active track, centred across it...
  shown = await paint({ value: 50, size: "M", insetIcon: '<svg viewBox="0 0 24 24"><path d="M3 9h4l5-5v16l-5-5H3z"/></svg>', label: "Volume" });
  assert(shown.icon && !shown.icon.inactive, "inset icon on the active track");
  near(shown.icon.x, 6, "inset icon start"); near(shown.icon.y, 8, "inset icon centring"); near(shown.icon.size, 24, "inset icon size");
  // ...and 6px into the inactive track when the active one cannot hold it: the
  // handle at 16 + 0.9 of the 6 px end inset, the inactive track from the handle + 8.
  shown = await paint({ value: 5, size: "M", insetIcon: '<svg viewBox="0 0 24 24"><path d="M3 9h4l5-5v16l-5-5H3z"/></svg>', label: "Volume" });
  assert(shown.icon?.inactive, "inset icon moves to the inactive track");
  near(shown.icon!.x, 16 + END_INSET * 0.9 + 8 + 6, "inset icon on the inactive track");
  // Vertical: zero at the bottom, the size a thickness, the length the slider's height.
  // A visible label sits above and takes its share of that height, so these carry
  // an accessible name only and the track gets all 240px.
  shown = await paint({ orientation: "vertical", size: "L", value: 60, ariaLabel: "Volume" }, 240);
  assert.equal(shown.handles[0]!.orientation, "vertical");
  near(shown.track.height, 240, "vertical track length"); near(shown.track.width, 56, "vertical track thickness");
  near(shown.handles[0]!.y, 240 - (144 + END_INSET * (1 - 2 * 0.6)), "vertical handle"); near(shown.handles[0]!.x, 28, "vertical handle centring");
  assert.deepEqual(shown.dots.map(dot => [Math.round(dot.y), dot.active]), [[6, false]], "vertical inactive stop");
  // A vertical slider turns the corners with its axis: the outer end is the one the
  // axis starts from, which is the bottom unless topToBottom.
  assert.deepEqual(shown.segments[1]!.radius, ["2px", "2px", "16px", "16px"], "vertical track corners");
  shown = await paint({ orientation: "vertical", topToBottom: true, size: "L", value: 25, ariaLabel: "Volume" }, 240);
  near(shown.handles[0]!.y, 60 + END_INSET * (1 - 2 * 0.25), "top-to-bottom handle");
  assert.deepEqual(shown.segments[1]!.radius, ["16px", "16px", "2px", "2px"], "top-to-bottom track corners");

  // The icon beside the track, level with it, before or after it; the label above or
  // below (both positions used to change nothing on screen).
  const icon = '<svg viewBox="0 0 24 24"><path d="M3 9h4l5-5v16l-5-5H3z"/></svg>';
  for (const [iconPosition, labelPosition] of [["start", "start"], ["end", "end"]] as const) {
    await paint({ value: 50, icon, iconPosition, label: "Volume", labelPosition });
    const placed = await page.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const track = box(".mtrl-slider__track"), icon = box(".mtrl-slider__icon"), label = box(".mtrl-slider__label");
      return { trackTop: track.top, trackBottom: track.bottom, trackLeft: track.left, trackRight: track.right, trackMiddle: track.top + track.height / 2,
        iconLeft: icon.left, iconRight: icon.right, iconMiddle: icon.top + icon.height / 2, labelTop: label.top, labelBottom: label.bottom, labelLeft: label.left };
    });
    near(placed.iconMiddle, placed.trackMiddle, `${iconPosition} icon level with the track`);
    if (iconPosition === "start") assert(placed.iconRight <= placed.trackLeft, "a start icon sits before the track");
    else assert(placed.iconLeft >= placed.trackRight, "an end icon sits after the track");
    if (labelPosition === "start") assert(placed.labelBottom <= placed.trackTop, "a start label sits above the track");
    else assert(placed.labelTop >= placed.trackBottom, "an end label sits below the track");
    near(placed.labelLeft, placed.trackLeft, `${labelPosition} label aligned with the track`);
  }

  // Motion without an indicator: a tap settles on the default spatial
  // spring (peaks about 270ms in, about 1.5% over, settled by 450ms), which the M3 sliders
  // video approaches (about 300ms, 3-5%); nothing moves on the first render or in a drag.
  const moving = await browser.newPage({ viewport: { width: 600, height: 250 } });
  moving.on("pageerror", error => errors.push(error.message));
  await moving.goto(`http://127.0.0.1:${server.port}/?motion`);
  await moving.waitForFunction(() => window.ready);
  await moving.evaluate(() => window.mount({ value: 50, label: "Volume", showValue: false }, 320, "baseline", "light"));
  await moving.waitForTimeout(60); // stays: the first render and the spring are under test
  assert(!(await moving.locator(".mtrl-slider--settling").count()), "the first render settles");
  const track = (await moving.locator(".mtrl-slider__container").boundingBox())!;
  // Capture the settled center before clicking. The first sampled frame can
  // arrive after the spring has already moved the handle.
  const from = await moving.getByRole("slider").evaluate(handle => new Promise<number>(resolve => {
    requestAnimationFrame(() => {
      const box = handle.getBoundingClientRect();
      resolve(box.x + box.width / 2);
    });
  }));
  await moving.evaluate(() => {
    const handle = document.querySelector('[role="slider"]')!;
    const trace: Window["tapTrace"] = { began: null, samples: [] };
    window.tapTrace = trace;
    document.addEventListener("pointerdown", () => { trace.began = performance.now(); }, { capture: true, once: true });
    const frame = (timestamp: number) => {
      const box = handle.getBoundingClientRect();
      trace.samples.push([timestamp, box.x + box.width / 2]);
      if (trace.began === null || timestamp - trace.began < 900) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await moving.mouse.click(track.x + track.width * 0.8, track.y + track.height / 2);
  await moving.waitForTimeout(1000); // stays: the first render and the spring are under test
  const { began, samples } = await moving.evaluate(() => window.tapTrace);
  assert(began !== null, "the tap reached the slider page");
  const to = samples[samples.length - 1]![1];
  const peak = samples.reduce((a, b) => (b[1] > a[1] ? b : a));
  const overshoot = (peak[1] - to) / (to - from) * 100, peakAfter = peak[0] - began;
  const settledAfter = samples.find(([t, x]) => t > peak[0] && Math.abs(x - to) < 0.5)![0] - began;
  assert(overshoot > 0.5 && overshoot < 4, `tap overshoot ${overshoot.toFixed(2)}%`);
  assert(peakAfter > 150 && peakAfter < 400, `tap peaks after ${Math.round(peakAfter)}ms`);
  assert(settledAfter < 600, `tap settles after ${Math.round(settledAfter)}ms`);
  // A drag follows the pointer: no settling while it moves.
  const handleBox = (await moving.getByRole("slider").boundingBox())!;
  await moving.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await moving.mouse.down();
  await moving.mouse.move(track.x + track.width * 0.3, track.y + track.height / 2, { steps: 5 });
  assert(!(await moving.locator(".mtrl-slider--settling").count()), "a drag settles");
  await moving.mouse.up();
  await moving.close();
  assert.deepEqual(errors, []);

  // At each extreme, the opposite end tick is fully visible. Use the DOM
  // handle positions to identify it, and sample the local track/tick colours.
  const endpoints = await browser.newPage({
    viewport: { width: 600, height: 250 }, reducedMotion: "reduce", deviceScaleFactor: dpr,
  });
  await endpoints.goto(`http://127.0.0.1:${server.port}`);
  await endpoints.waitForFunction(() => window.ready);

  type RGB = [number, number, number];
  const distance = (a: RGB, b: RGB) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  const classify = async (active: boolean, file?: string) => {
    const png = await endpoints.locator("#host").screenshot(file ? { path: file } : undefined);
    return endpoints.evaluate(async ({ data, active }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d")!;
      const pixel = (data: Uint8ClampedArray, x: number): RGB => [data[x * 4]!, data[x * 4 + 1]!, data[x * 4 + 2]!];
      ctx.drawImage(image, 0, 0);
      const host = document.querySelector("#host")!.getBoundingClientRect();
      const track = document.querySelector(".mtrl-slider__track")!.getBoundingClientRect();
      const scale = image.width / host.width;
      const y = Math.floor((track.top - host.top + track.height / 2) * scale);
      const row = ctx.getImageData(0, y, image.width, 1).data;
      const handle = document.querySelector('[role="slider"]')!.getBoundingClientRect();
      const tick = document.querySelector(active
        ? ".mtrl-slider__ticks--active"
        : ".mtrl-slider__ticks:not(.mtrl-slider__ticks--active)")!;
      const trackPiece = document.querySelector(active
        ? ".mtrl-slider__segment--active"
        : ".mtrl-slider__segment:not(.mtrl-slider__segment--active)")!;
      // Resolve the CSS colours through the same color space as the screenshot.
      const color = (css: string) => {
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        return pixel(ctx.getImageData(0, 0, 1, 1).data, 0);
      };
      return {
        scale,
        hostWidth: host.width,
        handle: handle.x - host.x + handle.width / 2,
        pixels: Array.from({ length: image.width }, (_, x) => pixel(row, x)),
        background: pixel(ctx.getImageData(2, 2, 1, 1).data, 0),
        tickColor: color(getComputedStyle(tick).color),
        trackColor: color(getComputedStyle(trackPiece).backgroundColor),
        segments: [...document.querySelectorAll(".mtrl-slider__segment")].flatMap(segment => {
          const rect = segment.getBoundingClientRect();
          return rect.width <= 0.5 ? [] : [{ from: rect.left - host.left, to: rect.right - host.left }];
        }),
      };
    }, { data: png.toString("base64"), active });
  };
  type Shot = Awaited<ReturnType<typeof classify>>;
  const endRows: { name: string; handle: number; tick: number; delta: number; bare: number; span: number; overshoot: boolean }[] = [];
  const endFailures: string[] = [];
  for (const size of ["XS", "S", "M", "L", "XL"] as const) {
    for (const dir of ["ltr", "rtl"] as const) {
      for (const mode of ["light", "dark"] as const) {
        const shots = {} as Record<"min" | "max", Shot>;
        for (const end of ["min", "max"] as const) {
          await endpoints.evaluate(({ config, dir, mode }) => {
            document.documentElement.dir = dir;
            window.mount(JSON.parse(config), 320, "baseline", mode);
          }, {
            config: JSON.stringify({ ticks: true, step: 10, value: end === "min" ? 0 : 100, size }),
            dir,
            mode,
          });
          await settle(endpoints);
          const preview = (size === "XS" || size === "L") && dir === "ltr"
            ? `${artifacts}/end-${size.toLowerCase()}-${mode}-${end}.png`
            : undefined;
          shots[end] = await classify(end === "max", preview);
          assert.equal(shots[end].scale, dpr, `${size} ${dir} ${mode} ${end}: screenshot scale`);
        }
        for (const end of ["min", "max"] as const) {
          const near = shots[end];
          const other = shots[end === "min" ? "max" : "min"];
          const name = `${size} ${dir} ${mode} ${end}`;
          // The search includes an off-centre dot, while excluding adjacent
          // ticks. Pixel centres are expressed in CSS px, including at 2×.
          const columns = other.pixels.flatMap((pixel, x) => {
            const position = (x + 0.5) / other.scale;
            if (Math.abs(position - near.handle) > 5) return [];
            const difference = distance(pixel, other.tickColor);
            return difference < distance(pixel, other.trackColor) && difference < distance(pixel, other.background) ? [x] : [];
          });
          if (columns.length === 0) {
            endFailures.push(`${name}: no painted tick near handle position ${near.handle}`);
            continue;
          }
          const tick = (columns[0]! + columns.at(-1)! + 1) / (2 * other.scale);
          const delta = Math.abs(near.handle - tick);
          const span = columns.length / other.scale;
          const bare = columns.filter(x => distance(near.pixels[x]!, near.background) <= 30).length / near.scale;
          const left = near.handle < near.hostWidth / 2;
          const overshoot = near.segments.some(segment => left ? segment.from < tick - 0.5 : segment.to > tick + 0.5);
          endRows.push({ name, handle: near.handle, tick, delta, bare, span, overshoot });
          if (delta > 0.5) endFailures.push(`${name}: handle ${near.handle}px is ${delta}px from the end tick at ${tick}px`);
          if (span < 3 || span > 5) endFailures.push(`${name}: end tick paints ${span}px of a 4px dot`);
          if (bare > 1) endFailures.push(`${name}: ${bare}px of the end tick span is unpainted at the handle`);
          if (overshoot) endFailures.push(`${name}: a track segment runs past the end tick at ${tick}px`);
        }
      }
    }
  }
  await endpoints.close();
  console.log(JSON.stringify({ engine, gzip: size.gzip, endTicks: endRows, endFailures }, null, 2));
  assert.deepEqual(endFailures, []);

  // The element path: the page's dir is outside the shadow root, where the slider
  // reads its direction. Value 40 on a 600px page must put the handle, the segments
  // and the stop at the mirror of their LTR boxes (#114): before, the lookup could
  // not cross the boundary and the RTL element kept every LTR position.
  const elementErrors: string[] = [];
  const elementBoxes = async (dir: "ltr" | "rtl") => {
    const elementPage = await browser.newPage({ viewport: { width: 600, height: 250 }, reducedMotion: "reduce" });
    elementPage.on("pageerror", error => elementErrors.push(error.message));
    await elementPage.goto(`http://127.0.0.1:${server.port}/element?dir=${dir}`);
    await elementPage.waitForFunction(() => window.elementReady);
    await settle(elementPage);
    const boxes = await elementPage.evaluate(() => {
      const host = document.querySelector("m-slider") as HTMLElement;
      const root = host.shadowRoot!;
      const box = (selector: string) => [...root.querySelectorAll<HTMLElement>(selector)]
        .map(element => { const rect = element.getBoundingClientRect(); const style = getComputedStyle(element); return { x: rect.x, w: rect.width, r: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius] }; })
        .filter(rect => rect.w > 0);
      return { handle: box("[part=handle]"), segment: box("[part=segment]"), dot: box("[part=dot]") };
    });
    await elementPage.close();
    return boxes;
  };
  const ltrElement = await elementBoxes("ltr"), rtlElement = await elementBoxes("rtl");
  assert.deepEqual(elementErrors, []);
  const mirrorOf = (box: { x: number; w: number }) => 600 - box.x - box.w;
  const mirrored = (what: string, ltr: { x: number; w: number }, rtl: { x: number; w: number }) =>
    assert(Math.abs(rtl.x - mirrorOf(ltr)) <= 1,
      `${what}: LTR x=${ltr.x.toFixed(2)} mirrors to ${mirrorOf(ltr).toFixed(2)}, RTL x=${rtl.x.toFixed(2)}`);
  assert.equal(rtlElement.handle.length, ltrElement.handle.length, "element slider handle count");
  assert.equal(rtlElement.segment.length, ltrElement.segment.length, "element slider segment count");
  assert.equal(rtlElement.dot.length, ltrElement.dot.length, "element slider stop count");
  mirrored("element slider handle", ltrElement.handle[0]!, rtlElement.handle[0]!);
  ltrElement.segment.forEach((segment, index) => mirrored(`element slider segment[${index}]`, segment, rtlElement.segment[index]!));
  if (ltrElement.dot[0]) mirrored("element slider stop", ltrElement.dot[0], rtlElement.dot[0]!);
  // A mirrored slider mirrors the pieces' corners too: the outer end is on the
  // right. The start piece of a standard slider is empty and the boxes drop it, so
  // the active piece is first in both lists.
  assert.deepEqual(ltrElement.segment[0]!.r, ["8px", "2px", "2px", "8px"], "LTR active track corners");
  assert.deepEqual(rtlElement.segment[0]!.r, ["2px", "8px", "8px", "2px"], "RTL active track corners");

  const timings: Record<string, number> = {};
  for (const [name, target] of [["dom", page], ["canvas", old]] as const) {
    if (!target) continue;
    timings[name] = await target.evaluate(() => {
      window.mount({ value: 20, ticks: true, step: 1 }, 320, "baseline", "light");
      const durations: number[] = [];
      for (let run = 0; run < 5; run++) {
        const start = performance.now();
        for (let i = 0; i < 200; i++) window.slider.setValue(i % 101, false);
        durations.push(performance.now() - start);
      }
      window.slider.destroy();
      return durations.sort((a,b) => a-b)[2];
    });
  }
  const report = { size, comparisons, updateMedianMs: timings, errors, elementRtl: { ltr: ltrElement, rtl: rtlElement }, motion: { overshoot, peakAfter, settledAfter } };
  await writeFile(`${artifacts}/report.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ size, updateMedianMs: timings, elementRtl: { ltr: ltrElement, rtl: rtlElement }, motion: { overshootPct: +overshoot.toFixed(2), peakAfterMs: Math.round(peakAfter), settledAfterMs: Math.round(settledAfter) }, comparisons: comparisons.length, worst: [...comparisons].sort((a,b) => b.percent-a.percent).slice(0,8) }, null, 2));
});
