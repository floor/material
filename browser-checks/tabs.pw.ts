// Tabs laid out in a real browser.
//
// `.mtrl-tabs` is `flex-direction: column` so that a scroll container
// sits above the divider. Without `scrollable` the component builds no scroll
// container and the tab buttons are direct children of the root, so they
// inherited that column and **stacked vertically** — while the rule right
// beside it gave them `flex: 1` with the comment "Compose divides the row
// evenly", which was dividing the height instead.
//
// Nothing could catch it. `bun test` runs in JSDOM, which has no stylesheet,
// so every tabs test passed with the component rendering as a vertical list.
// `consumer:check` renders a button and a text field only. This is the
// component's first browser check, and it exists because a layout bug needs a
// layout engine.
//
// Measured before the fix, at 600px with three tabs:
//   scrollable=false  flexDirection=column  tops=[0,17,34]  lefts=[0,0,0]
//   scrollable=true   flexDirection=column  tops=[0,0,0]    lefts=[52,142,232]
//
// A badge given in a tab's config also has a section here. `createTab` called
// `setBadge` before the tab's button was appended to the list, and
// `withAttachment` wraps only a parented target — so the badge component
// existed (its value read back fine) while the DOM held none of it. Measured
// on main, the factory's config and `<m-tab badge>` mounts held zero elements
// whose class contains "badge", shadow roots included; only a `setBadge` call
// made after the tab was placed attached.
//
//   bun run scripts/check-tabs.ts

import assert from "node:assert/strict";

import { settle } from "../scripts/browser-settle";
import { tabsResponsive } from "../src/components/tabs/responsive";
import { checkTabsSSRName } from "../scripts/check-tabs-ssr-name";
import { engines, test, type BrowserContext } from "./fixtures";

engines("chromium");

// The icon an <m-tab icon> declares, for the element page that starts stacked.
const elementIcon = '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M3 3h18v18H3z"/></svg>';

let js: string;
let elementJs: string;
let responsiveJs: string;
let server: ReturnType<typeof Bun.serve>;
test.beforeAll(async () => {
await checkTabsSSRName();

const bundle = await Bun.build({
  entrypoints: ["src/components/tabs/index.ts"],
  target: "browser",
  minify: false,
});
assert(bundle.success, String(bundle.logs));
js = await bundle.outputs[0].text();

// The element route. The tabs live in the host's shadow root, whose sheets
// are the build's compiled scss, so this bundle takes the css from dist and
// the element from src.
const elementBundle = await Bun.build({
  entrypoints: ["scripts/fixtures/tabs-element.ts"],
  target: "browser",
  minify: false,
});
assert(elementBundle.success, String(elementBundle.logs));
elementJs = await elementBundle.outputs[0].text();

// The plugin the responsive option is built from, in its own entry: this is
// what a page that wants the behaviour imports, and what a page that does not
// never loads. It is built alone so the check holds exactly that entry.
const responsiveBundle = await Bun.build({
  entrypoints: ["src/components/tabs/responsive.ts"],
  target: "browser",
  minify: false,
});
assert(responsiveBundle.success, String(responsiveBundle.logs));
responsiveJs = await responsiveBundle.outputs[0].text();

server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/tabs.js")
      return new Response(js, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/tabs-element.js")
      return new Response(elementJs, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/tabs-responsive.js")
      return new Response(responsiveJs, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/styles.css") return new Response(Bun.file("dist/styles.css"));
    if (path === "/responsive") {
      // A 400px page: below the 600px small breakpoint. mountResponsive reports
      // what the group carries while createTabs builds it, before it is in the
      // document, then inserts it in the same task.
      return new Response(
        `<!doctype html><html><head><link rel="stylesheet" href="/styles.css">
<style>body{margin:0}main{width:400px}</style></head><body><main id="host"></main>
<script type="module">import createTabs from '/tabs.js';
import { tabsResponsive } from '/tabs-responsive.js';
const ICON = '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M3 3h18v18H3z"/></svg>';
window.mountResponsive = (config) => {
  window.tr?.destroy?.();
  const tabs = createTabs({ tabs: [
    { text: 'Flights', value: 'f', icon: ICON, state: 'active' },
    { text: 'Trips', value: 't', icon: ICON },
  ], responsive: tabsResponsive(config) });
  const layouts = (tab) => ['icon-only', 'text-only', 'icon-and-text']
    .filter((name) => tab.element.classList.contains('mtrl-tab--' + name));
  const before = {
    small: tabs.element.classList.contains('mtrl-tabs--responsive-small'),
    layouts: tabs.getTabs().map(layouts),
  };
  document.getElementById('host').append(tabs.element);
  window.tr = tabs;
  return before;
};</script></body></html>`,
        { headers: { "Content-Type": "text/html" } }
      );
    }
    if (path === "/element" || path === "/element-icon") {
      // ?dir=html puts rtl on the document, ?dir=container on the container the
      // element sits in: ordinary ways a page gives <m-tabs> its direction.
      const query = new URL(request.url).searchParams;
      const dir = query.get("dir");
      const icon = path === "/element-icon" || query.has("icon");
      return new Response(
        `<!doctype html><html${dir === "html" ? ' dir="rtl"' : ""}><head><link rel="stylesheet" href="/styles.css">
<style>body{margin:0}main{width:600px}m-tabs{display:block}</style></head><body><main id="host"${dir === "container" ? ' dir="rtl"' : ""}>
<m-tabs value="f"><m-tab value="f">Flights</m-tab><m-tab value="t" badge="8"${icon ? ` icon='${elementIcon}'` : ""}>Trips</m-tab>
<m-tab value="h">Hotels</m-tab></m-tabs>
<script type="module" src="/tabs-element.js"></script></body></html>`,
        { headers: { "Content-Type": "text/html" } }
      );
    }
    return new Response(
      `<!doctype html><html><head><link rel="stylesheet" href="/styles.css">
<style>body{margin:0}main{width:600px}</style></head><body><main id="host"></main>
<script type="module">import createTabs from '/tabs.js';
window.mount = (config) => {
  window.t?.destroy?.();
  window.t = createTabs({ tabs: [
    { text: 'Flights', value: 'f', state: 'active' },
    { text: 'Trips', value: 't' },
    { text: 'Hotels', value: 'h' },
  ], ...config });
  document.getElementById('host').append(window.t.element);
};</script></body></html>`,
      { headers: { "Content-Type": "text/html" } }
    );
  },
});
});
test.afterAll(() => { server.stop(); });

