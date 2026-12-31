// The pre-upgrade score unions the bar's box, not the light-DOM actions.
// Titles and slotted actions must hold their boxes through upgrade. Chromium
// and WebKit, in LTR, dir=rtl, and inherited direction: rtl. A recorded release
// run also checks that any known differences are no worse than the release.
//
// Converted from scripts/check-app-bar-actions.ts.

import assert from "node:assert/strict";
import { test, type Page } from "./fixtures";

const ICON = "<svg viewBox='0 0 24 24'><path d='M4 4h16v16H4z'/></svg>";
const TITLE = "Quarterly material shipment and the coastal warehouse inventory that wraps past the actions";
const LIMIT = 0.5;
// package.json runs the script bare only, so there is one test and no
// `--grid-only` variant (CONVERTING.md, Flags).
const gridOnly = false;

const bars = ["m-app-bar", "m-top-app-bar"].flatMap(tag =>
  ["", "small", "center", "medium", "large"].map(type => ({ name: `${tag} ${type || "default"}`, tag, type })));

const directions = [
  { name: "ltr", dir: "", css: "" },
  { name: "dir=rtl", dir: "rtl", css: "" },
  { name: "direction:rtl", dir: "", css: "html { direction: rtl }" },
] as const;

// `plain` is a short title given as plain text, which no selector can place.
// `headline` is the attribute, with a subtitle.
type Title = "single" | "wrapped" | "text" | "plain" | "headline" | "subtitle" | "two-line";
// A plain button after the actions: a text one, 24px high, or one that holds an
// svg, which the upgrade makes 48px high unless it has the library's classes.
// `hidden` is an icon button nobody sees; `link` and `count` are no buttons.
type Plain = "" | "text" | "svg" | "library" | "library-s" | "hidden" | "link" | "count";
const markup = (tag: string, type: string, titleKind: Title, leading: boolean, trailing: number, xs = 0, plain: Plain = ""): string => {
  const typeAttr = (type ? ` type="${type}"` : "") + (titleKind === "headline" ? ' headline="Inbox"' : "")
    + (titleKind === "headline" || titleKind === "subtitle" || titleKind === "two-line" ? ' subtitle="Latest"' : "");
  const button = (slot: string, label: string, size = "") =>
    `<m-icon-button slot="${slot}"${size} aria-label="${label}" icon="${ICON}"></m-icon-button>`;
  const title = titleKind === "wrapped" ? `<span id="title" style="white-space:normal">${TITLE}</span>`
    : titleKind === "two-line" ? '<span id="title">Inbox<br>Archive</span>'
    : titleKind === "single" || titleKind === "subtitle" ? '<span id="title">Inbox</span>' : titleKind === "plain" ? "Inbox" : titleKind === "headline" ? "" : TITLE;
  const classes = plain === "library" ? ' class="mtrl-icon-button mtrl-icon-button--xs"'
    : plain === "library-s" ? ' class="mtrl-icon-button"' : "";
  const actions = Array.from({ length: trailing }, (_, index) => button("trailing", `Action ${index + 1}`, index < xs ? ' size="xs"' : "")).join("")
    + (plain === "text" ? '<button slot="trailing" style="height:24px">Edit</button>' : "")
    + (plain === "svg" || classes ? `<button slot="trailing"${classes} aria-label="Edit"><svg width="24" height="24" viewBox="0 0 24 24"></svg></button>` : "")
    + (plain === "hidden" ? `<m-icon-button slot="trailing" hidden aria-label="Hidden" icon="${ICON}"></m-icon-button>` : "")
    + (plain === "link" ? '<a slot="trailing" href="#">Edit</a>' : "")
    + (plain === "count" ? '<span slot="trailing">3</span>' : "");
  return `<${tag}${typeAttr}>${leading ? button("leading", "Menu") : ""}${title}${actions}</${tag}>`;
};

