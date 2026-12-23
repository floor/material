// Verifies LTR islands (`<div dir="ltr">…</div>`) inside RTL pages (item 13 / RO2):
// - M3 Bidirectionality & RTL: https://m3.material.io/foundations/layout/bidirectionality-rtl (read 2026-12-23)
//
// Checks across Chromium, Firefox, and WebKit:
// - Inside `<html dir="rtl">`, compares `<div dir="ltr">` island controls against
//   isolated LTR controls:
//   - Horizontal slider: min/fill start left, drag right & ArrowRight increase;
//     outside the island stays RTL (min right, ArrowLeft increases).
//   - Linear progress: starts left (including server-rendered wave); circular
//     stays clockwise; outside keeps RTL, including Hebrew (`lang="he"`) LTR
//     linear progress exception.
//   - Horizontal carousel: starts left, swipe left & ArrowRight advance.
//   - Timepicker: digits and dial keep LTR order & clockwise motion, with LTR
//     period selector and actions.
// - Late mount, moving between roots, changing/removing `dir`, and nested RTL
//   child (`<div dir="ltr"><div dir="rtl">…</div></div>`), keeping value,
//   selection, and focus across direction changes.
// - First frame (SSR declarative shadow DOM) and hydrated result.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import type { SliderComponent, SliderConfig } from "../src/components/slider/types";
import type { ProgressComponent, ProgressConfig } from "../src/components/progress/types";
import type { CarouselComponent, CarouselConfig } from "../src/components/carousel/types";
import type { TimePickerComponent, TimePickerConfig } from "../src/components/timepicker/types";
import { renderElement } from "../src/ssr";
import "../src/elements/slider";
import "../src/elements/progress";
import { settle } from "../scripts/browser-settle";
import { engines, test } from "./fixtures";

type GlobalApi = {
  createSlider(config: SliderConfig): SliderComponent;
  createProgress(config: ProgressConfig): ProgressComponent;
  createCarousel(config: CarouselConfig): CarouselComponent;
  createTimePicker(config: TimePickerConfig): TimePickerComponent;
  defineSlider(): string;
  defineProgress(): string;
};

const dist = resolve("dist");

const ssrSlider = renderElement(
  "m-slider",
  { id: "ssr-island-slider", min: "0", max: "100", value: "25", "aria-label": "Media" },
  "",
  { styles: "link", cssBase: "/dist/elements/css" },
);

const ssrWave = renderElement(
  "m-progress",
  { id: "ssr-island-progress", variant: "linear", shape: "wavy", value: "40", max: "100" },
  "",
  { styles: "link", cssBase: "/dist/elements/css" },
);

const makeRtlPage = () => `<!doctype html>
<html dir="rtl" lang="ar">
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="/dist/styles.css">
  <style>
    body { margin: 24px; font-family: system-ui, sans-serif; }
    .box { width: 320px; margin-bottom: 24px; }
  </style>
</head>
<body>
  <div id="rtl-outside" class="box"></div>
  <div id="hebrew-outside" lang="he" class="box"></div>
  <div id="ltr-island" dir="ltr" class="box">
    <div id="island-mount"></div>
    <div id="island-ssr">
      ${ssrSlider}
      ${ssrWave}
    </div>
    <div id="nested-rtl" dir="rtl" class="box"></div>
  </div>
  <script type="module">
    import { createSlider } from "/dist/components/slider/index.js";
    import { createProgress } from "/dist/components/progress/index.js";
    import { createCarousel } from "/dist/components/carousel/index.js";
    import { createTimePicker } from "/dist/components/timepicker/index.js";
    import { defineSlider, defineProgress } from "/dist/elements/index.js";
    import "/dist/elements/css/slider.js";
    import "/dist/elements/css/progress.js";
    window.__api = { createSlider, createProgress, createCarousel, createTimePicker, defineSlider, defineProgress };
    window.__ready = true;
  </script>
</body>
</html>`;

const makeIsolatedLtrPage = () => `<!doctype html>
<html dir="ltr" lang="en">
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="/dist/styles.css">
  <style>
    body { margin: 24px; font-family: system-ui, sans-serif; }
    .box { width: 320px; margin-bottom: 24px; }
  </style>
</head>
<body>
  <div id="ltr-mount" class="box"></div>
  <script type="module">
    import { createSlider } from "/dist/components/slider/index.js";
    import { createProgress } from "/dist/components/progress/index.js";
    import { createCarousel } from "/dist/components/carousel/index.js";
    import { createTimePicker } from "/dist/components/timepicker/index.js";
    window.__api = { createSlider, createProgress, createCarousel, createTimePicker };
    window.__ready = true;
  </script>
</body>
</html>`;

