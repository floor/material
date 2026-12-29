// Verifies LTR islands (`<div dir="ltr">…</div>`) inside RTL pages (item 13 / RO2):
// - M3 Bidirectionality & RTL: https://m3.material.io/foundations/layout/bidirectionality-rtl (read 2026-12-23)
//
// Checks across Chromium, Firefox, and WebKit:
// - Inside `<html dir="rtl" lang="ar">`, compares `<div dir="ltr">` island controls
//   against isolated LTR controls:
//   - Horizontal slider: min/active segment/handle start left, real pointer drag
//     right and ArrowRight increase; outside the island stays RTL (handle starts
//     right, ArrowLeft increases).
//   - Linear progress: canvas paint starts left in LTR island and in Hebrew
//     (`lang="he"`) outside, starts right in Arabic (`lang="ar"`) outside;
//     the SSR wave starts on the same side before and after element upgrade.
//     Circular progress paint matches the isolated LTR control.
//   - Horizontal carousel: items lay out left-to-right with positive boxes, and
//     ArrowRight advances from the first slide to the second.
//   - Timepicker (dial, 12h): positive boxes for hours/minutes/period/actions/dial,
//     hours left of minutes, period right of minutes, cancel left of confirm,
//     3 on right and 9 on left of dial centre.
// - Late mount, reparenting across a shadow boundary, and toggling/removing
//   `dir` while preserving value and focus.
// - Pre-upgrade SSR markup and hydrated result.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import type { SliderComponent, SliderConfig } from "../src/components/slider/types";
import type { ProgressComponent, ProgressConfig } from "../src/components/progress/types";
import type { CarouselComponent, CarouselConfig } from "../src/components/carousel/types";
import type { TimePickerComponent, TimePickerConfig } from "../src/components/timepicker/types";
import type { renderElement as renderServerElement } from "../src/ssr";
import { settle } from "../scripts/browser-settle";
import { engines, test, type Page } from "./fixtures";

type GlobalApi = {
  createSlider(config: SliderConfig): SliderComponent;
  createProgress(config: ProgressConfig): ProgressComponent;
  createCarousel(config: CarouselConfig): CarouselComponent;
  createTimePicker(config: TimePickerConfig): TimePickerComponent;
  defineSlider(): string;
  defineProgress(): string;
};

const dist = resolve("dist");