const pageHtml = (body: string, dir: string, css: string, width: number, iconStyles = false): string => `<!doctype html>
<html data-theme="baseline"${dir ? ` dir="${dir}"` : ""}><head>
<link rel="stylesheet" href="/base.css">
${iconStyles ? '<link rel="stylesheet" href="/icon-button.css">' : ""}
<link rel="stylesheet" href="/preupgrade.css">
<style>html, body { margin: 0 } body { width: ${width}px } ${css}</style>
</head><body>${body}<div id="following">Following content</div></body></html>`;

// direction: rtl on an unpositioned ancestor, with no dir attribute. The
// bottom bar's action has to stay put when the bar upgrades. dir=rtl on the
// document is the control: that direction reaches the viewport.
const bottomMarkup = `<div id="frame" style="width:360px"><m-bottom-app-bar><m-icon-button icon="${ICON}" aria-label="Search"></m-icon-button></m-bottom-app-bar></div>`;
const bottoms = [
  { name: "ltr", dir: "", css: "" },
  { name: "direction:rtl", dir: "", css: "#frame { direction: rtl }" },
  { name: "dir=rtl", dir: "rtl", css: "" },
] as const;

interface Box { x: number; y: number; w: number; h: number }

const measure = (page: Page) => page.evaluate(() => {
  const box = (element: Element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
  };
  const host = document.querySelector("m-app-bar, m-top-app-bar")!;
  const surface = host.shadowRoot?.querySelector(".mtrl-top-app-bar") ?? host;
  const leading = host.querySelector("[slot=leading]");
  const text = document.createRange();
  const node = [...host.childNodes].find((child) => child.nodeType === Node.TEXT_NODE && child.nodeValue!.trim());
  text.selectNodeContents(node ?? host);
  const words = text.getBoundingClientRect();
  // Before the upgrade the headline is generated content, which has no box to
  // read: it starts at the host's padding.
  const headline = () => {
    const upgraded = host.shadowRoot?.querySelector(".mtrl-top-app-bar__headline");
    if (upgraded) {
      text.selectNodeContents(upgraded);
      const [words, line] = [text.getBoundingClientRect(), upgraded.getBoundingClientRect()];
      return { x: words.x, y: line.y, w: words.width, h: line.height };
    }
    const [style, line, bar] = [getComputedStyle(host), getComputedStyle(host, "::after"), host.getBoundingClientRect()];
    const w = parseFloat(line.width), h = parseFloat(line.height), start = parseFloat(style.paddingInlineStart);
    return { x: style.direction === "rtl" ? bar.right - start - w : bar.left + start, y: bar.top + parseFloat(style.paddingBlockStart), w, h };
  };
  return {
    host: box(host),
    surface: box(surface),
    following: box(document.querySelector("#following")!),
    title: host.querySelector("#title") ? box(host.querySelector("#title")!) : undefined,
    plain: { x: words.x, y: words.y, w: words.width, h: words.height },
    headline: host.hasAttribute("headline") ? headline() : undefined,
    leading: leading ? box(leading) : undefined,
    trailing: [...host.querySelectorAll("[slot='trailing']")].map(box),
  };
});

const measureBottom = (page: Page) => page.evaluate(() => {
  const button = document.querySelector("m-bottom-app-bar m-icon-button")!;
  const rect = button.getBoundingClientRect();
  return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
});

const releasePath = process.env.APP_BAR_BASELINE;
const recordPath = process.env.APP_BAR_RECORD;
const round = (value: number) => value.toFixed(2);
const coordinates = ["x", "y", "w", "h"] as const;

let elementsJs: string;
let server: ReturnType<typeof Bun.serve>;
let release: Record<string, Box> | undefined;

let failures: string[] = [];
let readings: Record<string, Box> = {};
let comparisons = 0;

