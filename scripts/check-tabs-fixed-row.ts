#!/usr/bin/env bun
// scripts/check-tabs-fixed-row.ts
/**
 * The fixed row divides the width evenly with no minimum, as Compose's TabRow
 * does (`tabWidth = tabRowWidth / tabCount`, no minimum; the label slot is a
 * plain Text with no maxLines or overflow, so it wraps and is clipped).
 * FLO-1792: the 90px minimum belongs to the scrollable row only.
 *
 * Runs the factory (`createTabs({ scrollable: false })`) in the three engines:
 *
 * 1. five tabs in a 320px container: each 64px wide, all reachable (every tab
 *    inside the container), no page overflow, labels cut as today (one line,
 *    an ellipsis).
 * 2. nothing changes when they fit: three text tabs at 600px are 200px each;
 *    text-only rows stay 48px and icon rows 64px.
 * 3. right to left: the five tabs mirror, still 64px each, all reachable.
 * 4. icons: five icon tabs at 320px keep their 24px icons and the 64px row.
 * 5. the focus ring: a focused tab keeps its width and draws its 3px ring.
 * 6. the indicator: it stays within the active tab's width at 320px.
 * 7. the divider spans the whole row at 320px.
 * 8. the scrollable row is unchanged: its tabs keep the 90px minimum and the
 *    row still scrolls sideways.
 * 9. the label: cut exactly as today — one line, an ellipsis, clipped at the
 *    tab's edge — asserted to the pixel against 75816ad8. The wrap Compose's
 *    Text gives (no maxLines, no overflow) is 3.17.0's change, not this one.
 *
 *   bun run build && bun run scripts/check-tabs-fixed-row.ts
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type BrowserType, type Page } from "playwright";

const root = resolve(import.meta.dir, "..");

const bundle = await Bun.build({ entrypoints: ["src/components/tabs/index.ts"], target: "browser", minify: false });
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const page = (query: URLSearchParams): string => {
  const width = Number(query.get("width") ?? 600);
  const count = Number(query.get("count") ?? 3);
  const dir = query.get("dir") ?? "ltr";
  const icons = query.get("icons") === "1";
  const scrollable = query.get("scrollable") === "1";
  const labels = query.get("labels") === "long"
    ? ["Add to playlist", "Save to watch later", "Share the queue", "More options", "See everything"]
    : ["Flights", "Trips", "Hotels", "Cars", "Buses"];
  const icon = '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M3 3h18v18H3z"/></svg>';
  const tabs = labels.slice(0, count).map((text, index) => ({
    text,
    value: `v${index}`,
    ...(index === 0 ? { state: "active" } : {}),
    ...(icons ? { icon } : {}),
  }));
  return `<!doctype html><html><head><link rel="stylesheet" href="/styles.css">
<style>body{margin:0}main{width:${width}px}</style></head><body><main id="host" dir="${dir}"></main>
<script type="module">import createTabs from '/tabs.js';
window.mount = () => {
  window.t = createTabs({ scrollable: ${scrollable}, tabs: ${JSON.stringify(tabs)} });
  document.getElementById('host').append(window.t.element);
};</script></body></html>`;
};

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/tabs.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
    if (url.pathname === "/styles.css") return new Response(Bun.file(`${root}/dist/styles.css`));
    if (url.pathname === "/page") return new Response(page(url.searchParams), { headers: { "Content-Type": "text/html" } });
    return new Response(null, { status: 404 });
  },
});

type Reading = {
  widths: number[];
  lefts: number[];
  rights: number[];
  rowWidth: number;
  pageOverflow: number;
  heights: number[];
  textOverflow: string[];
  whiteSpace: string[];
  textHeights: number[];
  clipped: boolean[];
  scroll: { present: boolean; overflowX: number };
  indicator: { left: number; width: number } | null;
  divider: { left: number; width: number } | null;
  icons: number[];
  outline: string | null;
};

const read = (target: Page): Promise<Reading> => target.evaluate(() => {
  const root = document.querySelector(".mtrl-tabs") as HTMLElement;
  const tabs = [...root.querySelectorAll<HTMLElement>('[role="tab"]')];
  const box = (node: Element) => node.getBoundingClientRect();
  const labels = tabs.map((tab) => tab.querySelector<HTMLElement>(".mtrl-button__text")!);
  const scroll = root.querySelector<HTMLElement>(".mtrl-tabs__scroll");
  const indicator = root.querySelector<HTMLElement>(".mtrl-tabs__indicator");
  const divider = root.querySelector<HTMLElement>(".mtrl-tabs__divider");
  return {
    widths: tabs.map((tab) => Math.round(box(tab).width * 10) / 10),
    lefts: tabs.map((tab) => Math.round(box(tab).left * 10) / 10),
    rights: tabs.map((tab) => Math.round(box(tab).right * 10) / 10),
    rowWidth: Math.round(box(root).width * 10) / 10,
    pageOverflow: Math.round(document.documentElement.scrollWidth - document.documentElement.clientWidth),
    heights: tabs.map((tab) => Math.round(box(tab).height)),
    textOverflow: labels.map((label) => getComputedStyle(label).textOverflow),
    whiteSpace: labels.map((label) => getComputedStyle(label).whiteSpace),
    textHeights: labels.map((label) => Math.round(box(label).height)),
    clipped: labels.map((label) => label.scrollWidth > label.clientWidth + 1),
    scroll: scroll ? { present: true, overflowX: Math.round(scroll.scrollWidth - scroll.clientWidth) } : { present: false, overflowX: 0 },
    indicator: indicator ? { left: Math.round(box(indicator).left), width: Math.round(box(indicator).width) } : null,
    divider: divider ? { left: Math.round(box(divider).left), width: Math.round(box(divider).width) } : null,
    icons: tabs.map((tab) => { const icon = tab.querySelector(".mtrl-button__icon"); return icon ? Math.round(box(icon).width) : 0; }),
    outline: getComputedStyle(tabs[0]!).outlineStyle === "none" ? null : getComputedStyle(tabs[0]!).outlineWidth,
  };
});

const failures: string[] = [];
for (const [engine, launch] of [["chromium", chromium], ["firefox", firefox], ["webkit", webkit]] as [string, BrowserType][]) {
  const browser = await launch.launch({ headless: true });
  try {
    const open = async (query: string, before?: (page: Page) => Promise<void>) => {
      const tab = await browser.newPage({ viewport: { width: 1000, height: 700 } });
      const errors: string[] = [];
      tab.on("pageerror", (error) => errors.push(error.message));
      await tab.goto(`${server.url.href}page?${query}`);
      await tab.waitForFunction(() => !!(window as unknown as { mount?: unknown }).mount, undefined, { timeout: 10000 });
      if (before) await before(tab);
      await tab.evaluate(() => (window as unknown as { mount: () => void }).mount());
      await tab.waitForTimeout(150);
      return { tab, errors };
    };

    try {
      // 1. Five tabs in a 320px container.
      const five = await open("width=320&count=5");
      const crowded = await read(five.tab);
      assert.deepEqual(crowded.widths, [64, 64, 64, 64, 64], `five at 320px: equal divisions, widths ${crowded.widths}`);
      assert.deepEqual(crowded.lefts, [0, 64, 128, 192, 256], `five at 320px: every tab reachable in order, lefts ${crowded.lefts}`);
      assert.equal(crowded.rowWidth, 320, "five at 320px: the row is the container's width");
      assert.equal(crowded.pageOverflow, 0, "five at 320px: no page overflow");
      assert.deepEqual(crowded.heights, [48, 48, 48, 48, 48], "five at 320px: the 48px text row");
      assert.ok(crowded.textOverflow.every((value) => value === "ellipsis"), `five at 320px: labels cut with the ellipsis, as today, text-overflow ${crowded.textOverflow}`);
      assert.ok(crowded.whiteSpace.every((value) => value === "nowrap"), `five at 320px: one line, as today, white-space ${crowded.whiteSpace}`);
      assert.deepEqual(five.errors, [], "five at 320px: no page errors");
      await five.tab.close();

      // 2. Nothing changes when they fit.
      const fits = await open("width=600&count=3");
      const roomy = await read(fits.tab);
      assert.deepEqual(roomy.widths, [200, 200, 200], `three at 600px: unchanged equal divisions, widths ${roomy.widths}`);
      assert.deepEqual(roomy.heights, [48, 48, 48], "three at 600px: the 48px row");
      await fits.tab.close();
      const iconFits = await open("width=600&count=3&icons=1");
      const roomyIcons = await read(iconFits.tab);
      assert.deepEqual(roomyIcons.heights, [64, 64, 64], "three icon tabs at 600px: the row is unchanged");
      assert.deepEqual(roomyIcons.icons, [24, 24, 24], "three icon tabs at 600px: the 24px icons");
      await iconFits.tab.close();

      // 3. Right to left.
      const rtl = await open("width=320&count=5&dir=rtl");
      const mirrored = await read(rtl.tab);
      assert.deepEqual(mirrored.widths, [64, 64, 64, 64, 64], `rtl: equal divisions, widths ${mirrored.widths}`);
      assert.ok(mirrored.lefts[0]! > mirrored.lefts[4]!, `rtl: the first tab is on the right, lefts ${mirrored.lefts}`);
      assert.ok(mirrored.lefts[0]! + 64 <= 320.5, "rtl: the first tab is inside the container");
      assert.equal(mirrored.pageOverflow, 0, "rtl: no page overflow");
      await rtl.tab.close();

      // 4. Icons at 320px.
      const icons = await open("width=320&count=5&icons=1");
      const crowdedIcons = await read(icons.tab);
      assert.deepEqual(crowdedIcons.widths, [64, 64, 64, 64, 64], `five icon tabs at 320px: equal divisions, widths ${crowdedIcons.widths}`);
      assert.deepEqual(crowdedIcons.icons, [24, 24, 24, 24, 24], "five icon tabs at 320px: the 24px icons");
      assert.deepEqual(crowdedIcons.heights, [64, 64, 64, 64, 64], "five icon tabs at 320px: the icon row height");
      assert.equal(crowdedIcons.pageOverflow, 0, "five icon tabs at 320px: no page overflow");
      await icons.tab.close();

      // 5. The focus ring on a narrow tab.
      const focus = await open("width=320&count=5");
      await focus.tab.evaluate(() => {
        const tab = document.querySelector('.mtrl-tabs [role="tab"]') as HTMLElement;
        tab.focus();
      });
      await focus.tab.waitForTimeout(100);
      const focused = await read(focus.tab);
      assert.deepEqual(focused.widths, [64, 64, 64, 64, 64], "focus: the tab keeps its width");
      assert.equal(focused.outline, "3px", "focus: the 3px ring is drawn");
      await focus.tab.close();

      // 6. The indicator stays within the active tab.
      const indicator = await open("width=320&count=5");
      const marked = await read(indicator.tab);
      assert.ok(marked.indicator, "indicator: present");
      assert.ok(marked.indicator!.width <= 64, `indicator: within the active tab, width ${marked.indicator!.width}`);
      assert.ok(marked.indicator!.width >= 24, `indicator: at least the 24px minimum, width ${marked.indicator!.width}`);
      await indicator.tab.close();

      // 7. The divider spans the row.
      const divider = await open("width=320&count=5");
      const spans = await read(divider.tab);
      assert.ok(spans.divider, "divider: present");
      assert.equal(spans.divider!.width, 320, "divider: spans the 320px row");
      assert.equal(spans.divider!.left, 0, "divider: starts at the row's left edge");
      await divider.tab.close();

      // 8. The scrollable row is unchanged: the 90px minimum and a scrolling row.
      const scroll = await open("width=320&count=5&scrollable=1");
      const scrolling = await read(scroll.tab);
      assert.deepEqual(scrolling.widths, [90, 90, 90, 90, 90], `scrollable at 320px: the 90px minimum, widths ${scrolling.widths}`);
      assert.equal(scrolling.scroll.present, true, "scrollable at 320px: the scroll container");
      assert.ok(scrolling.scroll.overflowX > 0, `scrollable at 320px: the row scrolls, overflow ${scrolling.scroll.overflowX}`);
      await scroll.tab.close();

      // 9. The label is cut exactly as today; the wrap is 3.17.0's change, not
      // this patch's. At 320px with three long-label tabs (106.7px each) the
      // text keeps one line with an ellipsis and is clipped at the tab's edge:
      // the readings 75816ad8 gives, asserted to the pixel.
      const cut = await open("width=320&count=3&labels=long");
      const labels = await read(cut.tab);
      assert.deepEqual(labels.widths, [106.7, 106.7, 106.7], `label: equal thirds, widths ${labels.widths}`);
      assert.ok(labels.textOverflow.every((value) => value === "ellipsis"), `label: the ellipsis is kept, text-overflow ${labels.textOverflow}`);
      assert.ok(labels.whiteSpace.every((value) => value === "nowrap"), `label: one line, white-space ${labels.whiteSpace}`);
      assert.deepEqual(labels.textHeights, [17, 17, 17], `label: one line of 17px, heights ${labels.textHeights}`);
      assert.deepEqual(labels.heights, [48, 48, 48], "label: the tab stays 48px");
      assert.ok(labels.clipped.every(Boolean), `label: the text is clipped at the tab's edge, clipped ${labels.clipped}`);
      await cut.tab.close();

      console.log(`${engine}: five at 320, fits, rtl, icons, focus, indicator, divider, scrollable, label`);
    } catch (error) {
      failures.push(`${engine}: ${String(error)}`);
    }
  } finally {
    await browser.close();
  }
}
server.stop(true);
assert.deepEqual(failures, [], "the fixed row divides equally with no minimum in every engine");