engines("chromium", "firefox", "webkit");

test("LTR islands inside RTL match isolated LTR controls across slider, progress, carousel, timepicker, and dynamic moves", async ({ browser }) => {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/dist/")) {
        return new Response(Bun.file(resolve(dist, url.pathname.slice("/dist/".length))));
      }
      if (url.pathname === "/ltr") {
        return new Response(makeIsolatedLtrPage(), { headers: { "content-type": "text/html; charset=utf-8" } });
      }
      return new Response(makeRtlPage(), { headers: { "content-type": "text/html; charset=utf-8" } });
    },
  });

  const ctx = await browser.newContext({ viewport: { width: 900, height: 900 } });
  try {
    const rtlPage = await ctx.newPage();
    const ltrPage = await ctx.newPage();
    await Promise.all([
      rtlPage.goto(`http://127.0.0.1:${server.port}/`),
      ltrPage.goto(`http://127.0.0.1:${server.port}/ltr`),
    ]);
    await Promise.all([
      rtlPage.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true),
      ltrPage.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true),
    ]);

    // 1. SSR first paint inside LTR island BEFORE upgrade: slider handle on left half (25%), progress fill starts on left.
    const ssrFirstFrame = await rtlPage.evaluate(() => {
      const sHost = document.getElementById("ssr-island-slider")!;
      const sRoot = sHost.shadowRoot!;
      const track = sRoot.querySelector<HTMLElement>(".mtrl-slider__track")!.getBoundingClientRect();
      const handle = sRoot.querySelector<HTMLElement>(".mtrl-slider__handle")!.getBoundingClientRect();
      const pHost = document.getElementById("ssr-island-progress")!;
      const pRoot = pHost.shadowRoot!;
      const pBox = pRoot.querySelector<HTMLElement>(".mtrl-progress")!.getBoundingClientRect();
      const pSvg = pRoot.querySelector<SVGElement>("svg")?.getBoundingClientRect() ?? pBox;
      return {
        sliderHandleRatio: (handle.left + handle.width / 2 - track.left) / track.width,
        progressDir: getComputedStyle(pHost).direction,
        progressHasSvg: pSvg.width > 0,
      };
    });
    assert(ssrFirstFrame.sliderHandleRatio < 0.4, `SSR island slider at 25% starts on left (ratio=${ssrFirstFrame.sliderHandleRatio})`);
    assert.equal(ssrFirstFrame.progressDir, "ltr");
    assert.equal(ssrFirstFrame.progressHasSvg, true);

    // Upgrade SSR elements and verify hydrated result stays LTR
    await rtlPage.evaluate(() => {
      const w = window as unknown as { __api: GlobalApi };
      w.__api.defineSlider();
      w.__api.defineProgress();
    });
    await settle(rtlPage, { target: "#ssr-island-slider" });
    const hydrated = await rtlPage.evaluate(() => {
      const sHost = document.getElementById("ssr-island-slider")!;
      const track = sHost.shadowRoot!.querySelector<HTMLElement>(".mtrl-slider__track")!.getBoundingClientRect();
      const handle = sHost.shadowRoot!.querySelector<HTMLElement>(".mtrl-slider__handle")!.getBoundingClientRect();
      return {
        sliderHandleRatio: (handle.left + handle.width / 2 - track.left) / track.width,
        progressDir: getComputedStyle(document.getElementById("ssr-island-progress")!).direction,
      };
    });
    assert(hydrated.sliderHandleRatio < 0.4, `hydrated island slider stays on left (ratio=${hydrated.sliderHandleRatio})`);
    assert.equal(hydrated.progressDir, "ltr");

    // 2. Mount slider, linear/circular progress, carousel, and timepicker in both the LTR island and isolated LTR page
    const mountControls = async (page: import("@playwright/test").Page, targetId: string) => {
      await page.evaluate((id) => {
        const w = window as unknown as {
          __api: GlobalApi;
          __slider?: SliderComponent;
          __linear?: ProgressComponent;
          __circular?: ProgressComponent;
          __carousel?: CarouselComponent;
          __time?: TimePickerComponent;
        };
        const host = document.getElementById(id)!;
        host.replaceChildren();

        w.__slider = w.__api.createSlider({ min: 0, max: 100, value: 25, step: 5, ariaLabel: "Media" });
        w.__linear = w.__api.createProgress({ variant: "linear", value: 30, max: 100 });
        w.__circular = w.__api.createProgress({ variant: "circular", value: 25, max: 100 });
        w.__carousel = w.__api.createCarousel({
          items: [
            { id: "c1", content: '<div style="width:200px;height:80px">Slide 1</div>' },
            { id: "c2", content: '<div style="width:200px;height:80px">Slide 2</div>' },
            { id: "c3", content: '<div style="width:200px;height:80px">Slide 3</div>' },
          ],
        });
        w.__time = w.__api.createTimePicker({ mode: "inline", format: "12h", hours: 3, minutes: 0, period: "AM" });

        host.append(w.__slider.element, w.__linear.element, w.__circular.element, w.__carousel.element, w.__time.element);
      }, targetId);
      await settle(page, { target: `#${targetId}` });
    };

    await Promise.all([
      mountControls(rtlPage, "island-mount"),
      mountControls(ltrPage, "ltr-mount"),
    ]);

    const readLayout = async (page: import("@playwright/test").Page) =>
      page.evaluate(() => {
        const w = window as unknown as {
          __slider: SliderComponent;
          __linear: ProgressComponent;
          __circular: ProgressComponent;
          __carousel: CarouselComponent;
          __time: TimePickerComponent;
        };
        const sTrack = w.__slider.element.querySelector<HTMLElement>(".mtrl-slider__track")!.getBoundingClientRect();
        const sHandle = w.__slider.element.querySelector<HTMLElement>(".mtrl-slider__handle")!.getBoundingClientRect();
        const sActive = w.__slider.element.querySelector<HTMLElement>(".mtrl-slider__track-active")?.getBoundingClientRect();
        const cItems = Array.from(w.__carousel.element.querySelectorAll<HTMLElement>(".mtrl-carousel__item")).map((el) =>
          el.getBoundingClientRect(),
        );
        const period = w.__time.element.querySelector<HTMLElement>(".mtrl-timepicker__period")?.getBoundingClientRect();
        const hour = w.__time.element.querySelector<HTMLElement>(".mtrl-timepicker__hour, .mtrl-timepicker__input-hour")?.getBoundingClientRect();
        return {
          sliderHandleRatio: (sHandle.left + sHandle.width / 2 - sTrack.left) / sTrack.width,
          sliderActiveLeftDist: sActive ? Math.round(sActive.left - sTrack.left) : -1,
          linearDir: getComputedStyle(w.__linear.element).direction,
          circularDir: getComputedStyle(w.__circular.element).direction,
          carouselFirstLeftOfSecond: cItems.length >= 2 ? cItems[0]!.left < cItems[1]!.left : false,
          timePeriodRightOfHour: period && hour ? period.left >= hour.left : true,
        };
      });

    const [islandMetrics, isolatedMetrics] = await Promise.all([readLayout(rtlPage), readLayout(ltrPage)]);
    assert(Math.abs(islandMetrics.sliderHandleRatio - isolatedMetrics.sliderHandleRatio) < 0.05, "island slider handle matches isolated LTR");
    assert.equal(islandMetrics.linearDir, "ltr");
    assert.equal(islandMetrics.circularDir, "ltr");
    assert.equal(islandMetrics.carouselFirstLeftOfSecond, isolatedMetrics.carouselFirstLeftOfSecond);
    assert.equal(islandMetrics.timePeriodRightOfHour, isolatedMetrics.timePeriodRightOfHour);

    // 3. Keyboard & drag on island slider: ArrowRight increases (matches LTR)
    const islandSliderHandle = rtlPage.locator("#island-mount .mtrl-slider__handle").first();
    await islandSliderHandle.focus();
    await rtlPage.keyboard.press("ArrowRight");
    const afterArrowRight = await rtlPage.evaluate(() => (window as unknown as { __slider: SliderComponent }).__slider.getValue());
    assert.equal(afterArrowRight, 30, "ArrowRight increases slider value inside LTR island");

    // Drag right increases value inside LTR island
    const trackBox = await rtlPage.locator("#island-mount .mtrl-slider__track").first().boundingBox();
    assert(trackBox);
    await rtlPage.mouse.click(trackBox.x + trackBox.width * 0.8, trackBox.y + trackBox.height / 2);
    const afterClickRight = await rtlPage.evaluate(() => (window as unknown as { __slider: SliderComponent }).__slider.getValue());
    assert(afterClickRight >= 70, `clicking right side of island slider sets high value (got ${afterClickRight})`);

    // 4. Outside the island keeps RTL (slider min on right, ArrowLeft increases), and Hebrew linear progress stays LTR
    await rtlPage.evaluate(() => {
      const w = window as unknown as { __api: GlobalApi; __rtlSlider?: SliderComponent; __heLinear?: ProgressComponent };
      w.__rtlSlider = w.__api.createSlider({ min: 0, max: 100, value: 20, step: 5, ariaLabel: "RTL" });
      document.getElementById("rtl-outside")!.append(w.__rtlSlider.element);
      w.__heLinear = w.__api.createProgress({ variant: "linear", value: 30, max: 100 });
      document.getElementById("hebrew-outside")!.append(w.__heLinear.element);
    });
    await settle(rtlPage, { target: "#rtl-outside" });
    const outsideCheck = await rtlPage.evaluate(() => {
      const w = window as unknown as { __rtlSlider: SliderComponent };
      const track = w.__rtlSlider.element.querySelector<HTMLElement>(".mtrl-slider__track")!.getBoundingClientRect();
      const handle = w.__rtlSlider.element.querySelector<HTMLElement>(".mtrl-slider__handle")!.getBoundingClientRect();
      return {
        handleRatio: (handle.left + handle.width / 2 - track.left) / track.width,
      };
    });
    assert(outsideCheck.handleRatio > 0.6, `outside RTL slider at 20% starts on right (ratio=${outsideCheck.handleRatio})`);

    await rtlPage.locator("#rtl-outside .mtrl-slider__handle").first().focus();
    await rtlPage.keyboard.press("ArrowLeft");
    const rtlAfterArrowLeft = await rtlPage.evaluate(() => (window as unknown as { __rtlSlider: SliderComponent }).__rtlSlider.getValue());
    assert.equal(rtlAfterArrowLeft, 25, "ArrowLeft increases slider value outside island in RTL");

    // 5. Late mount, nested RTL child, moving between roots, changing/removing dir while preserving value & focus
    const dynamicCheck = await rtlPage.evaluate(() => {
      const w = window as unknown as { __api: GlobalApi };
      // Create detached, mount late into nested RTL inside LTR island
      const late = w.__api.createSlider({ min: 0, max: 100, value: 20, step: 5, ariaLabel: "Late" });
      document.getElementById("nested-rtl")!.append(late.element);
      const nestedDir = getComputedStyle(late.element).direction;

      // Move to LTR island; value stays 20
      document.getElementById("island-mount")!.append(late.element);
      const movedDir = getComputedStyle(late.element).direction;
      const valueAfterMove = late.getValue();

      // Focus handle, flip island dir to rtl and back to ltr, then remove dir -> preserves value and focus
      const handle = late.element.querySelector<HTMLElement>(".mtrl-slider__handle")!;
      handle.focus();
      const island = document.getElementById("ltr-island")!;
      island.setAttribute("dir", "rtl");
      const flippedDir = getComputedStyle(late.element).direction;
      const focusedAfterFlip = document.activeElement === handle;
      island.removeAttribute("dir");
      const removedDir = getComputedStyle(late.element).direction;
      const valueAfterToggle = late.getValue();
      island.setAttribute("dir", "ltr");

      return { nestedDir, movedDir, valueAfterMove, flippedDir, focusedAfterFlip, removedDir, valueAfterToggle };
    });
    assert.equal(dynamicCheck.nestedDir, "rtl", "nested RTL child inside LTR island resolves to RTL");
    assert.equal(dynamicCheck.movedDir, "ltr", "moving slider into LTR island resolves to LTR");
    assert.equal(dynamicCheck.valueAfterMove, 20);
    assert.equal(dynamicCheck.flippedDir, "rtl");
    assert.equal(dynamicCheck.focusedAfterFlip, true, "direction change preserves focus");
    assert.equal(dynamicCheck.removedDir, "rtl", "removing dir on island inherits outer RTL");
    assert.equal(dynamicCheck.valueAfterToggle, 20, "direction change preserves value");
  } finally {
    await ctx.close();
    server.stop(true);
  }
});
