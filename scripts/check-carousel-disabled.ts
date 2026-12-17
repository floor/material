// scripts/check-carousel-disabled.ts
import assert from "node:assert/strict";
import { chromium, webkit, type Page } from "playwright";
import { resolve } from "node:path";
import type { CarouselComponent } from "../src/components/carousel/types";

type FixtureWindow = Window & { carousel: CarouselComponent; changes: number[] };

const distDir = resolve(process.cwd(), "dist");
const launchChromium = () => chromium.launch({ headless: true });

const factoryHtml = `<!doctype html><html><head>
  <link rel="stylesheet" href="/dist/styles.css">
</head><body>
  <div id="mount" style="width:600px;height:240px"></div>
  <script type="module">
    import { createCarousel } from "/dist/components/carousel/index.js";
    const carousel = createCarousel({
      slides: [
        { title: "Disabled", disabled: true },
        { title: "Enabled" },
      ],
    });
    document.getElementById("mount").appendChild(carousel.element);
  </script>
</body></html>`;

const elementHtml = `<!doctype html><html><head>
  <link rel="stylesheet" href="/dist/styles.css">
</head><body>
  <m-carousel id="el" style="width:600px;height:240px">
    <m-carousel-item disabled label="Disabled"></m-carousel-item>
    <m-carousel-item label="Enabled"></m-carousel-item>
  </m-carousel>
  <script type="module">
    import "/dist/elements/css/carousel.js";
    import { defineCarousel } from "/dist/elements/index.js";
    defineCarousel();
  </script>
</body></html>`;

const navFactoryHtml = `<!doctype html><html><head>
  <link rel="stylesheet" href="/dist/styles.css">
</head><body>
  <div id="mount" style="width:600px;height:240px"></div>
  <script type="module">
    import { createCarousel } from "/dist/components/carousel/index.js";
    const params = new URLSearchParams(location.search);
    const loop = params.has("loop");
    const wide = params.has("wide");
    const variable = params.has("variable");
    const content = document.createElement("div");
    for (const [id, tabIndex] of [["explicit-tab", 3], ["implicit-tab", null]]) {
      const button = document.createElement("button");
      button.id = id;
      button.textContent = "Action";
      if (tabIndex !== null) button.tabIndex = tabIndex;
      content.append(button);
    }
    const slides = (loop ? ["A", "B", "C", "D", "E"] : wide ? ["A", "B", "C", "D"] : ["A", "B", "C"]).map((title, index) => ({
      title,
      disabled: loop ? index % 2 === 0 : index === 1,
      ...(!loop && index === 1 ? { content } : {}),
      ...(variable ? { itemWidth: [200, 220, 210, 230, 240][index] } : {}),
    }));
    const carousel = createCarousel({
      slides,
      loop,
      initialSlide: variable ? 1 : loop ? 3 : wide ? 2 : 0,
      ...(wide ? { variant: "hero" } : {}),
      ...(variable ? { variant: "uncontained", snap: true } : {}),
    });
    document.getElementById("mount").appendChild(carousel.element);
    window.carousel = carousel;
    window.changes = [];
    carousel.on("change", ({ value }) => window.changes.push(value));
  </script>
</body></html>`;

const navElementHtml = `<!doctype html><html><head>
  <link rel="stylesheet" href="/dist/styles.css">
</head><body>
  <m-carousel id="el" style="width:600px;height:240px"></m-carousel>
  <script type="module">
    import "/dist/elements/css/carousel.js";
    import { defineCarousel } from "/dist/elements/index.js";
    const host = document.getElementById("el");
    const params = new URLSearchParams(location.search);
    const loop = params.has("loop");
    const variable = params.has("variable");
    if (loop) {
      host.setAttribute("loop", "");
      host.setAttribute("index", variable ? "1" : "3");
    }
    if (variable) {
      host.setAttribute("variant", "uncontained");
      host.setAttribute("snap", "");
    }
    for (const [index, title] of (loop ? ["A", "B", "C", "D", "E"] : ["A", "B", "C"]).entries()) {
      const item = document.createElement("m-carousel-item");
      item.setAttribute("label", title);
      item.toggleAttribute("disabled", loop ? index % 2 === 0 : index === 1);
      if (variable) item.setAttribute("item-width", [200, 220, 210, 230, 240][index]);
      if (!loop && index === 1) {
        item.setAttribute("button-text", "Action");
        item.setAttribute("button-url", "#action");
      }
      host.append(item);
    }
    window.changes = [];
    host.addEventListener("change", ({ detail }) => window.changes.push(detail.value));
    defineCarousel();
    window.carousel = host.component;
  </script>
</body></html>`;

