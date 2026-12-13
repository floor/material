// A docked toolbar keeps its icon targets and accessible names when it
// collapses, including through slots and nested shadow roots.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, firefox, webkit, type Page } from "playwright";

const dist = resolve(process.env.MTRL_TOOLBAR_CHECK_DIST ?? "dist");
const { renderElement } = await import(pathToFileURL(resolve(dist, "ssr/index.js")).href) as typeof import("../src/ssr");
const requested = process.argv.find(arg => arg.startsWith("--engine="))?.slice("--engine=".length);
const engines = [chromium, firefox, webkit].filter(engine => requested === undefined || engine.name() === requested);
assert(engines.length, `Unknown engine: ${requested}`);
const icon = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
const item = (id: string, name: string, tag = "m-button"): string =>
  `<${tag} id="${id}" label="${name}" icon='${icon}'></${tag}>`;
const contents = `
  ${item("pair", "Both")}
  <m-button id="plain" label="Text only"></m-button>
  <div id="wrapper">${item("wrapped", "Wrapped")}</div>
  ${item("split", "Split", "m-split-button")}
  ${item("renamed", "Renamed", "x-save")}
  <m-icon-button id="icon-only" aria-label="Icon only" icon='${icon}'></m-icon-button>
  <div id="deep"></div>
`;
const outer = { id: "toolbar", "aria-label": "Actions", "scroll-behavior": "collapse" };
const cold = renderElement("m-toolbar", outer, item("pair", "Both"));
const nestedContents = `
  ${item("outer-item", "Outer")}
  <m-toolbar id="inner" aria-label="Inner actions">${item("nested", "Nested")}</m-toolbar>
`;
const html = (fixture: "/" | "/nested" | "/ssr"): string => {
  const serverRendered = fixture === "/ssr";
  const items = fixture === "/nested" ? nestedContents : contents;
  const toolbar = `<m-toolbar id="toolbar" aria-label="Actions" scroll-behavior="collapse">${items}</m-toolbar>`;
  return `<!doctype html>
<html data-theme="baseline">
<link rel="stylesheet" href="/dist/styles.css">
<style>body{margin:0;min-height:2000px}#toolbar{position:fixed;inset:auto 0 0}</style>
${serverRendered ? cold : toolbar}
<script type="module">
window.defineFixture = async () => {
  await import("/dist/elements/css/toolbar.js");
  await import("/dist/elements/css/split-button.js");
  const { createElementClass } = await import("/dist/elements/define.js");
  const { buttonElement, defineButton } = await import("/dist/elements/button.js");
  const { defineIconButton } = await import("/dist/elements/icon-button.js");
  const { defineSplitButton } = await import("/dist/elements/split-button.js");
  const { defineToolbar } = await import("/dist/elements/toolbar.js");
  defineButton();
  defineIconButton();
  defineSplitButton();
  defineToolbar();
  customElements.define("x-save", createElementClass(buttonElement.spec));
  window.defineLateButton = () => customElements.define("x-late", createElementClass(buttonElement.spec));
  document.getElementById("deep")?.attachShadow({ mode: "open" }).append(
    Object.assign(document.createElement("div"), { innerHTML: ${JSON.stringify(item("shadow-item", "Shadow"))} })
  );
};
${serverRendered ? "" : "await window.defineFixture();"}
window.ready = true;
</script>`;
};

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/" || pathname === "/nested" || pathname === "/ssr") {
      return new Response(html(pathname), { headers: { "Content-Type": "text/html" } });
    }
    if (pathname.startsWith("/dist/")) {
      const file = resolve(dist, pathname.slice(6));
      if (file.startsWith(dist + "/")) return new Response(Bun.file(file));
    }
    return new Response(null, { status: 404 });
  },
});

const read = (page: Page, id: string) => page.locator(`#${id}`).evaluate((host) => {
  const button = host.shadowRoot?.querySelector(".mtrl-button");
  const label = button?.querySelector(".mtrl-button__text");
  if (!button || !label) throw new Error("No button or label in the item's shadow root");
  const style = getComputedStyle(button);
  const box = label.getBoundingClientRect();
  return {
    position: getComputedStyle(label).position,
    label: label.textContent,
    labelWidth: box.width,
    labelHeight: box.height,
    width: button.getBoundingClientRect().width,
    minWidth: style.minWidth,
    padding: [style.paddingInlineStart, style.paddingInlineEnd],
    mark: host.hasAttribute("data-mtrl-toolbar-collapsed"),
  };
});

const collapsed = async (page: Page, id: string, label: string): Promise<void> => {
  const actual = await read(page, id);
  assert.deepEqual(actual, {
    position: "absolute", label, labelWidth: 1, labelHeight: 1, width: 48,
    minWidth: "48px", padding: ["12px", "12px"], mark: false,
  }, `${id}: hide the label and keep the icon target`);
};

