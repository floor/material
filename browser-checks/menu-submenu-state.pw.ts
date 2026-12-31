/**
 * Use trusted pointer and keyboard events to follow the vertical menu's shape states.
 *
 * Converted from scripts/check-menu-submenu-state.ts.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import type { Locator } from "@playwright/test";
import { test, type Browser, type Page } from "./fixtures";

const dist = resolve(process.env.MTRL_MENU_DIST ?? "dist");
const html = `<!doctype html><html data-theme="baseline" data-theme-mode="light">
<meta charset="utf-8"><link rel="stylesheet" href="/dist/styles.css">
<style>
body { margin: 0; background:#fff; }
#opener {position:fixed;left:448px;top:24px}
#outside {position:fixed;bottom:24px;left:24px}
</style>
<button id="opener">Actions</button><main></main><button id="outside">Outside</button><script type="module">
import {createMenu} from "/dist/components/menu/index.js";
window.createMenu = createMenu;
import {defineMenu} from "/dist/elements/menu.js";
import "/dist/elements/css/menu.js";
defineMenu();
const opener = document.getElementById("opener");
const holder = document.querySelector("main");
window.mountMenu = ({form, direction, color, grouped, dense, nested, children}) => {
  window.menu?.destroy();
  holder.replaceChildren();
  document.documentElement.dir = direction;
  const childItems = children === "empty" ? [{type:"divider"}] : [
    {id:"pdf",text:"PDF",disabled:children === "disabled",...(nested ? {hasSubmenu:true,submenu:[{id:"raster",text:"Raster"}]} : {})},
    {id:"png",text:"PNG",disabled:children === "disabled",...(nested ? {hasSubmenu:true,submenu:[{id:"vector",text:"Vector"}]} : {})},
    ...(nested ? [{id:"svg",text:"SVG"}] : []),
  ];
  const items = [
    {id:"open",text:"Open"}, {id:"rename",text:"Rename"}, {type:"divider"},
    {id:"export",text:"Export",hasSubmenu:true,submenu:childItems},
    ...(grouped ? [{type:"gap"}] : []), {id:"close",text:"Close"},
  ];
  if (form === "factory") {
    window.menu = createMenu({ opener, variant:"vertical", color, dense, items, width:"180px" });
    window.parentMenu = window.menu.element;
  } else {
    const host = document.createElement("m-menu");
    host.setAttribute("anchor", "opener");
    host.setAttribute("variant", "vertical");
    host.setAttribute("color", color);
    host.toggleAttribute("dense", dense);
    const add = (data, parent) => {
      for (const item of data) {
        const node = document.createElement("m-menu-item");
        if (item.type) node.toggleAttribute(item.type, true);
        else {
          node.setAttribute("value", item.id);
          node.setAttribute("label", item.text);
          node.toggleAttribute("disabled", Boolean(item.disabled));
          if (item.submenu) add(item.submenu, node);
        }
        parent.append(node);
      }
    };
    add(items, host);
    holder.append(host);
    window.parentMenu = host.component.element;
  }
};
</script>`;

const rootSelector = ".mtrl-menu:not(.mtrl-menu--submenu)";
const childSelector = ".mtrl-menu--submenu.mtrl-menu--visible";

const shape = (node: Locator) => node.evaluate(element => {
  const style = getComputedStyle(element);
  return [style.borderTopLeftRadius, style.borderTopRightRadius,
    style.borderBottomRightRadius, style.borderBottomLeftRadius];
});

const allCorners = (radius: string) => Array<string>(4).fill(radius);

async function open(page: Page, form: string, method: string, byKeyboard = false) {
  await page.mouse.move(8, 8);
  await page.evaluate(({form, method}) =>
    (window as unknown as {mountMenu(config: object): void}).mountMenu({
      form, direction: "ltr", color: "standard", grouped: true, dense: false, nested: method === "nested" || method === "nested pointer",
    }), {form, method});
  const parent = page.locator(rootSelector).first();
  const opener = page.locator("#opener");
  if (byKeyboard) {
    await opener.focus();
    await page.keyboard.press("ArrowDown");
  } else await opener.click();
  await parent.waitFor();
  await page.clock.runFor(450);
  const trigger = parent.locator('[data-id="export"]');
  if (method === "hover away") await trigger.hover();
  else if (method === "nested pointer") await trigger.click();
  else {
    await trigger.focus();
    await page.keyboard.press("ArrowRight");
  }
  await page.clock.runFor(650);
  const child = page.locator(childSelector);
  await child.waitFor();
  return { parent, child, opener };
}

async function settle(menu: Locator) {
  await menu.evaluate(async element => {
    await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished));
  });
}

async function checkGroups(parent: Locator) {
  await settle(parent);
  const corners = await parent.locator(".mtrl-menu__group").evaluateAll(groups => groups.map(element => {
    const css = getComputedStyle(element);
    return [css.borderTopLeftRadius, css.borderTopRightRadius,
      css.borderBottomRightRadius, css.borderBottomLeftRadius];
  }));
  assert.deepEqual(await shape(parent), allCorners("8px"), "inactive parent corners");
  assert.deepEqual(corners, [
    ["8px", "8px", "8px", "8px"],
    ["8px", "8px", "8px", "8px"],
  ], "group corners beside an open submenu");
  const motions = await parent.evaluate(menu => {
    return [menu, ...menu.querySelectorAll(".mtrl-menu__group")].map(element => {
      const css = getComputedStyle(element);
      const index = css.transitionProperty.split(", ").indexOf("border-radius");
      if (index < 0) return null;
      const duration = css.transitionDuration.split(", ");
      const easing = css.transitionTimingFunction.split(/,(?![^(]*\))/).map(value => value.trim());
      return [duration[index % duration.length], easing[index % easing.length]];
    });
  });
  assert.ok(motions[0], "the parent declares its corner spring");
  assert.deepEqual(motions.slice(1), [motions[0], motions[0]], "groups use the parent's corner spring");
}

async function checkHoverFocus(page: Page, form: string, direction: string, mode: string) {
  await page.mouse.move(8, 8);
  await page.evaluate(config =>
    (window as unknown as {mountMenu(config: object): void}).mountMenu(config), {
      form, direction, color: "standard", grouped: true, dense: false, children: mode,
    });
  const parent = page.locator(rootSelector).first();
  const opener = page.locator("#opener");
  await opener.click();
  await parent.waitFor();
  await page.clock.runFor(450);
  if (mode !== "pointer") await page.keyboard.press(direction === "rtl" ? "ArrowLeft" : "ArrowRight");
  const outline = (node: Locator) => node.evaluate(element => {
    const css = getComputedStyle(element);
    return css.outlineStyle === "none" ? 0 : parseFloat(css.outlineWidth);
  });
  const hasFocus = (node: Locator) => node.evaluate(element => element.matches(":focus"));
  assert.ok(await hasFocus(parent), "the setup starts with focus on the parent surface");
  const visibleFocus = await parent.evaluate(element => element.matches(":focus-visible"));
  const ringBefore = await outline(parent);
  assert.equal(ringBefore, visibleFocus ? 3 : 0, "visible surface focus has its own ring before hover");
  const trigger = parent.locator('[data-id="export"]');
  await trigger.hover();
  const child = page.locator(childSelector);
  await page.clock.runFor(650);
  await child.waitFor({ timeout: 1600 });
  if (mode === "mixed" && visibleFocus) {
    assert.ok(await hasFocus(trigger), "hover transfers visible surface focus to the submenu trigger");
    assert.equal(await outline(trigger), 3, "the trigger draws its existing keyboard ring");
    assert.equal(await outline(parent), 0, "the parent has no second focus ring");
    await page.mouse.move(8, 8);
    await page.clock.runFor(450);
    await child.waitFor({ state: "hidden", timeout: 1600 });
    assert.ok(await hasFocus(trigger), "hover close keeps focus on its trigger");
    assert.equal(await outline(trigger), 3);
  } else {
    assert.ok(await hasFocus(parent), "pointer hover and unavailable children keep the original focus");
    assert.equal(await outline(parent), ringBefore, "the original focus indicator is retained");
  }
}

function traceMenuFocus(menu: Locator) {
  return menu.evaluateHandle(element => {
    const ids: string[] = [];
    const scope = element.getRootNode();
    const collect = (event: Event) => {
      const target = event.target as Element;
      const level = target.getAttribute("data-level");
      if (target.id !== "outside") ids.push(target.getAttribute("data-id") ?? (level ? "level " + level : target.className));
    };
    scope.addEventListener("focusin", collect);
    return { ids, stop() { scope.removeEventListener("focusin", collect); } };
  });
}

async function checkNestedFocus(page: Page, form: string, mode: "surface" | "hover departure" | "key departure") {
  const { child } = await open(page, form, "nested", true);
  const trigger = child.locator('[data-id="pdf"]');
  assert.ok(await trigger.evaluate(element => element.matches(":focus-visible")), "keyboard opens level one on its first item");
  if (mode === "surface") {
    await child.focus();
    assert.ok(await child.evaluate(element => element.matches(":focus-visible")), "level-one surface starts with visible keyboard focus");
  }
  const trace = await traceMenuFocus(child);
  let paused = false;
  try {
    if (mode !== "surface") {
      // Hold fake time between the steps so a slow browser cannot spend the
      // pending 300 ms entry timer before focus departs.
      await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
      paused = true;
    }
    if (mode === "key departure") await page.keyboard.press("ArrowRight");
    else await trigger.hover();
    await page.clock.runFor(160);
    const leaf = page.locator(`${childSelector}[data-level="2"] [data-id="raster"]`);
    await leaf.waitFor({ timeout: 1600 });
    if (mode !== "surface") {
      await page.waitForTimeout(400);
      await page.locator("#outside").focus();
    }
    await page.clock.runFor(400);
    const hops = await trace.evaluate(result => result.ids);
    if (mode === "surface") {
      assert.deepEqual(hops, ["pdf"], "hover transfers directly to the level-one trigger once");
      assert.ok(await trigger.evaluate(element => element.matches(":focus-visible")), "the level-one trigger keeps its keyboard ring");
    } else {
      assert.ok(await page.locator("#outside").evaluate(element => element.matches(":focus")), "the delayed submenu entry must respect departure");
      assert.deepEqual(hops, [], "the handoff never briefly reclaims focus");
    }
  } finally {
    await trace.evaluate(result => result.stop());
    await trace.dispose();
    if (paused) await page.clock.resume();
  }
}

type ReplacementFocus = "open trigger" | "open leaf" | "no open branch" | "other item" | "outside" | "forced colours";

async function checkReplacementFocus(page: Page, form: string, mode: ReplacementFocus) {
  const replacing = mode === "open leaf" || mode === "forced colours";
  const forcedColors = mode === "forced colours" ? "active" : "none";
  await page.emulateMedia({ forcedColors });
  assert.equal(await page.evaluate(() => matchMedia("(forced-colors: active)").matches), forcedColors === "active");
  await open(page, form, "nested", true);
  const parent = page.locator(`${childSelector}[data-level="1"]`);
  const pdf = parent.locator('[data-id="pdf"]');
  const png = parent.locator('[data-id="png"]');
  const svg = parent.locator('[data-id="svg"]');
  const outside = page.locator("#outside");
  const leaf = page.locator(`${childSelector}[data-level="2"] [data-id="raster"]`);
  if (mode === "no open branch") {
    assert.equal(await leaf.count(), 0);
    assert.ok(await pdf.evaluate(element => element.matches(":focus-visible")), "PDF has visible focus before its branch has opened");
  } else {
    await page.keyboard.press("ArrowRight");
    await page.clock.runFor(450);
    assert.ok(await leaf.evaluate(element => element.matches(":focus-visible")), "keyboard focus starts inside the branch");
  }
  if (mode === "open trigger") await pdf.focus();
  if (mode === "other item") await svg.focus();
  if (mode === "outside") await outside.focus();
  const trace = await traceMenuFocus(parent);
  try {
    await png.hover();
    await page.clock.runFor(600);
    const vector = page.locator(`${childSelector}[data-level="2"] [data-id="vector"]`);
    await vector.waitFor({ timeout: 1600 });
    assert.equal(await leaf.count(), 0, "the previous submenu is absent after hover");
    assert.deepEqual(await trace.evaluate(result => result.ids), replacing ? ["png"] : [],
      "replacement transfers visible focus once from the branch it closes");
    const focus = mode === "outside" ? outside : mode === "other item" ? svg : replacing ? png : pdf;
    assert.ok(await focus.evaluate(element => element.matches(":focus")), "replacement leaves focus at the expected item");
    if (replacing) {
      assert.deepEqual(await png.evaluate(element => {
        const style = getComputedStyle(element);
        return [element.matches(":focus-visible"), style.outlineStyle, style.outlineWidth];
      }), [true, "solid", "3px"], "the new trigger draws its keyboard ring");
    }
  } finally {
    await trace.evaluate(result => result.stop());
    await trace.dispose();
    await page.emulateMedia({ forcedColors: "none" });
  }
}

async function checkNestedHoverClose(page: Page, form: string, mode: "owned" | "outside" | "inert trigger") {
  await open(page, form, "nested", true);
  const parent = page.locator(`${childSelector}[data-level="1"]`);
  const pdf = parent.locator('[data-id="pdf"]');
  const outside = page.locator("#outside");
  const leaf = page.locator(`${childSelector}[data-level="2"] [data-id="raster"]`);
  await page.keyboard.press("ArrowRight");
  await page.clock.runFor(450);
  assert.ok(await leaf.evaluate(element => element.matches(":focus-visible")));
  if (mode === "outside") await outside.focus();
  if (mode === "inert trigger") await pdf.evaluate(element => (element as HTMLElement).inert = true);
  const trace = await traceMenuFocus(parent);
  try {
    await leaf.hover();
    await page.mouse.move(8, 8);
    await page.clock.runFor(600);
    assert.equal(await leaf.count(), 0, "hover-away closes the nested branch");
    const hops = mode === "owned" ? ["pdf"] : mode === "inert trigger" ? ["export"] : [];
    assert.deepEqual(await trace.evaluate(result => result.ids), hops);
    if (mode === "outside") assert.ok(await outside.evaluate(element => element.matches(":focus")));
    if (mode === "owned") assert.ok(await pdf.evaluate(element => element.matches(":focus-visible")));
    if (mode === "inert trigger") {
      assert.ok(await page.locator(rootSelector).locator('[data-id="export"]').evaluate(element => element.matches(":focus")));
    }
  } finally {
    await trace.evaluate(result => result.stop());
    await trace.dispose();
  }
}

async function checkPointerFocusFallback(
  page: Page,
  form: string,
  unavailable: "hidden" | "removed" | "all hidden",
  close: "hover away" | "replacement",
) {
  const { parent } = await open(page, form, "nested pointer");
  const survivor = page.locator(`${childSelector}[data-level="1"]`);
  const trigger = survivor.locator('[data-id="pdf"]');
  await trigger.click();
  await page.clock.runFor(450);
  const leaf = page.locator(`${childSelector}[data-level="2"] [data-id="raster"]`);
  assert.deepEqual(await leaf.evaluate(element => [element.matches(":focus"), element.matches(":focus-visible")]),
    [true, false], "the pointer-opened leaf has focus without a ring");
  if (close === "hover away") await leaf.hover();
  else await survivor.locator('[data-id="svg"]').hover();

  const ancestor = parent.locator('[data-id="export"]');
  if (unavailable === "removed") await trigger.evaluate(element => element.remove());
  else await trigger.evaluate(element => { (element as HTMLElement).style.visibility = "hidden"; });
  if (unavailable === "all hidden") {
    await ancestor.evaluate(element => { (element as HTMLElement).style.visibility = "hidden"; });
  }
  const trace = await traceMenuFocus(survivor);
  try {
    if (close === "replacement") await survivor.locator('[data-id="png"]').hover();
    else await page.mouse.move(8, 8);
    await page.clock.runFor(650);
    assert.equal(await leaf.count(), 0, "the branch closes");
    if (close === "replacement") {
      await page.locator(`${childSelector}[data-level="2"] [data-id="vector"]`).waitFor({ timeout: 1600 });
    }
    const surfaceFallback = unavailable === "all hidden";
    assert.deepEqual(await trace.evaluate(result => result.ids), [surfaceFallback ? "level 1" : "export"],
      "focus goes directly to the nearest available trigger or surviving surface");
    const destination = surfaceFallback ? survivor : ancestor;
    assert.ok(await destination.evaluate(element => element.matches(":focus")));
  } finally {
    await trace.evaluate(result => result.stop());
    await trace.dispose();
  }
}

async function checkElementHideFocus(page: Page, method: "hide" | "attribute", focus: "submenu" | "parent" | "outside") {
  const { parent, child, opener } = await open(page, "element", "Escape", true);
  const outside = page.locator("#outside");
  const source = focus === "submenu" ? child.locator('[data-id="pdf"]')
    : focus === "parent" ? parent.locator('[data-id="export"]') : outside;
  await source.focus();
  assert.ok(await source.evaluate(element => element.matches(":focus")), "focus starts where the case placed it");
  await page.locator("m-menu").evaluate((host, method) => {
    if (method === "attribute") host.removeAttribute("open");
    else (host as HTMLElement & { hide(): void }).hide();
  }, method);
  await page.clock.runFor(450);
  await parent.waitFor({ state: "hidden" });
  await child.waitFor({ state: "hidden" });
  const expected = focus === "outside" ? outside : opener;
  const active = await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
  assert.ok(await expected.evaluate(element => element.matches(":focus")),
    `focus after closing from ${focus} is ${active}, expected ${await expected.getAttribute("id")}`);
}

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(() => {
  server = Bun.serve({hostname:"127.0.0.1",port:0,async fetch(req: Request){
    const path = new URL(req.url).pathname;
    if (path === "/") return new Response(html,{headers:{"content-type":"text/html"}});
    if (!path.startsWith("/dist/")) return new Response(null,{status:404});
    const filename = resolve(dist, path.slice(6));
    if (!filename.startsWith(dist+"/") || !await Bun.file(filename).exists()) return new Response(null,{status:404});
    return new Response(Bun.file(filename),{headers:{"content-type":path.endsWith(".css")?"text/css":"text/javascript"}});
  }});
});

test.afterAll(() => {
  server?.stop(true);
});

async function newMenuPage(browser: Browser): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 960, height: 620 } });
  await page.goto(server.url.href);
  await page.waitForFunction(() => "mountMenu" in window);
  await page.clock.install();
  return page;
}

test("vertical menu submenu shape and focus states", async ({ launchBrowser, browserName: name }) => {
  const failures: string[] = [];
  const browser = await launchBrowser();
  try {
    // Start with keyboard modality in a fresh document. Firefox can retain
    // pointer modality across the programmatic focus in the shape cases.
    const focusPage = await newMenuPage(browser);
  for (const form of ["factory", "element"]) for (const mode of ["surface", "hover departure", "key departure"] as const) {
    const label = `${name} ${form} nested focus ${mode}`;
    try {
      await checkNestedFocus(focusPage, form, mode);
      console.log(label + ": pass");
    } catch (error) {
      failures.push(label + ": " + String(error));
    }
  }
  for (const form of ["factory", "element"]) for (const mode of [
    "open trigger", "open leaf", "no open branch", "other item", "outside", "forced colours",
  ] as const) {
    const label = `${name} ${form} replace submenu focus ${mode}`;
    try {
      await checkReplacementFocus(focusPage, form, mode);
      console.log(label + ": pass");
    } catch (error) {
      failures.push(label + ": " + String(error));
    }
  }
  for (const form of ["factory", "element"]) for (const mode of ["owned", "outside", "inert trigger"] as const) {
    const label = `${name} ${form} hover closed submenu focus ${mode}`;
    try {
      await checkNestedHoverClose(focusPage, form, mode);
      console.log(label + ": pass");
    } catch (error) {
      failures.push(label + ": " + String(error));
    }
  }
  for (const form of ["factory", "element"]) {
    for (const unavailable of ["hidden", "removed", "all hidden"] as const) {
      for (const close of ["hover away", "replacement"] as const) {
        const label = `${name} ${form} ${close} with ${unavailable} trigger`;
        try {
          await checkPointerFocusFallback(focusPage, form, unavailable, close);
          console.log(label + ": pass");
        } catch (error) {
          failures.push(label + ": " + String(error));
        }
      }
    }
  }
  for (const method of ["hide", "attribute"] as const) {
    for (const focus of ["submenu", "parent", "outside"] as const) {
      const label = `${name} <m-menu> close by ${method} from ${focus}`;
      try {
        await checkElementHideFocus(focusPage, method, focus);
        console.log(label + ": pass");
      } catch (error) {
        failures.push(label + ": " + String(error));
      }
    }
  }
  await focusPage.close();

  const page = await newMenuPage(browser);
  for (const form of ["factory", "element"]) for (const method of [
    "groups", "Escape", "ArrowLeft", "outside click", "choose item", "hover away", "nested",
  ]) {
    const label = `${name} ${form} ${method}`;
    try {
      const { parent, child, opener } = await open(page, form, method);
      assert.equal(await child.evaluate(element => element.matches(".mtrl-menu--active")), true);
      if (method === "groups") await checkGroups(parent);
      else {
        const pdf = child.locator('[data-id="pdf"]');
        if (method === "outside click") await page.mouse.click(8, 8);
        else if (method === "choose item") await pdf.click();
        else if (method === "hover away") await page.mouse.move(8, 8);
        else {
          await pdf.focus();
          if (method === "nested") {
            await page.keyboard.press("ArrowRight");
            await page.clock.runFor(650);
            const deepest = page.locator(childSelector).filter({ has: page.getByText("Raster", { exact: true }) });
            await deepest.waitFor();
            assert.ok(await deepest.locator('[data-id="raster"]').evaluate(element => element.matches(":focus")),
              "explicitly opening a nested submenu enters its first item");
            await page.keyboard.press("Escape");
            await page.clock.runFor(450);
            assert.equal(await child.count(), 1);
            assert.ok(await pdf.evaluate(element => element.matches(":focus")),
              "Escape returns to the trigger of the submenu it closed");
            assert.equal(await child.evaluate(element => element.matches(".mtrl-menu--active")), true,
              "the surviving submenu takes active shape again");
            assert.equal(await parent.evaluate(element => element.matches(".mtrl-menu--inactive")), true);
            await pdf.focus();
          }
          await page.keyboard.press(method === "ArrowLeft" ? method : "Escape");
          assert.ok(await parent.locator('[data-id="export"]').evaluate(element => element.matches(":focus")),
            "closing level one by keyboard returns to its trigger");
        }
        await page.clock.runFor(450);
        await child.waitFor({state:"hidden"});
        if (method === "choose item" || method === "outside click") {
          await parent.waitFor({state:"hidden"});
          await opener.click();
          await parent.waitFor();
          await page.clock.runFor(450);
        }
        assert.equal(await parent.evaluate(element => element.matches(".mtrl-menu--inactive")), false,
          "no inactive shape remains after the last submenu closes");
        await settle(parent);
        assert.deepEqual(await shape(parent), allCorners("16px"));
        const outer = parent.locator(".mtrl-menu__group").first();
        assert.deepEqual(await shape(outer), ["16px","16px","8px","8px"]);
      }
      console.log(label + ": pass");
    } catch (error) {
      failures.push(label + ": " + String(error));
    }
  }
  for (const forcedColors of ["none", "active"] as const) {
    await page.emulateMedia({ forcedColors });
    if (forcedColors === "active" && !await page.evaluate(() => matchMedia("(forced-colors: active)").matches)) continue;
    for (const form of ["factory", "element"]) for (const direction of ["ltr", "rtl"]) {
      for (const mode of ["mixed", "pointer", "disabled", "empty"]) {
        const label = `${name} ${form} ${direction} ${forcedColors} hover focus ${mode}`;
        try {
          await checkHoverFocus(page, form, direction, mode);
          console.log(label + ": pass");
        } catch (error) {
          failures.push(label + ": " + String(error));
        }
      }
    }
  }
    await page.close();
  } finally {
    await browser.close();
  }
  assert.deepEqual(failures, [], failures.join("\n"));
});

test("submenu of a menu in a scrolled, bordered, zoomed container opens beside its parent item in LTR and RTL (#2533)", async ({ launchBrowser, browserName: name }) => {
  const failures: string[] = [];
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 620 } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(server.url.href);
    await page.waitForFunction(() => "createMenu" in window);

    for (const dir of ["ltr", "rtl"] as const) {
      for (const containerZoom of [1, 0.8]) {
        await page.evaluate(({ dir, containerZoom }) => {
          const w = window as unknown as {
            createMenu: (cfg: Record<string, unknown>) => { element: HTMLElement; open: () => void; destroy: () => void };
            __subMenu?: { destroy: () => void };
          };
          w.__subMenu?.destroy();
          document.querySelectorAll(".mtrl-menu--submenu").forEach((n) => n.remove());
          document.documentElement.dir = dir;
          const holder = document.querySelector("main")!;
          holder.replaceChildren();
          const scroller = document.createElement("div");
          scroller.id = "sub-scroller";
          scroller.style.cssText = `position:absolute;top:120px;left:160px;width:520px;height:320px;overflow:auto;border:5px solid;zoom:${containerZoom};`;
          const filler = document.createElement("div");
          filler.style.height = "700px";
          const button = document.createElement("button");
          button.id = "sub-opener";
          button.textContent = "Open";
          button.style.cssText = "position:absolute;top:140px;left:40px;width:140px;height:36px;";
          scroller.append(filler, button);
          holder.append(scroller);
          scroller.scrollTop = 80;

          const menu = w.createMenu({
            opener: button,
            container: scroller,
            offset: 0,
            autoFlip: false,
            items: [
              {
                id: "more",
                text: "More",
                hasSubmenu: true,
                submenu: [
                  { id: "deep", text: "Deep", hasSubmenu: true, submenu: [{ id: "leaf", text: "Leaf" }] },
                  { id: "b", text: "Sub Beta" },
                ],
              },
              { id: "other", text: "Other" },
            ],
          });
          w.__subMenu = menu;
          menu.open();
        }, { dir, containerZoom });

        const root = page.locator(rootSelector).first();
        await root.waitFor();
        await root.locator('[data-id="more"]').hover();
        const child = page.locator(childSelector).first();
        await child.waitFor({ timeout: 5000 });

        const m = await page.evaluate(() => {
          const parentMenu = document.querySelector<HTMLElement>(".mtrl-menu:not(.mtrl-menu--submenu)")!;
          const item = parentMenu.querySelector<HTMLElement>('[data-id="more"]')!;
          const sub = document.querySelector<HTMLElement>(".mtrl-menu--submenu.mtrl-menu--visible")!;
          const pr = parentMenu.getBoundingClientRect();
          const ir = item.getBoundingClientRect();
          const sr = sub.getBoundingClientRect();
          return {
            parentTag: sub.parentElement?.tagName,
            dx: +(sr.left - pr.right).toFixed(2),
            dy: +(sr.top - ir.top).toFixed(2),
          };
        });
        if (m.parentTag !== "BODY" || Math.abs(m.dx) > 1.5 || Math.abs(m.dy) > 1.5) {
          failures.push(`${name} ${dir} containerZoom=${containerZoom}: ${JSON.stringify(m)}`);
        }

        // Level-2 body-mounted submenu also stays in document space beside its level-1 item
        await child.locator('[data-id="deep"]').hover();
        const sub2 = page.locator(childSelector).nth(1);
        await sub2.waitFor({ timeout: 5000 });
        const m2 = await page.evaluate(() => {
          const subs = [...document.querySelectorAll<HTMLElement>(".mtrl-menu--submenu.mtrl-menu--visible")];
          const l1 = subs[0]!;
          const l2 = subs[1]!;
          const item = l1.querySelector<HTMLElement>('[data-id="deep"]')!;
          const l1r = l1.getBoundingClientRect();
          const ir = item.getBoundingClientRect();
          const l2r = l2.getBoundingClientRect();
          // Level 2 opens to the left of level 1 (preferredPosition = "left-start")
          return {
            parentTag: l2.parentElement?.tagName,
            dxLeft: +(l2r.right - l1r.left).toFixed(2),
            dxRight: +(l2r.left - l1r.right).toFixed(2),
            dy: +(l2r.top - ir.top).toFixed(2),
          };
        });
        const l2Aligned = Math.abs(m2.dxLeft) <= 1.5 || Math.abs(m2.dxRight) <= 1.5;
        if (m2.parentTag !== "BODY" || !l2Aligned || Math.abs(m2.dy) > 1.5) {
          failures.push(`${name} ${dir} containerZoom=${containerZoom} level2: ${JSON.stringify(m2)}`);
        }
      }

      // Control: menu without container keeps today's exact submenu placement
      await page.evaluate((dir) => {
        const w = window as unknown as {
          createMenu: (cfg: Record<string, unknown>) => { element: HTMLElement; open: () => void; destroy: () => void };
          __subMenu?: { destroy: () => void };
        };
        w.__subMenu?.destroy();
        document.querySelectorAll(".mtrl-menu--submenu").forEach((n) => n.remove());
        document.documentElement.dir = dir;
        document.querySelector("main")!.replaceChildren();
        const opener = document.getElementById("opener")!;
        const menu = w.createMenu({
          opener,
          offset: 0,
          autoFlip: false,
          items: [
            { id: "more", text: "More", hasSubmenu: true, submenu: [{ id: "a", text: "Sub Alpha" }, { id: "b", text: "Sub Beta" }] },
            { id: "other", text: "Other" },
          ],
        });
        w.__subMenu = menu;
        menu.open();
      }, dir);

      const root = page.locator(rootSelector).first();
      await root.waitFor();
      await root.locator('[data-id="more"]').hover();
      const child = page.locator(childSelector).first();
      await child.waitFor({ timeout: 5000 });

      const ctrl = await page.evaluate(() => {
        const parentMenu = document.querySelector<HTMLElement>(".mtrl-menu:not(.mtrl-menu--submenu)")!;
        const item = parentMenu.querySelector<HTMLElement>('[data-id="more"]')!;
        const sub = document.querySelector<HTMLElement>(".mtrl-menu--submenu.mtrl-menu--visible")!;
        const pr = parentMenu.getBoundingClientRect();
        const ir = item.getBoundingClientRect();
        const sr = sub.getBoundingClientRect();
        return {
          dx: +(sr.left - pr.right).toFixed(2),
          dy: +(sr.top - ir.top).toFixed(2),
        };
      });
      if (Math.abs(ctrl.dx) > 1.5 || Math.abs(ctrl.dy) > 1.5) {
        failures.push(`${name} ${dir} control(no container): ${JSON.stringify(ctrl)}`);
      }
    }

    // A configured container still constrains a main menu across a shadow
    // boundary (with and without the menu's own zoom). A light-DOM menu
    // assigned to a closed root's slot does not expose that slot through
    // assignedSlot.
    for (const mode of ["open", "closed"] as const) {
      for (const zoom of ["1", "0.7"] as const) {
        const reading = await page.evaluate(async ({ mode, zoom }) => {
          const w = window as unknown as {
            createMenu: (cfg: Record<string, unknown>) => {
              element: HTMLElement;
              open: () => void;
              destroy: () => void;
              on: (event: string, handler: () => void) => void;
            };
            __subMenu?: { destroy: () => void };
          };
          w.__subMenu?.destroy();
          document.querySelectorAll(".mtrl-menu--submenu").forEach((n) => n.remove());
          document.documentElement.dir = "ltr";
          const holder = document.querySelector("main")!;
          holder.replaceChildren();
          const host = document.createElement("div");
          host.style.cssText = "position:absolute;top:40px;left:40px;width:320px;height:240px;overflow:hidden;";
          const shadow = host.attachShadow({ mode });
          const link = document.createElement("link");
          link.rel = "stylesheet";
          link.href = "/dist/styles.css";
          const loaded = new Promise<void>((resolve, reject) => {
            link.addEventListener("load", () => resolve(), { once: true });
            link.addEventListener("error", () => reject(new Error("Missing shadow-root menu stylesheet")), { once: true });
          });
          const opener = document.createElement("button");
          opener.textContent = "Open";
          opener.style.cssText = "position:absolute;top:160px;left:24px;width:120px;height:32px;";
          const slot = document.createElement("slot");
          let container = host;
          if (mode === "closed") {
            container = document.createElement("div");
            container.style.cssText = "position:relative;width:100%;height:100%;overflow:hidden;";
            container.append(opener, slot);
            shadow.append(link, container);
          } else {
            shadow.append(link, opener);
          }
          holder.append(host);
          await loaded;

          const menu = w.createMenu({
            opener,
            container,
            position: "bottom-start",
            offset: 0,
            items: [{ id: "a", text: "One" }, { id: "b", text: "Two" }, { id: "c", text: "Three" }],
          });
          w.__subMenu = menu;
          if (zoom !== "1") menu.element.style.zoom = zoom;
          (mode === "closed" ? host : shadow).append(menu.element);
          const positioned = new Promise<void>(resolve => menu.on("positioned", resolve));
          menu.open();
          await positioned;

          const hostBox = container.getBoundingClientRect();
          const openerBox = opener.getBoundingClientRect();
          const menuBox = menu.element.getBoundingClientRect();
          return {
            zoom,
            hostTop: hostBox.top,
            hostBottom: hostBox.bottom,
            openerTop: openerBox.top,
            menuTop: menuBox.top,
            menuBottom: menuBox.bottom,
            visible: menu.element.classList.contains("mtrl-menu--visible"),
            slottedInClosedRoot: host.shadowRoot === null && menu.element.assignedSlot === null
              && slot.assignedElements().includes(menu.element),
          };
        }, { mode, zoom });
        console.log(`${name} ${mode} shadow-root main menu (zoom ${zoom}): ${JSON.stringify(reading)}`);
        if (!reading.visible || (mode === "closed" && !reading.slottedInClosedRoot)
          || Math.abs(reading.menuBottom - reading.openerTop) > 1
          || reading.menuTop < reading.hostTop - 1 || reading.menuBottom > reading.hostBottom + 1) {
          failures.push(`${name} ${mode} shadow-root container host (zoom ${zoom}): ${JSON.stringify(reading)}`);
        }
      }
    }

    await page.close();
  } finally {
    await browser.close();
  }
  assert.deepEqual(failures, [], `submenu container positioning failures:\n${failures.join("\n")}`);
});