const server = Bun.serve({
  port: 0,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/dist/")) {
      const file = Bun.file(resolve(distDir, url.pathname.slice(6)));
      if (await file.exists()) {
        const type = url.pathname.endsWith(".css")
          ? "text/css"
          : url.pathname.endsWith(".js")
            ? "application/javascript"
            : "application/octet-stream";
        return new Response(file, { headers: { "Content-Type": type } });
      }
      return new Response("Not found", { status: 404 });
    }
    if (url.pathname === "/factory") return new Response(factoryHtml, { headers: { "Content-Type": "text/html" } });
    if (url.pathname === "/element") return new Response(elementHtml, { headers: { "Content-Type": "text/html" } });
    if (url.pathname === "/nav-factory") return new Response(navFactoryHtml, { headers: { "Content-Type": "text/html" } });
    if (url.pathname === "/nav-element") return new Response(navElementHtml, { headers: { "Content-Type": "text/html" } });
    return new Response("Not found", { status: 404 });
  },
});

const base = `http://127.0.0.1:${server.port}`;

async function verify(page: Page, engine: string): Promise<void> {
  for (const kind of ["factory", "element"] as const) {
    await page.goto(`${base}/${kind}`, { waitUntil: "load" });
    await page.waitForTimeout(150);

    const state = await page.evaluate((isEl) => {
      const root: Document | ShadowRoot = isEl ? document.getElementById("el")!.shadowRoot! : document;
      const items = Array.from(root.querySelectorAll(".mtrl-carousel__item")) as HTMLElement[];
      const ref = (token: string) => {
        const s = document.createElement("span");
        s.style.color = `var(--mtrl-sys-color-${token})`;
        document.body.appendChild(s);
        const c = getComputedStyle(s).color;
        s.remove();
        return c;
      };
      const c0 = getComputedStyle(items[0]);
      const c1 = getComputedStyle(items[1]);
      return {
        ariaDisabled: items[0].getAttribute("aria-disabled"),
        disabledClass: items[0].classList.contains("mtrl-carousel__item--disabled"),
        tabIndex: items[0].tabIndex,
        opacity: parseFloat(c0.opacity),
        bgColor: c0.backgroundColor,
        boxShadow: c0.boxShadow,
        pointerEvents: c0.pointerEvents,
        enabledAriaDisabled: items[1].hasAttribute("aria-disabled"),
        enabledOpacity: parseFloat(c1.opacity),
        surfaceToken: ref("surface"),
      };
    }, kind === "element");

    assert.equal(state.ariaDisabled, "true", `${engine} (${kind}): disabled slide has aria-disabled=true`);
    assert.equal(state.disabledClass, true, `${engine} (${kind}): disabled slide has --disabled class`);
    assert.equal(state.tabIndex, -1, `${engine} (${kind}): disabled slide has tabIndex=-1`);
    assert.ok(Math.abs(state.opacity - 0.38) < 0.02, `${engine} (${kind}): disabled opacity is 0.38 (got ${state.opacity})`);
    assert.equal(state.bgColor, state.surfaceToken, `${engine} (${kind}): disabled background is surface`);
    assert.equal(state.boxShadow, "none", `${engine} (${kind}): disabled elevation is Level0`);
    assert.equal(state.pointerEvents, "none", `${engine} (${kind}): disabled pointer-events is none`);
    assert.equal(state.enabledAriaDisabled, false, `${engine} (${kind}): enabled slide is not disabled`);
    assert.equal(state.enabledOpacity, 1, `${engine} (${kind}): enabled slide opacity is 1`);
  }

  const failures: string[] = [];
  for (const kind of ["factory", "element"] as const) {
    for (const loop of [false, true]) {
      await page.goto(`${base}/nav-${kind}${loop ? "?loop" : ""}`);
      await page.waitForFunction(() => Boolean((window as unknown as FixtureWindow).carousel));
      const start = loop ? 3 : 0;
      const isElement = kind === "element";
      await page.locator(`.mtrl-carousel__item[data-index="${start}"]`).waitFor({ state: "attached" });
      await page.evaluate(({ isElement, start }) => {
        const fixture = window as unknown as FixtureWindow;
        const root = isElement ? document.getElementById("el")!.shadowRoot! : document;
        root.querySelector<HTMLElement>(`.mtrl-carousel__item[data-index="${start}"]`)!.focus();
        fixture.changes.length = 0;
      }, { isElement, start });
      if (!loop) {
        const button = page.locator('.mtrl-carousel__item[data-index="1"]').locator("button, a").first();
        assert.equal(await button.getAttribute("tabindex"), "-1", `${engine} nav-${kind}: disabled action leaves the tab order`);
      }
      const end = loop ? 1 : 2;
      const keys: Array<[string, number]> = [["ArrowRight", end], ["ArrowLeft", start]];
      if (!loop) keys.push(["End", end], ["Home", start]);
      for (const [key, expected] of keys) {
        await page.keyboard.press(key);
        await page.waitForTimeout(700);
        const state = await page.evaluate((isElement) => {
          const { carousel, changes } = window as unknown as FixtureWindow;
          const root = isElement ? document.getElementById("el")!.shadowRoot! : document;
          return {
            focus: Number((root.activeElement as HTMLElement | null)?.dataset.index),
            index: carousel.getCurrentSlide(),
            value: carousel.getValue(),
            changes: changes.splice(0),
          };
        }, isElement);
        const context = `${engine} ${kind} ${loop ? "loop" : "finite"} ${key}`;
        console.log(`${context}: ${JSON.stringify(state)}`);
        try {
          assert.deepEqual(state, { focus: expected, index: expected, value: expected, changes: [expected] }, context);
        } catch (error) {
          failures.push((error as Error).message);
        }
      }
    }
  }

  for (const kind of ["factory", "element"] as const) {
    await page.goto(`${base}/nav-${kind}?loop&variable`);
    await page.waitForFunction(() => Boolean((window as unknown as FixtureWindow).carousel));
    await page.locator('.mtrl-carousel__item[data-index="1"]').focus();
    await page.evaluate(() => { (window as unknown as FixtureWindow).changes.length = 0; });

    for (const [key, expected] of [["ArrowLeft", 3], ["ArrowRight", 1]] as const) {
      await page.keyboard.press(key);
      await page.waitForTimeout(700);
      const state = await page.evaluate(({ isElement, expected }) => {
        const { carousel, changes } = window as unknown as FixtureWindow;
        const root = isElement ? document.getElementById("el")!.shadowRoot! : document;
        const strip = root.querySelector(".mtrl-carousel")!.getBoundingClientRect();
        const item = root.querySelector(`.mtrl-carousel__item[data-index="${expected}"]`)!.getBoundingClientRect();
        return {
          focus: Number((root.activeElement as HTMLElement | null)?.dataset.index),
          index: carousel.getCurrentSlide(),
          value: carousel.getValue(),
          changes: changes.splice(0),
          left: item.left - strip.left,
          right: item.right - strip.left,
          width: strip.width,
        };
      }, { isElement: kind === "element", expected });
      const { left, right, width, ...selection } = state;
      const context = `${engine} ${kind} variable-width loop ${key}`;
      console.log(`${context}: ${JSON.stringify(state)}`);
      try {
        assert.deepEqual(selection, { focus: expected, index: expected, value: expected, changes: [expected] }, context);
        assert.ok(left >= 0 && right <= width && Math.abs(left - 16) <= 1,
          `${context}: selected slide must land at the 16px stop inside the strip (got ${left.toFixed(2)}–${right.toFixed(2)}px in ${width}px)`);
      } catch (error) {
        failures.push((error as Error).message);
      }
    }
  }

  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const wide of [false, true]) {
    await page.goto(`${base}/nav-factory${wide ? "?wide" : ""}`);
    await page.waitForFunction(() => Boolean((window as unknown as FixtureWindow).carousel));
    await page.locator(`.mtrl-carousel__item[data-index="1"]${wide ? "[data-offscreen]" : ":not([data-offscreen])"}`).waitFor({ state: "attached" });
    const readTabs = () => page.evaluate(() => {
      const slide = document.querySelector<HTMLElement>('.mtrl-carousel__item[data-index="1"]')!;
      return {
        offscreen: slide.hasAttribute("data-offscreen"),
        wrapper: slide.tabIndex,
        explicit: slide.querySelector("#explicit-tab")!.getAttribute("tabindex"),
        implicit: slide.querySelector("#implicit-tab")!.getAttribute("tabindex"),
      };
    });
    const disabled = await readTabs();
    assert.deepEqual(disabled, { offscreen: wide, wrapper: -1, explicit: "-1", implicit: "-1" });
    await page.evaluate(() => {
      const { slides } = (window as unknown as FixtureWindow).carousel;
      slides.updateSlide(1, { ...slides.getSlide(1)!, disabled: false });
    });
    const enabled = await readTabs();
    const context = `${engine} re-enable ${wide ? "offscreen" : "visible"}`;
    console.log(`${context}: ${JSON.stringify(enabled)}`);
    try {
      assert.deepEqual(enabled, wide ? disabled : { offscreen: false, wrapper: 0, explicit: "3", implicit: null }, context);
      if (wide) {
        await page.evaluate(() => (window as unknown as FixtureWindow).carousel.goTo(1));
        await page.waitForTimeout(700);
        assert.deepEqual(await readTabs(), { offscreen: false, wrapper: 0, explicit: "3", implicit: null }, `${context} when visible`);
      }
    } catch (error) {
      failures.push((error as Error).message);
    }
  }
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log(`${engine}: carousel disabled passed`);
}

try {
  const failures: unknown[] = [];
  const cr = await launchChromium();
  try {
    const page = await cr.newPage();
    await verify(page, "chromium");
  } catch (e) {
    failures.push(e);
  } finally {
    await cr.close();
  }
  const wk = await webkit.launch({ headless: true });
  try {
    const page = await wk.newPage();
    await verify(page, "webkit");
  } catch (e) {
    failures.push(e);
  } finally {
    await wk.close();
  }
  if (failures.length) {
    for (const f of failures) console.error(f);
    process.exit(1);
  }
} finally {
  server.stop(true);
}
