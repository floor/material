// scripts/check-menu-horizontal.ts
import assert from "node:assert/strict";
import { chromium, webkit, type Page } from "playwright";
import { resolve } from "node:path";

const distDir = resolve(process.cwd(), "dist");
const launchChromium = () => chromium.launch({ headless: true });

const ICON = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h16v16H4z"/></svg>';

const factoryHtml = (dir: "ltr" | "rtl", iconOnly = false) => `<!doctype html><html dir="${dir}"><head>
  <link rel="stylesheet" href="/dist/styles.css">
</head><body>
  <button id="opener" type="button">Open</button>
  <script type="module">
    import { createMenu } from "/dist/components/menu/index.js";
    const icon = ${JSON.stringify(ICON)};
    const items = ${iconOnly}
      ? [
          { id: "cut", text: "", icon },
          { id: "copy", text: "", icon },
          { id: "paste", text: "", icon },
        ]
      : [
          { id: "cut", text: "Cut", icon },
          { id: "copy", text: "Copy" },
          { id: "paste", text: "Paste" },
        ];
    const menu = createMenu({ opener: "#opener", variant: "horizontal", items });
    if (${iconOnly}) menu.setSelected("copy");
    menu.open();
    window.__menu = menu;
  </script>
</body></html>`;

const elementHtml = `<!doctype html><html><head>
  <link rel="stylesheet" href="/dist/styles.css">
</head><body>
  <button id="el-opener" type="button">Open</button>
  <m-menu id="el-menu" anchor="el-opener" variant="horizontal">
    <m-menu-item value="a">Cut</m-menu-item>
    <m-menu-item value="b">Copy</m-menu-item>
    <m-menu-item value="c">Paste</m-menu-item>
  </m-menu>
  <script type="module">
    import "/dist/elements/css/menu.js";
    import { defineMenu } from "/dist/elements/index.js";
    defineMenu();
    document.getElementById("el-menu").show();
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
    if (url.pathname === "/ltr") return new Response(factoryHtml("ltr"), { headers: { "Content-Type": "text/html" } });
    if (url.pathname === "/rtl") return new Response(factoryHtml("rtl"), { headers: { "Content-Type": "text/html" } });
    if (url.pathname === "/icon-only") return new Response(factoryHtml("ltr", true), { headers: { "Content-Type": "text/html" } });
    if (url.pathname === "/element") return new Response(elementHtml, { headers: { "Content-Type": "text/html" } });
    return new Response("Not found", { status: 404 });
  },
});

const base = `http://127.0.0.1:${server.port}`;

