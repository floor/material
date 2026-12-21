// The segmented button's server entry, `material/components/segmented-button/server`,
// as the package ships it (run after a build):
//
//   1. Each framework's server render through its adapter subpath, with its
//      renderer (`material/ssr/<framework>`): without the entry the default
//      renderer refuses the tag; with it, imported after one renderer and
//      before the others, every framework writes the host and its light DOM
//      (the `<m-segment>` children), with no shadow root. Other tags keep the
//      renderer's own answer.
//   2. No shift from that server markup to the upgraded element, in Chromium:
//      the host's box and its neighbours' positions are measured with the
//      base styles and the opt-in sheet (`material/styles/segmented-button`)
//      before the element is defined, then after it upgrades. Every case must
//      stay within half a pixel. Without the opt-in sheet the same cases must
//      shift, or the check measures nothing.
import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseHTML } from "linkedom";
import { compile } from "svelte/compiler";
import { engines, test, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
const dir = join(root, "analysis/segmented-button-server");

// The package's own entries, by name: resolved through its exports map to dist
// at run time, so the type check does not need a build.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const shipped = (entry: string): Promise<Record<string, any>> => import(`material/${entry}`);

const ROW = '<m-segment value="day">Day</m-segment><m-segment value="week">Week</m-segment>';
const bridge = () => (globalThis as unknown as Record<symbol, Record<string, (...args: unknown[]) => unknown>>)[Symbol.for("mtrl.ssr")]!;
const expectHost = (framework: string, html: string) => {
  assert.match(html, /<m-segmented-button[^>]*value="day"/, `${framework}: the host and its value`);
  assert.match(html, /<m-segment [^>]*value="day"[^>]*>Day<\/m-segment>/, `${framework}: the segments as light DOM`);
  assert.doesNotMatch(html, /shadowrootmode/, `${framework}: no shadow root on the server`);
};

const ICON = "<svg viewBox='0 0 24 24'><path d='M4 4h16v16H4z'/></svg>";
const DEFAULT = '<m-segmented-button id="subject" value="day" aria-label="View"><m-segment value="day">Day</m-segment><m-segment value="week">Week</m-segment><m-segment value="month">Month</m-segment></m-segmented-button>';
interface Case { name: string; html: string; style: string; siblings: string[] }
const inline = (host: string, dir = "ltr") =>
  `<div dir="${dir}"><span id="lead">Text before </span>${host}<span id="next"> text after</span></div><p id="block">Below</p>`;
const cases: Case[] = [
  { name: "default", html: `${DEFAULT}<p id="block">Below</p>`, style: "", siblings: ["#block"] },
  { name: "selected segment", style: "", siblings: ["#lead", "#next", "#block"],
    html: inline('<m-segmented-button id="subject" aria-label="View"><m-segment value="day">Day</m-segment><m-segment value="week">Week</m-segment><m-segment value="month" selected>Month</m-segment></m-segmented-button>') },
  { name: "density=compact", style: "", siblings: ["#lead", "#next", "#block"],
    html: inline('<m-segmented-button id="subject" density="compact" aria-label="View"><m-segment value="day">Day</m-segment><m-segment value="week">Week</m-segment></m-segmented-button>') },
  { name: "mode=multi icons", style: "", siblings: ["#lead", "#next", "#block"],
    html: inline(`<m-segmented-button id="subject" mode="multi" aria-label="Format"><m-segment value="b" icon="${ICON}" selected></m-segment><m-segment value="i" icon="${ICON}"></m-segment><m-segment value="u" icon="${ICON}">Underline</m-segment></m-segmented-button>`) },
];
// The host is its own box: neither it nor a neighbour on its line may follow
// the page's line height, in inline flow and in a baseline flex row.
for (const dir of ["ltr", "rtl"]) {
  for (const typography of dir === "ltr" ? ["default", "12/1", "12/2", "24/1", "24/2"] : ["default", "24/2"]) {
    const [size, line] = typography.split("/");
    const style = typography === "default" ? "" : `font-size:${size}px;line-height:${line}`;
    cases.push({ name: `default; ${dir}; inline; ${typography}`, html: inline(DEFAULT, dir), style, siblings: ["#lead", "#next", "#block"] });
    cases.push({
      name: `default; ${dir}; baseline; ${typography}`, style, siblings: ["#button", "#field", "#block"],
      html: `<div dir="${dir}" style="display:flex;gap:16px;align-items:baseline">${DEFAULT}<button id="button">Save</button><input id="field" value="Ada"></div><p id="block">Below</p>`,
    });
  }
}

type Box = { x: number; y: number; width: number; height: number };
const measure = (page: Page, selectors: string[]) => page.evaluate((selectors) => selectors.map((selector) => {
  const box = document.querySelector(selector)!.getBoundingClientRect();
  return { x: box.x, y: box.y, width: box.width, height: box.height };
}), selectors);
const shift = (a: Box, b: Box) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.width - b.width), Math.abs(a.height - b.height));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let renderElement: (...args: any[]) => string;
let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });

  ({ renderElement } = await shipped("ssr"));

  await Bun.write(join(dir, "client.ts"), `
  import "material/elements/css/ripple";
  import "material/elements/css/segmented-button";
  import { defineSegmentedButton } from "material/components/segmented-button/element";
  window.upgrade = () => defineSegmentedButton();
`);
  const built = await Bun.build({ entrypoints: [join(dir, "client.ts")], target: "browser", format: "esm" });
  assert(built.success, built.logs.map((log) => log.message).join("\n"));
  const client = await built.outputs[0]!.text();

  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/client.js") return new Response(client, { headers: { "Content-Type": "text/javascript" } });
      if (url.pathname === "/base.css") return new Response(Bun.file(join(root, "dist/styles/base.css")));
      if (url.pathname === "/sheet.css") return new Response(Bun.file(join(root, "dist/styles/segmented-button.css")));
      if (url.searchParams.has("selection-semantics")) {
        const markup = renderElement("m-segmented-button", {
          "selection-semantics": true, value: "week", "aria-label": "View",
        }, ROW);
        return new Response(`<!doctype html><link rel="stylesheet" href="/base.css">
<script type="module" src="/client.js"></script><div style="direction:rtl">${markup}</div>`,
        { headers: { "Content-Type": "text/html" } });
      }
      const direction = url.searchParams.get("corners");
      if (direction === "ltr" || direction === "rtl") {
        const markup = renderElement("m-segmented-button", { dir: direction, value: "week", "aria-label": "View" },
          ROW + '<m-segment value="month">Month</m-segment>');
        return new Response(`<!doctype html><link rel="stylesheet" href="/base.css">
<script type="module" src="/client.js"></script>${markup}`, { headers: { "Content-Type": "text/html" } });
      }
      const index = Number(url.searchParams.get("case"));
      const sheet = url.searchParams.has("no-sheet") ? "" : '<link rel="stylesheet" href="/sheet.css">';
      return new Response(`<!doctype html><html><head><link rel="stylesheet" href="/base.css">${sheet}
<script type="module" src="/client.js"></script></head><body style="margin:0;width:360px;${cases[index]!.style}">${cases[index]!.html}</body></html>`,
      { headers: { "Content-Type": "text/html" } });
    },
  });
});

