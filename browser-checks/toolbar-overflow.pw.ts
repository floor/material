// Automatic toolbar overflow (#2362): the factory measures its containing
// block, FAB and intrinsic item sizes, moves trailing actions into More and
// brings them back, scrolls only the action strip for items that must stay,
// closes docked centred gaps before moving actions, keeps focus and keyboard
// navigation, handles RTL and vertical bars, and turns off with autoOverflow.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { baseStyles, componentStyles, resolveStyleDependencies } from "../scripts/style-manifest";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");
test.describe.configure({ timeout: 30_000 });

let server: ReturnType<typeof Bun.serve>;

const compileCss = (sources: readonly string[]): string =>
  compileString(sources.map(source => `@use "${source}";`).join("\n"), {
    loadPaths: [resolve("src/styles")],
    logger: Logger.silent,
  }).css;

test.beforeAll(async () => {
  const pageCss = compileCss([...new Set([
    ...baseStyles,
    ...resolveStyleDependencies(["toolbar", "menu"]).map(name => componentStyles[name]!.source),
  ])]);
  const toolbarOnlyCss = compileCss([...new Set([
    ...baseStyles,
    ...resolveStyleDependencies(["toolbar"]).map(name => componentStyles[name]!.source),
  ])]);
  const entry = resolve("toolbar-overflow-fixture.ts");
  const script = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    plugins: [{
      name: "toolbar-overflow-fixture",
      setup(build) {
        build.onResolve({ filter: /toolbar-overflow-fixture\.ts$/ }, () => ({ path: entry }));
        build.onLoad({ filter: /toolbar-overflow-fixture\.ts$/ }, () => ({
          loader: "ts",
          contents: `
            import createToolbar from "./src/components/toolbar/toolbar";
            import createMenu from "./src/components/menu/menu";
            window.api = { createToolbar, createMenu };
            window.ready = true;
          `,
        }));
      },
    }],
  });
  assert(script.success, String(script.logs));
  const module = await script.outputs[0]!.text();
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/fixture.js") return new Response(module, { headers: { "content-type": "text/javascript" } });
      if (path === "/fixture.css") return new Response(pageCss, { headers: { "content-type": "text/css" } });
      if (path === "/toolbar-only.css") return new Response(toolbarOnlyCss, { headers: { "content-type": "text/css" } });
      const toolbarOnly = path === "/toolbar-only";
      return new Response(`<!doctype html><html lang="en" data-theme="baseline">
        <head><link rel="stylesheet" href="${toolbarOnly ? "/toolbar-only.css" : "/fixture.css"}">
        <style>body{margin:0}#pane{position:relative;overflow:hidden;margin:20px}#pane.rtl{direction:rtl}</style></head>
        <body><div id="pane"></div><button id="outside">Outside</button>
        <script type="module" src="/fixture.js"></script></body></html>`, { headers: { "content-type": "text/html" } });
    },
  });
});

test.afterAll(() => {
  server.stop(true);
});

const ICON = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
const LABELS = ["Bold", "Italic", "Underline", "Strike", "Text colour", "Highlight", "Align", "Link", "Share"];

const visit = async (page: Page): Promise<void> => {
  await page.goto(server.url.href);
  await page.waitForFunction(() => Reflect.get(window, "ready") === true);
};

const settle = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

type Split = { visible: string[]; parked: string[]; more: { visible: boolean; name: string | null } };

/** The toolbar's current split from the DOM: unparked strip items and More. */
const splitOf = (page: Page, id: string): Promise<Split> =>
  page.evaluate((id) => {
    const root = document.getElementById(id) as HTMLElement;
    const strip = root.querySelector(".mtrl-toolbar__strip") as HTMLElement;
    const items = Array.from(strip.children as HTMLCollectionOf<HTMLElement>);
    const label = (el: HTMLElement): string => el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "";
    const visible: string[] = [];
    const parked: string[] = [];
    for (const item of items) {
      if (item.classList.contains("mtrl-toolbar__item--parked")) parked.push(label(item));
      else visible.push(label(item));
    }
    const more = root.querySelector(".mtrl-toolbar__bar > .mtrl-toolbar__overflow") as HTMLElement | null;
    return {
      visible,
      parked,
      more: {
        visible: !!more && !more.classList.contains("mtrl-toolbar__item--parked"),
        name: more?.getAttribute("aria-label") ?? null,
      },
    };
  }, id);

const mountFactory = (
  page: Page,
  options: {
    id: string;
    width: number;
    height?: number;
    variant?: "floating" | "docked";
    arrangement?: "spread" | "center";
    orientation?: "horizontal" | "vertical";
    placement?: string;
    labels?: string[];
    autoOverflow?: boolean;
    rtl?: boolean;
    overflow?: "none" | "opaque" | "shared" | "empty";
    fab?: boolean;
    disabled?: string[];
    itemKind?: "icon" | "input";
  }
): Promise<void> =>
  page.evaluate(({ options, labels, icon, itemKind }) => {
    const api = (window as unknown as {
      api: {
        createToolbar: (config: Record<string, unknown>) => { element: HTMLElement };
        createMenu: (config: Record<string, unknown>) => { destroy(): void };
      };
    }).api;
    const pane = document.getElementById("pane") as HTMLElement;
    pane.replaceChildren();
    if (options.rtl) pane.setAttribute("dir", "rtl");
    else pane.removeAttribute("dir");
    pane.style.width = `${options.width}px`;
    pane.style.height = `${options.height ?? 200}px`;
    const items = options.labels
      ? (itemKind === "input"
          ? options.labels.map((name) => {
              const input = document.createElement("input");
              input.setAttribute("aria-label", name);
              input.style.cssText = "width:150px;height:40px;box-sizing:border-box;padding:0;border:1px solid #000";
              return input;
            })
          : labels.slice(0, options.labels.length).map((ariaLabel) => ({
              icon,
              ariaLabel,
              ...(options.disabled?.includes(ariaLabel) ? { disabled: true } : {}),
            })))
      : [];
    const config: Record<string, unknown> = {
      ariaLabel: options.id,
      variant: options.variant ?? "floating",
      placement: options.placement ?? "bottom",
      items,
      ...(options.orientation ? { orientation: options.orientation } : {}),
      ...(options.arrangement ? { arrangement: options.arrangement } : {}),
      ...(options.autoOverflow === false ? { autoOverflow: false } : {}),
    };
    let menu: { destroy(): void } | null = null;
    if (options.overflow && options.overflow !== "none") {
      config.overflow = (opener: HTMLElement) => {
        if (options.overflow === "opaque") return null;
        menu = api.createMenu({
          opener,
          items: options.overflow === "shared" ? [{ id: "page-row", text: "Page action" }] : [],
        });
        return menu;
      };
    }
    if (options.fab) {
      const fab = document.createElement("button");
      fab.setAttribute("aria-label", "Compose");
      fab.style.cssText = "width:56px;height:56px";
      config.fab = fab;
    }
    const toolbar = api.createToolbar(config);
    toolbar.element.id = options.id;
    pane.appendChild(toolbar.element);
  }, { options, labels: LABELS, icon: ICON, itemKind: options.itemKind ?? "icon" });

