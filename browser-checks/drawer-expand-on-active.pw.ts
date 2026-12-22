// #2085: a selectable drawer section expands when it becomes active, by click
// or by value, only when expandOnActive is on (drawer option or item override).
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

const root = resolve(import.meta.dir, "..");
const entry = "drawer-expand-on-active-entry.ts";

interface Snapshot {
  expanded: string | null;
  inert: boolean;
  headerExpanded: boolean;
  active: string | null;
  events: Array<{ type: string; value: string; expanded: boolean; origin: string | null }>;
}

type Fixture = Window & {
  mountFactory(config: Record<string, unknown>, items: Array<Record<string, unknown>>): void;
  mountElement(attributes: Record<string, string>, markup: string): void;
  snapshot(id: string): Snapshot;
  clickHeader(id: string): Snapshot;
  clickToggle(id: string): Snapshot;
  setValueFactory(id: string, readId?: string): Snapshot;
  setValueElement(id: string, readId?: string): Snapshot;
  clearEvents(): void;
};

let server: ReturnType<typeof Bun.serve>;
let client: string;

test.beforeAll(async () => {
  const bundle = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "drawer-expand-on-active-fixture",
      setup(build) {
        build.onResolve({ filter: /^drawer-expand-on-active-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
        build.onLoad({ filter: /drawer-expand-on-active-entry\.ts$/ }, () => ({
          contents: `
            import { createNavigationDrawer } from "./src/components/drawer";
            import { defineNavigationDrawer } from "./src/elements/navigation-drawer";
            import { registerStyles } from "./src/elements/styles";

            registerStyles({ drawer: "", ripple: "" });
            defineNavigationDrawer();

            const events = [];
            let active = null;
            const root = () => active.kind === "factory"
              ? document
              : active.host.shadowRoot;
            const readEvents = () => events.filter((entry) => entry.kind === active.kind).map(({ kind: _kind, ...entry }) => entry);
            const push = (kind, type, detail) => events.push({
              kind,
              type,
              value: detail.value,
              expanded: detail.expanded,
              origin: detail.originalEvent ? detail.originalEvent.type : null,
            });
            window.mountFactory = (config, items) => {
              events.length = 0;
              const fixture = document.querySelector("#fixture");
              fixture.replaceChildren();
              const drawer = createNavigationDrawer({ open: true, ripple: false, ...config, items });
              for (const type of ["expand", "collapse"]) {
                drawer.on(type, detail => push("factory", type, detail));
              }
              fixture.append(drawer.element);
              active = { kind: "factory", component: drawer };
              window.__active = active;
            };
            window.mountElement = (attributes, markup) => {
              events.length = 0;
              const fixture = document.querySelector("#fixture");
              fixture.replaceChildren();
              const host = document.createElement("m-navigation-drawer");
              for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
              for (const type of ["expand", "collapse"]) {
                host.addEventListener(type, event => push("element", type, event.detail));
              }
              host.innerHTML = markup;
              fixture.append(host);
              active = { kind: "element", host };
              window.__active = active;
            };
            const row = id => root().querySelector(\`.mtrl-drawer__item[data-id="\${id}"]\`);
            const toggle = id => root().querySelector(\`.mtrl-drawer__item-toggle[data-id="\${id}"]\`);
            const panel = id => root().querySelector(\`#\${toggle(id).getAttribute("aria-controls")}\`);
            window.snapshot = id => ({
              expanded: toggle(id).getAttribute("aria-expanded"),
              inert: panel(id).hasAttribute("inert"),
              headerExpanded: row(id).classList.contains("mtrl-drawer__item--expanded"),
              active: root().querySelector(".mtrl-drawer__item--active")?.getAttribute("data-id") ?? null,
              events: readEvents().slice(),
            });
            window.clickHeader = id => { row(id).click(); return window.snapshot(id); };
            window.clickToggle = id => { toggle(id).click(); return window.snapshot(id); };
            window.setValueFactory = (id, readId = id) => { window.__active.component.setActive(id); return window.snapshot(readId); };
            window.setValueElement = (id, readId = id) => { window.__active.host.value = id; return window.snapshot(readId); };
            window.clearEvents = () => { events.length = 0; };
          `,
          loader: "ts",
        }));
      },
    }],
  });
  assert.ok(bundle.success, String(bundle.logs));
  client = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");

  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/client.js") return new Response(client, { headers: { "Content-Type": "text/javascript" } });
      return new Response("<!doctype html><html><head><meta charset=\"utf-8\"></head><body><div id=\"fixture\"></div><script src=\"/client.js\"></script></body></html>", {
        headers: { "Content-Type": "text/html" },
      });
    },
  });
});