test.afterAll(async () => {
  server?.stop(true);
  await rm(dir, { recursive: true, force: true });
});

engines("chromium", "webkit");

test("segmented button server", async ({ launchBrowser, browserName }) => {
  const failures: string[] = [];

  if (browserName === "chromium") {
    // --- 1. server render ---------------------------------------------------
    // The general renderer uses the element specification directly. Its built
    // entry includes the shadow stylesheet even before any adapter opts in.
    const general = renderElement("m-segmented-button", { value: "week", "aria-label": "View" }, ROW);
    const host = parseHTML(general).document.querySelector("m-segmented-button")!;
    const rootTemplate = host.querySelector("template[shadowrootmode='open']") as HTMLTemplateElement;
    assert(rootTemplate, "the general renderer writes a declarative shadow root");
    const selected = rootTemplate.content.querySelector('button[aria-pressed="true"]');
    assert.equal(selected?.textContent?.trim(), "Week");
    assert(selected?.querySelector(".mtrl-segmented-button__checkmark svg"), "the selected segment includes its checkmark");
    assert.equal(host.querySelector('m-segment[value="day"]')?.textContent, "Day");
    assert.match(rootTemplate.content.querySelector("style")?.textContent ?? "", /mtrl-segmented-button__checkmark/);
    const linked = renderElement("x-segmented-button", { value: "week" },
      ROW.replaceAll("m-segment", "x-segment"), { prefix: "x", styles: "link", cssBase: "/css" });
    assert.match(linked, /<x-segmented-button[\s>]/);
    assert.match(linked, /href="\/css\/segmented-button.css"/);
    assert.doesNotMatch(linked, /\/css\/hosts\/segmented-button.css/);
    assert.match(await Bun.file(join(root, "dist/elements/css/segmented-button.css")).text(), /:host[^{}]*\{display:inline-flex;vertical-align:middle/);

    const React = await import("react");
    const { renderToString } = await import("react-dom/server");
    const react = await shipped("react/segmented-button");
    const reactApp = () => React.createElement(react.SegmentedButton, { value: "day", "aria-label": "View" },
      React.createElement(react.Segment, { value: "day" }, "Day"), React.createElement(react.Segment, { value: "week" }, "Week"));

    await shipped("ssr/react");
    assert.throws(() => renderToString(reactApp()), /Unknown renderable tag/, "the default renderer refuses the tag without the entry");
    const buttonBefore = bridge().react!("m-button", {}, "Save", "m");

    // The entry, after React's renderer and before the others.
    await shipped("components/segmented-button/server");
    expectHost("react", renderToString(reactApp()));
    assert.deepEqual(bridge().react!("m-button", {}, "Save", "m"), buttonBefore, "react: other tags keep their answer");

    const { createSSRApp, h } = await import("vue");
    const { renderToString: renderVue } = await import("@vue/server-renderer");
    await shipped("ssr/vue");
    const vue = await shipped("vue/segmented-button");
    expectHost("vue", await renderVue(createSSRApp({
      render: () => h(vue.MSegmentedButton, { value: "day", "aria-label": "View" },
        () => [h(vue.MSegment, { value: "day" }, () => "Day"), h(vue.MSegment, { value: "week" }, () => "Week")]),
    })));

    const solidWeb = await import("solid-js/web");
    const { createComponent } = await import("solid-js");
    await shipped("ssr/solid");
    const solid = await shipped("solid/segmented-button");
    expectHost("solid", solidWeb.renderToString(() => createComponent(solid.SegmentedButton, {
      value: "day", "aria-label": "View",
      get children() { return [createComponent(solid.Segment, { value: "day", children: "Day" }), createComponent(solid.Segment, { value: "week", children: "Week" })]; },
    })));

    Bun.plugin({
      name: "segmented-button-svelte-server",
      setup(plugin) {
        plugin.onLoad({ filter: /\.svelte$/ }, async ({ path }) => ({
          contents: compile(await Bun.file(path).text(), { filename: path, generate: "server" }).js.code,
          loader: "js",
        }));
      },
    });
    await shipped("ssr/svelte");
    const app = join(dir, "App.svelte");
    await Bun.write(app, `<script>import SegmentedButton from "material/svelte/segmented-button";</script>
<SegmentedButton value="day" aria-label="View">${ROW}</SegmentedButton>
`);
    const { render: renderSvelte } = await import("svelte/server");
    expectHost("svelte", renderSvelte((await import(app)).default).body);
    console.log("ok   server render: react, vue, solid, svelte");

    // --- 2. no shift ---------------------------------------------------------
    assert.equal(cases.length, 18);
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage({ viewport: { width: 360, height: 640 } });
      page.on("pageerror", (error) => failures.push(`page error: ${error.message}`));
      const run = async (index: number, sheet: boolean): Promise<number> => {
        const selectors = ["#subject", ...cases[index]!.siblings];
        await page.goto(`http://127.0.0.1:${server.port}/?case=${index}${sheet ? "" : "&no-sheet"}`);
        await page.evaluate(() => document.fonts.ready);
        const before = await measure(page, selectors);
        await page.evaluate(() => (window as unknown as { upgrade: () => void }).upgrade());
        await page.waitForFunction(() => document.querySelector("#subject")!.shadowRoot?.querySelector("button") !== null);
        await page.waitForTimeout(100);
        const after = await measure(page, selectors);
        return Math.max(...before.map((box, at) => shift(box, after[at]!)));
      };
      let unguarded = 0;
      for (const [index, row] of cases.entries()) {
        const moved = await run(index, true);
        if (moved > 0.5) failures.push(`${row.name}: moved ${moved.toFixed(2)}px from the server markup to the upgraded element`);
        console.log(`${moved > 0.5 ? "FAIL" : "ok  "} no shift: ${row.name} (${moved.toFixed(2)}px)`);
        if ((await run(index, false)) > 0.5) unguarded++;
      }
      // The mutation: without the opt-in sheet the markup must shift.
      if (unguarded < cases.length) failures.push(`without the opt-in sheet only ${unguarded} of ${cases.length} cases shift: the check is not measuring`);
    } finally {
      await browser.close();
    }
  }

  const roundedLeft = "20px 0px 0px 20px";
  const roundedRight = "0px 20px 20px 0px";
  const cornersBrowser = await launchBrowser();
  try {
    const cornersPage = await cornersBrowser.newPage();
    await cornersPage.goto(`${server.url}?selection-semantics`);
    const rtlHost = cornersPage.locator("m-segmented-button");
    for (const phase of ["server", "upgrade"] as const) {
      if (phase === "upgrade") {
        await cornersPage.evaluate(() => (window as unknown as { upgrade: () => void }).upgrade());
      }
      assert.equal(await rtlHost.getAttribute("dir"), null);
      assert.equal(await rtlHost.evaluate(host => getComputedStyle(host).direction), "rtl");
      const radios = rtlHost.getByRole("radiogroup", { name: "View" }).getByRole("radio");
      assert.deepEqual(await radios.evaluateAll(nodes => nodes.map(node => (
        [node.getAttribute("aria-checked"), node.getAttribute("aria-pressed")]
      ))), [["false", null], ["true", null]]);
      console.log(`ok   ${browserName} CSS RTL selection semantics: ${phase}`);
    }

    for (const direction of ["ltr", "rtl"] as const) {
      await cornersPage.goto(`${server.url}?corners=${direction}`);
      const expected = direction === "rtl" ? [roundedRight, roundedLeft] : [roundedLeft, roundedRight];
      for (const phase of ["before upgrade", "after upgrade"]) {
        if (phase === "after upgrade") {
          await cornersPage.evaluate(() => (window as unknown as { upgrade: () => void }).upgrade());
        }
        const reading = await cornersPage.locator("m-segmented-button").evaluate(host => {
          const segments = host.shadowRoot!.querySelectorAll(".mtrl-segmented-button__segment");
          const [first, last] = [segments[0]!, segments[segments.length - 1]!];
          const radii = (segment: Element) => {
            const style = getComputedStyle(segment, "::before");
            return [style.borderTopLeftRadius, style.borderTopRightRadius,
              style.borderBottomRightRadius, style.borderBottomLeftRadius].join(" ");
          };
          return { upgraded: host.matches(":defined"), radii: [radii(first), radii(last)] };
        });
        const label = `${browserName} ${direction} ${phase}`;
        console.log(`corners ${label}: first ${reading.radii[0]}, last ${reading.radii[1]}`);
        if (reading.upgraded !== (phase === "after upgrade") ||
            reading.radii[0] !== expected[0] || reading.radii[1] !== expected[1]) {
          failures.push(`corners ${label}: expected first ${expected[0]}, last ${expected[1]}`);
        }
      }
    }
  } finally {
    await cornersBrowser.close();
  }

  for (const failure of failures) console.error(failure);
  if (failures.length) throw new Error(failures.join("\n"));
  console.log("segmented button server entry: ok");
});
