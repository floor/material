// browser-checks/menu-section-label.pw.ts
// Converted from scripts/check-menu-section-label.ts.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { engines, test, type Page } from "./fixtures";

const distDir = resolve(process.cwd(), "dist");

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

const nestedFactoryHtml = `<!doctype html><html><head>
  <link rel="stylesheet" href="/dist/styles.css">
</head><body>
  <button id="opener" type="button">Open</button>
  <script type="module">
    import { createMenu } from "/dist/components/menu/index.js";
    window.__selected = [];
    const menu = createMenu({
      opener: "#opener",
      items: [
        {
          id: "file",
          text: "File",
          hasSubmenu: true,
          submenu: [
            { type: "section-label", text: "Actions" },
            { id: "save", text: "Save" },
          ],
        },
      ],
    });
    menu.on("select", (e) => window.__selected.push(e.itemId));
    menu.open();
    window.__menu = menu;
  </script>
</body></html>`;

const nestedElementHtml = `<!doctype html><html><head>
  <link rel="stylesheet" href="/dist/styles.css">
</head><body>
  <button id="el-opener" type="button">Open</button>
  <m-menu id="el-menu" anchor="el-opener">
    <m-menu-item label="File" value="file">
      <m-menu-item section-label>Actions</m-menu-item>
      <m-menu-item value="save">Save</m-menu-item>
    </m-menu-item>
  </m-menu>
  <script type="module">
    import "/dist/elements/css/menu.js";
    import { defineMenu } from "/dist/elements/index.js";
    defineMenu();
    window.__selected = [];
    const el = document.getElementById("el-menu");
    el.addEventListener("select", (e) => window.__selected.push(e.detail.id ?? e.detail.itemId ?? e.detail.value));
    el.show();
  </script>
</body></html>`;

let server: ReturnType<typeof Bun.serve>;
let base: string;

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

  for (const kind of ["nested-factory", "nested-element"] as const) {
    await page.goto(`${base}/${kind}`, { waitUntil: "load" });
    await page.waitForTimeout(150);
    await page.evaluate((isEl) => {
      const file = isEl
        ? document.getElementById("el-menu")!.shadowRoot!.querySelector("[data-id='file']")
        : document.querySelector("[data-id='file']");
      (file as HTMLElement).focus();
    }, kind === "nested-element");
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(450);

    const isEl = kind === "nested-element";
    const sub = await page.evaluate((inShadow) => {
      const root: Document | ShadowRoot = inShadow ? document.getElementById("el-menu")!.shadowRoot! : document;
      const submenu = (root.querySelector(".mtrl-menu--submenu") ?? document.querySelector(".mtrl-menu--submenu")) as HTMLElement | null;
      const label = submenu?.querySelector(".mtrl-menu__section-label") as HTMLElement | null;
      const active = (root.activeElement ?? document.activeElement) as HTMLElement | null;
      return {
        hasSubmenu: !!submenu,
        labelText: label?.textContent ?? null,
        labelRole: label?.getAttribute("role") ?? null,
        commandCount: submenu?.querySelectorAll("[role='menuitem'], [role='menuitemcheckbox'], [role='menuitemradio']").length ?? 0,
        activeId: active?.getAttribute("data-id") ?? null,
      };
    }, isEl);
    assert.equal(sub.hasSubmenu, true, `${engine} (${kind}): submenu opened`);
    assert.equal(sub.labelText, "Actions", `${engine} (${kind}): Actions rendered as section-label`);
    assert.equal(sub.labelRole, "presentation", `${engine} (${kind}): Actions has role=presentation`);
    assert.equal(sub.commandCount, 1, `${engine} (${kind}): only Save has a command role`);
    assert.equal(sub.activeId, "save", `${engine} (${kind}): ArrowRight focuses Save, skipping Actions`);

    const subScope = isEl ? page.locator("#el-menu") : page.locator("body");
    await subScope.locator(".mtrl-menu--submenu .mtrl-menu__section-label").click({ force: true });
    assert.deepEqual(await page.evaluate(() => (window as unknown as { __selected: string[] }).__selected), [],
      `${engine} (${kind}): clicking Actions emits no selection`);

    await subScope.locator(".mtrl-menu--submenu [data-id='save']").focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(100);
    assert.deepEqual(await page.evaluate(() => (window as unknown as { __selected: string[] }).__selected), ["save"],
      `${engine} (${kind}): Enter selects Save`);
  }

  console.log(`${engine}: menu section-label passed`);
}

engines("chromium", "webkit");

test.beforeAll(() => {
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
      if (url.pathname === "/standard") return new Response(pageHtml("standard"), { headers: { "Content-Type": "text/html" } });
      if (url.pathname === "/vibrant") return new Response(pageHtml("vibrant"), { headers: { "Content-Type": "text/html" } });
      if (url.pathname === "/element") return new Response(elementHtml, { headers: { "Content-Type": "text/html" } });
      if (url.pathname === "/nested-factory") return new Response(nestedFactoryHtml, { headers: { "Content-Type": "text/html" } });
      if (url.pathname === "/nested-element") return new Response(nestedElementHtml, { headers: { "Content-Type": "text/html" } });
      return new Response("Not found", { status: 404 });
    },
  });
  base = `http://127.0.0.1:${server.port}`;
});

test.afterAll(() => {
  server.stop(true);
});

test("menu section label", async ({ launchBrowser, browserName }) => {
  const failures: unknown[] = [];
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await verify(page, browserName);
  } catch (e) {
    failures.push(e);
  } finally {
    await browser.close();
  }
  if (failures.length) {
    for (const f of failures) console.error(f);
    throw new Error(`menu section-label failed in ${browserName}: ${failures.map((f) => (f instanceof Error ? f.message : String(f))).join("; ")}`);
  }
});
