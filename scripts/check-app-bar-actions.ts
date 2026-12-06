#!/usr/bin/env bun
// The pre-upgrade score unions the bar's box, not the light-DOM actions.
// Titles and slotted actions must hold their boxes through upgrade. Chromium
// and WebKit, in LTR, dir=rtl, and inherited direction: rtl. A recorded release
// run also checks that any known differences are no worse than the release.
//
//   bun run build && bun run scripts/check-app-bar-actions.ts

import assert from "node:assert/strict";
import { firefox, webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

const ICON = "<svg viewBox='0 0 24 24'><path d='M4 4h16v16H4z'/></svg>";
const TITLE = "Quarterly material shipment and the coastal warehouse inventory that wraps past the actions";
const LIMIT = 0.5;
const gridOnly = process.argv.includes("--grid-only");

const bars = ["m-app-bar", "m-top-app-bar"].flatMap(tag =>
  ["", "small", "center", "medium", "large"].map(type => ({ name: `${tag} ${type || "default"}`, tag, type })));

const directions = [
  { name: "ltr", dir: "", css: "" },
  { name: "dir=rtl", dir: "rtl", css: "" },
  { name: "direction:rtl", dir: "", css: "html { direction: rtl }" },
] as const;

const elements = await Bun.build({
  entrypoints: ["scripts/fixtures/preupgrade.ts"],
  target: "browser",
  define: { "process.env.NODE_ENV": '"production"' },
});
assert(elements.success, String(elements.logs));
const elementsJs = await elements.outputs[0].text();

type Title = "single" | "wrapped" | "text";
const markup = (tag: string, type: string, titleKind: Title, leading: boolean, trailing: number): string => {
  const typeAttr = type ? ` type="${type}"` : "";
  const button = (slot: string, label: string) =>
    `<m-icon-button slot="${slot}" aria-label="${label}" icon="${ICON}"></m-icon-button>`;
  const title = titleKind === "wrapped" ? `<span id="title" style="white-space:normal">${TITLE}</span>`
    : titleKind === "single" ? '<span id="title">Inbox</span>' : TITLE;
  const actions = Array.from({ length: trailing }, (_, index) => button("trailing", `Action ${index + 1}`)).join("");
  return `<${tag}${typeAttr}>${leading ? button("leading", "Menu") : ""}${title}${actions}</${tag}>`;
};

const pageHtml = (body: string, dir: string, css: string, width: number): string => `<!doctype html>
<html data-theme="baseline"${dir ? ` dir="${dir}"` : ""}><head>
<link rel="stylesheet" href="/base.css">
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

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/base.css") return new Response(Bun.file("dist/styles/base.css"));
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
    return new Response(pageHtml(markup(bar.tag, bar.type, title, leading, trailing), direction.dir, direction.css, title === "wrapped" ? 280 : 400), {
      headers: { "Content-Type": "text/html" },
    });
  },
});

interface Box { x: number; y: number; w: number; h: number }

const measure = (page: Page) => page.evaluate(() => {
  const box = (element: Element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
  };
  const host = document.querySelector("m-app-bar, m-top-app-bar")!;
  const surface = host.shadowRoot?.querySelector(".mtrl-top-app-bar") ?? host;
  const leading = host.querySelector("[slot=leading]");
  return {
    host: box(host),
    surface: box(surface),
    following: box(document.querySelector("#following")!),
    title: host.querySelector("#title") ? box(host.querySelector("#title")!) : undefined,
    leading: leading ? box(leading) : undefined,
    trailing: [...host.querySelectorAll("[slot='trailing']")].map(box),
  };
});

const measureBottom = (page: Page) => page.evaluate(() => {
  const button = document.querySelector("m-bottom-app-bar m-icon-button")!;
  const rect = button.getBoundingClientRect();
  return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
});

const failures: string[] = [];
const releasePath = process.env.APP_BAR_BASELINE;
const recordPath = process.env.APP_BAR_RECORD;
const release = releasePath ? await Bun.file(releasePath).json() as Record<string, Box> : undefined;
const readings: Record<string, Box> = {};
let comparisons = 0;
const round = (value: number) => value.toFixed(2);
const coordinates = ["x", "y", "w", "h"] as const;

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
  const cases: { title: Title; leading: boolean; trailing: number }[] = [
    { title: "text", leading: true, trailing: 2 },
    ...(["single", "wrapped"] as const).flatMap(title =>
      [false, true].flatMap(leading => [1, 2, 3].map(trailing => ({ title, leading, trailing })))),
  ];
  for (const [barIndex, bar] of bars.entries()) {
    for (const [dirIndex, direction] of directions.entries()) {
      for (const { title, leading, trailing } of cases) {
        await page.setViewportSize({ width: title === "wrapped" ? 280 : 400, height: 800 });
        const url = `${server.url.href}?bar=${barIndex}&dir=${dirIndex}&title=${title}&leading=${Number(leading)}&trailing=${trailing}`;
        await page.goto(url, { waitUntil: "load" });
        const before = await measure(page);
        await page.addScriptTag({ url: "/elements.js", type: "module" });
        await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
        await page.evaluate(() => new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }));
        const row = `${bar.name} ${title}, ${leading ? "with" : "no"} leading, ${trailing} trailing`;
        const after = await measure(page);
        if (leading) {
          assert(before.leading && after.leading, `${row} leading action`);
          compare(engine, direction.name, row, "leading", before.leading, after.leading);
        }
        compare(engine, direction.name, row, "surface", before.surface, after.surface);
        compare(engine, direction.name, row, "following content", before.following, after.following);
        if (title !== "text") {
          assert(before.title && after.title, `${row} title`);
          compare(engine, direction.name, row, "title", before.title, after.title);
        }
        assert.equal(before.trailing.length, after.trailing.length, `${row} trailing count`);
        before.trailing.forEach((prior, index) => {
          compare(engine, direction.name, row, `trailing ${index + 1}`, prior, after.trailing[index]!);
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

const options = { viewport: { width: 400, height: 800 }, deviceScaleFactor: 1, reducedMotion: "reduce" as const };
try {
  const chromium = await launchChromium(options);
  try {
    const page = await chromium.newPage();
    if (!gridOnly) await checkActions(page, "chromium");
    await checkGrid(page, "chromium");
  } finally {
    await chromium.close();
  }
  for (const engine of [firefox, webkit]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage(options);
      if (!gridOnly && engine === webkit) await checkActions(page, engine.name());
      await checkGrid(page, engine.name());
    } finally {
      await browser.close();
    }
  }
} finally {
  server.stop(true);
}

if (recordPath) {
  await Bun.write(recordPath, JSON.stringify(readings));
  console.log(`Recorded ${comparisons} app bar box comparisons`);
} else if (failures.length) {
  for (const failure of failures.slice(0, 24)) console.error(failure);
  console.error(`${failures.length} of ${comparisons} app bar boxes moved`);
  process.exit(1);
}
if (!recordPath) console.log(`App bar actions and titles hold across ${comparisons} box comparisons.`);