test("geometry: two 150px fields in a 320px floating pane scroll the strip without shrinking or overlapping", async ({ page }) => {
  await visit(page);
  for (const rtl of [false, true]) {
    await mountFactory(page, {
      id: "fields",
      width: 320,
      height: 200,
      labels: ["First", "Second"],
      itemKind: "input",
      rtl,
      placement: "bottom",
    });
    await settle(page);

    const measured = await page.evaluate(() => {
      const pane = document.getElementById("pane") as HTMLElement;
      const root = document.getElementById("fields") as HTMLElement;
      const bar = root.querySelector(".mtrl-toolbar__bar") as HTMLElement;
      const strip = root.querySelector(".mtrl-toolbar__strip") as HTMLElement;
      const [first, second] = Array.from(strip.children as HTMLCollectionOf<HTMLElement>);
      const box = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, width: r.width, top: r.top, bottom: r.bottom, height: r.height };
      };
      return {
        pane: box(pane),
        bar: box(bar),
        strip: box(strip),
        scrollWidth: strip.scrollWidth,
        clientWidth: strip.clientWidth,
        first: box(first!),
        second: box(second!),
        barOverflow: getComputedStyle(bar).overflowX,
        stripOverflow: getComputedStyle(strip).overflowX,
      };
    });
    assert.equal(measured.first.width, 150, `rtl ${rtl}: first field keeps its 150px width`);
    assert.equal(measured.second.width, 150, `rtl ${rtl}: second field keeps its 150px width`);
    assert.equal(measured.first.height, 40);
    assert.equal(measured.second.height, 40);
    const leftField = measured.first.left < measured.second.left ? measured.first : measured.second;
    const rightField = leftField === measured.first ? measured.second : measured.first;
    assert.equal(Math.round((rightField.left - leftField.right) * 100) / 100, 4, `rtl ${rtl}: fields keep a 4px gap and do not overlap`);
    assert(measured.scrollWidth >= 304, `rtl ${rtl}: the strip's tracks total 304px, not ${measured.scrollWidth}`);
    assert(measured.strip.width < measured.scrollWidth, `rtl ${rtl}: the strip scrolls locally`);
    assert.equal(measured.stripOverflow, "auto");
    assert(measured.bar.left >= measured.pane.left && measured.bar.right <= measured.pane.right, `rtl ${rtl}: the pill stays inside the 320px pane`);
  }
  assert.equal(await page.locator("#fields .mtrl-toolbar__overflow").count(), 0, "pinned fields alone show no More");
});

test("geometry: with a page More button the fields keep their width and More stays outside the scroller", async ({ page }) => {
  await visit(page);
  for (const rtl of [false, true]) {
    await mountFactory(page, {
      id: "fields-page",
      width: 320,
      height: 200,
      labels: ["First", "Second"],
      itemKind: "input",
      rtl,
      overflow: "shared",
    });
    await settle(page);
    const measured = await page.evaluate(() => {
      const root = document.getElementById("fields-page") as HTMLElement;
      const strip = root.querySelector(".mtrl-toolbar__strip") as HTMLElement;
      const more = root.querySelector(".mtrl-toolbar__bar > .mtrl-toolbar__overflow") as HTMLElement;
      const [first, second] = Array.from(strip.children as HTMLCollectionOf<HTMLElement>);
      const rect = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, width: r.width };
      };
      const before = { more: rect(more), stripRight: rect(strip).right, stripLeft: rect(strip).left };
      strip.scrollLeft = getComputedStyle(strip).direction === "rtl" ? -strip.scrollWidth : strip.scrollWidth;
      const after = rect(more);
      return {
        first: rect(first!),
        second: rect(second!),
        strip: rect(strip),
        scrollWidth: strip.scrollWidth,
        before,
        after,
        stripHasMore: strip.contains(more),
      };
    });
    assert.equal(measured.first.width, 150);
    assert.equal(measured.second.width, 150);
    const leftField = measured.first.left < measured.second.left ? measured.first : measured.second;
    const rightField = leftField === measured.first ? measured.second : measured.first;
    assert.equal(Math.round((rightField.left - leftField.right) * 100) / 100, 4);
    assert(measured.scrollWidth >= 304, `rtl ${rtl}: tracks 150+4+150`);
    assert.equal(measured.stripHasMore, false, "More is outside the scrolling strip");
    assert(measured.before.more.right <= (rtl ? measured.strip.left : measured.before.stripRight) + 0.5 || measured.before.more.left >= measured.before.stripRight - 0.5 || measured.before.more.right <= measured.strip.left + 0.5);
    assert.deepEqual(measured.after, measured.before.more, "scrolling the strip leaves More in place");
  }
});

test("nine actions at 320, 360 and 412 px: floating 4+5, 5+4, 6+3", async ({ page }) => {
  await visit(page);
  for (const [width, visible] of [[320, 4], [360, 5], [412, 6]] as const) {
    await mountFactory(page, { id: "float", width, labels: LABELS });
    await settle(page);
    const split = await splitOf(page, "float");
    assert.deepEqual(split.visible, LABELS.slice(0, visible), `width ${width}`);
    assert.deepEqual(split.parked, LABELS.slice(visible), `width ${width}`);
    assert.equal(split.more.visible, true, `width ${width}`);
    const pill = await page.evaluate(() => {
      const bar = document.querySelector("#float .mtrl-toolbar__bar") as HTMLElement;
      const pane = document.getElementById("pane") as HTMLElement;
      const r = bar.getBoundingClientRect();
      const p = pane.getBoundingClientRect();
      return { width: Math.round(r.width * 100) / 100, inside: r.left >= p.left - 0.5 && r.right <= p.right + 0.5 };
    });
    assert.equal(pill.inside, true, `width ${width}: pill inside pane`);
    assert.equal(pill.width, (visible + 1) * 48 + visible * 4 + 16, `width ${width}: slots + gaps + padding`);
  }
});

