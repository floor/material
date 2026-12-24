// The menu item's highlight inset on all four sides (#1929).
//
// Source read 2026-12-18:
// - Compose material3 1.6.0-alpha02 tokens (material3-android-1.6.0-alpha02):
//   SegmentedMenuTokens.GroupPadding = 4.0.dp, SegmentedGap = 2.0.dp,
//   Item = 44.0.dp; MenuDefaults.GroupSpacing = SegmentedGap.
// - m3.material.io/components/menus/specs: baseline measurements (L/R 12dp,
//   item height 48dp, divider padding 8dp); the vertical menu specimen shows
//   4dp of padding inside each group and 2dp between groups.
//
// The vertical menu applies 2dp of container (or group) padding plus the
// 2dp item margin-block that centres the 44px item in its 48px slot, so the
// state layer sits 4px from the top and bottom edges and 2px from the sides.
// This check requires 4px on all four sides for the first and last item at
// rest, hover, focus and pressed, in Chromium and WebKit, through the factory
// and <m-menu>, with a divider and with two groups; item height, divider
// spacing, the 2px group gap and the min/max width rules must not move.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Browser, type BrowserContext, type Page } from "playwright";
import * as sass from "sass";
import { launchChromium } from "./browser-profile";
import { baseStyles, componentStyles } from "./style-manifest";

const root = resolve(import.meta.dir, "..");
const compile = (...entries: string[]): string =>
  sass
    .compileString(entries.map((entry) => `@use "${entry}";`).join("\n"), {
      loadPaths: [resolve(root, "src/styles")],
      style: "compressed",
      logger: sass.Logger.silent,
    })
    .css;

const baseCss = compile(...baseStyles);
const sheets = {
  ripple: compile("utilities/ripple"),
  menu: compile(componentStyles.menu.source),
  select: compile(componentStyles.select.source),
};
const pageCss = `${baseCss}\n${sheets.ripple}\n${sheets.menu}\n${sheets.select}`;

const factoryBuilt = await Bun.build({
  entrypoints: [resolve(root, "src/components/menu/index.ts")],
  target: "browser",
  format: "esm",
});
assert(factoryBuilt.success, String(factoryBuilt.logs));
const factoryJs = await factoryBuilt.outputs[0]!.text();

const elementsBuilt = await Bun.build({
  entrypoints: [resolve(root, "src/elements/index.ts")],
  target: "browser",
  format: "esm",
});
assert(elementsBuilt.success, String(elementsBuilt.logs));
const elementsJs = await elementsBuilt.outputs[0]!.text();

const pageHtml = `<!doctype html><html data-theme="baseline"><head><meta charset="utf-8"><style>${pageCss}
  body { margin: 0; padding: 40px; }
</style></head><body>
  <button id="opener" type="button">Actions</button>
  <div id="host"></div>
  <script type="module">
    const { default: createMenu } = await import("/menu.js");
    const elements = await import("/elements.js");
    elements.registerStyles(await (await fetch("/sheets.json")).json());
    elements.defineMenu();
    window.menuLib = { createMenu };
    window.ready = true;
  </script>
</body></html>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/menu.js") return new Response(factoryJs, { headers: { "Content-Type": "text/javascript" } });
    if (pathname === "/elements.js") return new Response(elementsJs, { headers: { "Content-Type": "text/javascript" } });
    if (pathname === "/sheets.json") return new Response(JSON.stringify(sheets), { headers: { "Content-Type": "application/json" } });
    if (pathname === "/") return new Response(pageHtml, { headers: { "Content-Type": "text/html" } });
    return new Response(null, { status: 404 });
  },
});
const base = `http://127.0.0.1:${server.port}`;

type Api = "factory" | "element";
type State = "rest" | "hover" | "focus" | "pressed";
type Item = { id: string; text: string } | { type: "divider" } | { type: "gap" };
type Fixture = { name: string; items: Item[]; className?: string };

const ITEMS: Item[] = [{ id: "a", text: "First" }, { id: "b", text: "Second" }, { type: "divider" }, { id: "c", text: "Third" }, { id: "d", text: "Last" }];
const GROUP_ITEMS: Item[] = [{ id: "a", text: "First" }, { id: "b", text: "Second" }, { type: "gap" }, { id: "c", text: "Third" }, { id: "d", text: "Last" }];
const DIVIDER: Fixture = { name: "divider", items: ITEMS };
const GROUPED: Fixture = { name: "grouped", items: GROUP_ITEMS };
// The select's vertical menu: the same menu with the select sheet and the
// .mtrl-select__menu class, whose 48px options carry no slot margin.
const SELECT_DIVIDER: Fixture = { name: "select", items: ITEMS, className: "mtrl-select__menu" };
const SELECT_GROUPED: Fixture = { name: "select-grouped", items: GROUP_ITEMS, className: "mtrl-select__menu" };

