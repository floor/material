import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "playwright";
import { renderElement } from "../dist/ssr/index.js";
import { settle } from "./browser-settle";

const label = "Projects and planning";
const sections = `
  <m-drawer-item value="start">Start</m-drawer-item>
  <m-drawer-item value="projects" label="${label}">
    <m-drawer-item value="current" href="#current">Current project</m-drawer-item>
  </m-drawer-item>
  <m-drawer-item value="second" label="Second section">
    <m-drawer-item value="other">Other project</m-drawer-item>
  </m-drawer-item>
  <m-drawer-item value="linked" label="Linked section" href="#destination">
    <m-drawer-item value="link-child">Link child</m-drawer-item>
  </m-drawer-item>
  <m-drawer-item value="disabled" label="Disabled section" disabled>
    <m-drawer-item value="disabled-child">Disabled child</m-drawer-item>
  </m-drawer-item>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const url = new URL(request.url);
    const { pathname } = url;
    if (pathname.startsWith("/dist/")) {
      return new Response(Bun.file(pathname.slice(1)), {
        headers: { "Content-Type": pathname.endsWith(".css") ? "text/css" : "text/javascript" },
      });
    }
    const factory = url.searchParams.get("surface") === "factory";
    const modal = url.searchParams.has("modal");
    const value = url.searchParams.has("active") ? "current" : "start";
    const serverMarkup = url.searchParams.get("surface") === "server";
    const markup = factory ? "" : serverMarkup
      ? renderElement("m-drawer", { open: true, modal, value }, sections)
      : `<m-drawer open ${modal ? "modal" : ""} value="${value}">${sections}</m-drawer>`;
    return new Response(`<!doctype html><html data-theme="baseline" dir="${url.searchParams.get("dir") || "ltr"}">
      <head><link rel="stylesheet" href="/dist/styles.css"></head><body>
      <a id="destination"></a>${markup}
      <script type="module">
        const events = window.drawerEvents = [];
        const clicks = window.drawerClicks = [];
        ${factory ? `
          const { createDrawer } = await import("/dist/components/drawer/index.js");
          const drawer = createDrawer({
            open: true, variant: "${modal ? "modal" : "standard"}", ripple: false,
            items: [
              { id: "start", label: "Start" },
              { id: "projects", label: "${label}", items: [{ id: "current", label: "Current project", active: ${value === "current"} }] },
              { id: "second", label: "Second section", items: [{ id: "other", label: "Other project" }] },
              { id: "selectable", label: "Selectable section", selectable: true, items: [{ id: "select-child", label: "Select child" }] },
              { id: "linked", label: "Linked section", href: "#destination", items: [{ id: "link-child", label: "Link child" }] },
              { id: "disabled", label: "Disabled section", disabled: true, items: [{ id: "disabled-child", label: "Disabled child" }] },
            ],
          });
          const host = drawer.element;
          for (const name of ["expand", "collapse", "select"]) drawer.on(name, detail =>
            events.push([name, detail.value, detail.originalEvent]));
          document.body.append(host);
        ` : `
          await import("/dist/elements/css/drawer.js");
          const { defineDrawer } = await import("/dist/elements/drawer.js");
          const host = document.querySelector("m-drawer");
          for (const name of ["expand", "collapse", "change"]) host.addEventListener(name, event =>
            events.push([name, event.detail.value]));
          defineDrawer();
        `}
        window.drawerHost = host;
        host.addEventListener("click", event => {
          clicks.push(event);
          events.push(["click"]);
        });
        document.body.dataset.ready = "true";
      </script></body></html>`, { headers: { "Content-Type": "text/html" } });
  },
});

declare global {
  interface Window {
    drawerHost: HTMLElement;
    drawerClicks: MouseEvent[];
    drawerEvents: [string, string?, Event?][];
  }
}

const failures: string[] = [];
let passed = 0;
try {
  for (const engine of [chromium, firefox, webkit]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ hasTouch: true, reducedMotion: "reduce" });
      const errors: Error[] = [];
      page.on("pageerror", error => errors.push(error));
      const row = (id: string) => page.locator(`.mtrl-drawer__item[data-id="${id}"]`);
      const toggle = (id: string) => page.locator(`.mtrl-drawer__item-toggle[data-id="${id}"]`);
      const header = row("projects");
      const text = header.locator(".mtrl-drawer__item-label");
      const chevron = toggle("projects");
      const expanded = (id = "projects") => toggle(id).getAttribute("aria-expanded");
      const focus = () => page.evaluate(() => {
        const root = window.drawerHost.shadowRoot ?? document;
        return (root.activeElement as HTMLElement).dataset.id ?? root.activeElement?.localName;
      });
      const point = async (locator = text) => {
        const box = await locator.boundingBox();
        assert(box);
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      };
      const check = async (name: string, run: () => Promise<void>) => {
        try { await run(); passed++; }
        catch (error) { failures.push(`${engine.name()} ${name}: ${(error as Error).message}`); }
      };
      const mount = async (surface: string, query = "") => {
        await page.goto(`http://127.0.0.1:${server.port}/?surface=${surface}${query}`);
        await page.locator('body[data-ready="true"]').waitFor();
      };
      const clickEvents = () => page.evaluate(() => window.drawerEvents.map(([name]) => name));
      const assertDisclosureClicks = async (surface: string) => {
        const events = await clickEvents();
        assert.equal(events.filter(name => name === "click").length, 2);
        assert.deepEqual(events.filter(name => name !== "click"), ["expand", "collapse"]);
        if (surface === "factory") {
          assert(await page.evaluate(() => window.drawerEvents
            .filter(([name]) => name !== "click")
            .every(([, , original], i) => original === window.drawerClicks[i])));
        }
      };
      for (const surface of ["factory", "element", "server"]) {
        for (const modal of [false, true]) for (const pointer of ["mouse", "touch"]) {
          await check(`${surface} ${modal ? "modal" : "inline"} ${pointer}`, async () => {
            await mount(surface, modal ? "&modal" : "");
            const { x, y } = await point();
            await row("start").focus();
            if (pointer === "mouse") {
              await page.mouse.move(x, y);
              await page.mouse.down();
              assert(await page.evaluate(() => {
                const root = window.drawerHost.shadowRoot ?? document;
                return (window.drawerHost.shadowRoot ?? window.drawerHost).contains(root.activeElement);
              }), "mouse press keeps focus within the drawer");
              await page.mouse.up();
            } else await page.touchscreen.tap(x, y);
            assert.equal(await expanded(), "true", "label opens the section");
            assert.equal(await focus(), "projects", "click focuses the chevron");
            assert.equal(await header.getAttribute("tabindex"), null);
            assert.equal(await header.getAttribute("aria-expanded"), null);
            assert.equal(await chevron.getAttribute("aria-label"), label);
            assert.equal(await chevron.evaluate(button => {
              const root = button.getRootNode() as Document | ShadowRoot;
              const panel = root.getElementById(button.getAttribute("aria-controls")!);
              return panel?.getAttribute("role");
            }), "group");
            await text.click();
            assert.equal(await expanded(), "false", "label closes the section");
            await assertDisclosureClicks(surface);
          });
        }

        await check(`${surface} native click observed on the drawer`, async () => {
          await mount(surface);
          for (const [target, open] of [[text, "true"], [chevron, "false"]] as const) {
            const prior = (await clickEvents()).length;
            await page.evaluate(() => window.drawerHost.addEventListener("click", event => event.preventDefault(), { once: true, capture: true }));
            await target.click();
            assert.equal(await expanded(), open, "a cancelled DOM click keeps the existing chevron behavior");
            assert.equal((await clickEvents()).slice(prior).filter(name => name === "click").length, 1);
          }
          await assertDisclosureClicks(surface);
        });

        await check(`${surface} drag, selection and secondary click`, async () => {
          await mount(surface);
          const box = (await text.boundingBox())!;
          const y = box.y + box.height / 2;
          await page.mouse.move(box.x + 2, y);
          await page.mouse.down();
          await page.mouse.move(box.x + box.width - 2, y, { steps: 8 });
          await page.mouse.up();
          assert.equal(await expanded(), "false", "dragging across label leaves it closed");
          assert.match(await page.evaluate(() => getSelection()?.toString() ?? ""), /Projects|planning/, "text was selected");
          await text.click();
          assert.equal(await expanded(), "false", "an existing selection in the header consumes the click");
          await text.click({ button: "right" });
          assert.equal(await expanded(), "false", "secondary button keeps it closed");
          await page.evaluate(() => getSelection()?.removeAllRanges());
          await text.click();
          assert.equal(await expanded(), "true", "a subsequent primary click opens");
        });

        await check(`${surface} keyboard and disabled or linked controls`, async () => {
          await mount(surface);
          await row("start").focus();
          await page.keyboard.press("Tab");
          assert.equal(await focus(), "projects");
          await page.keyboard.press("Enter");
          assert.equal(await expanded(), "true");
          await page.keyboard.press("Space");
          assert.equal(await expanded(), "false");
          const disabled = await point(row("disabled"));
          await page.mouse.click(disabled.x, disabled.y);
          assert.equal(await expanded("disabled"), "false");
          await row("linked").locator(".mtrl-drawer__item-label").click();
          assert.equal(await expanded("linked"), "false");
          assert.equal(new URL(page.url()).hash, "#destination");
          if (surface === "factory") {
            await row("selectable").locator(".mtrl-drawer__item-label").click();
            assert.equal(await row("selectable").getAttribute("aria-current"), "page");
            assert.equal(await expanded("selectable"), "false");
          }
        });
      }

      for (const dir of ["ltr", "rtl"]) for (const density of [0, -1, -2, -3, -4, -5]) {
        await check(`${dir} density ${density} chevron and touch target`, async () => {
          await mount("factory", `&dir=${dir}`);
          await page.evaluate(density => document.documentElement.style.setProperty("--mtrl-density", String(density)), density);
          const box = (await chevron.boundingBox())!;
          const { y } = await point(chevron);
          await page.touchscreen.tap(box.x + box.width / 2, y);
          assert.equal(await expanded(), "true", "chevron opens once");
          const reach = Math.max(0, (48 - box.width) / 2);
          const x = dir === "ltr" ? box.x - reach + 1 : box.x + box.width + reach - 1;
          await page.touchscreen.tap(x, y);
          assert.equal(await expanded(), "false", "touch target closes once");
          assert.equal(await expanded("second"), "false", "neighbor does not receive the tap");
          await assertDisclosureClicks("factory");
        });
      }

      await check("header hover and press feedback", async () => {
        await mount("factory");
        const layers = () => header.evaluate(row => ({
          row: +getComputedStyle(row.querySelector(".mtrl-drawer__active-indicator")!, "::after").opacity,
          chevron: +getComputedStyle(row.querySelector(".mtrl-drawer__item-toggle")!, "::before").opacity,
        }));
        await text.hover();
        assert.deepEqual(await layers(), { row: 0.08, chevron: 0 });
        await page.mouse.down();
        try { assert.deepEqual(await layers(), { row: 0.10, chevron: 0 }); }
        finally { await page.mouse.up(); }
        await chevron.hover();
        assert.deepEqual(await settle(page, { read: layers }), { row: 0, chevron: 0.08 });
        await page.mouse.down();
        try { assert.deepEqual(await settle(page, { read: layers }), { row: 0, chevron: 0.10 }); }
        finally { await page.mouse.up(); }
      });

      for (const mode of ["light", "dark", "forced"] as const) {
        await check(`${mode} collapsed active-child hover contrast`, async () => {
          await mount("factory", "&active");
          await page.evaluate(mode => { document.documentElement.dataset.themeMode = mode; }, mode === "dark" ? "dark" : "light");
          await page.emulateMedia({ forcedColors: mode === "forced" ? "active" : "none" });
          await chevron.click();
          assert.equal(await expanded(), "false");
          await text.hover();
          const state = await header.evaluate(row => {
            const indicator = row.querySelector(".mtrl-drawer__active-indicator")!;
            const ink = getComputedStyle(row.querySelector(".mtrl-drawer__item-label")!).color;
            const base = getComputedStyle(indicator, "::before");
            const layer = getComputedStyle(indicator, "::after");
            const forced = matchMedia("(forced-colors: active)").matches;
            const canvas = document.createElement("canvas");
            canvas.width = canvas.height = 1;
            const ctx = canvas.getContext("2d")!;
            const read = () => [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
            const luminance = (rgb: number[]) => rgb.map(value => {
              const c = value / 255;
              return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            }).reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
            ctx.fillStyle = forced ? "Canvas" : base.backgroundColor;
            ctx.fillRect(0, 0, 1, 1);
            ctx.globalAlpha = forced ? 0 : +layer.opacity;
            ctx.fillStyle = layer.backgroundColor;
            ctx.fillRect(0, 0, 1, 1);
            const bg = luminance(read());
            ctx.globalAlpha = 1;
            ctx.fillStyle = ink;
            ctx.fillRect(0, 0, 1, 1);
            const fg = luminance(read());
            return {
              forced, pill: +base.opacity, hover: +layer.opacity,
              contrast: (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05),
              cue: getComputedStyle(indicator).outlineStyle, hoverOutline: getComputedStyle(row).outlineStyle,
            };
          });
          console.log(`${engine.name()} ${mode}: collapsed header contrast ${state.contrast.toFixed(2)}:1`);
          assert(state.contrast >= 4.5, `label contrast ${state.contrast.toFixed(2)}:1`);
          if (state.forced) {
            assert.equal(state.cue, "solid");
            assert.equal(state.hoverOutline, "solid");
          } else {
            assert.equal(state.pill, 1);
            assert.equal(state.hover, 0.08);
          }
          if (mode === "forced" && !state.forced) console.log(`${engine.name()}: forced-color emulation unavailable`);
          await page.emulateMedia({ forcedColors: "none" });
        });
      }
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  }
} finally { server.stop(true); }

for (const failure of failures) console.error(failure);
console.log(`Drawer header checks: ${passed} passed, ${failures.length} failed`);
assert.equal(failures.length, 0);