test("docked nine actions: 4+5, 5+4, 6+3, spread gap at 700 and centred gaps closing 32 to 4 before moving", async ({ page }) => {
  await visit(page);
  for (const [width, visible] of [[320, 4], [360, 5], [412, 6]] as const) {
    await mountFactory(page, { id: "dock", width, variant: "docked", labels: LABELS });
    await settle(page);
    const split = await splitOf(page, "dock");
    assert.deepEqual(split.visible, LABELS.slice(0, visible), `docked ${width}`);
    assert.deepEqual(split.parked, LABELS.slice(visible), `docked ${width}`);
  }
  for (const [width, arrangement, gap, visible] of [
    [700, "spread", 29.5, 9],
    [720, "center", 32, 9],
    [700, "center", 29.5, 9],
    [600, "center", 17, 9],
    [496, "center", 4, 9],
    [495, "center", 79 / 7, 7],
  ] as const) {
    await mountFactory(page, { id: "dock-gap", width, variant: "docked", arrangement, labels: LABELS });
    await settle(page);
    const measured = await page.evaluate(() => {
      const bar = document.querySelector("#dock-gap .mtrl-toolbar__bar") as HTMLElement;
      return parseFloat(getComputedStyle(bar).gap);
    });
    assert.ok(Math.abs(measured - gap) < 0.001, `${arrangement} at ${width}: gap ${measured}, expected ${gap}`);
    const split = await splitOf(page, "dock-gap");
    assert.equal(split.visible.length, visible, `${arrangement} at ${width} visible count`);
  }
});

test("ResizeObserver resizes the split and restores actions and focus; outside focus stays", async ({ page }) => {
  await visit(page);
  await mountFactory(page, { id: "resize", width: 512, labels: LABELS });
  await settle(page);
  let split = await splitOf(page, "resize");
  assert.equal(split.visible.length, 9);
  assert.equal(split.more.visible, false);

  // Focus an action that will park.
  const focused = await page.evaluate(() => {
    const button = document.querySelector('#resize [aria-label="Highlight"]') as HTMLElement;
    button.focus();
    return document.activeElement?.getAttribute("aria-label");
  });
  assert.equal(focused, "Highlight");

  await page.evaluate(() => { (document.getElementById("pane") as HTMLElement).style.width = "320px"; });
  await settle(page);
  split = await splitOf(page, "resize");
  assert.deepEqual(split.visible, LABELS.slice(0, 4));
  assert.deepEqual(split.parked, LABELS.slice(4));
  assert.equal(split.more.visible, true);
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
    "More options",
    "focus moved to More before the focused action parked"
  );

  // Growing back restores the action and returns focus to its original.
  await page.evaluate(() => { (document.getElementById("pane") as HTMLElement).style.width = "512px"; });
  await settle(page);
  split = await splitOf(page, "resize");
  assert.equal(split.visible.length, 9);
  assert.equal(split.parked.length, 0);
  assert.equal(split.more.visible, false);
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
    "Highlight",
    "the remembered action receives focus when it returns"
  );

  // Narrow with focus outside (nothing remembered), focus More itself, then
  // grow: the first restored enabled action takes focus.
  await page.evaluate(() => {
    (document.getElementById("outside") as HTMLElement).focus();
    (document.getElementById("pane") as HTMLElement).style.width = "320px";
  });
  await settle(page);
  await page.evaluate(() => {
    (document.querySelector("#resize .mtrl-toolbar__bar > .mtrl-toolbar__overflow") as HTMLElement).focus();
    (document.getElementById("pane") as HTMLElement).style.width = "512px";
  });
  await settle(page);
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
    "Text colour",
    "focused More disappears with no remembered action: the first restored action takes focus"
  );

  // Outside focus is left alone on a split change.
  await page.evaluate(() => {
    (document.getElementById("outside") as HTMLElement).focus();
    (document.getElementById("pane") as HTMLElement).style.width = "320px";
  });
  await settle(page);
  assert.equal(await page.evaluate(() => document.activeElement?.id), "outside");
});

test("keyboard skips parked and disabled items; RTL and vertical navigation follow the layout", async ({ page }) => {
  await visit(page);
  await mountFactory(page, { id: "keys", width: 320, labels: LABELS, disabled: ["Italic"] });
  await settle(page);
  const order = await page.evaluate(async () => {
    const active = () => document.activeElement?.getAttribute("aria-label");
    const press = (key: string) => (document.activeElement as HTMLElement).dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
    );
    (document.querySelector('#keys [aria-label="Bold"]') as HTMLElement).focus();
    const seen = [active()];
    press("ArrowRight"); seen.push(active()); // skips disabled Italic, lands Underline
    press("End"); seen.push(active()); // More is last
    press("Home"); seen.push(active());
    return seen;
  });
  assert.deepEqual(order, ["Bold", "Underline", "More options", "Bold"]);

  // RTL: source first action sits on the right; ArrowLeft moves forward.
  await mountFactory(page, { id: "rtl-keys", width: 320, labels: LABELS, rtl: true });
  await settle(page);
  const rtl = await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll<HTMLElement>("#rtl-keys .mtrl-toolbar__strip > *"));
    const first = buttons[0]!.getBoundingClientRect();
    const second = buttons[1]!.getBoundingClientRect();
    buttons[0]!.focus();
    (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
    return { firstIsRight: first.left > second.left, active: document.activeElement?.getAttribute("aria-label") };
  });
  assert.equal(rtl.firstIsRight, true, "RTL places the first action at the right");
  assert.equal(rtl.active, "Italic");
  assert.deepEqual((await splitOf(page, "rtl-keys")).visible, LABELS.slice(0, 4));

  // Vertical: height decides; trailing bottom actions move; Up/Down navigate.
  await mountFactory(page, {
    id: "vertical",
    width: 400,
    height: 400,
    labels: LABELS,
    orientation: "vertical",
    placement: "end",
  });
  await settle(page);
  const vertical = await splitOf(page, "vertical");
  assert.deepEqual(vertical.visible, LABELS.slice(0, 5));
  assert.deepEqual(vertical.parked, LABELS.slice(5));
  assert.equal(vertical.more.visible, true);
  const down = await page.evaluate(() => {
    (document.querySelector('#vertical [aria-label="Bold"]') as HTMLElement).focus();
    (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    return document.activeElement?.getAttribute("aria-label");
  });
  assert.equal(down, "Italic");
});

test("autoOverflow false disables movement only: items stay, the strip scrolls, docked centre spacing stays", async ({ page }) => {
  await visit(page);
  await mountFactory(page, { id: "off", width: 320, labels: LABELS, autoOverflow: false });
  await settle(page);
  const off = await page.evaluate(() => {
    const root = document.getElementById("off") as HTMLElement;
    const strip = root.querySelector(".mtrl-toolbar__strip") as HTMLElement;
    const more = root.querySelector(".mtrl-toolbar__bar > .mtrl-toolbar__overflow");
    return {
      parked: root.querySelectorAll(".mtrl-toolbar__item--parked").length,
      more: !!more,
      scrollWidth: strip.scrollWidth,
      clientWidth: strip.clientWidth,
    };
  });
  assert.equal(off.parked, 0);
  assert.equal(off.more, false);
  assert(off.scrollWidth > off.clientWidth, "the crowded strip scrolls locally");

  await mountFactory(page, { id: "off-center", width: 700, variant: "docked", arrangement: "center", labels: LABELS, autoOverflow: false });
  await settle(page);
  const gap = await page.evaluate(() => getComputedStyle(document.querySelector("#off-center .mtrl-toolbar__bar") as HTMLElement).gap);
  assert.equal(gap, "29.5px", "docked centre spacing still closes from 32px on a 700px bar");
  assert.equal((await splitOf(page, "off-center")).visible.length, 9);
});