const mount = async (page: Page, api: Api, fixture: Fixture, width?: string): Promise<void> => {
  await page.goto(base, { waitUntil: "load" });
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true, undefined, { timeout: 5000 });
  await page.evaluate(({ api, items, width, className }) => {
    const opener = document.getElementById("opener")!;
    if (api === "factory") {
      const lib = window as unknown as { menuLib: { createMenu: (config: unknown) => { open: () => void; close: () => void } }; menu?: unknown };
      const menu = lib.menuLib.createMenu({ opener, variant: "vertical", items, ...(width ? { width } : {}), ...(className ? { class: className } : {}) });
      lib.menu = menu;
    } else {
      const host = document.getElementById("host")!;
      const menu = document.createElement("m-menu");
      menu.setAttribute("anchor", "opener");
      for (const item of items) {
        const el = document.createElement("m-menu-item");
        if ("type" in item) {
          if (item.type === "divider") el.setAttribute("divider", "");
          else el.setAttribute("gap", "");
        } else {
          el.setAttribute("value", item.id);
          el.setAttribute("label", item.text);
        }
        menu.append(el);
      }
      host.append(menu);
      (window as unknown as { menuElement?: { show: () => void } }).menuElement = menu;
    }
  }, { api, items: fixture.items, width, className: fixture.className ?? "" });
};

const open = (page: Page, api: Api): Promise<void> =>
  page.evaluate((api) => {
    if (api === "factory") (window as unknown as { menu: { open: () => void } }).menu.open();
    else (window as unknown as { menuElement: { show: () => void } }).menuElement.show();
  }, api);

const settle = async (page: Page, api: Api): Promise<void> => {
  await page.waitForFunction((api) => {
    const host = document.querySelector("m-menu") as HTMLElement & { shadowRoot: ShadowRoot | null } | null;
    const scope = api === "element" ? host?.shadowRoot ?? null : document;
    const menu = scope?.querySelector(".mtrl-menu");
    if (!menu || !menu.classList.contains("mtrl-menu--visible")) return false;
    const item = menu.querySelector(".mtrl-menu__item");
    return !!item && item.getBoundingClientRect().height > 40;
  }, api, { timeout: 5000 });
  await page.evaluate(async (api) => {
    const host = document.querySelector("m-menu") as HTMLElement & { shadowRoot: ShadowRoot | null } | null;
    const scope = api === "element" ? host?.shadowRoot ?? null : document;
    const menu = scope?.querySelector(".mtrl-menu");
    if (menu) await Promise.all(menu.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined)));
  }, api);
  await page.waitForTimeout(120);
};

type Reading = {
  gaps: { top: number; bottom: number; left: number; right: number };
  itemHeight: number;
  menuWidth: number;
  layer: { content: string; inset: [string, string, string, string]; wave: boolean };
  hover: boolean;
  focusVisible: boolean;
  active: boolean;
  divider: { height: number; before: number; after: number } | null;
  groups: { count: number; gap: number; across: number } | null;
};

