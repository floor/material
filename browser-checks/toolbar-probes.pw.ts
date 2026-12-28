// Independent checks for #2362. Run this file against each candidate with
// bunx --bun playwright test browser-checks/toolbar-probes.pw.ts --workers=1
// Each title states what the probe proves. The fixture uses the checkout's
// Toolbar, Menu and Sass, including an entry with no eager Menu import.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { baseStyles, componentStyles, resolveStyleDependencies } from "../scripts/style-manifest";
import type { MenuComponent, MenuContent } from "../src/components/menu/types";
import type { ToolbarComponent } from "../src/components/toolbar/types";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");
test.describe.configure({ timeout: 30_000 });

declare global {
  interface Window {
    toolbarProbe: {
      createToolbar: typeof import("../src/components/toolbar/toolbar").default;
      createMenu: typeof import("../src/components/menu/menu").default;
      loaded: () => Promise<unknown>;
      bars: Record<string, ToolbarComponent>;
      menu: MenuComponent;
      saved: MenuContent[];
      presses: string[];
      selections: [string, unknown][];
    };
  }
}

const labels = ["Bold", "Italic", "Underline", "Strike", "Text colour", "Highlight", "Align", "Link", "Share"];
const icon = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
const collision = "__mtrl-toolbar-8";
const visible = ".mtrl-menu--visible";
const more = (page: Page, id = "A") => page.locator(`#${id} .mtrl-toolbar__overflow`);
const row = (page: Page, text: string) => page.locator(`${visible} .mtrl-menu__item`, { hasText: text });
const rows = async (page: Page) =>
  (await page.locator(`${visible} .mtrl-menu__item`).allTextContents()).map(text => text.trim());

let server: ReturnType<typeof Bun.serve>;

const styles = (names: string[]) => {
  const sources = [...baseStyles, ...resolveStyleDependencies(names).map(name => componentStyles[name]!.source)];
  return compileString([...new Set(sources)].map(source => `@use "${source}";`).join("\n"), {
    loadPaths: [resolve("src/styles")],
    logger: Logger.silent,
  }).css;
};

test.beforeAll(async () => {
  const full = styles(["toolbar", "menu"]);
  const bare = styles(["toolbar"]);
  const scripts = new Map<string, string>();
  for (const cold of [false, true]) {
    const entry = resolve("toolbar-probe-entry.ts");
    const result = await Bun.build({
      entrypoints: [entry],
      target: "browser",
      splitting: cold,
      format: "esm",
      define: { "process.env.NODE_ENV": '"development"' },
      plugins: [{
        name: "toolbar-probe",
        setup(build) {
          build.onResolve({ filter: /toolbar-probe-entry\.ts$/ }, () => ({ path: entry }));
          build.onLoad({ filter: /toolbar-probe-entry\.ts$/ }, () => ({
            loader: "ts",
            contents: `
              import createToolbar from "./src/components/toolbar/toolbar";
              ${cold ? "" : 'import createMenu from "./src/components/menu/menu";'}
              window.toolbarProbe = {
                createToolbar, bars: {}, presses: [], selections: [],
                ${cold ? 'loaded: () => import("./src/components/menu/index")' : "createMenu"}
              };
            `,
          }));
        },
      }],
    });
    assert.ok(result.success, String(result.logs));
    for (const output of result.outputs) {
      const file = output.kind === "entry-point" ? (cold ? "cold.js" : "shared.js") : output.path.split("/").pop();
      scripts.set(`/${file}`, await output.text());
    }
  }
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      const script = scripts.get(path);
      if (script) return new Response(script, { headers: { "content-type": "text/javascript" } });
      if (path.endsWith(".js")) return new Response(null, { status: 404 });
      return new Response(`<!doctype html><html lang="en" data-theme="baseline">
        <head><style>${path === "/bare" ? bare : full}
        body { margin: 0 } #pane { margin: 20px } #pane > div { position: relative; height: 270px }
        </style></head>
        <body><div id="pane"></div><button id="outside">Outside</button>
        <script type="module" src="/${path === "/cold" ? "cold" : "shared"}.js"></script></body></html>`,
      { headers: { "content-type": "text/html" } });
    },
  });
});

test.afterAll(() => server.stop(true));