test("page opener modes: shared keeps the opener slot, opaque scrolls, empty uses the automatic More", async ({ page }) => {
  await visit(page);
  await mountFactory(page, { id: "shared", width: 320, labels: LABELS, overflow: "shared" });
  await settle(page);
  const shared = await splitOf(page, "shared");
  assert.deepEqual(shared.visible, LABELS.slice(0, 4));
  assert.deepEqual(shared.parked, LABELS.slice(4));
  assert.equal(shared.more.visible, true, "the page's opener is the shared More");
  assert.equal(await page.evaluate(() => document.querySelectorAll("#shared .mtrl-toolbar__overflow").length), 1);

  await mountFactory(page, { id: "opaque", width: 320, labels: LABELS, overflow: "opaque" });
  await settle(page);
  const opaque = await splitOf(page, "opaque");
  assert.equal(opaque.visible.length, 9, "opaque callback: no automatic movement");
  assert.equal(opaque.parked.length, 0);
  assert.equal(opaque.more.visible, true, "the page's opener is preserved");
  assert.equal(await page.evaluate(() => {
    const strip = document.querySelector("#opaque .mtrl-toolbar__strip") as HTMLElement;
    return strip.scrollWidth > strip.clientWidth;
  }), true, "opaque callback: local scrolling");

  await mountFactory(page, { id: "empty", width: 320, labels: LABELS, overflow: "empty" });
  await settle(page);
  const empty = await splitOf(page, "empty");
  assert.deepEqual(empty.visible, LABELS.slice(0, 4));
  assert.equal(empty.parked.length, 5);
  assert.equal(empty.more.visible, true);
  assert.equal(await page.evaluate(() => document.querySelectorAll("#empty .mtrl-toolbar__overflow").length), 1, "no second More button");
});

type FixtureApi = {
  createToolbar: (config: Record<string, unknown>) => {
    element: HTMLElement;
    bar: HTMLElement;
    getItems(): HTMLElement[];
    destroy(): void;
  };
  createMenu: (config: Record<string, unknown>) => { destroy(): void };
};

test("empty frame passes page clicks through and exposes just one labelled toolbar", async ({ page }) => {
  await visit(page);
  await page.evaluate(() => {
    (window as unknown as { failures: string[] }).failures = [];
    window.addEventListener("error", (event) => (window as unknown as { failures: string[] }).failures.push(event.message));
  });
  for (const rtl of [false, true]) {
    await mountFactory(page, { id: "frame", width: 640, labels: LABELS.slice(0, 3), rtl });
    await settle(page);
    const points = await page.evaluate(() => {
      const outer = document.getElementById("frame")!;
      const bar = outer.querySelector("[role=toolbar]")!;
      const pane = document.getElementById("pane")!;
      const r = outer.getBoundingClientRect();
      const pill = bar.getBoundingClientRect();
      const p = pane.getBoundingClientRect();
      const clicks = ((window as unknown as { clicks: string[] }).clicks = []);
      bar.addEventListener("click", () => clicks.push("bar"));
      return [pill.left - 60, pill.right + 60].map((x, index) => {
        const y = (pill.top + pill.bottom) / 2;
        if (!(r.left < x && r.right > x && r.top < y && r.bottom > y)) throw new Error("not inside frame");
        const button = document.createElement("button");
        button.textContent = `under ${index}`;
        button.style.cssText = `position:absolute;left:${x - p.left - 20}px;top:${y - p.top - 20}px;width:40px;height:40px`;
        button.onclick = () => clicks.push(button.textContent!);
        pane.prepend(button);
        return { x, y };
      });
    });
    for (const { x, y } of points) await page.mouse.click(x, y);
    await page.getByRole("button", { name: "Bold" }).click({ timeout: 2000 });
    assert.deepEqual(
      await page.evaluate(() => (window as unknown as { clicks: string[] }).clicks),
      ["under 0", "under 1", "bar"]
    );
    const snapshot = await page.locator("#frame").ariaSnapshot();
    assert.equal(snapshot, await page.getByRole("toolbar", { name: "frame" }).ariaSnapshot());
    assert.equal((snapshot.match(/- toolbar /g) ?? []).length, 1);
    assert.equal((snapshot.match(/- button /g) ?? []).length, 3);
    assert.equal(await page.locator("#frame").evaluate((el) => el.tabIndex), -1);
  }
  assert.deepEqual(await page.evaluate(() => (window as unknown as { failures: string[] }).failures), []);
});

test("every icon slot keeps its 48px floor and wider controls keep their size", async ({ page }) => {
  await visit(page);
  const results = await page.evaluate((icon) => {
    const pane = document.getElementById("pane")!;
    pane.style.width = "1200px";
    pane.style.height = "1200px";
    const api = (window as unknown as { api: FixtureApi }).api;
    const failures: Record<string, unknown>[] = [];
    let probes = 0;
    const bars: { tb: ReturnType<FixtureApi["createToolbar"]>; vertical: boolean; rtl: boolean; size: string; width: string }[] = [];
    for (const vertical of [false, true]) {
      for (const rtl of [false, true]) {
        for (const size of ["xs", "s", "m", "l", "xl"]) {
          for (const width of ["narrow", "default", "wide"]) {
            const item = { icon, ariaLabel: "Example", width, size };
            const tb = api.createToolbar({
              variant: "floating",
              orientation: vertical ? "vertical" : "horizontal",
              placement: vertical ? "start" : "bottom",
              items: [item, item],
            });
            tb.element.dir = rtl ? "rtl" : "ltr";
            pane.append(tb.element);
            bars.push({ tb, vertical, rtl, size, width });
          }
        }
      }
    }
    return new Promise<{ probes: number; failures: Record<string, unknown>[] }>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => {
        for (const { tb, vertical, rtl, size, width } of bars) {
          const [a, b] = tb.getItems().map((el) => el.getBoundingClientRect());
          const axis = vertical ? "height" : "width";
          const pos = vertical ? "y" : "x";
          const actual = tb.bar.getBoundingClientRect()[axis];
          const slot = Math.max(48, a![axis]);
          const expected = 2 * slot + 20;
          if (a![axis] <= 0 || Math.abs(actual - expected) > 0.1 || Math.abs(Math.abs(b![pos] - a![pos]) - slot - 4) > 0.1) {
            failures.push({ vertical, rtl, size, width, control: a![axis], actual, expected, distance: b![pos] - a![pos] });
          }
          probes++;
          tb.destroy();
        }
        resolve({ probes, failures });
      })))
  }, ICON);
  assert.ok(results.probes === 60, `60 icon combinations probed, got ${results.probes}`);
  assert.deepEqual(results.failures, []);
});

