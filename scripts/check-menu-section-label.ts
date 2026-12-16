// scripts/check-menu-section-label.ts
import assert from "node:assert/strict";
import { chromium, webkit, type Page } from "playwright";
import { resolve } from "node:path";

const distDir = resolve(process.cwd(), "dist");
const launchChromium = () => chromium.launch({ headless: true });

const pageHtml = (color: "standard" | "vibrant") => `<!doctype html><html><head>
  <link rel="stylesheet" href="/dist/styles.css">
</head><body>
  <button id="opener" type="button">Open</button>
  <script type="module">
    import { createMenu } from "/dist/components/menu/index.js";
    const menu = createMenu({
      opener: "#opener",
      variant: "vertical",
      color: ${JSON.stringify(color)},
      items: [
        { type: "section-label", text: "Actions" },
        { id: "cut", text: "Cut" },
      ],
    });
    menu.open();
    window.__menu = menu;
  </script>
</body></html>`;

const elementHtml = `<!doctype html><html><head>
  <link rel="stylesheet" href="/dist/styles.css">
</head><body>
  <button id="el-opener" type="button">Open</button>
  <m-menu id="el-menu" anchor="el-opener" color="vibrant">
    <m-menu-item section-label>Actions</m-menu-item>
    <m-menu-item value="cut">Cut</m-menu-item>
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
    if (url.pathname === "/standard") return new Response(pageHtml("standard"), { headers: { "Content-Type": "text/html" } });
    if (url.pathname === "/vibrant") return new Response(pageHtml("vibrant"), { headers: { "Content-Type": "text/html" } });
    if (url.pathname === "/element") return new Response(elementHtml, { headers: { "Content-Type": "text/html" } });
    return new Response("Not found", { status: 404 });
  },
});

const base = `http://127.0.0.1:${server.port}`;

async function verify(page: Page, engine: string): Promise<void> {
  await page.goto(`${base}/standard`, { waitUntil: "load" });
  await page.waitForTimeout(150);
  const std = await page.evaluate(() => {
    const el = document.querySelector(".mtrl-menu__section-label") as HTMLElement | null;
    const ref = document.createElement("span");
    ref.style.color = "var(--mtrl-sys-color-on-surface-variant)";
    document.body.appendChild(ref);
    const expected = getComputedStyle(ref).color;
    ref.remove();
    return { present: !!el, text: el?.textContent ?? null, color: el ? getComputedStyle(el).color : null, expected };
  });
  assert.equal(std.present, true, `${engine}: standard section-label present`);
  assert.equal(std.text, "Actions", `${engine}: standard section-label text`);
  assert.equal(std.color, std.expected, `${engine}: standard section-label color is on-surface-variant`);

  await page.goto(`${base}/vibrant`, { waitUntil: "load" });
  await page.waitForTimeout(150);
  const vib = await page.evaluate(() => {
    const el = document.querySelector(".mtrl-menu__section-label") as HTMLElement | null;
    const ref = document.createElement("span");
    ref.style.color = "var(--mtrl-sys-color-on-tertiary-container)";
    document.body.appendChild(ref);
    const expected = getComputedStyle(ref).color;
    ref.remove();
    return { present: !!el, color: el ? getComputedStyle(el).color : null, expected };
  });
  assert.equal(vib.present, true, `${engine}: vibrant section-label present`);
  assert.equal(vib.color, vib.expected, `${engine}: vibrant section-label color is on-tertiary-container`);

  await page.goto(`${base}/element`, { waitUntil: "load" });
  await page.waitForTimeout(150);
  const elPresent = await page.evaluate(() => {
    const root = document.getElementById("el-menu")!.shadowRoot!;
    return root.querySelector(".mtrl-menu__section-label")?.textContent ?? null;
  });
  assert.equal(elPresent, "Actions", `${engine}: element section-label present`);

  console.log(`${engine}: menu section-label passed`);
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