const compare = (engine: string, direction: string, bar: string, action: string, before: Box, after: Box) => {
  const key = `${engine} ${direction} ${bar} ${action}`;
  const delta = { x: after.x - before.x, y: after.y - before.y, w: after.w - before.w, h: after.h - before.h };
  readings[key] = delta;
  comparisons++;
  const stable = coordinates.every(axis => Math.abs(delta[axis]) <= LIMIT);
  const reference = release?.[key];
  if (release) assert(reference, `Missing release reading for ${key}`);
  const noWorse = !reference || coordinates.every(axis => Math.abs(delta[axis]) <= Math.abs(reference[axis]) + LIMIT);
  if (!stable || !noWorse) {
    failures.push(`${key}: before ${round(before.x)},${round(before.y)} ${round(before.w)}x${round(before.h)} after ${round(after.x)},${round(after.y)} ${round(after.w)}x${round(after.h)}${noWorse ? "" : " (worse than the release)"}`);
  }
};

const checkActions = async (page: Page, engine: string) => {
  // `xs` is how many of the trailing actions have that size.
  const cases: { title: Title; leading: boolean; trailing: number; xs?: number; plain?: Plain; only?: string }[] = [
    { title: "text", leading: true, trailing: 2 },
    ...[false, true].flatMap(leading => [0, 1].flatMap(trailing => (["plain", "headline"] as const).map(title => ({ title, leading, trailing })))),
    { title: "headline", leading: false, trailing: 1, xs: 1 },
    { title: "headline", leading: false, trailing: 2, xs: 1 },
    { title: "headline", leading: false, trailing: 1, xs: 1, plain: "text" },
    { title: "headline", leading: false, trailing: 0, plain: "text" },
    { title: "headline", leading: false, trailing: 1, xs: 1, plain: "svg" },
    { title: "headline", leading: false, trailing: 0, plain: "svg" },
    { title: "headline", leading: false, trailing: 1, xs: 1, plain: "library" },
    { title: "subtitle", leading: false, trailing: 0, only: "medium" },
    { title: "subtitle", leading: false, trailing: 0, only: "large" },
    { title: "subtitle", leading: false, trailing: 1, only: "medium" },
    { title: "subtitle", leading: false, trailing: 1, xs: 1, only: "medium" },
    { title: "subtitle", leading: false, trailing: 0, plain: "text", only: "medium" },
    { title: "subtitle", leading: true, trailing: 0, only: "large" },
    { title: "subtitle", leading: false, trailing: 1, only: "large" },
    { title: "subtitle", leading: false, trailing: 0, plain: "hidden", only: "medium" },
    { title: "two-line", leading: false, trailing: 1, only: "medium" },
    { title: "two-line", leading: false, trailing: 1, xs: 1, only: "medium" },
    { title: "two-line", leading: false, trailing: 1, only: "large" },
    { title: "two-line", leading: false, trailing: 0, only: "large" },
    { title: "headline", leading: false, trailing: 0, plain: "library", only: "medium" },
    { title: "headline", leading: false, trailing: 1, xs: 1, plain: "library-s", only: "medium" },
    { title: "headline", leading: false, trailing: 0, plain: "hidden", only: "medium" },
    { title: "headline", leading: false, trailing: 1, xs: 1, plain: "hidden", only: "medium" },
    { title: "headline", leading: false, trailing: 0, plain: "link", only: "medium" },
    { title: "headline", leading: false, trailing: 0, plain: "count", only: "medium" },
    ...(["single", "wrapped"] as const).flatMap(title =>
      [false, true].flatMap(leading => [1, 2, 3].map(trailing => ({ title, leading, trailing })))),
  ];
  for (const [barIndex, bar] of bars.entries()) {
    for (const [dirIndex, direction] of directions.entries()) {
      for (const { title, leading, trailing, xs = 0, plain = "", only } of cases) {
        if (only && bar.type !== only) continue;
        if (title === "headline" && bar.type !== "medium" && bar.type !== "large") continue;
        if (title === "plain" && bar.type !== "medium" && bar.type !== "large") continue;
        await page.setViewportSize({ width: title === "wrapped" ? 280 : 400, height: 800 });
        const url = `${server.url.href}?bar=${barIndex}&dir=${dirIndex}&title=${title}&leading=${Number(leading)}&trailing=${trailing}&xs=${xs}&plain=${plain}`;
        const iconStyles = plain === "library-s" || (plain === "library" && trailing === 0);
        await page.goto(iconStyles ? `${url}&iconStyles` : url, { waitUntil: "load" });
        const before = await measure(page);
        await page.addScriptTag({ url: "/elements.js", type: "module" });
        await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
        await page.evaluate(() => new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }));
        const row = `${bar.name} ${title}, ${leading ? "with" : "no"} leading, ${trailing} trailing${xs ? `, ${xs} of them xs` : ""}${plain ? `, beside: ${plain}` : ""}`;
        const after = await measure(page);
        if (title === "two-line") {
          // The second line can grow the upgraded bar. Only the title's start must hold.
          assert(before.title && after.title, `${row} title`);
          compare(engine, direction.name, row, "title start", { ...after.title, y: before.title.y }, after.title);
          continue;
        }
        if (leading) {
          assert(before.leading && after.leading, `${row} leading action`);
          compare(engine, direction.name, row, "leading", before.leading, after.leading);
        }
        compare(engine, direction.name, row, "surface", before.surface, after.surface);
        compare(engine, direction.name, row, "following content", before.following, after.following);
        if (title === "plain") compare(engine, direction.name, row, "plain text", before.plain, after.plain);
        else if (title === "headline") {
          assert(before.headline && after.headline, `${row} headline`);
          compare(engine, direction.name, row, "headline", before.headline, after.headline);
        } else if (title !== "text") {
          assert(before.title && after.title, `${row} title`);
          compare(engine, direction.name, row, "title", before.title, after.title);
        }
        assert.equal(before.trailing.length, after.trailing.length, `${row} trailing count`);
        before.trailing.forEach((prior, index) => {
          const now = after.trailing[index]!;
          // The places along the bar are those of 48px actions, so beside a
          // plain button only the xs action's height in the bar is compared.
          if (!plain) compare(engine, direction.name, row, `trailing ${index + 1}`, prior, now);
          else if (index < xs) compare(engine, direction.name, row, `trailing ${index + 1}`, { ...prior, x: now.x }, now);
        });
      }
    }
  }
  await page.setViewportSize({ width: 800, height: 800 });
  for (const [index, bottom] of bottoms.entries()) {
    await page.goto(`http://127.0.0.1:${server.port}/?bottom=${index}`, { waitUntil: "load" });
    const before = await measureBottom(page);
    await page.addScriptTag({ url: "/elements.js", type: "module" });
    await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
    await page.evaluate(() => new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));
    compare(engine, bottom.name, "bottom-app-bar", "action", before, await measureBottom(page));
  }
};