const frames = (page: Page) => page.evaluate(() =>
  new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

type Options = {
  width?: number;
  id?: string;
  empty?: boolean;
  auto?: boolean;
  owned?: boolean;
  two?: boolean;
  bare?: boolean;
  cold?: boolean;
};

const mount = async (page: Page, options: Options = {}) => {
  await page.goto(server.url.href + (options.cold ? "cold" : options.bare ? "bare" : ""));
  await page.waitForFunction(() => !!window.toolbarProbe);
  await page.evaluate(({ labels, icon, options }) => {
    const probe = window.toolbarProbe;
    for (const id of options.two ? ["A", "B"] : ["A"]) {
      const holder = document.createElement("div");
      holder.id = id;
      holder.style.width = `${options.width ?? 320}px`;
      document.getElementById("pane")!.append(holder);
      const overflow = (opener: HTMLElement) => {
        probe.menu = probe.createMenu({
          opener,
          items: options.empty ? [] : [{ id: options.id ?? "copy", text: "Copy", data: { page: 1 } }],
          on: { select: ({ item }) => probe.selections.push([item.id, item.data]) },
        });
        return probe.menu;
      };
      const bar = probe.createToolbar({
        variant: "floating", placement: "bottom", ariaLabel: id, autoOverflow: options.auto !== false,
        items: labels.map((label, index) => ({
          ariaLabel: options.cold ? id + label : label, icon, toggle: !options.cold && index === 4,
        })),
        ...(options.owned || options.cold ? {} : { overflow }),
      });
      probe.bars[id] = bar;
      holder.append(bar.element);
      for (const item of bar.getItems()) {
        item.addEventListener("click", () => probe.presses.push(item.getAttribute("aria-label")!));
      }
    }
  }, { labels, icon, options });
  await frames(page);
};

const resize = async (page: Page, width: number) => {
  await page.evaluate(width => { document.getElementById("A")!.style.width = `${width}px`; }, width);
  await frames(page);
  await frames(page);
};

const opened = async (page: Page) => {
  await page.locator(visible).waitFor();
  // Menu applies initial focus on a timer after positioning. A resize must
  // test steady focus rather than racing that timer.
  await page.waitForTimeout(250);
  await frames(page);
};

const open = async (page: Page) => {
  await more(page).click();
  await opened(page);
};

const focused = (page: Page) => page.evaluate(() => document.activeElement?.textContent?.trim());
const events = (page: Page) => page.evaluate(() => [window.toolbarProbe.selections, window.toolbarProbe.presses]);
const split = (page: Page) => page.evaluate(() => {
  const strip = document.querySelector<HTMLElement>("#A .mtrl-toolbar__strip")!;
  const opener = document.querySelector("#A .mtrl-toolbar__overflow");
  return {
    actions: strip.querySelectorAll(":scope > :not(.mtrl-toolbar__item--parked)").length,
    more: !!opener && !opener.classList.contains("mtrl-toolbar__item--parked"),
    scrolls: strip.scrollWidth > strip.clientWidth,
  };
});

test("Choosing an automatic row clicks its button once and emits no page selection", async ({ page }) => {
  await mount(page);
  await open(page);
  await row(page, "Share").click();
  await frames(page);
  assert.deepEqual(await events(page), [[], ["Share"]]);
});

test("A page id resembling a toolbar id still delivers Copy and its payload only", async ({ page }) => {
  await mount(page, { id: collision });
  await open(page);
  await row(page, "Copy").click();
  await frames(page);
  assert.deepEqual(await events(page), [[[collision, { page: 1 }]], []]);
});

test("An initially empty page menu gives back all nine places when the actions fit", async ({ page }) => {
  await mount(page, { empty: true });
  for (const width of [512, 620]) {
    await resize(page, width);
    const { actions, more } = await split(page);
    assert.deepEqual([actions, more], [9, false]);
  }
  assert.equal(await page.evaluate(() => window.toolbarProbe.menu.getItems().length), 0);
});

test("With automatic overflow off, a page replacement keeps its new id and payload", async ({ page }) => {
  await mount(page, { auto: false });
  await page.evaluate(() => { window.toolbarProbe.menu.setItems([{ id: "new", text: "New", data: { page: 2 } }]); });
  await resize(page, 460);
  await open(page);
  assert.deepEqual(await page.evaluate(() => window.toolbarProbe.menu.getItems().map(item =>
    [item.id, "data" in item && item.data])), [["new", { page: 2 }]]);
});

const disableShare = (page: Page) => page.locator('#A [aria-label="Share"]').evaluate(element => {
  (element as HTMLButtonElement).disabled = true;
});

test("A button parked after the shared menu opened still tracks disabled state", async ({ page }) => {
  await mount(page, { width: 630 });
  await open(page);
  await resize(page, 320);
  await disableShare(page);
  await frames(page);
  assert.equal(await row(page, "Share").getAttribute("aria-disabled"), "true");
});

test("Reopening an owned menu reads a button disabled while it was closed", async ({ page }) => {
  await mount(page, { owned: true });
  await open(page);
  await page.keyboard.press("Escape");
  await page.locator(visible).waitFor({ state: "detached" });
  await disableShare(page);
  await open(page);
  assert.equal(await row(page, "Share").getAttribute("aria-disabled"), "true");
});

test("Removing the first action before a pending click still activates Highlight", async ({ page }) => {
  await mount(page);
  await open(page);
  await page.evaluate(() => {
    const bar = window.toolbarProbe.bars.A!;
    const target = Array.from(document.querySelectorAll<HTMLElement>(".mtrl-menu__item"))
      .find(element => element.textContent?.trim() === "Highlight")!;
    bar.remove(bar.getItems()[0]!);
    target.click();
  });
  assert.deepEqual(await events(page), [[], ["Highlight"]]);
});

test("Choosing Copy before open leaves Share a plain action", async ({ page }) => {
  await mount(page);
  await page.evaluate(() => { window.toolbarProbe.menu.setSelected("copy"); });
  await open(page);
  assert.equal(await row(page, "Share").getAttribute("role"), "menuitem");
});

test("Clearing the page menu leaves no stale items or More once all actions fit", async ({ page }) => {
  await mount(page);
  await page.evaluate(() => { window.toolbarProbe.menu.setItems([]); });
  await resize(page, 512);
  const { actions, more } = await split(page);
  assert.deepEqual([actions, more, await page.evaluate(() => window.toolbarProbe.menu.getItems().length)], [9, false, 0]);
});

test("A failed Menu chunk restores scrolling and returns every parked action", async ({ page }) => {
  await mount(page, { cold: true });
  let requests = 0;
  await page.route("**/*.js", async route => { requests++; await route.abort(); });
  await more(page).click();
  await page.waitForFunction(() => document.querySelector("#A .mtrl-toolbar__overflow")?.hasAttribute("inert"));
  assert.ok(requests > 0);
  assert.equal(await page.locator("#A .mtrl-toolbar__strip [inert]").count(), 0);
  assert.equal((await split(page)).scrolls, true);
  assert.deepEqual(await rows(page), []);
});

const cancellations = {
  outside: "An outside click cancels a pending open",
  escape: "Escape cancels a pending open",
  hide: "Hiding the toolbar cancels a pending open",
  grow: "Making room for all actions cancels a pending open",
  destroy: "Destroying the toolbar leaves no menu when the import completes",
  second: "Opening a second toolbar during loading shows only its own actions",
};

for (const [event, title] of Object.entries(cancellations)) {
  test(title, async ({ page }) => {
    await mount(page, { cold: true, two: event === "second" });
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/*.js", async route => { await pending; await route.continue(); });
    try {
      await Promise.all([page.waitForRequest("**/*.js", { timeout: 5000 }), more(page).click()]);
      if (event === "outside") await page.locator("#outside").click();
      if (event === "escape") await page.keyboard.press("Escape");
      if (event === "hide") await page.evaluate(() => { window.toolbarProbe.bars.A!.hide(); });
      if (event === "grow") await resize(page, 650);
      if (event === "destroy") await page.evaluate(() => { window.toolbarProbe.bars.A!.destroy(); });
      if (event === "second") await more(page, "B").click();
      await frames(page);
    } finally {
      release();
    }
    // Await the same split module only after observing the toolbar's own request.
    // A slow response must not make an empty menu look like cancellation.
    await page.evaluate(async () => { await window.toolbarProbe.loaded(); });
    await page.waitForTimeout(250);
    await frames(page);
    assert.deepEqual(await rows(page), event === "second"
      ? ["BText colour", "BHighlight", "BAlign", "BLink", "BShare"] : []);
  });
}