test("wide pinned fields grow after first layout without dropping their 48px neighbours", async ({ page }) => {
  await visit(page);
  for (const rtl of [false, true]) {
    await page.evaluate(({ rtl, icon }) => {
      const api = (window as unknown as { api: FixtureApi }).api;
      const pane = document.getElementById("pane")!;
      pane.style.cssText = "width:320px;height:120px";
      const field = document.createElement("input");
      field.style.cssText = "box-sizing:border-box;width:150px;height:40px";
      field.id = "resize-field";
      const item = { icon, size: "xs", width: "narrow", ariaLabel: "Short" };
      const tb = api.createToolbar({ variant: "floating", placement: "bottom", items: [item, field, item], autoOverflow: false });
      tb.element.dir = rtl ? "rtl" : "ltr";
      pane.replaceChildren(tb.element);
    }, { rtl, icon: ICON });
    for (const value of [150, 225, 370, 145]) {
      await page.locator("#resize-field").evaluate((el, n) => { (el as HTMLElement).style.width = `${n}px`; }, value);
      await settle(page);
      const measured = await page.locator("#resize-field").evaluate((input) => {
        const rect = input.getBoundingClientRect();
        const [a, b] = [input.previousElementSibling, input.nextElementSibling].map((el) => el!.getBoundingClientRect());
        const distance = (r: DOMRect) => Math.abs(r.left + r.width / 2 - rect.left - rect.width / 2) - rect.width / 2;
        return {
          width: rect.width,
          first: distance(a!),
          last: distance(b!),
          scroll: (input.closest(".mtrl-toolbar__strip") as HTMLElement).scrollWidth,
        };
      });
      assert.equal(measured.width, value);
      assert.equal(measured.first, 28);
      assert.equal(measured.last, 28);
      assert.ok(measured.scroll >= value + 104, `width ${value}: scroll ${measured.scroll}`);
    }
  }
});

test("fit thresholds: growing restores actions one by one, spare space does not stretch, 80 actions keep the split", async ({ page }) => {
  await visit(page);
  for (const [width, visible] of [[320, 4], [355, 4], [356, 5], [407, 5], [408, 6], [459, 6], [460, 7], [511, 7], [512, 9]] as const) {
    await mountFactory(page, { id: "grow", width, labels: LABELS });
    await settle(page);
    const split = await splitOf(page, "grow");
    assert.equal(split.visible.length, visible, `pane ${width}`);
    assert.equal(split.parked.length, 9 - visible, `pane ${width}`);
    assert.equal(split.more.visible, visible < 9, `pane ${width}`);
  }
  for (const arrangement of ["spread", "center"] as const) {
    await mountFactory(page, { id: "float-wide", width: 800, arrangement, labels: LABELS });
    await settle(page);
    const measured = await page.evaluate(() => {
      const bar = document.querySelector("#float-wide .mtrl-toolbar__bar") as HTMLElement;
      return { width: Math.round(bar.getBoundingClientRect().width * 100) / 100, gap: getComputedStyle(bar).gap };
    });
    assert.equal(measured.width, 480, `floating ${arrangement}: nine 48px slots + gaps + padding`);
    assert.equal(measured.gap, "4px");
    assert.equal((await splitOf(page, "float-wide")).visible.length, 9);
  }
  await page.evaluate((icon) => {
    const api = (window as unknown as { api: FixtureApi }).api;
    const pane = document.getElementById("pane")!;
    pane.style.width = "320px";
    pane.style.height = "200px";
    const items = Array.from({ length: 80 }, (_, index) => ({ icon, ariaLabel: `Action ${index}` }));
    const tb = api.createToolbar({ variant: "floating", placement: "bottom", ariaLabel: "Many", items });
    tb.element.id = "many";
    pane.replaceChildren(tb.element);
  }, ICON);
  await settle(page);
  const many = await splitOf(page, "many");
  assert.equal(many.visible.length, 4);
  assert.equal(many.parked.length, 76);
  assert.equal(many.more.visible, true);
});

test("fit FAB reserve: floating and docked leave the FAB size plus 8px, centre gap follows", async ({ page }) => {
  await visit(page);
  for (const [fab, visible, parked] of [[false, 7, 2], [true, 5, 4]] as const) {
    await mountFactory(page, { id: "fab-float", width: 464, labels: LABELS, fab });
    await settle(page);
    const split = await splitOf(page, "fab-float");
    assert.equal(split.visible.length, visible, `floating fab ${fab}`);
    assert.equal(split.parked.length, parked, `floating fab ${fab}`);
    assert.equal(split.more.visible, true);
  }
  for (const [fab, visible, parked] of [[false, 9, 0], [true, 6, 3]] as const) {
    await mountFactory(page, { id: "fab-dock", width: 504, variant: "docked", labels: LABELS, fab });
    await settle(page);
    const split = await splitOf(page, "fab-dock");
    assert.equal(split.visible.length, visible, `docked fab ${fab}`);
    assert.equal(split.parked.length, parked, `docked fab ${fab}`);
  }
  await mountFactory(page, { id: "fab-center", width: 720, variant: "docked", arrangement: "center", labels: LABELS, fab: true });
  await settle(page);
  assert.equal((await splitOf(page, "fab-center")).visible.length, 9);
  const gap = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector("#fab-center .mtrl-toolbar__bar") as HTMLElement).gap));
  assert.ok(Math.abs(gap - 24) < 0.001, `docked centre with FAB gap ${gap}, expected 24`);
});

test("fit pinned fields: mixed widths stay in source order, a too-wide field keeps More and scrolls", async ({ page }) => {
  await visit(page);
  await page.evaluate((icon) => {
    const api = (window as unknown as { api: FixtureApi }).api;
    const pane = document.getElementById("pane")!;
    pane.style.width = "320px";
    pane.style.height = "200px";
    const field = (label: string, width: number) => {
      const input = document.createElement("input");
      input.setAttribute("aria-label", label);
      input.style.cssText = `width:${width}px;height:40px;box-sizing:border-box;padding:0;border:1px solid #000`;
      return input;
    };
    const mixed = api.createToolbar({
      variant: "floating",
      placement: "bottom",
      ariaLabel: "Mixed",
      items: [
        { icon, ariaLabel: "Bold" },
        { icon, ariaLabel: "Italic" },
        field("Field", 120),
        { icon, ariaLabel: "Underline" },
        { icon, ariaLabel: "Strike" },
        { icon, ariaLabel: "Highlight" },
      ],
    });
    mixed.element.id = "mixed";
    const wide = api.createToolbar({
      variant: "floating",
      placement: "bottom",
      ariaLabel: "Wide",
      items: [field("Wide field", 250), { icon, ariaLabel: "Bold" }, { icon, ariaLabel: "Italic" }],
    });
    wide.element.id = "wide";
    pane.replaceChildren(mixed.element, wide.element);
  }, ICON);
  await settle(page);
  const mixed = await splitOf(page, "mixed");
  assert.deepEqual(mixed.visible, ["Bold", "Field"]);
  assert.deepEqual(mixed.parked, ["Italic", "Underline", "Strike", "Highlight"]);
  assert.equal(mixed.more.visible, true);
  const wide = await splitOf(page, "wide");
  assert.deepEqual(wide.visible, ["Wide field"]);
  assert.deepEqual(wide.parked, ["Bold", "Italic"]);
  assert.equal(wide.more.visible, true);
  assert.equal(await page.evaluate(() => {
    const strip = document.querySelector("#wide .mtrl-toolbar__strip") as HTMLElement;
    return strip.scrollWidth > strip.clientWidth;
  }), true, "the too-wide pinned field scrolls the strip with More kept");
});