test.afterAll(() => server.stop(true));

const SHAPE_ITEMS = [
  { id: "inbox", label: "Inbox" },
  { id: "shape", label: "Shape", href: "#shape", items: [{ id: "shape-pages", label: "Pages" }] },
  { id: "optout", label: "No expand", selectable: true, expandOnActive: false, items: [{ id: "optout-child", label: "Child" }] },
  { id: "plain", label: "Plain", items: [{ id: "plain-child", label: "Plain child" }] },
];

const ELEMENT_MARKUP = `
  <m-navigation-drawer-item value="inbox">Inbox</m-navigation-drawer-item>
  <m-navigation-drawer-item value="shape" href="#shape">Shape
    <m-navigation-drawer-item value="shape-pages">Pages</m-navigation-drawer-item>
  </m-navigation-drawer-item>
  <m-navigation-drawer-item value="optout" href="#optout" expand-on-active="false">No expand
    <m-navigation-drawer-item value="optout-child">Child</m-navigation-drawer-item>
  </m-navigation-drawer-item>
  <m-navigation-drawer-item value="plain">Plain
    <m-navigation-drawer-item value="plain-child">Plain child</m-navigation-drawer-item>
  </m-navigation-drawer-item>`;

test("factory: expandOnActive on expands a selected section on click and value, collapse stays", async ({ page }) => {
  await page.goto(`${server.url}`);
  await page.evaluate(items => (window as unknown as Fixture).mountFactory({ expandOnActive: true }, items), SHAPE_ITEMS);
  assert.deepEqual(await page.evaluate(() => (window as unknown as Fixture).snapshot("shape")), {
    expanded: "false", inert: true, headerExpanded: false, active: null, events: [],
  }, "shape starts collapsed and inactive");

  const clicked = await page.evaluate(() => (window as unknown as Fixture).clickHeader("shape"));
  assert.deepEqual(clicked, {
    expanded: "true", inert: false, headerExpanded: true, active: "shape",
    events: [{ type: "expand", value: "shape", expanded: true, origin: "click" }],
  }, "clicking the selectable header expands in the same frame and emits expand");

  const collapsed = await page.evaluate(() => (window as unknown as Fixture).clickToggle("shape"));
  assert.equal(collapsed.expanded, "false");
  assert.equal(collapsed.inert, true);
  assert.equal(collapsed.active, "shape", "a hand collapse keeps the selection");
  assert.deepEqual(collapsed.events.at(-1), { type: "collapse", value: "shape", expanded: false, origin: "click" });
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const stayed = await page.evaluate(() => (window as unknown as Fixture).snapshot("shape"));
  assert.equal(stayed.expanded, "false", "a hand collapse stays collapsed");
  assert.equal(stayed.inert, true);

  // Leave and become active again: expands and emits again.
  await page.evaluate(() => (window as unknown as Fixture).setValueFactory("inbox", "shape"));
  await page.evaluate(() => (window as unknown as Fixture).clearEvents());
  const again = await page.evaluate(() => (window as unknown as Fixture).setValueFactory("shape"));
  assert.deepEqual(again, {
    expanded: "true", inert: false, headerExpanded: true, active: "shape",
    events: [{ type: "expand", value: "shape", expanded: true, origin: null }],
  }, "selecting the section by value expands and emits expand");

  // Per-item override false wins against drawer expandOnActive true.
  await page.evaluate(() => (window as unknown as Fixture).clearEvents());
  const override = await page.evaluate(() => (window as unknown as Fixture).clickHeader("optout"));
  assert.equal(override.expanded, "false", "an item's expandOnActive: false keeps today's click behaviour");
  assert.equal(override.events.filter(event => event.type === "expand").length, 0);
  const overrideValue = await page.evaluate(() => (window as unknown as Fixture).setValueFactory("optout"));
  assert.equal(overrideValue.expanded, "false", "an item's expandOnActive: false keeps today's value behaviour");

  // An item inside a section still opens its parent silently, as today.
  await page.evaluate(() => (window as unknown as Fixture).clearEvents());
  const item = await page.evaluate(() => (window as unknown as Fixture).setValueFactory("plain-child", "plain"));
  assert.equal(item.expanded, "true", "selecting a child opens its section");
  assert.deepEqual(item.events, [], "selecting a child emits no expand event");
});

