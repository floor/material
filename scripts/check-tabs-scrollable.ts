#!/usr/bin/env bun
// scripts/check-tabs-scrollable.ts
/**
 * `<m-tabs scrollable="false">`: the fixed row, in the three engines.
 *
 * The factory has the fixed form (`scrollable: false` builds no scroll
 * container and the sheet divides the row evenly); the element reaches it
 * through a boolean-value attribute, absent or empty for true, `"false"` for
 * the fixed row. Runs against the build.
 *
 * Cases:
 * 1. fixed at 600px: one row, three tabs of 200 +- 1, no scroll container, no
 *    `scroll` part; the control (make the spec ignore the attribute) fails it.
 * 2. fixed with icons: the row is 64px tall (48px without).
 * 3. the attribute set and removed at runtime: the row changes, the selection
 *    follows `value`, the rebuild fires no `change`.
 * 4. absent, empty and `"true"`: the scrollable row and a true property.
 * 5. right to left: the fixed row mirrors, the tabs keep equal widths.
 * 6. five fixed tabs at a 320px viewport: the row keeps each tab's 90px
 *    minimum and is 450px wide, extending past the container and the viewport;
 *    no label truncates, the page does not scroll sideways, and the row has no
 *    scroll of its own, so tabs past the width are not reachable today (the
 *    minimum is filed apart, briefs/tabs-fixed-minimum.md).
 * 7. before upgrade: the same empty 48px row as today.
 * 8. the server render: the attribute in the markup, the fixed shadow in the
 *    server's own sheet, hydration changing nothing.
 * 9. the React adapter: `scrollable={false}` writes the attribute, a re-render
 *    with true writes "" and the scroll row comes back. Clearing the Vue prop
 *    removes the attribute and restores the scrollable default.
 *
 *   bun run build && bun run scripts/check-tabs-scrollable.ts
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import type { BunPlugin } from "bun";
import { transformAsync } from "@babel/core";
import { compile } from "svelte/compiler";
import { chromium, firefox, webkit, type BrowserType, type Page } from "playwright";
// The build's own SSR entry: its registry holds the rendered stylesheets.
import { renderElement } from "../dist/ssr/index.js";

const root = resolve(import.meta.dir, "..");
const dist = `${root}/dist`;
const icon = '<svg viewBox="0 0 24 24"><path d="M3 3h18v18H3z"/></svg>';
const declarations = '<m-tab value="f">Flights</m-tab><m-tab value="t">Trips</m-tab><m-tab value="h">Hotels</m-tab>';

// The server render: the attribute is accepted (it is in the spec), serialized,
// and the shadow it builds is the fixed row.
const failures: string[] = [];
// The server render runs before the engines; a failure there is recorded and the
// engine cases still run.
const markup = renderElement("m-tabs", { id: "tabs", scrollable: false, value: "f" }, declarations);
try {
  // The rendered CSS text names every class the sheet can match; the structure
  // is what the assertions read, with the style blocks taken out.
  const structure = (html: string): string => html.replace(/<style>[\s\S]*?<\/style>/g, "");
  assert.match(markup, /scrollable="false"/, "the server writes the attribute");
  assert.doesNotMatch(structure(markup), /mtrl-tabs--scrollable/, "the server's fixed row carries no scrollable class");
  assert.doesNotMatch(structure(markup), /mtrl-tabs__scroll/, "the server's fixed row has no scroll container");
  const scrollMarkup = renderElement("m-tabs", { id: "tabs", value: "f" }, declarations);
  assert.doesNotMatch(scrollMarkup, /scrollable="/, "absent stays absent: the server writes no attribute");
  assert.match(structure(scrollMarkup), /mtrl-tabs__scroll/, "the server's default row has its scroll container");

} catch (error) {
  failures.push(`server render: ${String(error)}`);
}

const script = `import "/dist/elements/css/tabs.js";
import { defineTabs } from "/dist/elements/tabs.js";
defineTabs();`;

const reactBuild = await Bun.build({
  entrypoints: ["scripts/fixtures/tabs-react.ts"],
  target: "browser",
  define: { "process.env.NODE_ENV": '"development"' },
});
assert(reactBuild.success, String(reactBuild.logs));
const reactJs = await reactBuild.outputs[0]!.text();

// The other three adapters, each bundled as its own app's build bundles it:
// Vue through its dev defines, Solid through babel-preset-solid, Svelte through
// the compiler.
const vueDefines = {
  "process.env.NODE_ENV": '"development"',
  __VUE_OPTIONS_API__: "true",
  __VUE_PROD_DEVTOOLS__: "false",
  __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "true",
};
const solid: BunPlugin = {
  name: "solid",
  setup(build) {
    build.onLoad({ filter: /fixtures\/tabs-solid\.tsx$/ }, async ({ path }) => {
      const result = await transformAsync(await Bun.file(path).text(), {
        filename: path,
        presets: [["babel-preset-solid", { generate: "dom", hydratable: true }], "@babel/preset-typescript"],
      });
      return { contents: result?.code ?? "", loader: "js" };
    });
  },
};
const svelte: BunPlugin = {
  name: "svelte",
  setup(build) {
    build.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
      const result = compile(await Bun.file(path).text(), { filename: path, generate: "client", dev: true });
      return { contents: result.js.code, loader: "js" };
    });
  },
};
const vueBuild = await Bun.build({ entrypoints: ["scripts/fixtures/tabs-vue.ts"], target: "browser", define: vueDefines });
assert(vueBuild.success, String(vueBuild.logs));
const vueJs = await vueBuild.outputs[0]!.text();
const solidBuild = await Bun.build({ entrypoints: ["scripts/fixtures/tabs-solid.tsx"], target: "browser", plugins: [solid], conditions: ["development"] });
assert(solidBuild.success, String(solidBuild.logs));
const solidJs = await solidBuild.outputs[0]!.text();
const svelteBuild = await Bun.build({ entrypoints: ["scripts/fixtures/tabs-svelte-mount.ts"], target: "browser", plugins: [svelte] });
assert(svelteBuild.success, String(svelteBuild.logs));
const svelteJs = await svelteBuild.outputs[0]!.text();
const adapters: Array<[string, string, string]> = [
  ["react", reactJs, "react-tabs"],
  ["vue", vueJs, "vue-tabs"],
  ["solid", solidJs, "solid-tabs"],
  ["svelte", svelteJs, "svelte-tabs"],
];

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path.startsWith("/dist/")) {
      const file = resolve(dist, path.slice(6));
      if (file.startsWith(dist + "/")) return new Response(Bun.file(file));
    }
    if (path === "/app.js") return new Response(script, { headers: { "Content-Type": "text/javascript" } });
    const adapter = adapters.find(([name]) => path === `/${name}.js`);
    if (adapter) return new Response(adapter[1], { headers: { "Content-Type": "text/javascript" } });
    if (path === "/adapter") {
      const name = url.searchParams.get("name") ?? "react";
      return new Response(
        `<!doctype html><html><head><link rel="stylesheet" href="/dist/styles.css">
<style>body{margin:0}#root{width:600px}</style></head><body><div id="root"></div>
<script type="module" src="/${name}.js"></script></body></html>`,
        { headers: { "Content-Type": "text/html" } }
      );
    }
    if (path === "/page") {
      const query = url.searchParams;
      const dir = query.get("dir");
      const mode = query.get("scrollable"); // "false" | "true" | "" | null
      const icons = query.has("icons");
      const five = query.get("tabs") === "5";
      const list = five
        ? [["f", "Flights"], ["t", "Trips"], ["h", "Hotels"], ["c", "Cars"], ["b", "Buses"]]
        : [["f", "Flights"], ["t", "Trips"], ["h", "Hotels"]];
      const children = list.map(([value, text]) => `<m-tab value="${value}"${icons ? ` icon='${icon}'` : ""}>${text}</m-tab>`).join("");
      const attribute = mode === null ? "" : ` scrollable="${mode}"`;
      const plain = query.has("plain");
      return new Response(
        `<!doctype html><html><head>
<link rel="stylesheet" href="/dist/styles.css">
${plain ? '<link rel="stylesheet" href="/dist/elements/preupgrade.css">' : ""}
<style>body{margin:0}main{width:${five ? 320 : 600}px}</style></head><body>
<main id="host"${dir ? ` dir="${dir}"` : ""}><m-tabs id="tabs" value="f"${attribute}>${children}</m-tabs></main>
${plain ? "" : '<script type="module" src="/app.js"></script>'}
</body></html>`,
        { headers: { "Content-Type": "text/html" } }
      );
    }
    return new Response(null, { status: 404 });
  },
});

type Reading = {
  direction: string;
  tops: number[];
  lefts: number[];
  widths: number[];
  scroll: boolean;
  scrollable: boolean | null;
  scrollPart: boolean;
  rowHeight: number;
  truncation: number;
  overflow: number;
  value: string | null;
};

const read = (page: Page): Promise<Reading> => page.evaluate(() => {
  const host = document.getElementById("tabs") as HTMLElement & { shadowRoot: ShadowRoot; scrollable: boolean | null; value?: string | null };
  const surface = host.shadowRoot;
  const row = surface.querySelector<HTMLElement>(".mtrl-tabs")!;
  const tabs = [...surface.querySelectorAll<HTMLElement>('[role="tab"]')];
  const box = (node: Element) => node.getBoundingClientRect();
  const labels = tabs.map((tab) => tab.querySelector<HTMLElement>(".mtrl-button__text") ?? tab);
  return {
    direction: getComputedStyle(row).flexDirection,
    tops: tabs.map((tab) => Math.round(box(tab).top)),
    lefts: tabs.map((tab) => Math.round(box(tab).left)),
    widths: tabs.map((tab) => Math.round(box(tab).width)),
    scroll: !!surface.querySelector(".mtrl-tabs__scroll"),
    scrollable: host.scrollable,
    scrollPart: !!surface.querySelector('[part~="scroll"]'),
    rowHeight: Math.round(box(row).height),
    truncation: labels.filter((label) => label.scrollWidth > label.clientWidth + 1).length,
    overflow: Math.round(document.documentElement.scrollWidth - document.documentElement.clientWidth),
    value: host.value ?? host.getAttribute("value"),
  };
});

for (const [engine, launch] of [["chromium", chromium], ["firefox", firefox], ["webkit", webkit]] as [string, BrowserType][]) {
  const browser = await launch.launch({ headless: true });
  try {
    const open = async (query: string, wait = true, viewport = { width: 900, height: 600 }) => {
      const page = await browser.newPage({ viewport });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`${server.url.href}page?${query}`);
      if (wait) {
        await page.waitForFunction(() => {
          const host = document.getElementById("tabs") as (HTMLElement & { shadowRoot: ShadowRoot | null }) | null;
          return !!host?.shadowRoot?.querySelector('[role="tab"]');
        }, undefined, { timeout: 10000 });
        await page.waitForTimeout(100);
      }
      return { page, errors };
    };
    const expectFixed = (row: Reading, what: string): void => {
      assert.equal(row.direction, "row", `${what}: the row is a row`);
      assert.equal(new Set(row.tops).size, 1, `${what}: one row, tops ${row.tops}`);
      assert.equal(new Set(row.lefts).size, row.lefts.length, `${what}: not overlapping, lefts ${row.lefts}`);
      assert.equal(row.scroll, false, `${what}: no scroll container`);
      assert.equal(row.scrollPart, false, `${what}: no scroll part`);
    };

    try {
      // 1. The fixed row at 600px.
      const fixed = await open("scrollable=false");
      const row = await read(fixed.page);
      expectFixed(row, "fixed");
      for (const width of row.widths) assert.ok(Math.abs(width - 200) <= 1, `fixed: equal division, widths ${row.widths}`);
      assert.equal(row.scrollable, false, "fixed: the property reads false");
      assert.equal(row.rowHeight, 48, "fixed: the row is 48px tall");
      assert.deepEqual(fixed.errors, [], "fixed: no page errors");
      await fixed.page.close();

      // 2. Icons: the row is 64px.
      const icons = await open("scrollable=false&icons");
      const tall = await read(icons.page);
      expectFixed(tall, "fixed with icons");
      assert.equal(tall.rowHeight, 64, "fixed with icons: the row is 64px tall");
      await icons.page.close();

      // 3. Set and remove at runtime, with a live selection that must survive:
      // the second tab is selected first, so a rebuild that fell back to the
      // first tab or the value attribute would fail here.
      const runtime = await open("");
      await runtime.page.evaluate(() => {
        const host = document.getElementById("tabs") as HTMLElement & { shadowRoot: ShadowRoot };
        (host.shadowRoot.querySelector('[role="tab"][value="t"]') as HTMLElement).click();
      });
      await runtime.page.waitForTimeout(50);
      const chosen = await read(runtime.page);
      assert.equal(chosen.value, "t", "runtime: the second tab is the live selection before the toggle");
      // Counted from here: the click's own change is the user's, not a rebuild's.
      await runtime.page.evaluate(() => {
        (window as unknown as { changes: number }).changes = 0;
        document.getElementById("tabs")!.addEventListener("change", () => { (window as unknown as { changes: number }).changes += 1; });
      });
      await runtime.page.evaluate(() => { document.getElementById("tabs")!.setAttribute("scrollable", "false"); });
      await runtime.page.waitForTimeout(100);
      const switched = await read(runtime.page);
      expectFixed(switched, "runtime on");
      assert.equal(switched.value, "t", "runtime: the live selection survives the fixed-row rebuild");
      await runtime.page.evaluate(() => { document.getElementById("tabs")!.removeAttribute("scrollable"); });
      await runtime.page.waitForTimeout(100);
      const restored = await read(runtime.page);
      assert.equal(restored.scroll, true, "runtime off: the scroll row is back");
      assert.equal(restored.scrollable, true, "runtime off: removing the attribute restores the default property");
      assert.equal(restored.value, "t", "runtime off: the live selection is still the second tab");
      assert.equal(await runtime.page.evaluate(() => (window as unknown as { changes: number }).changes), 0, "runtime: the rebuilds fire no change");
      await runtime.page.close();

      // 4. Absent, empty and "true" stay scrollable.
      for (const mode of [null, "", "true"]) {
        const plain = await open(mode === null ? "" : `scrollable=${mode}`);
        const scrollable = await read(plain.page);
        const what = mode === null ? "absent" : mode === "" ? "empty" : "true";
        assert.equal(scrollable.scrollable, true, `${what}: the property reads true`);
        assert.equal(scrollable.scroll, true, `${what}: the scroll container exists`);
        assert.equal(scrollable.scrollPart, true, `${what}: the scroll part exists`);
        assert.equal(scrollable.direction, "column", `${what}: the root stays a column`);
        assert.equal(new Set(scrollable.tops).size, 1, `${what}: the tabs are a row`);
        await plain.page.close();
      }

      // 5. Right to left mirrors the fixed row.
      const rtl = await open("scrollable=false&dir=rtl");
      const mirrored = await read(rtl.page);
      expectFixed(mirrored, "rtl");
      assert.ok(mirrored.lefts[0]! > mirrored.lefts[mirrored.lefts.length - 1]!, `rtl: the first tab is on the right, lefts ${mirrored.lefts}`);
      for (const width of mirrored.widths) assert.ok(Math.abs(width - 200) <= 1, `rtl: equal division, widths ${mirrored.widths}`);
      await rtl.page.close();

      // 6. Five fixed tabs at a 320px viewport. Each tab keeps the row's 90px
      // minimum, so the row is 450px: it extends past its 320px container and
      // the viewport, no label truncates, the page does not scroll sideways and
      // the row has no scroll of its own. Tabs past the width are therefore not
      // reachable today; the fixed row's minimum is filed apart
      // (briefs/tabs-fixed-minimum.md) and this check claims nothing beyond
      // these readings.
      const five = await open("scrollable=false&tabs=5", true, { width: 320, height: 600 });
      const crowded = await read(five.page);
      const rowWidth = Math.max(...crowded.lefts.map((left, index) => left + crowded.widths[index]!));
      assert.equal(crowded.scroll, false, "five at 320px: still the fixed row, no scroll container");
      assert.deepEqual(crowded.widths, [90, 90, 90, 90, 90], `five at 320px: the 90px minimum holds, widths ${crowded.widths}`);
      assert.equal(rowWidth, 450, `five at 320px: the row is 450px wide, got ${rowWidth}`);
      assert.equal(crowded.truncation, 0, "five at 320px: no label truncates; the row does not fit instead");
      assert.equal(crowded.overflow, 0, "five at 320px: the page does not scroll sideways; the row reaches past the viewport unseen");
      await five.page.close();

      // 7. Before upgrade.
      const plainPage = await open("scrollable=false&plain", false);
      const before = await plainPage.page.evaluate(() => {
        const host = document.getElementById("tabs") as HTMLElement;
        const tab = host.querySelector("m-tab") as HTMLElement;
        return { height: Math.round(host.getBoundingClientRect().height), tab: getComputedStyle(tab).display, shadow: !!host.shadowRoot };
      });
      assert.deepEqual(before, { height: 48, tab: "none", shadow: false }, "before upgrade: the empty 48px row, declarations hidden");
      await plainPage.page.close();

      // 8. Hydration of the server's markup.
      const ssr = await browser.newPage({ viewport: { width: 900, height: 600 } });
      await ssr.setContent(`<html><head><link rel="stylesheet" href="http://127.0.0.1:${server.port}/dist/styles.css"></head><body>${markup}<script type="module" src="http://127.0.0.1:${server.port}/app.js"></script></body></html>`);
      await ssr.waitForFunction(() => {
        const host = document.getElementById("tabs") as (HTMLElement & { shadowRoot: ShadowRoot | null }) | null;
        return !!host?.shadowRoot?.querySelector('[role="tab"]');
      }, undefined, { timeout: 10000 });
      await ssr.waitForTimeout(100);
      const hydrated = await read(ssr);
      expectFixed(hydrated, "hydration");
      assert.equal(new Set(hydrated.widths).size, 1, `hydration: the fixed row divides its width evenly, widths ${hydrated.widths}`);
      assert.equal(await ssr.evaluate(() => document.getElementById("tabs")!.getAttribute("scrollable")), "false", "hydration: the attribute stays");
      await ssr.close();

      // 9. The four adapters, each passing the prop as a boolean-value in both
      // directions: false -> "false" and the fixed row, true -> "" and the
      // scroll row, false again -> "false". Vue also clears the prop.
      const state = (target: Page, id: string) => target.evaluate((id: string) => {
        const host = document.getElementById(id) as (HTMLElement & { shadowRoot: ShadowRoot | null }) | null;
        const row = host?.shadowRoot?.querySelector<HTMLElement>(".mtrl-tabs");
        return {
          attribute: host?.getAttribute("scrollable") ?? null,
          scroll: !!host?.shadowRoot?.querySelector(".mtrl-tabs__scroll"),
          direction: row ? getComputedStyle(row).flexDirection : null,
        };
      }, id);
      for (const [name, , id] of adapters) {
        const tab = await browser.newPage({ viewport: { width: 900, height: 600 } });
        try {
          await tab.goto(`${server.url.href}adapter?name=${name}`);
          await tab.waitForFunction((id: string) => {
            const host = document.getElementById(id) as (HTMLElement & { shadowRoot: ShadowRoot | null }) | null;
            return !!host?.shadowRoot?.querySelector('[role="tab"]');
          }, id, { timeout: 10000 });
          const fixedStart = await state(tab, id);
          assert.deepEqual(fixedStart, { attribute: "false", scroll: false, direction: "row" }, `${name}: false writes "false" and the fixed row`);
          await tab.evaluate(() => (window as unknown as { api: { setScrollable: (value: boolean) => void } }).api.setScrollable(true));
          await tab.waitForFunction((id: string) => document.getElementById(id)?.getAttribute("scrollable") === "", id, { timeout: 5000 });
          const scrollable = await state(tab, id);
          assert.deepEqual(scrollable, { attribute: "", scroll: true, direction: "column" }, `${name}: true writes "" and the scroll row`);
          await tab.evaluate(() => (window as unknown as { api: { setScrollable: (value: boolean) => void } }).api.setScrollable(false));
          await tab.waitForFunction((id: string) => document.getElementById(id)?.getAttribute("scrollable") === "false", id, { timeout: 5000 });
          const fixedBack = await state(tab, id);
          assert.deepEqual(fixedBack, { attribute: "false", scroll: false, direction: "row" }, `${name}: false again writes "false" and the fixed row returns`);
          if (name === "vue") {
            await tab.evaluate(() => (window as unknown as { api: { setScrollable: (value: undefined) => void } }).api.setScrollable(undefined));
            await tab.waitForFunction((id: string) => !document.getElementById(id)?.hasAttribute("scrollable"), id, { timeout: 5000 });
            assert.deepEqual(await state(tab, id), { attribute: null, scroll: true, direction: "column" }, "vue: clearing restores the scrollable row");
          }
        } finally {
          await tab.close();
        }
      }
      console.log(`${engine}: fixed row, icons, runtime, defaults, rtl, five tabs, first paint, hydration, four adapters`);
    } catch (error) {
      failures.push(`${engine}: ${String(error)}`);
    }
  } finally {
    await browser.close();
  }
}
server.stop(true);
assert.deepEqual(failures, [], 'scrollable="false" builds the fixed row in every engine');
