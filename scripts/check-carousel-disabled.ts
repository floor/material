// scripts/check-carousel-disabled.ts
import assert from "node:assert/strict";
import { chromium, webkit, type Page } from "playwright";
import { resolve } from "node:path";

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
    const btn = document.createElement("button");
    btn.id = "b-btn";
    btn.textContent = "Action";
    const carousel = createCarousel({
      slides: [
        { title: "A" },
        { title: "B", disabled: true, content: btn },
        { title: "C" },
      ],
    });
    document.getElementById("mount").appendChild(carousel.element);
  </script>
</body></html>`;

const navElementHtml = `<!doctype html><html><head>
  <link rel="stylesheet" href="/dist/styles.css">
</head><body>
  <m-carousel id="el" style="width:600px;height:240px">
    <m-carousel-item label="A"></m-carousel-item>
    <m-carousel-item disabled label="B" button-text="Action" button-url="#action"></m-carousel-item>
    <m-carousel-item label="C"></m-carousel-item>
  </m-carousel>
  <script type="module">
    import "/dist/elements/css/carousel.js";
    import { defineCarousel } from "/dist/elements/index.js";
    defineCarousel();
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

  for (const kind of ["factory", "element"] as const) {
    await page.goto(`${base}/nav-${kind}`, { waitUntil: "load" });
    await page.waitForTimeout(150);

    const bBtnTab = await page.evaluate((isEl) => {
      const root: Document | ShadowRoot = isEl ? document.getElementById("el")!.shadowRoot! : document;
      const items = Array.from(root.querySelectorAll(".mtrl-carousel__item")) as HTMLElement[];
      const btn = items[1].querySelector<HTMLElement>("button, a") ?? document.getElementById("b-btn");
      items[0].focus();
      return btn ? btn.tabIndex : null;
    }, kind === "element");
    assert.equal(bBtnTab, -1, `${engine} (nav-${kind}): disabled slide interactive descendant has tabIndex=-1`);

    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(100);
    const afterRight = await page.evaluate((isEl) => {
      const root: Document | ShadowRoot = isEl ? document.getElementById("el")!.shadowRoot! : document;
      const active = root.activeElement as HTMLElement | null;
      return active?.dataset.index ?? null;
    }, kind === "element");
    assert.equal(afterRight, "2", `${engine} (nav-${kind}): ArrowRight from A skips disabled B and lands on C`);

    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(100);
    const afterLeft = await page.evaluate((isEl) => {
      const root: Document | ShadowRoot = isEl ? document.getElementById("el")!.shadowRoot! : document;
      const active = root.activeElement as HTMLElement | null;
      return active?.dataset.index ?? null;
    }, kind === "element");
    assert.equal(afterLeft, "0", `${engine} (nav-${kind}): ArrowLeft from C skips disabled B and returns to A`);

    await page.keyboard.press("End");
    await page.waitForTimeout(100);
    const afterEnd = await page.evaluate((isEl) => {
      const root: Document | ShadowRoot = isEl ? document.getElementById("el")!.shadowRoot! : document;
      const active = root.activeElement as HTMLElement | null;
      return active?.dataset.index ?? null;
    }, kind === "element");
    assert.equal(afterEnd, "2", `${engine} (nav-${kind}): End lands on enabled C`);

    await page.keyboard.press("Home");
    await page.waitForTimeout(100);
    const afterHome = await page.evaluate((isEl) => {
      const root: Document | ShadowRoot = isEl ? document.getElementById("el")!.shadowRoot! : document;
      const active = root.activeElement as HTMLElement | null;
      return active?.dataset.index ?? null;
    }, kind === "element");
    assert.equal(afterHome, "0", `${engine} (nav-${kind}): Home lands on enabled A`);
  }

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