const read = (page: Page, api: Api, id: string): Promise<Reading | null> =>
  page.evaluate(({ api, id }) => {
    const host = document.querySelector("m-menu") as HTMLElement & { shadowRoot: ShadowRoot | null } | null;
    const scope: Document | ShadowRoot | null = api === "element" ? host?.shadowRoot ?? null : document;
    const menu = scope?.querySelector(".mtrl-menu") as HTMLElement | null;
    const items = scope ? [...scope.querySelectorAll<HTMLElement>(".mtrl-menu__item")] : [];
    const item = items.find((el) => el.getAttribute("data-id") === id);
    if (!menu || !item) return null;
    const box = (el: Element) => el.getBoundingClientRect();
    const mb = box(menu);
    const ib = box(item);
    const cs = getComputedStyle(item, "::before");
    const divider = scope?.querySelector<HTMLElement>(".mtrl-menu__divider");
    let dividerReading: Reading["divider"] = null;
    if (divider) {
      const db = box(divider);
      const previous = items.filter((el) => box(el).bottom <= db.top + 0.5).sort((x, y) => box(y).bottom - box(x).bottom)[0];
      const next = items.filter((el) => box(el).top >= db.bottom - 0.5).sort((x, y) => box(x).top - box(y).top)[0];
      dividerReading = {
        height: db.height,
        before: previous ? db.top - box(previous).bottom : NaN,
        after: next ? box(next).top - db.bottom : NaN,
      };
    }
    const groups = scope ? [...scope.querySelectorAll<HTMLElement>(".mtrl-menu__group")] : [];
    let groupsReading: Reading["groups"] = null;
    if (groups.length === 2) {
      const [first, second] = groups as [HTMLElement, HTMLElement];
      const firstLast = first.querySelector<HTMLElement>(".mtrl-menu__item:last-of-type");
      const secondFirst = second.querySelector<HTMLElement>(".mtrl-menu__item:first-of-type");
      groupsReading = {
        count: groups.length,
        gap: box(second).top - box(first).bottom,
        across: firstLast && secondFirst ? box(secondFirst).top - box(firstLast).bottom : NaN,
      };
    }
    return {
      gaps: { top: ib.top - mb.top, bottom: mb.bottom - ib.bottom, left: ib.left - mb.left, right: mb.right - ib.right },
      itemHeight: ib.height,
      menuWidth: mb.width,
      layer: {
        content: cs.content,
        inset: [cs.top, cs.right, cs.bottom, cs.left],
        wave: !!item.querySelector(".mtrl-ripple-wave"),
      },
      hover: item.matches(":hover"),
      focusVisible: item.matches(":focus-visible"),
      active: item.matches(":active"),
      divider: dividerReading,
      groups: groupsReading,
    };
  }, { api, id });

const itemCenter = (page: Page, api: Api, id: string): Promise<{ x: number; y: number }> =>
  page.evaluate(({ api, id }) => {
    const host = document.querySelector("m-menu") as HTMLElement & { shadowRoot: ShadowRoot | null } | null;
    const scope: Document | ShadowRoot | null = api === "element" ? host?.shadowRoot ?? null : document;
    const el = scope?.querySelector<HTMLElement>(`.mtrl-menu__item[data-id="${id}"]`);
    if (!el) throw new Error(`menu item ${id} not found`);
    const b = el.getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }, { api, id });

async function readState(page: Page, api: Api, fixture: Fixture, id: string, state: State): Promise<Reading> {
  await mount(page, api, fixture, "240px");
  if (state === "focus") {
    await page.evaluate(() => document.getElementById("opener")!.focus());
    await page.keyboard.press(id === "a" ? "ArrowDown" : "ArrowUp");
  } else {
    await open(page, api);
  }
  await settle(page, api);
  if (state === "rest") {
    await page.mouse.move(1, 1);
    await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      active?.blur?.();
    });
    await page.waitForTimeout(80);
  } else if (state === "hover") {
    const { x, y } = await itemCenter(page, api, id);
    await page.mouse.move(x, y);
    await page.waitForTimeout(140);
  } else if (state === "pressed") {
    const { x, y } = await itemCenter(page, api, id);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(180);
  }
  const reading = await read(page, api, id);
  if (state === "pressed") await page.mouse.up();
  assert(reading, `${api} ${fixture.name} ${state} ${id}: menu and item exist`);
  return reading;
}

const round = (n: number): number => Math.round(n * 100) / 100;
const near = (actual: number, expected: number, what: string, where: string): void => {
  assert.ok(Math.abs(actual - expected) < 0.6, `${where}: ${what} ${round(actual)} expected ${expected}`);
};