async function verify(page: Page, engine: string): Promise<void> {
  // 1. Factory LTR layout, spacing, and keyboard navigation
  await page.goto(`${base}/ltr`, { waitUntil: "load" });
  await page.waitForTimeout(150);
  const ltr = await page.evaluate(() => {
    const surface = document.querySelector(".mtrl-menu") as HTMLElement;
    const list = document.querySelector(".mtrl-menu__list") as HTMLElement;
    const item = document.querySelector('.mtrl-menu__item[data-id="cut"]') as HTMLElement;
    const icon = item.querySelector(".mtrl-menu__item-icon") as HTMLElement;
    const items = Array.from(document.querySelectorAll(".mtrl-menu__item")) as HTMLElement[];
    const cs = getComputedStyle(surface);
    const ci = getComputedStyle(item);
    return {
      hasHorizontalClass: surface.classList.contains("mtrl-menu--horizontal"),
      flexDirection: getComputedStyle(list).flexDirection,
      paddingTop: cs.paddingTop,
      paddingBottom: cs.paddingBottom,
      surfaceRadius: parseFloat(cs.borderTopLeftRadius),
      itemPadding: [ci.paddingTop, ci.paddingRight, ci.paddingBottom, ci.paddingLeft],
      betweenSpace: getComputedStyle(icon).marginInlineEnd,
      lefts: items.map((el) => el.getBoundingClientRect().left),
    };
  });
  assert.equal(ltr.hasHorizontalClass, true, `${engine}: horizontal class present`);
  assert.equal(ltr.flexDirection, "row", `${engine}: list flex-direction is row`);
  assert.equal(ltr.paddingTop, "8px", `${engine}: container top-space is 8px`);
  assert.equal(ltr.paddingBottom, "8px", `${engine}: container bottom-space is 8px`);
  assert.ok(ltr.surfaceRadius >= 24, `${engine}: container shape is pill (${ltr.surfaceRadius})`);
  assert.deepEqual(ltr.itemPadding, ["6px", "12px", "6px", "12px"], `${engine}: horizontal item padding`);
  assert.equal(ltr.betweenSpace, "12px", `${engine}: horizontal item between-space`);
  assert.ok(ltr.lefts[1] > ltr.lefts[0] && ltr.lefts[2] > ltr.lefts[1], `${engine}: LTR horizontal order`);

  await page.locator('.mtrl-menu__item[data-id="cut"]').focus();
  await page.keyboard.press("ArrowRight");
  const afterRight = await page.evaluate(() => document.activeElement?.getAttribute("data-id"));
  assert.equal(afterRight, "copy", `${engine}: LTR ArrowRight moves focus forward`);
  await page.keyboard.press("ArrowLeft");
  const afterLeft = await page.evaluate(() => document.activeElement?.getAttribute("data-id"));
  assert.equal(afterLeft, "cut", `${engine}: LTR ArrowLeft moves focus backward`);

  // 2. Factory RTL mirrored layout and keyboard navigation
  await page.goto(`${base}/rtl`, { waitUntil: "load" });
  await page.waitForTimeout(150);
  const rtlLefts = await page.evaluate(() =>
    Array.from(document.querySelectorAll(".mtrl-menu__item")).map((el) => el.getBoundingClientRect().left),
  );
  assert.ok(rtlLefts[0] > rtlLefts[1] && rtlLefts[1] > rtlLefts[2], `${engine}: RTL horizontal order`);
  await page.locator('.mtrl-menu__item[data-id="cut"]').focus();
  await page.keyboard.press("ArrowLeft");
  const rtlAfterLeft = await page.evaluate(() => document.activeElement?.getAttribute("data-id"));
  assert.equal(rtlAfterLeft, "copy", `${engine}: RTL ArrowLeft moves focus forward`);
  await page.keyboard.press("ArrowRight");
  const rtlAfterRight = await page.evaluate(() => document.activeElement?.getAttribute("data-id"));
  assert.equal(rtlAfterRight, "cut", `${engine}: RTL ArrowRight moves focus backward`);

  // 3. Icon-only spacing and selected pill shape
  await page.goto(`${base}/icon-only`, { waitUntil: "load" });
  await page.waitForTimeout(150);
  const iconOnly = await page.evaluate(() => {
    const items = Array.from(document.querySelectorAll(".mtrl-menu__item")) as HTMLElement[];
    const r0 = items[0].getBoundingClientRect();
    const r1 = items[1].getBoundingClientRect();
    const ci = getComputedStyle(items[0]);
    const cs = getComputedStyle(items[1]);
    return {
      isIconOnly: items[0].classList.contains("mtrl-menu__item--icon-only"),
      gap: r1.left - r0.right,
      padding: [ci.paddingTop, ci.paddingRight, ci.paddingBottom, ci.paddingLeft],
      selectedRadius: parseFloat(cs.borderTopLeftRadius),
    };
  });
  assert.equal(iconOnly.isIconOnly, true, `${engine}: icon-only class present`);
  assert.ok(Math.abs(iconOnly.gap - 4) < 0.6, `${engine}: icon-only gap is 4px (got ${iconOnly.gap})`);
  assert.deepEqual(iconOnly.padding, ["16px", "16px", "16px", "16px"], `${engine}: icon-only padding is 16px`);
  assert.ok(iconOnly.selectedRadius >= 24, `${engine}: icon-only selected shape is pill`);

  // 4. Custom element <m-menu variant="horizontal">
  await page.goto(`${base}/element`, { waitUntil: "load" });
  await page.waitForTimeout(200);
  const elState = await page.evaluate(() => {
    const root = document.getElementById("el-menu")!.shadowRoot!;
    const surface = root.querySelector(".mtrl-menu") as HTMLElement;
    const list = root.querySelector(".mtrl-menu__list") as HTMLElement;
    return {
      hasHorizontalClass: surface.classList.contains("mtrl-menu--horizontal"),
      flexDirection: getComputedStyle(list).flexDirection,
    };
  });
  assert.equal(elState.hasHorizontalClass, true, `${engine}: element horizontal class present`);
  assert.equal(elState.flexDirection, "row", `${engine}: element list flex-direction is row`);

  console.log(`${engine}: horizontal menu passed`);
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