const makeRtlPage = (ssrSlider: string, ssrWaveIsland: string, ssrWaveArabic: string) => `<!doctype html>
<html dir="rtl" lang="ar">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="/dist/styles.css">
  <style>
    :root { --mtrl-sys-color-primary:#284567; --mtrl-sys-color-secondary-container:#ddeeff; }
    body { margin: 24px; font-family: system-ui, sans-serif; }
    .box { width: 400px; margin-bottom: 24px; }
  </style>
</head>
<body>
  <div id="rtl-outside" class="box"></div>
  <div id="rtl-ssr-wave" class="box">${ssrWaveArabic}</div>
  <div id="hebrew-outside" lang="he" class="box"></div>
  <div id="ltr-island" dir="ltr" class="box">
    <div id="island-mount"></div>
    <div id="island-ssr">
      ${ssrSlider}
      ${ssrWaveIsland}
    </div>
    <div id="island-time-portal"></div>
    <div id="nested-rtl" dir="rtl" class="box"></div>
    <div id="shadow-island"></div>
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
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="/dist/styles.css">
  <style>
    :root { --mtrl-sys-color-primary:#284567; --mtrl-sys-color-secondary-container:#ddeeff; }
    body { margin: 24px; font-family: system-ui, sans-serif; }
    .box { width: 400px; margin-bottom: 24px; }
  </style>
</head>
<body>
  <div id="ltr-mount" class="box"></div>
  <div id="ltr-time-portal" class="box"></div>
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

// The active bar and the stop dot are the two runs of the fixture's primary colour.
const readLinearPaint = (page: Page, selector: string) =>
  page.locator(selector).locator("canvas").evaluate(async (canvas: HTMLCanvasElement) => {
    const readSides = () => {
      const { width, height } = canvas;
      if (!width || !height) return null;
      const pixels = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
      let left = 0;
      let right = 0;
      for (let offset = 0; offset < pixels.length; offset += 4) {
        const active = pixels[offset] === 40 && pixels[offset + 1] === 69
          && pixels[offset + 2] === 103 && pixels[offset + 3] === 255;
        if (!active) continue;
        if ((offset / 4) % width < width / 2) left++;
        else right++;
      }
      // At 40%, the bar fills one half and only the stop dot paints in the other.
      if (left > 2 * right && right > 0) return { bar: "left", stop: "right" };
      if (right > 2 * left && left > 0) return { bar: "right", stop: "left" };
      return null;
    };
    const deadline = performance.now() + 2000;
    let sides = readSides();
    while (!sides && performance.now() < deadline) {
      await new Promise<void>((done) => requestAnimationFrame(() => done()));
      sides = readSides();
    }
    return sides;
  });

engines("chromium", "firefox", "webkit");

test("LTR islands inside RTL match isolated LTR controls across slider, progress, carousel, timepicker, and dynamic moves", async ({ browser }) => {
  const { renderElement } = (await import(resolve("dist/ssr/index.js"))) as {
    renderElement: typeof renderServerElement;
  };
  const ssrSlider = renderElement(
    "m-slider",
    { id: "ssr-island-slider", min: "0", max: "100", value: "25", "aria-label": "Media" },
    "",
    { styles: "inline" },
  );
  const ssrWaveIsland = renderElement(
    "m-progress",
    { id: "ssr-island-wave", variant: "linear", shape: "wavy", value: "40", max: "100" },
    "",
    { styles: "inline" },
  );
  const ssrWaveArabic = renderElement(
    "m-progress",
    { id: "ssr-arabic-wave", variant: "linear", shape: "wavy", value: "40", max: "100" },
    "",
    { styles: "inline" },
  );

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
      return new Response(makeRtlPage(ssrSlider, ssrWaveIsland, ssrWaveArabic), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    },
  });

  const ctx = await browser.newContext({ viewport: { width: 1000, height: 1000 }, reducedMotion: "reduce", deviceScaleFactor: 1 });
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

    // 1. Pre-upgrade SSR markup: island slider handle on left (25%), island wave starts left, Arabic outside wave starts right.
    const preUpgrade = await rtlPage.evaluate(() => {
      const readWave = (id: string) => {
        const host = document.getElementById(id)!;
        const root = host.shadowRoot!.querySelector<HTMLElement>("[data-mtrl-first-frame]")!;
        const wave = host.shadowRoot!.querySelector<HTMLElement>("[data-mtrl-first-frame-wave]")!;
        const rr = root.getBoundingClientRect();
        const wr = wave.getBoundingClientRect();
        const cs = getComputedStyle(wave);
        const mask = cs.webkitMaskImage && cs.webkitMaskImage !== "none" ? cs.webkitMaskImage : cs.maskImage;
        return {
          width: wr.width,
          leftInset: wr.left - rr.left,
          rightInset: rr.right - wr.right,
          hasMask: Boolean(mask && mask !== "none"),
        };
      };
      const sHost = document.getElementById("ssr-island-slider")!;
      const track = sHost.shadowRoot!.querySelector<HTMLElement>(".mtrl-slider__track")!.getBoundingClientRect();
      const handle = sHost.shadowRoot!.querySelector<HTMLElement>(".mtrl-slider__handle")!.getBoundingClientRect();
      return {
        sliderRatio: (handle.left + handle.width / 2 - track.left) / track.width,
        islandWave: readWave("ssr-island-wave"),
        arabicWave: readWave("ssr-arabic-wave"),
      };
    });
    assert(preUpgrade.sliderRatio < 0.4, `pre-upgrade island slider at 25% starts left (ratio=${preUpgrade.sliderRatio})`);
    assert(preUpgrade.islandWave.width > 0 && preUpgrade.islandWave.hasMask, "SSR island wave renders a non-empty masked bar");
    assert(preUpgrade.islandWave.leftInset < preUpgrade.islandWave.rightInset, "SSR island wave starts on the left");
    assert(preUpgrade.arabicWave.width > 0 && preUpgrade.arabicWave.hasMask, "SSR Arabic outside wave renders a non-empty masked bar");
    assert(preUpgrade.arabicWave.rightInset < preUpgrade.arabicWave.leftInset, "SSR Arabic outside wave starts on the right");

    // Upgrade the served slider and waves, then measure their live paint.
    await rtlPage.evaluate(() => {
      const w = window as unknown as { __api: GlobalApi };
      w.__api.defineSlider();
      w.__api.defineProgress();
    });
    await settle(rtlPage, { target: "#ssr-island-slider" });
    const hydratedRatio = await rtlPage.evaluate(() => {
      const sHost = document.getElementById("ssr-island-slider")!;
      const track = sHost.shadowRoot!.querySelector<HTMLElement>(".mtrl-slider__track")!.getBoundingClientRect();
      const handle = sHost.shadowRoot!.querySelector<HTMLElement>(".mtrl-slider__handle")!.getBoundingClientRect();
      return (handle.left + handle.width / 2 - track.left) / track.width;
    });
    assert(hydratedRatio < 0.4, `hydrated island slider stays on left (ratio=${hydratedRatio})`);
    assert.deepEqual(await readLinearPaint(rtlPage, "#ssr-island-wave"),
      { bar: "left", stop: "right" }, "upgraded island wave paints from the left");
    assert.deepEqual(await readLinearPaint(rtlPage, "#ssr-arabic-wave"),
      { bar: "right", stop: "left" }, "upgraded Arabic wave paints from the right");

    // 2. Mount slider, linear/circular progress, carousel, and open dial timepicker in both LTR island & isolated LTR page
    const mountControls = async (page: Page, targetId: string, portalId: string) => {
      await page.evaluate(({ id, portal }) => {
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
        w.__linear = w.__api.createProgress({ variant: "linear", value: 40, max: 100 });
        w.__circular = w.__api.createProgress({ variant: "circular", value: 40, max: 100 });
        w.__carousel = w.__api.createCarousel({
          variant: "uncontained",
          snap: true,
          itemWidth: 220,
          style: { height: "96px" },
          slides: [
            { title: "Slide 1", content: '<div style="width:220px;height:80px">Slide 1</div>' },
            { title: "Slide 2", content: '<div style="width:220px;height:80px">Slide 2</div>' },
            { title: "Slide 3", content: '<div style="width:220px;height:80px">Slide 3</div>' },
          ],
        });
        host.append(w.__slider.element, w.__linear.element, w.__circular.element, w.__carousel.element);

        // Open 12h dial timepicker inside the same direction container
        w.__time = w.__api.createTimePicker({
          type: "dial",
          format: "12h",
          value: "03:00",
          container: document.getElementById(portal)!,
        });
        w.__time.open();
      }, { id: targetId, portal: portalId });
      await settle(page, { target: `#${targetId}` });
    };

    await Promise.all([
      mountControls(rtlPage, "island-mount", "island-time-portal"),
      mountControls(ltrPage, "ltr-mount", "ltr-time-portal"),
    ]);

    const readLayout = (page: Page) =>
      page.evaluate(async () => {
        const nextFrame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
        const w = window as unknown as {
          __slider: SliderComponent;
          __circular: ProgressComponent & { canvas: HTMLCanvasElement };
          __carousel: CarouselComponent;
          __time: TimePickerComponent;
        };

        let circularNonEmpty = false;
        for (let i = 0; i < 60 && !circularNonEmpty; i++) {
          const { width, height } = w.__circular.canvas;
          if (width && height) {
            circularNonEmpty = w.__circular.canvas
              .getContext("2d")!
              .getImageData(0, Math.floor(height / 2), width, 1)
              .data.some((v, idx) => idx % 4 === 3 && v === 255);
          }
          if (!circularNonEmpty) await nextFrame();
        }

        // Slider track, handle, and active segment
        const sTrack = w.__slider.element.querySelector<HTMLElement>(".mtrl-slider__track")!.getBoundingClientRect();
        const sHandle = w.__slider.element.querySelector<HTMLElement>(".mtrl-slider__handle")!.getBoundingClientRect();
        const sActive = w.__slider.element.querySelector(".mtrl-slider__segment--active")?.getBoundingClientRect();

        // Carousel items
        const cItems = Array.from(w.__carousel.element.querySelectorAll<HTMLElement>(".mtrl-carousel__item")).map((el) =>
          el.getBoundingClientRect(),
        );

        // Timepicker parts (positive boxes required)
        const tp = w.__time.modalElement;
        const hours = tp.querySelector<HTMLElement>(".mtrl-time-picker__hours")?.getBoundingClientRect();
        const minutes = tp.querySelector<HTMLElement>(".mtrl-time-picker__minutes")?.getBoundingClientRect();
        const period = tp.querySelector<HTMLElement>(".mtrl-time-picker__period")?.getBoundingClientRect();
        const cancel = tp.querySelector<HTMLElement>(".mtrl-time-picker__cancel")?.getBoundingClientRect();
        const confirm = tp.querySelector<HTMLElement>(".mtrl-time-picker__confirm")?.getBoundingClientRect();
        const dial = tp.querySelector<HTMLElement>(".mtrl-time-picker__dial-face")?.getBoundingClientRect();
        const dialNumbers = Array.from(tp.querySelectorAll<HTMLElement>(".mtrl-time-picker__dial-number")).map((el) => ({
          text: (el.textContent ?? "").trim(),
          rect: el.getBoundingClientRect(),
        }));
        const n3 = dialNumbers.find((n) => n.text === "3")?.rect;
        const n9 = dialNumbers.find((n) => n.text === "9")?.rect;

        return {
          sliderHandleRatio: (sHandle.left + sHandle.width / 2 - sTrack.left) / sTrack.width,
          sliderActiveWidth: sActive?.width ?? 0,
          sliderActiveLeftDist: sActive ? sActive.left - sTrack.left : 999,
          sliderActiveRightDist: sActive ? sTrack.right - sActive.right : 999,
          circularDataUrl: circularNonEmpty ? w.__circular.canvas.toDataURL() : null,
          carouselCount: cItems.length,
          carouselWidthsPositive: cItems.every((r) => r.width > 0 && r.height > 0),
          carouselOrderLtr: cItems.length >= 2 && cItems[0]!.left < cItems[1]!.left,
          time: {
            hours: hours ? { left: hours.left, right: hours.right, w: hours.width, h: hours.height } : null,
            minutes: minutes ? { left: minutes.left, right: minutes.right, w: minutes.width, h: minutes.height } : null,
            period: period ? { left: period.left, right: period.right, w: period.width, h: period.height } : null,
            cancel: cancel ? { left: cancel.left, right: cancel.right, w: cancel.width, h: cancel.height } : null,
            confirm: confirm ? { left: confirm.left, right: confirm.right, w: confirm.width, h: confirm.height } : null,
            dialCenterX: dial ? dial.left + dial.width / 2 : null,
            n3X: n3 && n3.width > 0 ? n3.left + n3.width / 2 : null,
            n9X: n9 && n9.width > 0 ? n9.left + n9.width / 2 : null,
          },
        };
      });

    const [island, isolated] = await Promise.all([readLayout(rtlPage), readLayout(ltrPage)]);

    // Slider active segment & handle
    assert(island.sliderActiveWidth > 0, "island slider active segment has positive width");
    assert(island.sliderActiveLeftDist < island.sliderActiveRightDist, "island slider active segment starts on the left");
    assert(Math.abs(island.sliderHandleRatio - isolated.sliderHandleRatio) < 0.05, "island slider handle matches isolated LTR");

    // Linear progress starts on the left. The circular canvas matches isolated LTR.
    assert.deepEqual(await readLinearPaint(rtlPage, "#island-mount .mtrl-progress--linear"),
      { bar: "left", stop: "right" }, "island linear progress paints left-to-right");
    assert.deepEqual(await readLinearPaint(ltrPage, "#ltr-mount .mtrl-progress--linear"), { bar: "left", stop: "right" });
    assert(island.circularDataUrl !== null && island.circularDataUrl === isolated.circularDataUrl,
      "island circular progress matches isolated LTR pixel for pixel");

    // Carousel items positive and strictly LTR
    assert.equal(island.carouselCount, 3);
    assert(island.carouselWidthsPositive, "island carousel items have positive width and height");
    assert.equal(island.carouselOrderLtr, true, "island carousel items lay out left-to-right");
    assert.equal(isolated.carouselOrderLtr, true);

    // Timepicker positive boxes, LTR digit/period/action order, and clockwise dial (3 right, 9 left)
    for (const [tag, t] of [["island", island.time], ["isolated", isolated.time]] as const) {
      assert(t.hours && t.hours.w > 0 && t.hours.h > 0, `${tag} timepicker hours box missing`);
      assert(t.minutes && t.minutes.w > 0 && t.minutes.h > 0, `${tag} timepicker minutes box missing`);
      assert(t.period && t.period.w > 0 && t.period.h > 0, `${tag} timepicker period box missing`);
      assert(t.cancel && t.cancel.w > 0 && t.cancel.h > 0, `${tag} timepicker cancel box missing`);
      assert(t.confirm && t.confirm.w > 0 && t.confirm.h > 0, `${tag} timepicker confirm box missing`);
      assert(t.dialCenterX !== null && t.n3X !== null && t.n9X !== null, `${tag} timepicker dial numbers 3/9 missing`);
      assert(t.hours.left < t.minutes.left, `${tag} timepicker hours left of minutes`);
      assert(t.period.left >= t.minutes.right - 2, `${tag} timepicker period right of minutes`);
      assert(t.cancel.left < t.confirm.left, `${tag} timepicker cancel left of confirm`);
      assert(t.n3X > t.dialCenterX && t.n9X < t.dialCenterX, `${tag} timepicker dial clockwise (3 right, 9 left)`);
    }

    // Close timepicker before pointer interactions on slider & carousel
    await rtlPage.evaluate(() => (window as unknown as { __time: TimePickerComponent }).__time.close());

    // 3. Real slider interactions in LTR island: ArrowRight increases AND real pointer drag right increases
    const islandHandle = rtlPage.locator("#island-mount .mtrl-slider__handle").first();
    await islandHandle.focus();
    await rtlPage.keyboard.press("ArrowRight");
    const afterArrow = await rtlPage.evaluate(() => (window as unknown as { __slider: SliderComponent }).__slider.getValue());
    assert.equal(afterArrow, 30, "ArrowRight increases slider value inside LTR island");

    const hBox = await islandHandle.boundingBox();
    const tBox = await rtlPage.locator("#island-mount .mtrl-slider__track").first().boundingBox();
    assert(hBox && tBox);
    const startX = hBox.x + hBox.width / 2;
    const midY = hBox.y + hBox.height / 2;
    await rtlPage.mouse.move(startX, midY);
    await rtlPage.mouse.down();
    await rtlPage.mouse.move(tBox.x + tBox.width * 0.75, midY, { steps: 8 });
    await rtlPage.mouse.up();
    const afterDrag = await rtlPage.evaluate(() => (window as unknown as { __slider: SliderComponent }).__slider.getValue());
    assert(afterDrag >= 65, `dragging right inside LTR island increases slider value (got ${afterDrag})`);

    // Carousel keyboard movement starts from the focused slide and reports its logical index.
    const firstSlide = rtlPage.locator('#island-mount .mtrl-carousel__item[data-index="0"]');
    await firstSlide.focus();
    await rtlPage.keyboard.press("ArrowRight");
    const readCarouselIndex = () => rtlPage.evaluate(() =>
      (window as unknown as { __carousel: CarouselComponent }).__carousel.getCurrentSlide());
    await settle(rtlPage, { target: "#island-mount .mtrl-carousel", until: async () => await readCarouselIndex() === 1 });
    assert.equal(await rtlPage.evaluate(() => (document.activeElement as HTMLElement)?.dataset.index), "1",
      "ArrowRight moves focus to the second slide inside the island");

    // 5. Outside the island: Arabic RTL slider (min right, ArrowLeft increases) & Arabic RTL linear progress (bar right)
    //    + Hebrew RTL linear progress exception (bar left)!
    await rtlPage.evaluate(() => {
      const w = window as unknown as {
        __api: GlobalApi;
        __rtlSlider?: SliderComponent;
      };
      w.__rtlSlider = w.__api.createSlider({ min: 0, max: 100, value: 20, step: 5, ariaLabel: "RTL" });
      const arLinear = w.__api.createProgress({ variant: "linear", value: 40, max: 100 });
      document.getElementById("rtl-outside")!.append(w.__rtlSlider.element, arLinear.element);

      const heLinear = w.__api.createProgress({ variant: "linear", value: 40, max: 100 });
      document.getElementById("hebrew-outside")!.append(heLinear.element);
    });
    await settle(rtlPage, { target: "#rtl-outside" });

    const rtlHandleRatio = await rtlPage.evaluate(() => {
      const { __rtlSlider: slider } = window as unknown as { __rtlSlider: SliderComponent };
      const track = slider.element.querySelector(".mtrl-slider__track")!.getBoundingClientRect();
      const handle = slider.element.querySelector(".mtrl-slider__handle")!.getBoundingClientRect();
      return (handle.left + handle.width / 2 - track.left) / track.width;
    });
    assert(rtlHandleRatio > 0.6, `outside RTL slider at 20% starts right (ratio=${rtlHandleRatio})`);
    assert.deepEqual(await readLinearPaint(rtlPage, "#rtl-outside .mtrl-progress--linear"),
      { bar: "right", stop: "left" }, "outside Arabic RTL linear progress paints right-to-left");
    assert.deepEqual(await readLinearPaint(rtlPage, "#hebrew-outside .mtrl-progress--linear"),
      { bar: "left", stop: "right" }, "outside Hebrew RTL linear progress keeps LTR exception");

    await rtlPage.locator("#rtl-outside .mtrl-slider__handle").first().focus();
    await rtlPage.keyboard.press("ArrowLeft");
    const rtlAfterArrowLeft = await rtlPage.evaluate(() => (window as unknown as { __rtlSlider: SliderComponent }).__rtlSlider.getValue());
    assert.equal(rtlAfterArrowLeft, 25, "ArrowLeft increases slider value outside island in RTL");

    // Move an upgraded element from the nested RTL document subtree to an LTR shadow root.
    await rtlPage.evaluate(() => {
      const slider = document.createElement("m-slider");
      slider.id = "cross-root-slider";
      slider.setAttribute("value", "20");
      slider.setAttribute("step", "5");
      slider.setAttribute("aria-label", "Media");
      document.getElementById("nested-rtl")!.append(slider);
    });
    const sliderAcrossRoots = rtlPage.locator("#cross-root-slider");
    const readHandleAcrossRoots = () => sliderAcrossRoots.evaluate((host) => {
      const track = host.shadowRoot!.querySelector(".mtrl-slider__track")!.getBoundingClientRect();
      const handle = host.shadowRoot!.querySelector(".mtrl-slider__handle")!.getBoundingClientRect();
      return {
        ratio: (handle.left + handle.width / 2 - track.left) / track.width,
        value: (host as HTMLElement & { value: number }).value,
        shadow: host.getRootNode() instanceof ShadowRoot,
      };
    });
    await settle(rtlPage, { target: "#nested-rtl" });
    const beforeRootMove = await readHandleAcrossRoots();
    assert.equal(beforeRootMove.shadow, false);
    assert(beforeRootMove.ratio > 0.6, "late-mounted element starts on the right in nested RTL");
    await rtlPage.evaluate(() => {
      const slider = document.getElementById("cross-root-slider")!;
      const shadow = document.getElementById("shadow-island")!.attachShadow({ mode: "open" });
      shadow.append(slider);
    });
    await settle(rtlPage, { target: "#shadow-island" });
    const afterRootMove = await readHandleAcrossRoots();
    assert.equal(afterRootMove.shadow, true);
    assert(afterRootMove.ratio < 0.4, "moving to the LTR shadow root updates slider geometry");
    assert.equal(afterRootMove.value, 20);
    await sliderAcrossRoots.locator(".mtrl-slider__handle").first().focus();
    await rtlPage.keyboard.press("ArrowRight");
    assert.equal((await readHandleAcrossRoots()).value, 25, "ArrowRight increases the value after a cross-root move");

    // 6. Dynamic: late mount into nested RTL child, reparent into LTR island (with settle), toggle/remove dir preserving value & focus
    await rtlPage.evaluate(() => {
      const w = window as unknown as { __api: GlobalApi; __late?: SliderComponent };
      w.__late = w.__api.createSlider({ min: 0, max: 100, value: 20, step: 5, ariaLabel: "Late" });
      document.getElementById("nested-rtl")!.append(w.__late.element);
    });
    await settle(rtlPage, { target: "#nested-rtl" });
    const nestedRatio = await rtlPage.evaluate(() => {
      const s = (window as unknown as { __late: SliderComponent }).__late;
      const track = s.element.querySelector<HTMLElement>(".mtrl-slider__track")!.getBoundingClientRect();
      const handle = s.element.querySelector<HTMLElement>(".mtrl-slider__handle")!.getBoundingClientRect();
      return (handle.left + handle.width / 2 - track.left) / track.width;
    });
    assert(nestedRatio > 0.6, `late-mounted slider in nested RTL child paints on right (ratio=${nestedRatio})`);

    // Reparent into LTR island and settle -> moves to left, value stays 20
    await rtlPage.evaluate(() => {
      const s = (window as unknown as { __late: SliderComponent }).__late;
      document.getElementById("island-mount")!.append(s.element);
    });
    await settle(rtlPage, { target: "#island-mount" });
    const movedCheck = await rtlPage.evaluate(() => {
      const s = (window as unknown as { __late: SliderComponent }).__late;
      const track = s.element.querySelector<HTMLElement>(".mtrl-slider__track")!.getBoundingClientRect();
      const handle = s.element.querySelector<HTMLElement>(".mtrl-slider__handle")!.getBoundingClientRect();
      return { ratio: (handle.left + handle.width / 2 - track.left) / track.width, value: s.getValue() };
    });
    assert(movedCheck.ratio < 0.4, `reparented slider in LTR island moves to left (ratio=${movedCheck.ratio})`);
    assert.equal(movedCheck.value, 20);

    // Focus handle, flip island dir -> rtl -> remove dir, settle, verify value & focus preserved
    await rtlPage.evaluate(() => {
      const s = (window as unknown as { __late: SliderComponent }).__late;
      s.element.querySelector<HTMLElement>(".mtrl-slider__handle")!.focus();
      document.getElementById("ltr-island")!.setAttribute("dir", "rtl");
    });
    await settle(rtlPage, { target: "#ltr-island" });
    const flippedCheck = await rtlPage.evaluate(() => {
      const s = (window as unknown as { __late: SliderComponent }).__late;
      const handle = s.element.querySelector<HTMLElement>(".mtrl-slider__handle")!;
      const track = s.element.querySelector<HTMLElement>(".mtrl-slider__track")!.getBoundingClientRect();
      const hr = handle.getBoundingClientRect();
      return {
        ratio: (hr.left + hr.width / 2 - track.left) / track.width,
        focused: document.activeElement === handle,
        value: s.getValue(),
      };
    });
    assert(flippedCheck.ratio > 0.6, `flipping island dir=rtl moves handle to right (ratio=${flippedCheck.ratio})`);
    assert.equal(flippedCheck.focused, true, "direction flip preserves focus");
    assert.equal(flippedCheck.value, 20, "direction flip preserves value");

    await rtlPage.evaluate(() => {
      document.getElementById("ltr-island")!.removeAttribute("dir");
    });
    await settle(rtlPage, { target: "#ltr-island" });
    const removedCheck = await rtlPage.evaluate(() => {
      const s = (window as unknown as { __late: SliderComponent }).__late;
      const handle = s.element.querySelector<HTMLElement>(".mtrl-slider__handle")!;
      return { dir: getComputedStyle(s.element).direction, focused: document.activeElement === handle, value: s.getValue() };
    });
    assert.equal(removedCheck.dir, "rtl", "removing dir on island inherits outer RTL");
    assert.equal(removedCheck.focused, true, "removing dir preserves focus");
    assert.equal(removedCheck.value, 20, "removing dir preserves value");
  } finally {
    await ctx.close();
    server.stop(true);
  }
});