test("factory: default false keeps today's behaviour; an item can opt in", async ({ page }) => {
  await page.goto(`${server.url}`);
  await page.evaluate(items => (window as unknown as Fixture).mountFactory({}, items), [
    ...SHAPE_ITEMS,
    { id: "optin", label: "Opt in", selectable: true, expandOnActive: true, items: [{ id: "optin-child", label: "Child" }] },
  ]);
  const clicked = await page.evaluate(() => (window as unknown as Fixture).clickHeader("shape"));
  assert.equal(clicked.expanded, "false", "default drawer keeps the header click collapsed");
  assert.equal(clicked.active, "shape");
  assert.deepEqual(clicked.events, []);
  const valued = await page.evaluate(() => (window as unknown as Fixture).setValueFactory("shape"));
  assert.equal(valued.expanded, "false", "default drawer keeps value selection collapsed");
  assert.deepEqual(valued.events, []);

  const optin = await page.evaluate(() => (window as unknown as Fixture).clickHeader("optin"));
  assert.equal(optin.expanded, "true", "an item's expandOnActive: true opts in");
  assert.equal(optin.events.at(-1)?.type, "expand");
});

test("element: expand-on-active attribute and item override drive click and value", async ({ page }) => {
  await page.goto(`${server.url}`);
  await page.evaluate(markup => (window as unknown as Fixture).mountElement(
    { open: "", value: "inbox", "expand-on-active": "" }, markup,
  ), ELEMENT_MARKUP);
  const clicked = await page.evaluate(() => (window as unknown as Fixture).clickHeader("shape"));
  assert.deepEqual(clicked, {
    expanded: "true", inert: false, headerExpanded: true, active: "shape",
    events: [{ type: "expand", value: "shape", expanded: true, origin: null }],
  }, "element click expands in the same frame and dispatches expand");
  const collapsed = await page.evaluate(() => (window as unknown as Fixture).clickToggle("shape"));
  assert.equal(collapsed.expanded, "false");
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const stayedElement = await page.evaluate(() => (window as unknown as Fixture).snapshot("shape"));
  assert.equal(stayedElement.expanded, "false", "an element hand collapse stays collapsed");
  assert.equal(stayedElement.active, "shape");
  await page.evaluate(() => (window as unknown as Fixture).setValueElement("inbox", "shape"));
  await page.evaluate(() => (window as unknown as Fixture).clearEvents());
  const valued = await page.evaluate(() => (window as unknown as Fixture).setValueElement("shape"));
  assert.deepEqual(valued, {
    expanded: "true", inert: false, headerExpanded: true, active: "shape",
    events: [],
  }, "element value property expands in the same frame; programmatic model changes stay silent");
  await page.evaluate(() => (window as unknown as Fixture).clearEvents());
  const override = await page.evaluate(() => (window as unknown as Fixture).clickHeader("optout"));
  assert.equal(override.expanded, "false", "item expand-on-active=\"false\" overrides the drawer attribute");
  assert.deepEqual(override.events, []);

  await page.evaluate(markup => (window as unknown as Fixture).mountElement(
    { open: "", value: "inbox" }, markup,
  ), ELEMENT_MARKUP.replace(
    'value="shape" href="#shape"', 'value="shape" href="#shape" expand-on-active=""',
  ));
  const optin = await page.evaluate(() => (window as unknown as Fixture).clickHeader("shape"));
  assert.equal(optin.expanded, "true", "item expand-on-active opts in under a default drawer");
  assert.equal(optin.events.at(-1)?.type, "expand");
});