test("fit narrow item slots: 30px takes a 48px slot, 70px keeps its width, tracks clear when they fit", async ({ page }) => {
  await visit(page);
  for (const [width, grows, columns] of [[169, true, "48px 70px"], [170, false, ""]] as const) {
    await page.evaluate(({ width, label }) => {
      const api = (window as unknown as { api: FixtureApi }).api;
      const pane = document.getElementById("pane")!;
      pane.style.width = `${width}px`;
      pane.style.height = "200px";
      const item = (name: string, itemWidth: number) => {
        const div = document.createElement("div");
        div.setAttribute("aria-label", name);
        div.style.cssText = `width:${itemWidth}px;height:40px`;
        return div;
      };
      const tb = api.createToolbar({
        variant: "floating",
        placement: "bottom",
        ariaLabel: label,
        items: [item("Narrow", 30), item("Wide", 70)],
      });
      tb.element.id = "slots";
      pane.replaceChildren(tb.element);
    }, { width, label: `Slots ${width}` });
    await settle(page);
    const measured = await page.evaluate(() => {
      const strip = document.querySelector("#slots .mtrl-toolbar__strip") as HTMLElement;
      const [a, b] = Array.from(strip.children as HTMLCollectionOf<HTMLElement>).map((el) => el.getBoundingClientRect());
      return {
        widths: [a!.width, b!.width],
        scrollWidth: strip.scrollWidth,
        clientWidth: strip.clientWidth,
        template: strip.style.gridTemplateColumns,
      };
    });
    assert.deepEqual(measured.widths, [30, 70]);
    assert.equal(measured.scrollWidth > measured.clientWidth, grows, `pane ${width}`);
    assert.equal(measured.template, columns, `pane ${width}`);
  }
});

test("fit docked alignment: both arrangements keep the same action count and gaps at every width", async ({ page }) => {
  await visit(page);
  const visibleFor = new Map<number, number>([[320, 4], [360, 5], [412, 6], [495, 7], [496, 9], [600, 9], [700, 9], [720, 9], [1000, 9]]);
  const gapFor = new Map<number, [number, number]>([
    [495, [79 / 7, 79 / 7]], [496, [4, 4]], [600, [17, 17]], [700, [29.5, 29.5]], [720, [32, 32]], [1000, [67, 32]],
  ]);
  for (const width of visibleFor.keys()) {
    const splits: Record<string, string[]> = {};
    for (const arrangement of ["spread", "center"] as const) {
      await mountFactory(page, { id: `align-${arrangement}`, width, variant: "docked", arrangement, labels: LABELS });
      await settle(page);
      const split = await splitOf(page, `align-${arrangement}`);
      assert.equal(split.visible.length, visibleFor.get(width), `${arrangement} at ${width}`);
      assert.equal(split.parked.length, 9 - visibleFor.get(width)!, `${arrangement} at ${width}`);
      assert.equal(split.more.visible, visibleFor.get(width)! < 9, `${arrangement} at ${width}`);
      splits[arrangement] = split.visible;
      const expected = gapFor.get(width);
      if (expected) {
        const gap = await page.evaluate((id) => parseFloat(getComputedStyle(document.querySelector(`#${id} .mtrl-toolbar__bar`) as HTMLElement).gap), `align-${arrangement}`);
        const want = arrangement === "spread" ? expected[0] : expected[1];
        assert.ok(Math.abs(gap - want) < 0.001, `${arrangement} at ${width}: gap ${gap}, expected ${want}`);
      }
    }
    assert.deepEqual(splits.spread, splits.center, `width ${width}: alignment preserves the action count`);
  }
});

test("fit vertical and unplaced: height thresholds, vertical FAB, unplaced frame room", async ({ page }) => {
  await visit(page);
  for (const [height, visible] of [[528, 9], [527, 7]] as const) {
    await mountFactory(page, { id: "vert", width: 400, height, orientation: "vertical", placement: "end", labels: LABELS });
    await settle(page);
    const split = await splitOf(page, "vert");
    assert.equal(split.visible.length, visible, `vertical height ${height}`);
    assert.equal(split.parked.length, 9 - visible);
    assert.equal(split.more.visible, visible < 9);
  }
  for (const [height, visible] of [[640, 9], [576, 7]] as const) {
    await mountFactory(page, { id: "vert-fab", width: 400, height, orientation: "vertical", placement: "end", labels: LABELS, fab: true });
    await settle(page);
    const split = await splitOf(page, "vert-fab");
    assert.equal(split.visible.length, visible, `vertical FAB height ${height}`);
    assert.equal(split.parked.length, 9 - visible);
  }
  await mountFactory(page, { id: "unplaced-h", width: 400, height: 200, placement: "none", labels: LABELS });
  await settle(page);
  const unplacedH = await splitOf(page, "unplaced-h");
  assert.equal(unplacedH.visible.length, 6);
  assert.equal(unplacedH.parked.length, 3);
  assert.equal(unplacedH.more.visible, true);
  for (const [height, visible] of [[480, 9], [479, 7]] as const) {
    await mountFactory(page, { id: "unplaced-v", width: 400, height, orientation: "vertical", placement: "none", labels: LABELS });
    await settle(page);
    const split = await splitOf(page, "unplaced-v");
    assert.equal(split.visible.length, visible, `unplaced vertical height ${height}`);
    assert.equal(split.parked.length, 9 - visible);
  }
});