test("Two toolbars sharing one loaded chunk still route Share to A, B and A", async ({ page }) => {
  await mount(page, { cold: true, two: true });
  for (const id of ["A", "B", "A"]) {
    await more(page, id).click();
    await row(page, id + "Share").click();
    await frames(page);
  }
  assert.deepEqual(await events(page), [[], ["AShare", "BShare", "AShare"]]);
});

test("Returning just the focused action closes More and restores focus to its button", async ({ page }) => {
  await mount(page, { cold: true });
  await open(page);
  await row(page, "AText colour").focus();
  await resize(page, 360);
  await page.locator(visible).waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "AText colour");
  assert.equal(await more(page).getAttribute("aria-expanded"), "false");
});

const openFromShare = async (page: Page) => {
  await mount(page, { id: collision, width: 630 });
  await page.locator('#A [aria-label="Share"]').focus();
  await resize(page, 320);
  await page.keyboard.press("Enter");
  await opened(page);
};

test("A page id collision cannot divert keyboard focus from Share to Copy", async ({ page }) => {
  await openFromShare(page);
  assert.equal(await focused(page), "Share");
  const ids = await page.evaluate(() => window.toolbarProbe.menu.getItems().map(item => item.id).filter(Boolean));
  assert.equal(new Set(ids).size, ids.length);
});