async function verify(browser: Browser | BrowserContext, engine: string, api: Api): Promise<string[]> {
  const lines: string[] = [];
  // Chromium comes as a context, whose newPage takes no viewport.
  const page = await browser.newPage();
  await page.setViewportSize({ width: 800, height: 700 });
  page.on("pageerror", (e) => console.error(`${engine} ${api} pageerror:`, e.stack ?? e.message));
  page.on("console", (m) => { if (m.type() === "error") console.error(`${engine} ${api} console:`, m.text()); });
  await page.emulateMedia({ reducedMotion: "reduce" });
  try {
    const fixtures = api === "factory" ? [DIVIDER, GROUPED, SELECT_DIVIDER, SELECT_GROUPED] : [DIVIDER, GROUPED];
    for (const fixture of fixtures) {
      const isSelect = fixture.className === "mtrl-select__menu";
      const dividerSpace = isSelect ? 6 : 8;
      for (const id of ["a", "d"]) {
        for (const state of ["rest", "hover", "focus", "pressed"] as State[]) {
          const r = await readState(page, api, fixture, id, state);
          const where = `${engine} ${api} ${fixture.name} ${id === "a" ? "first" : "last"} ${state}`;
          const g = r.gaps;
          const shown = `top ${round(g.top)} bottom ${round(g.bottom)} left ${round(g.left)} right ${round(g.right)}`;
          lines.push(`${where}: ${shown} height ${round(r.itemHeight)}px width ${round(r.menuWidth)}px`);
          // The first item's edge is the top of the menu, the last item's the
          // bottom; the opposite side opens onto the rest of the menu.
          if (id === "a") near(g.top, 4, "top gap", where);
          else near(g.bottom, 4, "bottom gap", where);
          near(g.left, 4, "left gap", where);
          near(g.right, 4, "right gap", where);
          near(r.itemHeight, isSelect ? 48 : 44, "item height", where);
          if (state === "hover") assert.ok(r.hover, `${where}: item is hovered`);
          if (state === "focus") assert.ok(r.focusVisible, `${where}: item has focus-visible`);
          if (state === "pressed") {
            assert.ok(r.active, `${where}: item is active`);
            assert.ok(r.layer.content !== "none" || r.layer.wave, `${where}: pressed layer is painted`);
          }
          if (state !== "rest") {
            assert.notEqual(r.layer.content, "none", `${where}: state layer ::before exists`);
            assert.deepEqual(r.layer.inset, ["0px", "0px", "0px", "0px"], `${where}: state layer inset is 0 on the item`);
          }
          if (fixture.name.endsWith("divider") && id === "a" && state === "rest") {
            const d = r.divider;
            assert.ok(d, `${where}: divider exists`);
            near(d.height, 1, "divider height", where);
            near(d.before, dividerSpace, "space above the divider", where);
            near(d.after, dividerSpace, "space below the divider", where);
            lines.push(`${engine} ${api} ${fixture.name}: height ${round(d.height)}px, above ${round(d.before)}px, below ${round(d.after)}px`);
          }
          if (fixture.name.endsWith("grouped") && state === "rest") {
            const gr = r.groups;
            assert.ok(gr, `${where}: two groups exist`);
            assert.equal(gr.count, 2, `${where}: two groups`);
            near(gr.gap, 2, "group gap", where);
            near(gr.across, 10, "item separation across the group gap", where);
            if (id === "a") lines.push(`${engine} ${api} ${fixture.name}: group gap ${round(gr.gap)}px, item separation ${round(gr.across)}px`);
          }
        }
      }
    }
    // Outer width: an explicit width stays exact; the min-width (112px) and
    // max-width (280px) rules hold on auto-width menus.
    if (api === "factory") {
      const widthOf = async (label: string, text: string | null, width?: string): Promise<number> => {
        const fixture: Fixture = {
          name: "width",
          items: [{ id: "a", text: label }, { id: "b", text: "Second" }],
        };
        await mount(page, api, fixture, width);
        await open(page, api);
        await settle(page, api);
        const menuWidth = await page.evaluate(() => document.querySelector(".mtrl-menu")!.getBoundingClientRect().width);
        void text;
        return menuWidth;
      };
      const fixed = await widthOf("First", null, "240px");
      assert.equal(round(fixed), 240, `${engine} factory explicit width 240px expected exactly 240, got ${round(fixed)}`);
      const short = await widthOf("Hi", null);
      assert.equal(round(short), 112, `${engine} factory short auto width expected exactly 112px, got ${round(short)}`);
      const long = await widthOf("A very long menu item label that is wider than the 280px maximum width of a menu", null);
      assert.equal(round(long), 280, `${engine} factory long auto width expected exactly 280px, got ${round(long)}`);
      lines.push(`${engine} factory widths: explicit 240px ${round(fixed)}px, short auto ${round(short)}px, long auto ${round(long)}px`);
    }
  } finally {
    await page.close();
  }
  return lines;
}

try {
  const failures: unknown[] = [];
  const log: string[] = [];
  for (const [engine, launch] of [["chromium", () => launchChromium()], ["webkit", () => webkit.launch({ headless: true })]] as const) {
    let browser: Awaited<ReturnType<typeof launchChromium>> | Awaited<ReturnType<typeof webkit.launch>> | undefined;
    try {
      browser = await launch();
      for (const api of ["factory", "element"] as Api[]) {
        log.push(...(await verify(browser, engine, api)));
      }
    } catch (error) {
      failures.push(error);
    } finally {
      await browser?.close();
    }
  }
  for (const line of log) console.log(line);
  if (failures.length) {
    for (const error of failures) console.error(error);
    process.exit(1);
  }
  console.log("Menu item inset check passed.");
} finally {
  server.stop();
}