const menuRows = (page: Page): Promise<{
  id: string; role: string | null; checked: string | null; disabled: string | null;
  text: string; selected: boolean; directional: boolean; icon: string | null;
}[]> => page.evaluate(() => Array.from(document.querySelectorAll(".mtrl-menu .mtrl-menu__item")).map((item) => {
  const icon = item.querySelector(".mtrl-menu__item-icon");
  return {
    id: item.getAttribute("data-id") ?? "",
    role: item.getAttribute("role"),
    checked: item.getAttribute("aria-checked"),
    disabled: item.getAttribute("aria-disabled"),
    text: item.querySelector(".mtrl-menu__item-text")?.textContent?.trim() ?? "",
    selected: item.classList.contains("mtrl-menu__item--selected"),
    directional: !!icon?.classList.contains("mtrl-icon--directional"),
    icon: icon?.querySelector("svg")?.getAttribute("data-icon") ?? null,
  };
}));

test("automatic overflow menu: loaded on first open, projects parked actions, mirrors toggles, clicks originals once", async ({ page }) => {
  await visit(page);
  await page.evaluate(() => {
    const api = (window as unknown as { api: FixtureApi }).api;
    const pane = document.getElementById("pane")!;
    pane.style.width = "320px";
    pane.style.height = "200px";
    const icon = (name: string) =>
      `<svg viewBox="0 0 24 24" data-icon="${name}"><path d="M4 4h16v16H4z"/></svg>`;
    const items = [
      { icon: icon("bold"), ariaLabel: "Bold" },
      { icon: icon("italic"), ariaLabel: "Italic" },
      { icon: icon("underline"), ariaLabel: "Underline" },
      { icon: icon("strike"), ariaLabel: "Strike" },
      { icon: icon("highlight"), selectedIcon: icon("highlight-filled"), ariaLabel: "Highlight", toggle: true, selected: true },
      { icon: icon("colour"), ariaLabel: "Text colour", toggle: true },
      { icon: icon("link"), ariaLabel: "Link", iconDirectional: true },
      { icon: icon("align"), ariaLabel: "Align", disabled: true },
      { icon: icon("share"), ariaLabel: "Share" },
    ];
    const tb = api.createToolbar({ variant: "floating", placement: "bottom", ariaLabel: "Automatic", items });
    tb.element.id = "menu-auto";
    pane.replaceChildren(tb.element);
  });
  await settle(page);
  assert.equal(await page.locator("#menu-auto .mtrl-toolbar__overflow").count(), 1);
  assert.equal(await page.locator(".mtrl-menu").count(), 0, "the menu is not created before the first open");
  await page.evaluate(() => {
    const clicks = ((window as unknown as { menuClicks: Record<string, number> }).menuClicks = {});
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("#menu-auto .mtrl-toolbar__strip > *"))) {
      const name = el.getAttribute("aria-label")!;
      el.addEventListener("click", () => { clicks[name] = (clicks[name] ?? 0) + 1; });
    }
  });
  await page.locator("#menu-auto .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  const first = await menuRows(page);
  assert.deepEqual(first.map((row) => row.text), ["Highlight", "Text colour", "Link", "Align", "Share"]);
  for (const row of first) assert.ok(row.id.startsWith("__mtrl-toolbar-"), `private row id ${row.id}`);
  assert.deepEqual(
    { role: first[0]!.role, checked: first[0]!.checked, selected: first[0]!.selected, icon: first[0]!.icon },
    { role: "menuitemcheckbox", checked: "true", selected: true, icon: "highlight-filled" },
    "selected toggle shows a check and its selected icon"
  );
  assert.deepEqual(
    { role: first[1]!.role, checked: first[1]!.checked, selected: first[1]!.selected, icon: first[1]!.icon },
    { role: "menuitemcheckbox", checked: "false", selected: false, icon: "colour" }
  );
  assert.equal(first[2]!.directional, true, "trusted icon keeps its direction");
  assert.equal(first[2]!.icon, "link");
  assert.equal(first[3]!.disabled, "true");
  assert.equal(first[4]!.role, "menuitem");

  // Disabled row does not click its original and leaves the menu open.
  await page.locator(".mtrl-menu .mtrl-menu__item", { hasText: "Align" }).dispatchEvent("click");
  await page.waitForTimeout(50);
  assert.equal(await page.locator(".mtrl-menu--visible").count(), 1, "a disabled row keeps the menu open");
  assert.equal(await page.evaluate(() => (window as unknown as { menuClicks: Record<string, number> }).menuClicks.Align ?? 0), 0);

  // While open, selected and disabled states mirror the original controls.
  await page.evaluate(() => {
    const original = (name: string) => document.querySelector<HTMLElement>(`#menu-auto .mtrl-toolbar__strip [aria-label="${name}"]`)!;
    original("Text colour").setAttribute("aria-pressed", "true");
    original("Align").removeAttribute("disabled");
    original("Share").setAttribute("aria-disabled", "true");
  });
  await page.waitForFunction(() => {
    const rows = Array.from(document.querySelectorAll(".mtrl-menu .mtrl-menu__item"));
    const text = (name: string) => rows.find((row) => row.textContent?.includes(name))!;
    return text("Text colour").getAttribute("aria-checked") === "true"
      && text("Align").getAttribute("aria-disabled") === "false"
      && text("Share").getAttribute("aria-disabled") === "true";
  });
  const mirrored = await menuRows(page);
  assert.equal(mirrored[0]!.selected, true);
  assert.equal(mirrored[1]!.selected, true, "two toggle rows carry their checks at once");

  // Clicking an automatic row clicks the original control once and closes.
  await page.locator(".mtrl-menu .mtrl-menu__item", { hasText: "Highlight" }).click();
  await page.waitForFunction(() => document.querySelector(".mtrl-menu--visible") === null);
  const clicks = await page.evaluate(() => (window as unknown as { menuClicks: Record<string, number> }).menuClicks);
  assert.equal(clicks.Highlight, 1, "the original control was clicked once");
  assert.equal(
    await page.evaluate(() => document.querySelector<HTMLElement>('#menu-auto [aria-label="Highlight"]')!.getAttribute("aria-pressed")),
    "false",
    "the original toggle changed state from the menu row"
  );
  assert.equal(await page.locator("#menu-auto .mtrl-toolbar__overflow").getAttribute("aria-expanded"), "false");
});