const scroll = async (page: Page, top: number): Promise<void> => {
  await page.evaluate(async value => {
    // Let newly connected toolbars read their baseline before the real scroll.
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    window.scrollTo(0, value);
  }, top);
  await page.waitForFunction(value =>
    window.scrollY === value &&
    !!document.querySelector("#toolbar")?.shadowRoot?.querySelector(".mtrl-toolbar--collapsed") === (value !== 0), top);
};

const append = (page: Page, parent: string, id: string, tag = "m-button"): Promise<void> =>
  page.locator(`#${parent}`).evaluate((node, markup) => node.insertAdjacentHTML("beforeend", markup), item(id, id, tag));

const ready = (page: Page) =>
  page.waitForFunction(() => Reflect.get(window, "ready") === true);

const firstScrollInitialization = async (page: Page): Promise<void> => {
  const { cases, creationReads } = await page.evaluate(() => {
    const ownDescriptor = Object.getOwnPropertyDescriptor(window, "scrollY");
    const inheritedDescriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(window), "scrollY");
    const getScrollY = (ownDescriptor ?? inheritedDescriptor)?.get;
    if (!getScrollY) throw new Error("window.scrollY has no getter to measure");

    const behaviors = ["exit", "collapse"] as const;
    const cases: { behavior: string; initial: number; hiddenAfterFirst: boolean; hiddenAfterThreshold: boolean }[] = [];
    const creationReads: Record<string, number> = {};
    let position: number | undefined;
    let reads = 0;
    const hosts: HTMLElement[] = [];
    const mount = (behavior: typeof behaviors[number]): HTMLElement => {
      const host = document.createElement("m-toolbar");
      host.setAttribute("scroll-behavior", behavior);
      host.setAttribute("scroll-threshold", "24");
      hosts.push(host);
      document.body.append(host);
      return host;
    };
    const hidden = (host: HTMLElement, behavior: typeof behaviors[number]): boolean =>
      behavior === "exit"
        ? !!host.shadowRoot?.querySelector(".mtrl-toolbar--hidden")
        : host.classList.contains("mtrl-toolbar--collapsed");

    Object.defineProperty(window, "scrollY", {
      configurable: true,
      get: () => { reads++; return position ?? getScrollY.call(window); },
    });
    try {
      // Drive the first scroll before any animation frame or native scroll event can run.
      for (const behavior of behaviors) {
        for (const initial of [400, 0]) {
          position = initial;
          const host = mount(behavior);
          position = initial + 1;
          window.dispatchEvent(new Event("scroll"));
          const hiddenAfterFirst = hidden(host, behavior);
          position += 25;
          window.dispatchEvent(new Event("scroll"));
          const hiddenAfterThreshold = hidden(host, behavior);
          host.remove();
          cases.push({ behavior, initial, hiddenAfterFirst, hiddenAfterThreshold });
        }
      }

      position = undefined;
      for (const behavior of behaviors) {
        reads = 0;
        for (let i = 0; i < 100; i++) mount(behavior);
        creationReads[behavior] = reads;
        hosts.splice(0).forEach(host => host.remove());
      }
      return { cases, creationReads };
    } finally {
      hosts.forEach(host => host.remove());
      if (ownDescriptor) Object.defineProperty(window, "scrollY", ownDescriptor);
      else Reflect.deleteProperty(window, "scrollY");
      window.scrollTo(0, 0);
    }
  });
  await page.waitForFunction(() => window.scrollY === 0);
  assert.deepEqual(cases, [
    { behavior: "exit", initial: 400, hiddenAfterFirst: false, hiddenAfterThreshold: true },
    { behavior: "exit", initial: 0, hiddenAfterFirst: false, hiddenAfterThreshold: true },
    { behavior: "collapse", initial: 400, hiddenAfterFirst: false, hiddenAfterThreshold: true },
    { behavior: "collapse", initial: 0, hiddenAfterFirst: false, hiddenAfterThreshold: true },
  ], "the first scroll establishes the baseline before applying the threshold");

  assert(creationReads.exit <= 1, "exit must read scrollY at most once while connecting 100 toolbars");
  assert(creationReads.collapse <= 1, "collapse must read scrollY at most once while connecting 100 toolbars");
};

