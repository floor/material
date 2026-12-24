// Converted from scripts/check-carousel-outlined.ts: the script launched a
// plain Chromium (chromium.launch) and WebKit per run, so each project takes
// launchBrowser and opens its own page, as the script did.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { engines, test, type Page } from "./fixtures";

const distDir = resolve(process.cwd(), "dist");

const factoryHtml = `<!doctype html><html><head>
  <link rel="stylesheet" href="/dist/styles.css">
</head><body>
  <div id="mount" style="width:600px;height:240px"></div>
  <script type="module">
    import { createCarousel } from "/dist/components/carousel/index.js";
    const carousel = createCarousel({
      slides: [
        { title: "Outlined", outlined: true },
        { title: "Disabled", outlined: true },
        { title: "Plain" },
      ],
    });
    document.getElementById("mount").appendChild(carousel.element);
  </script>
</body></html>`;

const elementHtml = `<!doctype html><html><head>
  <link rel="stylesheet" href="/dist/styles.css">
</head><body>
  <m-carousel id="el" style="width:600px;height:240px">
    <m-carousel-item outlined label="Outlined"></m-carousel-item>
    <m-carousel-item label="Plain"></m-carousel-item>
  </m-carousel>
  <script type="module">
    import "/dist/elements/css/carousel.js";
    import { defineCarousel } from "/dist/elements/index.js";
    defineCarousel();
  </script>
</body></html>`;

let server: ReturnType<typeof Bun.serve>;
let base: string;

test.beforeAll(async () => {
  server = Bun.serve({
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
      return new Response("Not found", { status: 404 });
    },
  });
  base = `http://127.0.0.1:${server.port}`;
});

test.afterAll(async () => {
  server.stop(true);
});

async function verify(page: Page, engine: string): Promise<void> {
  await page.goto(`${base}/factory`, { waitUntil: "load" });
  await page.waitForTimeout(150);

  const rest = await page.evaluate(() => {
    const items = Array.from(document.querySelectorAll(".mtrl-carousel__item")) as HTMLElement[];
    items[1]?.setAttribute("aria-disabled", "true");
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
    const c2 = getComputedStyle(items[2]);
    return {
      outlinedClass: items[0].classList.contains("mtrl-carousel__item--outlined"),
      plainOutlined: items[2].classList.contains("mtrl-carousel__item--outlined"),
      restBorderWidth: c0.borderTopWidth,
      restBorderColor: c0.borderTopColor,
      disabledBorderColor: c1.borderTopColor,
      plainBorderWidth: c2.borderTopWidth,
      outlineToken: ref("outline"),
      onSurfaceToken: ref("on-surface"),
      secondaryToken: ref("secondary"),
    };
  });
  assert.equal(rest.outlinedClass, true, `${engine}: outlined class present`);
  assert.equal(rest.plainOutlined, false, `${engine}: plain item stays unoutlined`);
  assert.equal(rest.restBorderWidth, "1px", `${engine}: rest border width is 1px`);
  assert.equal(rest.restBorderColor, rest.outlineToken, `${engine}: rest border colour is Outline`);
  assert.equal(rest.plainBorderWidth, "0px", `${engine}: plain item has no border`);
  assert.ok(rest.disabledBorderColor.includes("0.12"), `${engine}: disabled outline uses 0.12 alpha (${rest.disabledBorderColor})`);

  // Focus-visible: border-color switches to OnSurface while outline stays 3px Secondary
  await page.keyboard.press("Tab");
  await page.waitForTimeout(50);
  const focus = await page.evaluate(() => {
    const item = document.querySelector(".mtrl-carousel__item--outlined") as HTMLElement;
    const cs = getComputedStyle(item);
    return {
      focused: document.activeElement === item,
      borderColor: cs.borderTopColor,
      outlineWidth: cs.outlineWidth,
      outlineColor: cs.outlineColor,
    };
  });
  assert.equal(focus.focused, true, `${engine}: first item focused via Tab`);
  assert.equal(focus.borderColor, rest.onSurfaceToken, `${engine}: focus border colour is OnSurface`);
  assert.equal(focus.outlineWidth, "3px", `${engine}: focus ring stays 3px`);
  assert.equal(focus.outlineColor, rest.secondaryToken, `${engine}: focus ring stays Secondary`);

  // Element path
  await page.goto(`${base}/element`, { waitUntil: "load" });
  await page.waitForTimeout(150);
  const el = await page.evaluate(() => {
    const root = document.getElementById("el")!.shadowRoot!;
    const items = Array.from(root.querySelectorAll(".mtrl-carousel__item")) as HTMLElement[];
    return {
      firstOutlined: items[0]?.classList.contains("mtrl-carousel__item--outlined") ?? false,
      secondOutlined: items[1]?.classList.contains("mtrl-carousel__item--outlined") ?? false,
    };
  });
  assert.equal(el.firstOutlined, true, `${engine}: <m-carousel-item outlined> sets class`);
  assert.equal(el.secondOutlined, false, `${engine}: plain <m-carousel-item> stays unoutlined`);

  console.log(`${engine}: carousel outlined item passed`);
}

engines("chromium", "webkit");

test("carousel outlined item", async ({ launchBrowser, browserName: engine }) => {
  const failures: unknown[] = [];
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await verify(page, engine);
  } catch (e) {
    failures.push(e);
  } finally {
    await browser.close();
  }
  if (failures.length) {
    for (const f of failures) console.error(f);
    throw new Error(`${engine}: carousel outlined item failed (${failures.length} failure(s))`);
  }
});