test("shared page menu: page rows stay first with a divider, rows update on resize and selections stay separate", async ({ page }) => {
  await visit(page);
  await page.evaluate(() => {
    const api = (window as unknown as { api: FixtureApi }).api;
    const pane = document.getElementById("pane")!;
    pane.style.width = "320px";
    pane.style.height = "200px";
    const makeIcon = (name: string) =>
      `<svg viewBox="0 0 24 24" data-icon="${name}"><path d="M4 4h16v16H4z"/></svg>`;
    const selects = ((window as unknown as { pageSelects: string[] }).pageSelects = []);
    const clicks = ((window as unknown as { menuClicks: Record<string, number> }).menuClicks = {});
    const items = ["Bold", "Italic", "Underline", "Strike", "Text colour", "Highlight", "Align", "Link", "Share"]
      .map((ariaLabel) => ({ icon: makeIcon(ariaLabel.toLowerCase()), ariaLabel }));
    const tb = api.createToolbar({
      variant: "floating",
      placement: "bottom",
      ariaLabel: "Shared page",
      items,
      overflow: (opener) => api.createMenu({
        opener,
        items: [
          { id: "page-copy", text: "Copy page", icon: makeIcon("copy"), data: { page: 1 } },
          { id: "page-paste", text: "Paste page", icon: makeIcon("paste"), data: { page: 2 } },
        ],
        on: { select: (event: { item: { id: string } }) => selects.push(event.item.id) },
      }),
    });
    tb.element.id = "menu-shared";
    pane.replaceChildren(tb.element);
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("#menu-shared .mtrl-toolbar__strip > *"))) {
      const name = el.getAttribute("aria-label")!;
      el.addEventListener("click", () => { clicks[name] = (clicks[name] ?? 0) + 1; });
    }
  });
  await settle(page);
  await page.locator("#menu-shared .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  const rows = await menuRows(page);
  assert.deepEqual(rows.map((row) => row.text), ["Copy page", "Paste page", "Text colour", "Highlight", "Align", "Link", "Share"]);
  assert.equal(await page.locator(".mtrl-menu [role=separator]").count(), 1, "one divider separates the nonempty groups");
  assert.equal(await page.locator(".mtrl-menu .mtrl-menu__item").count(), 7);

  // Growing past nine actions plus the opener slot (600px) returns all
  // actions: the menu keeps only the page rows, no divider.
  await page.evaluate(() => { (document.getElementById("pane") as HTMLElement).style.width = "600px"; });
  await settle(page);
  const pageOnly = await menuRows(page);
  assert.deepEqual(pageOnly.map((row) => row.text), ["Copy page", "Paste page"]);
  assert.equal(await page.locator(".mtrl-menu [role=separator]").count(), 0);

  // Shrinking brings the automatic rows back through one shared opener.
  await page.evaluate(() => { (document.getElementById("pane") as HTMLElement).style.width = "320px"; });
  await settle(page);
  assert.deepEqual((await menuRows(page)).map((row) => row.text), ["Copy page", "Paste page", "Text colour", "Highlight", "Align", "Link", "Share"]);
  assert.equal(await page.locator("#menu-shared .mtrl-toolbar__overflow").count(), 1);

  // A page row invokes the page callback.
  await page.locator(".mtrl-menu .mtrl-menu__item", { hasText: "Copy page" }).click();
  await page.waitForFunction(() => document.querySelector(".mtrl-menu--visible") === null);
  assert.deepEqual(await page.evaluate(() => (window as unknown as { pageSelects: string[] }).pageSelects), ["page-copy"]);

  // An automatic row clicks its original once.
  await page.locator("#menu-shared .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  await page.locator(".mtrl-menu .mtrl-menu__item", { hasText: "Share" }).click();
  await page.waitForFunction(() => document.querySelector(".mtrl-menu--visible") === null);
  assert.equal(await page.evaluate(() => (window as unknown as { menuClicks: Record<string, number> }).menuClicks.Share), 1);
  assert.deepEqual(
    await page.evaluate(() => (window as unknown as { pageSelects: string[] }).pageSelects),
    ["page-copy"],
    "the page callback never fires for an automatic row"
  );
});

test("menu focus: Enter opens at the remembered row, Escape returns to More, a returning focused row closes and takes focus", async ({ page }) => {
  await visit(page);
  await mountFactory(page, { id: "focus-menu", width: 512, labels: LABELS });
  await settle(page);
  await page.evaluate(() => { (document.querySelector('#focus-menu [aria-label="Highlight"]') as HTMLElement).focus(); });
  await page.evaluate(() => { (document.getElementById("pane") as HTMLElement).style.width = "320px"; });
  await settle(page);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "More options");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".mtrl-menu--visible");
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === "Highlight");
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("role")), "menuitem");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelector(".mtrl-menu--visible") === null);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "More options");
  assert.equal(await page.locator("#focus-menu .mtrl-toolbar__overflow").getAttribute("aria-expanded"), "false");

  // Open again and focus another row; growing restores it, closes the menu
  // and focuses the original action.
  await page.keyboard.press("Enter");
  await page.waitForSelector(".mtrl-menu--visible");
  await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll<HTMLElement>(".mtrl-menu .mtrl-menu__item"));
    rows.find((row) => row.textContent?.trim() === "Text colour")!.focus();
  });
  await page.evaluate(() => { (document.getElementById("pane") as HTMLElement).style.width = "512px"; });
  await page.waitForFunction(() =>
    document.querySelector(".mtrl-menu--visible") === null
    && document.activeElement?.getAttribute("aria-label") === "Text colour"
  );
  assert.equal(await page.locator("#focus-menu .mtrl-toolbar__strip > .mtrl-toolbar__item--parked").count(), 0);
});

test("separate stylesheets: toolbar's alone leaves the overflow menu unstyled; adding the menu sheet styles it", async ({ page }) => {
  const rowStyle = () => page.evaluate(() => {
    const item = document.querySelector<HTMLElement>(".mtrl-menu .mtrl-menu__item")!;
    const menu = document.querySelector<HTMLElement>(".mtrl-menu")!;
    const row = getComputedStyle(item);
    const sheet = getComputedStyle(menu);
    return {
      display: row.display,
      minHeight: row.minHeight,
      itemBackground: row.backgroundColor,
      menuBackground: sheet.backgroundColor,
    };
  });
  await page.goto(`${server.url.href}toolbar-only`);
  await page.waitForFunction(() => Reflect.get(window, "ready") === true);
  await mountFactory(page, { id: "styles-only", width: 320, labels: LABELS });
  await settle(page);
  await page.locator("#styles-only .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  const withoutMenuSheet = await rowStyle();
  assert.notEqual(withoutMenuSheet.display, "flex", "without the menu sheet the row is not laid out as a menu row");
  assert.equal(withoutMenuSheet.menuBackground, "rgba(0, 0, 0, 0)", "without the menu sheet the menu surface is unpainted");

  await page.goto(server.url.href);
  await page.waitForFunction(() => Reflect.get(window, "ready") === true);
  await mountFactory(page, { id: "styles-with-menu", width: 320, labels: LABELS });
  await settle(page);
  await page.locator("#styles-with-menu .mtrl-toolbar__overflow").click();
  await page.waitForSelector(".mtrl-menu--visible");
  const withMenuSheet = await rowStyle();
  assert.equal(withMenuSheet.display, "flex", "with the menu sheet the row lays out");
  assert.notEqual(withMenuSheet.menuBackground, "rgba(0, 0, 0, 0)", "with the menu sheet the surface is painted");
  assert.ok(parseFloat(withMenuSheet.minHeight) >= 40, `menu row height ${withMenuSheet.minHeight}`);
});