test("A second Enter activates Share exactly once even when Copy reserves the same id", async ({ page }) => {
  await openFromShare(page);
  await page.keyboard.press("Enter");
  await frames(page);
  assert.deepEqual(await events(page), [[], ["Share"]]);
});

test("Selecting Copy during an open menu leaves Share a plain action without aria-checked", async ({ page }) => {
  await mount(page, { id: collision });
  await open(page);
  await page.evaluate(id => { window.toolbarProbe.menu.setSelected(id); }, collision);
  await frames(page);
  assert.deepEqual(await row(page, "Share").evaluate(item =>
    [item.getAttribute("role"), item.getAttribute("aria-checked")]), ["menuitem", null]);
});

test("A quote in the page id preserves Copy focus across resize without a selector error", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await mount(page, { id: 'say"yes' });
  await open(page);
  await row(page, "Copy").focus();
  await resize(page, 360);
  assert.deepEqual(errors, []);
  assert.equal(await focused(page), "Copy");
});

test("Removing the first toolbar button leaves focus on Highlight", async ({ page }) => {
  await mount(page);
  await open(page);
  await row(page, "Highlight").focus();
  await page.evaluate(() => {
    const bar = window.toolbarProbe.bars.A!;
    bar.remove(bar.getItems()[0]!);
  });
  await frames(page);
  await frames(page);
  assert.equal(await focused(page), "Highlight");
});

const appends = {
  direct: "Appending to the current items keeps one copy of each parked action",
  retained: "Appending to a snapshot taken before resize drops its obsolete actions",
  cloned: "Shallow copies of saved rows cannot reintroduce old actions or dividers",
};

for (const [kind, title] of Object.entries(appends)) {
  test(title, async ({ page }) => {
    await mount(page);
    await open(page);
    if (kind !== "direct") {
      await page.evaluate(clone => {
        const probe = window.toolbarProbe;
        const items = probe.menu.getItems();
        probe.saved = clone ? items.map(item => ({ ...item })) : [...items];
      }, kind === "cloned");
      await resize(page, 360);
    }
    await page.evaluate(direct => {
      const { menu, saved } = window.toolbarProbe;
      menu.setItems([...(direct ? menu.getItems() : saved), { id: "extra", text: "Extra" }]);
    }, kind === "direct");
    await resize(page, kind === "direct" ? 360 : 412);
    const parked = kind === "direct" ? ["Highlight", "Align", "Link", "Share"] : ["Align", "Link", "Share"];
    assert.deepEqual(await rows(page), ["Copy", "Extra", ...parked]);
    const dividers = await page.evaluate(() => window.toolbarProbe.menu.getItems()
      .filter(item => "type" in item && item.type === "divider").length);
    assert.equal(dividers, 1);
  });
}

test("Toolbar alone scrolls and preserves a manual opener while adding Menu styles enables automatic More", async ({ page }) => {
  const hints: string[] = [];
  page.on("console", message => {
    if (message.type() === "warning" && message.text().includes("material/styles/menu")) hints.push(message.text());
  });
  await mount(page, { bare: true, owned: true });
  assert.deepEqual(await split(page), { actions: 9, more: false, scrolls: true });
  assert.equal(await more(page).count(), 0);
  assert.equal(hints.length, 1);
  await mount(page, { bare: true });
  const manual = await split(page);
  assert.deepEqual([manual.actions, manual.more], [9, true]);
  await more(page).click();
  await page.locator(visible).waitFor({ state: "attached" });
  assert.deepEqual(await rows(page), ["Copy"]);
  await mount(page, { owned: true });
  await open(page);
  const surface = await page.locator(visible).evaluate(menu => getComputedStyle(menu).backgroundColor);
  const item = await row(page, "Share").evaluate(el => {
    const style = getComputedStyle(el);
    return [style.display, parseFloat(style.minHeight)] as const;
  });
  assert.notEqual(surface, "rgba(0, 0, 0, 0)");
  assert.equal(item[0], "flex");
  assert.ok(item[1] >= 40);
});