type Box = { l: number; r: number; t: number; b: number };
type Measured = {
  text: string; onTab: string | null; visible: boolean; widths: number[];
  badge: Box; tab: Box | null; anchor: (Box & { kind: string }) | null; kids: number;
};

type Geometry = {
  direction: string;
  tops: number[];
  lefts: number[];
  widths: number[];
  dividerPosition: string;
  indicatorPosition: string;
};

test("tabs", async ({ launch }) => {
const browser = await launch() as BrowserContext;
let checks = 0;

  const page = await browser.browser()!.newPage({ viewport: { width: 900, height: 600 } });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.port}`);
  await page.waitForFunction(() => !!(window as unknown as { mount?: unknown }).mount);

  const measure = async (scrollable: boolean, dir: "ltr" | "rtl"): Promise<Geometry> => {
    await page.evaluate(
      ({ scrollable, dir }) => {
        document.documentElement.dir = dir;
        (window as unknown as { mount: (c: unknown) => void }).mount({ scrollable });
      },
      { scrollable, dir }
    );
    await settle(page);
    return page.evaluate(() => {
      const root = document.querySelector(".mtrl-tabs") as HTMLElement;
      const tabs = [...root.querySelectorAll('[role="tab"]')] as HTMLElement[];
      const at = (selector: string) => {
        const el = root.querySelector(selector) as HTMLElement | null;
        return el ? getComputedStyle(el).position : "absent";
      };
      return {
        direction: getComputedStyle(root).flexDirection,
        tops: tabs.map((t) => Math.round(t.getBoundingClientRect().top)),
        lefts: tabs.map((t) => Math.round(t.getBoundingClientRect().left)),
        widths: tabs.map((t) => Math.round(t.getBoundingClientRect().width)),
        dividerPosition: at(".mtrl-tabs__divider"),
        indicatorPosition: at(".mtrl-tabs__indicator"),
      };
    });
  };

  for (const dir of ["ltr", "rtl"] as const) {
    // Fixed: the tabs are direct children of the root and must sit in a row,
    // dividing the container evenly.
    const fixed = await measure(false, dir);
    assert.equal(fixed.direction, "row", `fixed tabs, ${dir}: container is ${fixed.direction}`);
    assert.equal(
      new Set(fixed.tops).size,
      1,
      `fixed tabs, ${dir}: not on one row, tops ${fixed.tops}`
    );
    assert.equal(
      new Set(fixed.lefts).size,
      3,
      `fixed tabs, ${dir}: overlapping, lefts ${fixed.lefts}`
    );
    // flex: 1 over a 600px container, three tabs. The comment in the
    // stylesheet says Compose divides the row evenly; this is that.
    for (const width of fixed.widths) {
      assert.ok(
        Math.abs(width - 200) <= 1,
        `fixed tabs, ${dir}: uneven division, widths ${fixed.widths}`
      );
    }
    checks += 4;

    // Scrollable: the tabs live inside the scroll container, so the root keeps
    // its column direction and the tabs are still a row.
    const scrollable = await measure(true, dir);
    assert.equal(
      scrollable.direction,
      "column",
      `scrollable tabs, ${dir}: container is ${scrollable.direction}`
    );
    assert.equal(
      new Set(scrollable.tops).size,
      1,
      `scrollable tabs, ${dir}: not on one row, tops ${scrollable.tops}`
    );
    checks += 2;

    // The reason the root can change direction at all: neither of these is in
    // flow, so neither depends on it.
    assert.equal(fixed.dividerPosition, "absolute", `divider, ${dir}`);
    if (fixed.indicatorPosition !== "absent") {
      assert.equal(fixed.indicatorPosition, "absolute", `indicator, ${dir}`);
    }
    checks += 2;
  }

  // The painted indicator, the stacked icon and the interaction states,
  // against m3.material.io tabs specs.
  await page.evaluate(() => { document.documentElement.dir = "ltr"; });
  await page.emulateMedia({ reducedMotion: "reduce" });
  type Painted = {
    tab: DOMRectLike;
    label: DOMRectLike;
    icon: DOMRectLike | null;
    indicator: DOMRectLike & { radius: string };
    root: DOMRectLike;
    containerColour: string;
    labelLineHeight: string;
  };
  type DOMRectLike = { left: number; width: number; bottom: number };
  const paint = async (config: Record<string, unknown>): Promise<Painted> => {
    await page.evaluate((c) => (window as unknown as { mount: (c: unknown) => void }).mount(c), config);
    await settle(page);
    return page.evaluate(() => {
      const box = (el: Element | null) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { left: r.left, width: r.width, bottom: r.bottom };
      };
      const root = document.querySelector(".mtrl-tabs")!;
      const tab = root.querySelector('[role="tab"]')!;
      const indicator = root.querySelector(".mtrl-tabs__indicator")!;
      const label = tab.querySelector(".mtrl-button__text")!;
      return {
        root: box(root)!, tab: box(tab)!, label: box(label)!,
        icon: box(tab.querySelector(".mtrl-button__icon")),
        indicator: { ...box(indicator)!, radius: getComputedStyle(indicator).borderRadius },
        containerColour: getComputedStyle(root).backgroundColor,
        labelLineHeight: getComputedStyle(label).lineHeight,
      };
    });
  };
  const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) <= 0.5, `${what}: ${a} against ${b}`);
  const primary = await paint({ variant: "primary", scrollable: false });
  near(primary.indicator.width, primary.label.width - 4, "primary indicator: the label's width, inset 2dp on each side");
  near(primary.indicator.left, primary.label.left + 2, "primary indicator: centred under the label");
  near(primary.indicator.bottom, primary.root.bottom, "primary indicator: on the row's bottom edge, over the divider");
  assert.equal(primary.indicator.radius, "3px 3px 0px 0px", "primary indicator: shape 3, 3, 0, 0");
  const secondary = await paint({ variant: "secondary", scrollable: false });
  near(secondary.indicator.width, secondary.tab.width, "secondary indicator: the tab's full width");
  assert.equal(await page.locator(".mtrl-tabs__indicator").evaluate((el) => el.getBoundingClientRect().height), 2, "secondary indicator: 2dp");
  const surface = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--mtrl-sys-color-surface)";
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });
  assert.deepEqual(
    [primary, secondary].map(({ containerColour, labelLineHeight }) => ({ containerColour, labelLineHeight })),
    [
      { containerColour: surface, labelLineHeight: "20px" },
      { containerColour: surface, labelLineHeight: "20px" },
    ],
    "primary and secondary tabs use Surface and the TitleSmall label line height",
  );
  await page.locator("#host").evaluate((host) => {
    host.style.setProperty("--mtrl-tabs-container-color", "transparent");
    host.style.setProperty("--mtrl-tabs-label-line-height", "1.2");
  });
  const legacy = await paint({ variant: "primary", scrollable: false });
  assert.deepEqual(
    { containerColour: legacy.containerColour, labelLineHeight: legacy.labelLineHeight },
    { containerColour: "rgba(0, 0, 0, 0)", labelLineHeight: "16.8px" },
    "tabs can keep their transparent container and previous label line height",
  );
  await page.locator("#host").evaluate((host) => {
    host.style.removeProperty("--mtrl-tabs-container-color");
    host.style.removeProperty("--mtrl-tabs-label-line-height");
  });
  checks += 2;

  const icon = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h16v16H4z"/></svg>';
  const stacked = await paint({ scrollable: false, tabs: [{ text: "Flights", value: "f", state: "active", icon }, { text: "Trips", value: "t", icon }] });
  near(stacked.icon!.left + stacked.icon!.width / 2, stacked.tab.left + stacked.tab.width / 2, "stacked tab: the icon centred");
  checks += 8;

  // Inactive tab states: label and layer on-surface on hover; the press is primary,
  // drawn by the ripple; the focus ring is 3dp secondary, inward.
  await paint({ variant: "primary", scrollable: false });
  const colours = await page.evaluate(() => {
    const probe = document.createElement("div");
    document.body.append(probe);
    const role = (name: string) => { probe.style.color = `var(--mtrl-sys-color-${name})`; return getComputedStyle(probe).color; };
    const result = { onSurface: role("on-surface"), primary: role("primary"), secondary: role("secondary") };
    probe.remove();
    return result;
  });
  const inactive = page.locator('[role="tab"]').nth(1);
  const where = (await inactive.boundingBox())!;
  await page.mouse.move(where.x + 20, where.y + 20);
  // The colour fades in; sample it once settled.
  await inactive.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  assert.equal(await inactive.evaluate((el) => getComputedStyle(el).color), colours.onSurface, "hovered inactive tab: on-surface label");
  await page.mouse.down();
  assert.equal(await inactive.locator(".mtrl-ripple-wave").first().evaluate((el) => getComputedStyle(el).backgroundColor), colours.primary, "pressed inactive tab: a primary ripple");
  await page.mouse.up();
  await page.mouse.move(0, 500);
  // From a button before the row into its one tab stop, by keyboard, so
  // :focus-visible applies.
  await page.evaluate(() => {
    const before = document.createElement("button");
    before.id = "before-tabs";
    document.getElementById("host")!.before(before);
    before.focus();
  });
  await page.keyboard.press("Tab");
  await page.evaluate(() => Promise.all(document.activeElement!.getAnimations().map((a) => a.finished)));
  const ring = await page.evaluate(() => { const c = getComputedStyle(document.activeElement!); return `${c.outlineWidth} ${c.outlineStyle} ${c.outlineColor} ${c.outlineOffset}`; });
  assert.equal(ring, `3px solid ${colours.secondary} -3px`, "focused tab: a 3dp secondary ring drawn inward");
  checks += 3;

  // A tab value is data, so quotes in its id must not enter a CSS selector.
  // The id is derived, a"b -> tabx-special-a_22_b, with no character
  // an id reference cannot carry.
  const quotedValue = await page.evaluate(() => {
    const value = 'a"b';
    const panel = document.createElement("div");
    panel.id = "quoted-tab-panel";
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", "tabx-special-a_22_b");
    document.body.append(panel);
    (window as unknown as { mount: (c: unknown) => void }).mount({
      groupId: "special",
      tabs: [
        { text: "Other", value: "other" },
        { text: "Quoted", value, state: "active" },
      ],
    });
    const tab = document.getElementById("tabx-special-a_22_b")!;
    return {
      id: tab.id,
      selected: tab.getAttribute("aria-selected"),
      controls: tab.getAttribute("aria-controls"),
      visible: !panel.hasAttribute("hidden"),
    };
  });
  assert.deepEqual(quotedValue, {
    id: "tabx-special-a_22_b", selected: "true", controls: "quoted-tab-panel", visible: true,
  }, "quoted tab value links to its selected panel");
  checks++;

  // A badge from a tab's config: on the tab it was declared on, with its
  // value, visible. Measured on every mount before anything is asserted, so
  // one failing run records all of them.
  await page.evaluate(() => { document.documentElement.dir = "ltr"; });
  // Run in the page: every badge under `root` (shadow roots included), with the
  // tab it is on, its anchor (the icon, else the label), and the widths of the
  // row's tabs. The tab is the badge's ancestor, or, when the wrapper sits
  // outside the button, the button inside the wrapper.
  const measureBadges = `(root) => {
    const r = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
    const out = [];
    const walk = (node) => {
      for (const badge of node.querySelectorAll(".mtrl-badge")) {
        const wrapper = badge.closest(".mtrl-badge__wrapper");
        const tab = badge.closest('[role="tab"]') ?? wrapper?.querySelector('[role="tab"]');
        const icon = tab?.querySelector(".mtrl-button__icon");
        const label = tab?.querySelector(".mtrl-button__text");
        const row = tab?.closest(".mtrl-tabs");
        out.push({
          text: badge.textContent.trim(),
          onTab: label?.textContent.trim() ?? tab?.getAttribute("aria-label") ?? null,
          visible: getComputedStyle(badge).display !== "none",
          widths: [...(row?.querySelectorAll('[role="tab"]') ?? [])].map((t) => Math.round(t.getBoundingClientRect().width)),
          badge: r(badge),
          tab: tab ? r(tab) : null,
          anchor: icon ? { kind: "icon", ...r(icon) } : label ? { kind: "label", ...r(label) } : null,
          kids: wrapper ? wrapper.children.length : 0,
        });
      }
      for (const el of node.querySelectorAll("*")) if (el.shadowRoot) walk(el.shadowRoot);
    };
    walk(root);
    return out;
  }`;

  const badgeMount = { scrollable: false, tabs: [
    { text: "Flights", value: "f", state: "active" },
    { text: "Trips", value: "t", badge: 8 },
    { text: "Hotels", value: "h" },
  ] };
  await page.evaluate((c) => (window as unknown as { mount: (c: unknown) => void }).mount(c), badgeMount);
  await settle(page);
  const badgeOf = async () => {
    const all = await page.evaluate(`(${measureBadges})(document)`) as Measured[];
    return { badgeCount: all.length, ...(all[0] ?? { text: null, onTab: null, visible: false, widths: [] as number[], badge: null, tab: null, anchor: null, kids: 0 }) };
  };
  const fromConfig = await badgeOf();

  // setBadge after creation, against a target already in the list. This one
  // attached before the fix and must keep doing so.
  await page.evaluate(() => {
    (window as unknown as { mount: (c: unknown) => void }).mount({ scrollable: false });
    const tabs = (window as unknown as { t: { getTabs: () => Array<{ setBadge: (v: number) => unknown }> } }).t.getTabs();
    tabs[2].setBadge(3);
  });
  await settle(page);
  const afterCreation = await badgeOf();

  // The element route: `<m-tab badge="8">` reads the badge into the same
  // factory's config, but the tabs live in the host's shadow root — counted
  // deep, shadow roots included, as the reported defect was counted.
  const elementPage = await browser.browser()!.newPage({ viewport: { width: 900, height: 600 } });
  const elementErrors: string[] = [];
  elementPage.on("pageerror", (error) => elementErrors.push(error.message));
  await elementPage.goto(`http://127.0.0.1:${server.port}/element`);
  await elementPage.waitForFunction(() =>
    !!(window as unknown as { tabsElementReady?: boolean }).tabsElementReady &&
    !!(document.querySelector("m-tabs") as HTMLElement | null)?.shadowRoot?.querySelector(".mtrl-tabs"));
  await settle(elementPage);
  const elementTabs = elementPage.locator("m-tabs .mtrl-tabs");
  const elementLabel = elementTabs.locator(".mtrl-button__text").first();
  assert.equal(await elementTabs.evaluate(el => getComputedStyle(el).backgroundColor), surface, "element tabs use Surface");
  assert.equal(await elementLabel.evaluate(el => getComputedStyle(el).lineHeight), "20px", "element labels use TitleSmall line height");
  await elementPage.locator("m-tabs").evaluate(host => {
    host.style.setProperty("--mtrl-tabs-container-color", "transparent");
    host.style.setProperty("--mtrl-tabs-label-line-height", "1.2");
  });
  assert.equal(await elementTabs.evaluate(el => getComputedStyle(el).backgroundColor), "rgba(0, 0, 0, 0)", "element tabs can keep a transparent container");
  assert.equal(await elementLabel.evaluate(el => getComputedStyle(el).lineHeight), "16.8px", "element tabs can keep the previous label line height");
  checks += 4;
  const fromElement = await elementPage.evaluate(`(${measureBadges})(document)`) as Measured[];
  await elementPage.evaluate((icon) => document.querySelector('m-tab[value="t"]')!.setAttribute("icon", icon), elementIcon);
  await settle(elementPage);
  const elementIconAdded = (await elementPage.evaluate(`(${measureBadges})(document)`) as Measured[])[0];
  await elementPage.close();

  // A stacked icon tab and a scrollable row, measured the same way.
  const svg = '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M3 3h18v18H3z"/></svg>';
  await page.evaluate((c) => (window as unknown as { mount: (c: unknown) => void }).mount(c), { scrollable: false, tabs: [
    { text: "Flights", value: "f", icon: svg, state: "active" },
    { text: "Trips", value: "t", icon: svg, badge: 8 },
    { text: "Hotels", value: "h", icon: svg },
  ] });
  await settle(page);
  const stackedBadge = await badgeOf();
  await page.evaluate((c) => (window as unknown as { mount: (c: unknown) => void }).mount(c), { scrollable: true, tabs: [
    { text: "Flights", value: "f", state: "active" },
    { text: "Trips", value: "t", badge: 8 },
    { text: "Hotels", value: "h" },
  ] });
  await settle(page);
  const scrollingBadge = await badgeOf();

  // Right-to-left: the same two rows, the badge on the mirrored side.
  type Win = { mount: (c: unknown) => void; t: { getTabs: () => Array<{ setIcon: (v: string) => unknown }> } };
  const stackedMount = { scrollable: false, tabs: [
    { text: "Flights", value: "f", icon: svg, state: "active" },
    { text: "Trips", value: "t", icon: svg, badge: 8 },
    { text: "Hotels", value: "h", icon: svg },
  ] };
  const mountIn = (c: unknown) => page.evaluate((c) => (window as unknown as Win).mount(c), c);
  await page.evaluate(() => { document.documentElement.dir = "rtl"; });
  await mountIn(badgeMount);
  await settle(page);
  const rtlInline = await badgeOf();
  await mountIn(stackedMount);
  await settle(page);
  const rtlStacked = await badgeOf();
  await page.evaluate(() => { document.documentElement.dir = "ltr"; });

  // The anchor follows the tab's icon: the badge was placed on the icon or the
  // label when it was created, and the tab can lose or gain its icon after.
  await mountIn(stackedMount);
  await settle(page);
  await page.evaluate(() => (window as unknown as Win).t.getTabs()[1].setIcon(""));
  await settle(page);
  const iconRemoved = await badgeOf();
  await mountIn(badgeMount);
  await settle(page);
  await page.evaluate((icon) => (window as unknown as Win).t.getTabs()[1].setIcon(icon), svg);
  await settle(page);
  const iconAdded = await badgeOf();

  const iconElementPage = await browser.browser()!.newPage({ viewport: { width: 900, height: 600 } });
  iconElementPage.on("pageerror", (error) => elementErrors.push(error.message));
  await iconElementPage.goto(`http://127.0.0.1:${server.port}/element-icon`);
  await iconElementPage.waitForFunction(() =>
    !!(window as unknown as { tabsElementReady?: boolean }).tabsElementReady &&
    !!(document.querySelector("m-tabs") as HTMLElement | null)?.shadowRoot?.querySelector(".mtrl-tabs"));
  await settle(iconElementPage);
  const elementStacked = (await iconElementPage.evaluate(`(${measureBadges})(document)`) as Measured[])[0];
  await iconElementPage.evaluate(() => document.querySelector('m-tab[value="t"]')!.removeAttribute("icon"));
  await settle(iconElementPage);
  const elementIconRemoved = (await iconElementPage.evaluate(`(${measureBadges})(document)`) as Measured[])[0];
  await iconElementPage.close();

  // <m-tabs> takes its direction from the page, not from an attribute of its
  // own: rtl on the document, or on the container it sits in. The element's tabs
  // live in a shadow root, which a `dir` outside it does not reach by selector.
  const elementRtl: Array<{ name: string; direction: string; expected: "ltr" | "rtl"; m: Measured | undefined }> = [];
  for (const where of ["html", "container"]) {
    for (const stackedRow of [false, true]) {
      const rtlPage = await browser.browser()!.newPage({ viewport: { width: 900, height: 600 } });
      rtlPage.on("pageerror", (error) => elementErrors.push(error.message));
      await rtlPage.goto(`http://127.0.0.1:${server.port}/element?dir=${where}${stackedRow ? "&icon" : ""}`);
      await rtlPage.waitForFunction(() =>
        !!(window as unknown as { tabsElementReady?: boolean }).tabsElementReady &&
        !!(document.querySelector("m-tabs") as HTMLElement | null)?.shadowRoot?.querySelector(".mtrl-tabs"));
      // No resize or rebuild: native host directionality also follows live dir changes.
      for (const [step, dir] of (["rtl", "ltr", "rtl"] as const).entries()) {
        await rtlPage.evaluate(({ where, dir }) => {
          (where === "html" ? document.documentElement : document.querySelector("main")!).setAttribute("dir", dir);
        }, { where, dir });
        await settle(rtlPage);
        elementRtl.push({
          name: `<m-tabs> under ${where} dir=${dir} step ${step}, ${stackedRow ? "stacked" : "inline"}`,
          direction: await rtlPage.evaluate(() => getComputedStyle(document.querySelector("m-tabs")!).direction),
          expected: dir,
          m: (await rtlPage.evaluate(`(${measureBadges})(document)`) as Measured[])[0],
        });
      }
      await rtlPage.close();
    }
  }
  console.log(`widths, badge on Trips: fixed ${JSON.stringify(fromConfig.widths)}, fixed stacked icon ${JSON.stringify(stackedBadge.widths)}, scrollable ${JSON.stringify(scrollingBadge.widths)}, element ${JSON.stringify(fromElement[0]?.widths)}`);
  console.log(`stacked icon: widths ${JSON.stringify(stackedBadge.widths)} anchor ${stackedBadge.anchor?.kind}; scrollable: widths ${JSON.stringify(scrollingBadge.widths)} anchor ${scrollingBadge.anchor?.kind}`);
  const place = (badge: { onTab: string | null; text: string | null }): string =>
    `on "${badge.onTab ?? "no tab"}" (${JSON.stringify(badge.text)})`;
  console.log(
    `badges measured: config ${fromConfig.badgeCount} ${place(fromConfig)} widths ${JSON.stringify(fromConfig.widths)}, ` +
    `setBadge later ${afterCreation.badgeCount} ${place(afterCreation)}, ` +
    `element ${fromElement.length} ${place(fromElement[0] ?? { onTab: null, text: null })} widths ${JSON.stringify(fromElement[0]?.widths)}`
  );

  assert.equal(fromConfig.badgeCount, 1, `config badge: ${fromConfig.badgeCount} badges in the DOM, want 1`);
  assert.equal(fromConfig.text, "8", "config badge: the label it was given");
  assert.equal(fromConfig.onTab, "Trips", "config badge: on the tab it was declared on");
  assert.ok(fromConfig.visible, "config badge: visible");
  checks += 4;
  const even = (label: string, widths: number[]): void => {
    assert.ok(widths.length === 3 && widths.every((w) => Math.abs(w - widths[0]) <= 1),
      `${label}: every tab in the fixed row has the same width, widths ${JSON.stringify(widths)}`);
    checks++;
  };
  even("config badge", fromConfig.widths);
  // The element builds a scrollable row (no attribute for the fixed form), whose tabs are
  // sized by content, so only the fixed factory row is held to equal widths.
  // Where the badge sits on its tab, as the tabs specs give it: inside the
  // tab, on the label with 4dp between them, or on the stacked icon.
  const sits = (label: string, m: { badge: Box | null; tab: Box | null; anchor: (Box & { kind: string }) | null; kids: number }, kind: string, dir: "ltr" | "rtl" = "ltr"): void => {
    assert.ok(m.badge && m.tab && m.anchor, `${label}: badge, tab and anchor present`);
    const { badge, tab, anchor } = m as { badge: Box; tab: Box; anchor: Box & { kind: string } };
    assert.equal(anchor.kind, kind, `${label}: anchored on the ${kind}`);
    assert.equal(m.kids, 2, `${label}: the badge's wrapper holds the ${kind} and the badge, holds ${m.kids} children`);
    assert.ok(badge.l >= tab.l - 1 && badge.r <= tab.r + 1 && badge.t >= tab.t - 1 && badge.b <= tab.b + 1,
      `${label}: badge inside its tab, badge ${JSON.stringify(badge)} tab ${JSON.stringify(tab)}`);
    // Measured from the anchor's inline end: its right edge in LTR, its left in RTL.
    if (kind === "label") {
      const gap = dir === "ltr" ? badge.l - anchor.r : anchor.l - badge.r;
      assert.ok(Math.abs(gap - 4) <= 1, `${label}, ${dir}: 4dp between the label and the badge, got ${gap}`);
    } else {
      const overlap = dir === "ltr" ? anchor.r - badge.l : badge.r - anchor.l;
      assert.ok(Math.abs(overlap - 6) <= 1, `${label}, ${dir}: 6dp overlap at the icon's inline-end corner, got ${overlap}`);
      assert.ok(badge.l < anchor.r && badge.r > anchor.l && badge.t < anchor.b && badge.b > anchor.t,
        `${label}: badge overlaps the icon, badge ${JSON.stringify(badge)} icon ${JSON.stringify(anchor)}`);
    }
    checks += 4;
  };
  sits("config badge", fromConfig, "label");
  sits("element badge", fromElement[0] as Measured, "label");

  even("stacked icon badge", stackedBadge.widths);
  sits("stacked icon badge", stackedBadge, "icon");
  sits("scrollable badge", scrollingBadge, "label");
  // The new rows: each recorded, so one failing run lists every one.
  const failures: string[] = [];
  const soft = (what: string, run: () => void): void => {
    try { run(); } catch (error) { failures.push(`${what}: ${(error as Error).message.split("\n")[0]}`); }
  };
  soft("RTL inline", () => sits("RTL inline badge", rtlInline, "label", "rtl"));
  soft("RTL stacked", () => sits("RTL stacked badge", rtlStacked, "icon", "rtl"));
  soft("RTL widths", () => even("RTL badge", rtlInline.widths));
  soft("icon removed by setIcon", () => sits("setIcon(\"\") on a stacked badged tab", iconRemoved, "label"));
  soft("icon added by setIcon", () => sits("setIcon(svg) on a text-only badged tab", iconAdded, "icon"));
  soft("icon attribute removed", () => sits("m-tab icon attribute removed", elementIconRemoved as Measured, "label"));
  soft("icon attribute added", () => sits("m-tab icon attribute added", elementIconAdded as Measured, "icon"));
  soft("element starts stacked", () => sits("m-tab icon attribute at the start", elementStacked as Measured, "icon"));
  for (const { name, direction, expected, m } of elementRtl) {
    soft(name, () => {
      assert.equal(direction, expected, `${name}: computed direction`);
      sits(name, m as Measured, name.endsWith("stacked") ? "icon" : "label", expected);
    });
  }
  console.log(`<m-tabs> RTL: ${elementRtl.map(({ name, m }) => `${name} badge ${JSON.stringify(m?.badge)} anchor ${JSON.stringify(m?.anchor)}`).join("; ")}`);
  console.log(`RTL: inline ${JSON.stringify(rtlInline.badge)} label ${JSON.stringify(rtlInline.anchor)}; stacked ${JSON.stringify(rtlStacked.badge)} icon ${JSON.stringify(rtlStacked.anchor)}`);
  console.log(`anchors: icon removed ${iconRemoved.anchor?.kind}/${iconRemoved.kids} kids, icon added ${iconAdded.anchor?.kind}/${iconAdded.kids} kids, attribute removed ${elementIconRemoved?.anchor?.kind}/${elementIconRemoved?.kids} kids, attribute added ${elementIconAdded?.anchor?.kind}/${elementIconAdded?.kids} kids`);
  assert.deepEqual(failures, [], `${failures.length} badge rows failed:\n  ${failures.join("\n  ")}`);
  assert.equal(afterCreation.badgeCount, 1, `setBadge after creation: ${afterCreation.badgeCount} badges in the DOM, want 1`);
  assert.equal(afterCreation.text, "3", "setBadge after creation: the label it was given");
  assert.equal(afterCreation.onTab, "Hotels", "setBadge after creation: on the tab it was set on");
  checks += 3;
  assert.equal(fromElement.length, 1, `element badge: ${fromElement.length} badges, shadow roots included, want 1`);
  assert.equal(fromElement[0]?.text, "8", "element badge: the label its attribute gave");
  assert.equal(fromElement[0]?.onTab, "Trips", "element badge: on the tab that carries the attribute");
  assert.ok(fromElement[0]?.visible, "element badge: visible");
  checks += 4;

  // A badged tab's name carries the badge, read after the label. m3's badge
  // accessibility page: "The accessibility label for a badge item will be read
  // after its navigation destination. Any numerical badges will have their
  // number read." The badge is a role="status" live region, and Chromium
  // leaves live-region text out of an ancestor's computed name — measured on
  // main, this tab said only "Trips" — so the tab names itself from its parts.
  // Read through Chromium's own tree, not a recomputation of our own.
  type AxNode = { role?: { value?: string }; name?: { value?: string } };
  const namesOf = async (p: typeof page): Promise<string[]> => {
    const cdp = await p.context().newCDPSession(p);
    const tree = (await cdp.send("Accessibility.getFullAXTree")) as { nodes: AxNode[] };
    await cdp.detach();
    return tree.nodes.filter((n) => n.role?.value === "tab").map((n) => n.name?.value ?? "");
  };
  type NameWin = {
    mount: (c: unknown) => void;
    t: { getTabs: () => Array<{ setBadge: (v: number) => unknown; hideBadge: () => unknown; showBadge: () => unknown; setText: (v: string) => unknown }> };
  };
  const mountNames = (c: unknown) => page.evaluate((c) => (window as unknown as NameWin).mount(c), c);

  await page.evaluate(() => { document.documentElement.dir = "ltr"; });
  await mountNames({ scrollable: false, tabs: [
    { text: "Flights", value: "f", state: "active" },
    { text: "Trips", value: "t", badge: 8 },
    { text: "Hotels", value: "h" },
  ] });
  await settle(page);
  assert.deepEqual(await namesOf(page), ["Flights", "Trips, 8", "Hotels"],
    "a badge given in the config: its number read after the tab's label");
  checks++;

  await page.evaluate(() => {
    (window as unknown as NameWin).mount({ scrollable: false });
    (window as unknown as NameWin).t.getTabs()[2].setBadge(3);
  });
  await settle(page);
  assert.deepEqual(await namesOf(page), ["Flights", "Trips", "Hotels, 3"],
    "setBadge after creation: the tab it was set on carries the count");
  await page.evaluate(() => (window as unknown as NameWin).t.getTabs()[2].setBadge(5));
  await settle(page);
  assert.deepEqual(await namesOf(page), ["Flights", "Trips", "Hotels, 5"],
    "setBadge update: the name follows the new count");
  await page.evaluate(() => (window as unknown as NameWin).t.getTabs()[2].hideBadge());
  await settle(page);
  assert.deepEqual(await namesOf(page), ["Flights", "Trips", "Hotels"],
    "hideBadge: the name drops the hidden count");
  await page.evaluate(() => (window as unknown as NameWin).t.getTabs()[2].showBadge());
  await settle(page);
  assert.deepEqual(await namesOf(page), ["Flights", "Trips", "Hotels, 5"],
    "showBadge: the name carries the count again");
  checks += 4;

  // The count a large badge displays is the count it announces: 1000 over a
  // max of 999 shows "999+".
  await mountNames({ scrollable: false, tabs: [
    { text: "Flights", value: "f", state: "active" },
    { text: "Trips", value: "t", badge: 1000, badgeConfig: { max: 999 } },
    { text: "Hotels", value: "h" },
  ] });
  await settle(page);
  assert.deepEqual(await namesOf(page), ["Flights", "Trips, 999+", "Hotels"],
    "a large count: the overflow display is what the name reads");
  checks++;

  // An icon-only tab is named by its ariaLabel; the badge follows that name.
  await mountNames({ scrollable: false, tabs: [
    { text: "Flights", value: "f", state: "active" },
    { text: "", value: "t", icon: '<svg viewBox="0 0 24 24"><path d="M3 3h18v18H3z"/></svg>', ariaLabel: "Trips", badge: 8 },
    { text: "Hotels", value: "h" },
  ] });
  await settle(page);
  assert.deepEqual(await namesOf(page), ["Flights", "Trips, 8", "Hotels"],
    "an icon-only tab: the ariaLabel keeps the badge after it");
  checks++;

  // A non-counting dot announces New notification after the destination.
  await mountNames({ scrollable: false, tabs: [
    { text: "Flights", value: "f", state: "active" },
    { text: "Trips", value: "t", badge: 8, badgeConfig: { variant: "small" } },
    { text: "Hotels", value: "h" },
  ] });
  await settle(page);
  assert.deepEqual(await namesOf(page), ["Flights", "Trips, New notification", "Hotels"],
    "a non-counting dot announces New notification after the tab name");
  checks++;

  // setText recomposes the name a badge rides on.
  await mountNames({ scrollable: false, tabs: [
    { text: "Flights", value: "f", state: "active" },
    { text: "Trips", value: "t", badge: 8 },
    { text: "Hotels", value: "h" },
  ] });
  await page.evaluate(() => (window as unknown as NameWin).t.getTabs()[1].setText("Passports"));
  await settle(page);
  assert.deepEqual(await namesOf(page), ["Flights", "Passports, 8", "Hotels"],
    "setText on a badged tab: the name follows the new label");
  checks++;

  // Right-to-left reads the same name.
  await page.evaluate(() => { document.documentElement.dir = "rtl"; });
  await mountNames({ scrollable: false, tabs: [
    { text: "Flights", value: "f", state: "active" },
    { text: "Trips", value: "t", badge: 8 },
    { text: "Hotels", value: "h" },
  ] });
  await settle(page);
  assert.deepEqual(await namesOf(page), ["Flights", "Trips, 8", "Hotels"],
    "rtl: the name is the same");
  await page.evaluate(() => { document.documentElement.dir = "ltr"; });
  checks++;

  // The element route: the tabs live in the host's shadow root and the name
  // must be computed through it.
  const nameElementPage = await browser.browser()!.newPage({ viewport: { width: 900, height: 600 } });
  nameElementPage.on("pageerror", (error) => elementErrors.push(error.message));
  await nameElementPage.goto(`http://127.0.0.1:${server.port}/element`);
  await nameElementPage.waitForFunction(() =>
    !!(window as unknown as { tabsElementReady?: boolean }).tabsElementReady &&
    !!(document.querySelector("m-tabs") as HTMLElement | null)?.shadowRoot?.querySelector(".mtrl-tabs"));
  await settle(nameElementPage);
  assert.deepEqual(await namesOf(nameElementPage), ["Flights", "Trips, 8", "Hotels"],
    "the element route: a shadow-root tab carries its badge in the name");
  await nameElementPage.close();
  checks++;

  assert.deepEqual(elementErrors, [], `element page errors: ${elementErrors.join(", ")}`);

  // ── The `responsive` option: no frame shows the built layout ───────
  //
  // The option runs while createTabs builds the group, so the element carries
  // its small-screen layout before it is in the document: there is no frame to
  // paint between the built layout and the responsive one. The first frame the
  // group can be painted in is sampled after insertion, and the stylesheet has
  // to agree with the classes by then.
  const responsivePage = await browser.browser()!.newPage({ viewport: { width: 400, height: 600 } });
  const responsiveErrors: string[] = [];
  responsivePage.on("pageerror", (error) => responsiveErrors.push(error.message));
  await responsivePage.goto(`http://127.0.0.1:${server.port}/responsive`);
  await responsivePage.waitForFunction(() => !!(window as unknown as { mountResponsive?: unknown }).mountResponsive);

  type ResponsiveWin = { mountResponsive: (config?: unknown) => unknown };
  const before = await responsivePage.evaluate(() => (window as unknown as ResponsiveWin).mountResponsive());
  assert.deepEqual(before, { small: true, layouts: [["icon-only"], ["icon-only"]] },
    "the responsive option applies while createTabs builds the group, before the element is in the document");
  checks++;

  const firstFrame = await responsivePage.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => {
    const root = document.querySelector(".mtrl-tabs") as HTMLElement;
    const tab = root.querySelector('[role="tab"]') as HTMLElement;
    const style = getComputedStyle(tab);
    resolve({
      small: root.classList.contains("mtrl-tabs--responsive-small"),
      layout: ["icon-only", "text-only", "icon-and-text"].filter((name) => tab.classList.contains(`mtrl-tab--${name}`)),
      padding: `${style.paddingLeft} ${style.paddingRight}`,
      minWidth: style.minWidth,
    });
  })));
  assert.deepEqual(firstFrame, { small: true, layout: ["icon-only"], padding: "12px 12px", minWidth: "72px" },
    "the first frame after insertion already carries the small-screen layout and its stylesheet");
  checks++;
  await responsivePage.close();
  assert.deepEqual(responsiveErrors, [], `responsive page errors: ${responsiveErrors.join(", ")}`);

  // On a server there is no window to measure, so the plugin applies nothing;
  // this script runs in that same server process, and importing it here is the
  // server render's import.
  assert.equal(typeof window, "undefined", "the server check runs with no window");
  let touched = 0;
  const stand = {
    element: { classList: { toggle: () => { touched++; } } },
    getTabs: () => [],
  } as unknown as Parameters<ReturnType<typeof tabsResponsive>>[0];
  assert.doesNotThrow(() => tabsResponsive({ smallScreen: { layout: "text-only" } })(stand),
    "on a server the responsive option applies without a window");
  assert.equal(touched, 0, "on a server the responsive option leaves the group as built");
  checks++;

  assert.deepEqual(errors, [], `page errors: ${errors.join(", ")}`);
  console.log(
    `Passed ${checks} tabs checks: fixed tabs in an evenly divided row, ` +
      `scrollable tabs in their scroller, both directions, divider and indicator out of flow, ` +
      `the M3 indicator per variant, a centred stacked icon, inactive state colours and the focus ring, ` +
      `a config badge on its tab by factory, element and later setBadge, a badged tab's name ` +
      `carrying its count by factory, setBadge, overflow display, dot, setText, rtl and shadow root, ` +
      `and the responsive option's layout before insertion, on the first frame and on a server.`
  );
});