try {
  for (const engine of engines) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 700 }, reducedMotion: "reduce" });
      await page.goto(new URL("/nested", server.url).href);
      await ready(page);
      const nested = await read(page, "nested");
      assert.equal(nested.position, "static");
      assert(nested.labelWidth > 1, "the inner toolbar starts with a visible label");
      await scroll(page, 240);
      assert.deepEqual(await read(page, "nested"), nested, "an expanded inner toolbar owns its items");
      console.log(`${engine.name()}: an expanded inner toolbar keeps its own label and target`);

      await page.goto(server.url.href);
      await ready(page);
      const expanded = await read(page, "pair");
      assert.equal(expanded.position, "static");
      assert(expanded.labelWidth > 1, "the expanded label has its full width");
      assert.equal(expanded.mark, false);
      await scroll(page, 240);
      const iconItems = [
        ["pair", "Both"], ["wrapped", "Wrapped"], ["split", "Split"],
        ["renamed", "Renamed"], ["shadow-item", "Shadow"],
      ] as const;
      for (const [id, label] of iconItems) await collapsed(page, id, label);
      assert.equal(await page.locator("#toolbar").getByRole("button", { name: "Both", exact: true }).count(), 1);
      const plain = await read(page, "plain");
      assert.equal(plain.position, "static", "text-only items keep their label");
      assert(plain.labelWidth > 1, "text-only labels keep their full width");
      await page.evaluate(() => { document.documentElement.dir = "rtl"; });
      for (const [id, label] of iconItems) await collapsed(page, id, label);
      await page.evaluate(() => { document.documentElement.dir = "ltr"; });
      assert.equal(await page.locator("#icon-only").getAttribute("data-mtrl-toolbar-collapsed"), null);

      for (const id of ["pair", "plain", "wrapped"]) {
        await page.locator(`#${id}`).evaluate((host) => { (host as HTMLElement).className = "app-item"; });
      }
      await page.locator("#toolbar").evaluate((host) => { (host as HTMLElement).className = "app-toolbar"; });
      await collapsed(page, "pair", "Both");
      await collapsed(page, "wrapped", "Wrapped");
      assert.deepEqual(await read(page, "plain"), plain);

      await append(page, "toolbar", "added");
      await append(page, "wrapper", "deep-added");
      await append(page, "wrapper", "late", "x-late");
      await page.evaluate(() => (Reflect.get(window, "defineLateButton") as () => void)());
      for (const id of ["added", "deep-added", "late"]) await collapsed(page, id, id);
      for (const id of ["added", "deep-added"]) {
        await page.locator(`#${id}`).evaluate((host) => document.body.append(host));
        const moved = await read(page, id);
        assert.equal(moved.mark, false);
        assert.equal(moved.position, "static", "moving an item outside restores its label");
      }

      const markerWrites = await page.locator("#toolbar").evaluate(async (host) => {
        const wrapper = host.querySelector("#wrapper")!;
        let writes = 0;
        const observer = new MutationObserver(records => { writes += records.length; });
        observer.observe(host, { subtree: true, attributeFilter: ["data-mtrl-toolbar-collapsed"] });
        for (let n = 0; n < 3; n++) {
          wrapper.setAttribute("data-app-state", String(n));
          await new Promise<void>(done => requestAnimationFrame(() => done()));
        }
        observer.disconnect();
        return writes;
      });
      assert.equal(markerWrites, 0, "unrelated attributes cause no item marker writes");

      await scroll(page, 0);
      assert.deepEqual(await read(page, "pair"), expanded, "expansion restores the original geometry");
      await scroll(page, 240);
      const directDestroy = await page.locator("#toolbar").evaluate((host) => {
        const item = host.querySelector("#pair")!;
        (host as HTMLElement & { component: { destroy(): void } }).component.destroy();
        return { connected: host.isConnected, marked: item.hasAttribute("data-mtrl-toolbar-collapsed") };
      });
      assert.deepEqual(directDestroy, { connected: true, marked: false }, "direct destroy leaves no item mark");
      await page.locator("#pair").evaluate(host => document.body.append(host));
      assert.equal((await read(page, "pair")).position, "static", "a destroyed toolbar leaves no state on its former item");
      await firstScrollInitialization(page);
      console.log(engine.name() + ": first scroll establishes a baseline for exit and collapse");

      await page.goto(server.url.href);
      await ready(page);
      await scroll(page, 240);
      await page.locator("#toolbar").evaluate((host) => {
        const item = host.querySelector("#pair")!;
        host.remove();
        document.body.append(item);
      });
      assert.equal((await read(page, "pair")).mark, false, "disconnect leaves no item mark");
      assert.equal((await read(page, "pair")).position, "static");

      await page.goto(new URL("/ssr", server.url).href);
      await ready(page);
      assert.equal((await read(page, "pair")).position, "static", "server markup starts expanded");
      await page.evaluate(async () => (Reflect.get(window, "defineFixture") as () => Promise<void>)());
      await scroll(page, 240);
      await collapsed(page, "pair", "Both");
      console.log(`${engine.name()}: toolbar collapse, slot inheritance, teardown and server render passed`);
    } finally {
      await browser.close();
    }
  }
} finally {
  server.stop(true);
}