const checkGrid = async (page: Page, engine: string) => {
  await page.setViewportSize({ width: 400, height: 800 });
  for (const grid of ["in-flow", "in-flow boxed host", "overlay", "overlay auto-placement"]) {
    const inFlow = grid.startsWith("in-flow");
    const placement = grid === "overlay auto-placement" ? "&auto=1" : "";
    const boxed = grid === "in-flow boxed host" ? "&boxed=1" : "";
    for (const type of ["", "center", "medium", "large"]) {
      for (const [dirIndex, direction] of directions.entries()) {
        const url = `${server.url.href}?grid=1&inflow=${Number(inFlow)}&type=${type}&dir=${dirIndex}${placement}${boxed}`;
        await page.goto(url, { waitUntil: "load" });
        const before = await measure(page);
        await page.addScriptTag({ url: "/elements.js", type: "module" });
        await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
        await page.evaluate(() => new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }));
        const after = await measure(page);
        const row = `grid ${grid} m-app-bar ${type || "default"}`;
        if (boxed) compare(engine, direction.name, row, "host", before.host, after.host);
        compare(engine, direction.name, row, "surface", before.surface, after.surface);
        compare(engine, direction.name, row, "following content", before.following, after.following);
        assert(before.leading && after.leading && before.title && after.title && before.trailing[0] && after.trailing[0], `${row} children`);
        compare(engine, direction.name, row, "leading", before.leading, after.leading);
        compare(engine, direction.name, row, "title", before.title, after.title);
        compare(engine, direction.name, row, "trailing 1", before.trailing[0], after.trailing[0]);
      }
    }
  }
};

