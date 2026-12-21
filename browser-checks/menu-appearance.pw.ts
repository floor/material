// Converted from scripts/check-menu-appearance.ts: its loop over three engines
// is one test per engine. Chromium's page took the persistent context's own
// viewport and the others took 1000x800, so the test keeps the script's own
// newPage and close lines and takes the fixture's launch in place of its own.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import type { Locator } from "@playwright/test";
import { engines, test, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
const dist = resolve(process.env.MTRL_MENU_DIST ?? resolve(root, "dist"));
let server: ReturnType<typeof Bun.serve>;
let url: string;

test.beforeAll(() => {
server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/__commit") return new Response("menu appearance check");
    const directory = path.startsWith("/dist/") ? dist : root;
    const relative = directory === dist ? path.slice(6) : path.slice(1).replace(/\/$/, "/index.html");
    const filename = resolve(directory, relative);
    if (!filename.startsWith(directory + "/")) return new Response(null, { status: 404 });
    const file = Bun.file(filename);
    return await file.exists() ? new Response(file) : new Response(null, { status: 404 });
  },
});
url = new URL("/test/pages/components/menu/", server.url).href;
});

test.afterAll(() => {
  server?.stop(true);
});

const failures: string[] = [];
let passed = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
  console.log(`${name}: ${JSON.stringify(actual)}`);
  try {
    assert.deepEqual(actual, expected);
    passed++;
  } catch {
    failures.push(`${name}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
  }
};
const corners = (item: Locator) => item.evaluate(element => {
  const style = getComputedStyle(element);
  return [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius];
});
const rootMenu = (page: Page) => page.locator(".mtrl-menu--visible:not(.mtrl-menu--submenu)");
const open = async (page: Page, id: string) => {
  await page.goto(url);
  const opener = page.locator(`[data-appearance="${id}"] button`);
  await opener.evaluate(element => {
    element.scrollIntoView({ block: "center", behavior: "instant" });
    (element as HTMLButtonElement).click();
  });
  const menu = rootMenu(page);
  await menu.waitFor();
  return menu;
};
const setCompat = (page: Page, enabled: boolean) => page.evaluate(enabled => {
  if (enabled) document.documentElement.dataset.materialCompat = "3.16";
  else delete document.documentElement.dataset.materialCompat;
}, enabled);
const waitForCorners = async (item: Locator) => {
  await item.evaluate(async element => {
    await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    await Promise.allSettled(element.getAnimations().map(animation => animation.finished));
  });
};
const expectedCorners = [
  ["12px", "12px", "4px", "4px"],
  ["4px", "4px", "4px", "4px"],
  ["4px", "4px", "12px", "12px"],
];

const exitTrace = async (menu: Locator, choice: Locator, trigger?: Locator) => {
  const handles = [await choice.elementHandle(), ...(trigger ? [await trigger.elementHandle()] : [])];
  await choice.hover();
  await choice.evaluate((element, targets) => {
    const trace = new Promise<number[][]>(resolve => {
      element.addEventListener("click", () => {
        const samples = targets.map((): number[] => []);
        const surfaces = targets.map(item => item!.closest(".mtrl-menu")!);
        const frame = () => {
          let visible = false;
          targets.forEach((item, index) => {
            const surface = surfaces[index]!;
            const style = getComputedStyle(surface);
            if (!surface.isConnected || style.visibility === "hidden" || Number(style.opacity) <= 0) return;
            visible = true;
            const layer = getComputedStyle(item!, "::before");
            const wave = item!.querySelector(".mtrl-ripple-wave");
            const opacity = layer.backgroundColor === "rgba(0, 0, 0, 0)" ? 0 : Number(layer.opacity);
            samples[index]!.push(Math.max(opacity, wave ? Number(getComputedStyle(wave).opacity) : 0));
          });
          if (visible) requestAnimationFrame(frame);
          else resolve(samples);
        };
        requestAnimationFrame(frame);
      }, { capture: true, once: true });
    });
    Object.assign(window, { exitTrace: trace });
  }, handles);
  await choice.click();
  const values = await menu.page().evaluate(() => (window as unknown as { exitTrace: Promise<number[][]> }).exitTrace);
  return values.map(samples => ({ frames: samples.length, lowest: Math.min(...samples) }));
};

// The script ran Chromium, Firefox and WebKit, in that order.
engines("chromium", "firefox", "webkit");

test("menu appearance", async ({ launch, browserName: engine }) => {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
    page.setDefaultTimeout(7500);
    await page.goto(url);
    for (const form of ["factory", "element"]) {
      await page.locator("#submenu-shape article").nth(form === "factory" ? 0 : 1)
        .getByRole("button", { name: "Open menu" }).click();
      const parent = rootMenu(page);
      await parent.locator('[data-id="export"]').focus();
      await page.keyboard.press("ArrowRight");
      const child = page.locator(".mtrl-menu--submenu.mtrl-menu--visible");
      await child.waitFor();
      await waitForCorners(parent);
      const outer = parent.locator(".mtrl-menu__group").first();
      await waitForCorners(outer);
      check(`${engine} ${form} parent and outer group beside submenu`,
        [await corners(parent), await corners(outer)],
        [Array(4).fill("8px"), ["8px", "8px", "8px", "8px"]]);
      await setCompat(page, true);
      const last = parent.locator(".mtrl-menu__group").last();
      for (const surface of [parent, outer, last]) await waitForCorners(surface);
      check(`${engine} ${form} 3.16 parent and outer groups beside submenu`,
        [await corners(parent), await corners(outer), await corners(last)],
        Array.from({ length: 3 }, () => Array(4).fill("8px")));
      await setCompat(page, false);
      await waitForCorners(parent);
      check(`${engine} ${form} parent after leaving 3.16`, await corners(parent), Array(4).fill("8px"));
      const childItem = child.locator(".mtrl-menu__item").first();
      const removedItem = await childItem.elementHandle();
      await childItem.dispatchEvent("pointerdown", { pointerType: "mouse", clientX: 20, clientY: 20 });
      check(`${engine} ${form} submenu wave`, await childItem.locator(".mtrl-ripple-wave").count(), 1);
      await childItem.focus();
      await page.keyboard.press("Escape");
      await page.waitForFunction(item => !item?.isConnected, removedItem);
      check(`${engine} ${form} closed submenu unmounts ripple`,
        await removedItem!.evaluate(item => item.querySelector(".mtrl-ripple") !== null), false);
      await page.keyboard.press("Escape");
      await parent.waitFor({ state: "hidden" });
    }

    const menu = await open(page, "shape");
    for (const compat of [false, true]) {
      await setCompat(page, compat);
      for (const [index, id] of ["first", "middle", "last"].entries()) {
        const item = menu.locator(`[data-id="${id}"]`);
        const label = `${engine} ${compat ? "3.16 " : ""}${id}`;
        const expected = compat ? Array(4).fill("12px") : expectedCorners[index];
        await item.focus();
        await page.keyboard.press("ArrowUp");
        await page.keyboard.press("ArrowDown");
        await waitForCorners(item);
        check(`${label} keyboard focus`, [await item.evaluate(node => node.matches(":focus-visible")), await corners(item)],
          [true, expected]);
        await item.hover();
        await waitForCorners(item);
        check(`${label} hover`, await corners(item), expected);
        await page.mouse.down();
        await waitForCorners(item);
        check(`${label} pressed`, await corners(item), expected);
        await page.mouse.up();
        await page.mouse.move(1, 1);
      }
    }
    const selected = (await open(page, "selected-last")).locator('[data-id="last"]');
    await selected.hover();
    await waitForCorners(selected);
    check(`${engine} selected last hover`, await corners(selected), Array(4).fill("12px"));
    await page.mouse.down();
    await waitForCorners(selected);
    check(`${engine} selected last pressed`, await corners(selected), Array(4).fill("12px"));
    await page.mouse.up();
    await selected.focus();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowDown");
    await waitForCorners(selected);
    check(`${engine} selected last keyboard focus`, [await selected.evaluate(node => node.matches(":focus-visible")), await corners(selected)],
      [true, Array(4).fill("12px")]);

    await setCompat(page, true);
    await selected.hover();
    await waitForCorners(selected);
    check(`${engine} 3.16 selected last hover`, await corners(selected), Array(4).fill("12px"));

    const grouped = await open(page, "group-edges");
    for (const compat of [false, true]) {
      await setCompat(page, compat);
      const firstItem = grouped.locator('[data-id="open"]');
      const lastItem = grouped.locator('[data-id="close"]');
      await waitForCorners(firstItem);
      await waitForCorners(lastItem);
      check(`${engine} ${compat ? "3.16" : "default"} whole menu ends`,
        [(await corners(firstItem)).slice(0, 2), (await corners(lastItem)).slice(2)],
        [Array(2).fill("12px"), Array(2).fill("12px")]);
      for (const [id, start] of [["export", 2], ["close", 0]] as const) {
        const item = grouped.locator(`[data-id="${id}"]`);
        const label = `${engine} ${compat ? "3.16" : "default"} group edge ${id}`;
        const expected = Array(2).fill(compat ? "12px" : "4px");
        const edge = async () => (await corners(item)).slice(start, start + 2);
        await page.mouse.move(1, 1);
        await waitForCorners(item);
        check(`${label} rest`, await edge(), expected);
        await item.focus();
        await page.keyboard.press("ArrowUp");
        await page.keyboard.press("ArrowDown");
        await waitForCorners(item);
        check(`${label} keyboard focus`, [await item.evaluate(node => node.matches(":focus-visible")), await edge()], [true, expected]);
        await item.hover();
        await waitForCorners(item);
        check(`${label} hover`, await edge(), expected);
        await page.mouse.down();
        await waitForCorners(item);
        check(`${label} pressed`, await edge(), expected);
        await page.mouse.up();
      }
    }
    const selectedExport = (await open(page, "group-edges-selected")).locator('[data-id="export"]');
    await selectedExport.hover();
    await waitForCorners(selectedExport);
    check(`${engine} selected Export at both gap edges`, await corners(selectedExport), Array(4).fill("12px"));

    for (const [id, enabled] of [
      ["shape", true], ["factory-static", false], ["element-ripple", true],
      ["element-explicit", true], ["element-no-ripple", false], ["element-false", false],
    ] as const) {
      const item = (await open(page, id)).locator('[data-id="middle"]');
      await item.hover();
      await page.mouse.down();
      check(`${engine} ${id} pointer wave`, await item.locator(".mtrl-ripple-wave").count(), Number(enabled));
      await page.mouse.up();
    }
    for (const id of ["exit-ripple", "exit-static", "exit-submenu"]) {
      const parent = await open(page, id);
      let trigger: Locator | undefined;
      let surface = parent;
      if (id === "exit-submenu") {
        trigger = parent.locator('[data-id="contrast"]');
        await trigger.focus();
        await page.keyboard.press("ArrowRight");
        surface = page.locator(".mtrl-menu--submenu.mtrl-menu--visible");
        await surface.waitFor();
        await waitForCorners(parent);
        check(`${engine} ungrouped parent beside submenu`, await corners(parent), Array(4).fill("8px"));
      }
      const measurements = await exitTrace(parent, surface.locator('[data-id="standard"]'), trigger);
      console.log(`${engine} ${id} visible exit frames: ${JSON.stringify(measurements)}`);
      check(`${engine} ${id} retains press feedback`, measurements.map(({frames, lowest}) => frames > 0 && lowest >= 0.095),
        trigger ? [true, true] : [true]);
    }

    await page.emulateMedia({ reducedMotion: "reduce" });
    const reduced = (await open(page, "shape")).locator('[data-id="middle"]');
    await reduced.hover();
    await page.mouse.down();
    check(`${engine} reduced-motion wave animation`,
      await reduced.locator(".mtrl-ripple-wave").evaluate(wave => getComputedStyle(wave).animationName), "none");
    await page.mouse.up();

    const lifecycle = await page.evaluate(async () => {
      const { createMenu } = await import("/dist/components/menu/index.js" as string);
      const opener = document.createElement("button");
      document.body.append(opener);
      const menu = createMenu({ opener, items: [{ id: "old", text: "Old" }] });
      const press = (item: HTMLElement) => item.dispatchEvent(new PointerEvent("pointerdown"));
      menu.open();
      const old = menu.element.querySelector(".mtrl-menu__item");
      press(old);
      const beforeReplace = old.querySelectorAll(".mtrl-ripple-wave").length;
      menu.setItems([{ id: "new", text: "New" }]);
      press(old);
      const newItem = menu.element.querySelector(".mtrl-menu__item");
      press(newItem);
      const beforeDestroy = newItem.querySelectorAll(".mtrl-ripple-wave").length;
      menu.destroy();
      press(newItem);
      return [beforeReplace, old.querySelectorAll(".mtrl-ripple").length,
        beforeDestroy, newItem.querySelectorAll(".mtrl-ripple").length];
    });
    check(`${engine} setItems and destroy release ripples`, lifecycle, [1, 0, 1, 0]);
  } finally { await browser.close(); }
  assert.deepEqual(failures, [], failures.join("\n"));
  console.log(`${passed} menu appearance readings passed`);
});