test.use({
  contextOptions: {
    viewport: { width: 400, height: 800 },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
  },
});

test.beforeAll(async () => {
  const elements = await Bun.build({
    entrypoints: ["scripts/fixtures/preupgrade.ts"],
    target: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  assert(elements.success, String(elements.logs));
  elementsJs = await elements.outputs[0].text();

  release = releasePath ? await Bun.file(releasePath).json() as Record<string, Box> : undefined;

  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/base.css") return new Response(Bun.file("dist/styles/base.css"));
      if (url.pathname === "/icon-button.css") return new Response(Bun.file("dist/styles/icon-button.css"));
      if (url.pathname === "/preupgrade.css") return new Response(Bun.file("dist/elements/preupgrade.css"));
      if (url.pathname === "/elements.js") return new Response(elementsJs, { headers: { "Content-Type": "text/javascript" } });
      if (url.searchParams.get("bottom") !== null) {
        const bottom = bottoms[Number(url.searchParams.get("bottom"))];
        return new Response(pageHtml(bottomMarkup, bottom.dir, bottom.css, 800), { headers: { "Content-Type": "text/html" } });
      }
      if (url.searchParams.get("grid") !== null) {
        const type = url.searchParams.get("type") ?? "";
        const direction = directions[Number(url.searchParams.get("dir"))];
        const inFlow = url.searchParams.get("inflow") === "1";
        const gridRule = inFlow
          ? "m-app-bar::part(top-app-bar), m-app-bar:not(:defined) { position: static; }"
          : "";
        const hostRule = url.searchParams.has("boxed") ? "m-app-bar { display: block; }" : "";
        const followingPlacement = url.searchParams.has("auto") ? "" : ' style="grid-row:2"';
        const body = `<div id="grid" style="position:relative;display:grid;grid-template-rows:auto 1fr;width:400px;height:300px;margin-top:24px">${markup("m-app-bar", type, "single", true, 1)}<div id="following"${followingPlacement}>Next row</div></div>`;
        return new Response(pageHtml(body, direction.dir, `${direction.css} ${gridRule} ${hostRule}`, 400), { headers: { "Content-Type": "text/html" } });
      }
      const bar = bars[Number(url.searchParams.get("bar"))];
      const direction = directions[Number(url.searchParams.get("dir"))];
      const title = url.searchParams.get("title") as Title;
      const leading = url.searchParams.get("leading") === "1";
      const trailing = Number(url.searchParams.get("trailing"));
      const body = markup(bar.tag, bar.type, title, leading, trailing, Number(url.searchParams.get("xs")), url.searchParams.get("plain") as Plain);
      return new Response(pageHtml(body, direction.dir, direction.css, title === "wrapped" ? 280 : 400, url.searchParams.has("iconStyles")), {
        headers: { "Content-Type": "text/html" },
      });
    },
  });
});

test.afterAll(() => {
  server?.stop(true);
});

test("app bar actions", async ({ page, browserName }) => {
  failures = [];
  readings = {};
  comparisons = 0;

  if (!gridOnly && browserName !== "firefox") await checkActions(page, browserName);
  await checkGrid(page, browserName);

  if (recordPath) {
    await Bun.write(recordPath, JSON.stringify(readings));
    console.log(`Recorded ${comparisons} app bar box comparisons`);
  } else if (failures.length) {
    for (const failure of failures.slice(0, 24)) console.error(failure);
    throw new Error(`${failures.length} of ${comparisons} app bar boxes moved`);
  }
  if (!recordPath) console.log(`App bar actions and titles hold across ${comparisons} box comparisons.`);
});
