#!/usr/bin/env bun
// The pre-upgrade score unions the bar's box, not the light-DOM actions.
// A wrapping title must not move the leading icon or the trailing actions
// when the bar upgrades. Chromium and WebKit, in LTR, dir=rtl, and an
// inherited direction: rtl with no dir attribute.
//
//   bun run build && bun run scripts/check-app-bar-actions.ts

import assert from "node:assert/strict";
import { webkit, type Browser, type BrowserContext, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

const ICON = "<svg viewBox='0 0 24 24'><path d='M4 4h16v16H4z'/></svg>";
const TITLE = "Quarterly material shipment and the coastal warehouse inventory that wraps past the actions";
const LIMIT = 0.5;

const bars = [
  { name: "app-bar", tag: "m-app-bar", type: "" },
  { name: "top-app-bar", tag: "m-top-app-bar", type: "" },
  { name: "top-app-bar medium", tag: "m-top-app-bar", type: "medium" },
  { name: "top-app-bar large", tag: "m-top-app-bar", type: "large" },
] as const;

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

const markup = (tag: string, type: string): string => {
  const typeAttr = type ? ` type="${type}"` : "";
  const button = (slot: string, label: string) =>
    `<m-icon-button slot="${slot}" aria-label="${label}" icon="${ICON}"></m-icon-button>`;
  return `<${tag}${typeAttr}>${button("leading", "Menu")}${TITLE}${button("trailing", "Search")}${button("trailing", "More")}</${tag}>`;
};

const pageHtml = (body: string, dir: string, css: string, width: number): string => `<!doctype html>
<html data-theme="baseline"${dir ? ` dir="${dir}"` : ""}><head>
<link rel="stylesheet" href="/base.css">
<link rel="stylesheet" href="/preupgrade.css">
<style>html, body { margin: 0 } body { width: ${width}px } ${css}</style>
</head><body>${body}</body></html>`;

// direction: rtl on an unpositioned ancestor, with no dir attribute. The
// bottom bar's action has to stay put when the bar upgrades. dir=rtl on
// that same ancestor is the control.
const bottomMarkup = `<div id="frame" style="width:360px"><m-bottom-app-bar><m-icon-button icon="${ICON}" aria-label="Search"></m-icon-button></m-bottom-app-bar></div>`;
const bottoms = [
  { name: "direction:rtl", frameDir: "", css: "#frame { direction: rtl }" },
  { name: "dir=rtl", frameDir: "rtl", css: "" },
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
      const frame = bottom.frameDir ? bottomMarkup.replace("<div ", `<div dir="${bottom.frameDir}" `) : bottomMarkup;
      return new Response(pageHtml(frame, "", bottom.css, 800), { headers: { "Content-Type": "text/html" } });
    }
    const bar = bars[Number(url.searchParams.get("bar"))];
    const direction = directions[Number(url.searchParams.get("dir"))];
    return new Response(pageHtml(markup(bar.tag, bar.type), direction.dir, direction.css, 400), {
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
  const host = document.body.firstElementChild!;
  return {
    leading: box(host.querySelector("[slot='leading']")!),
    trailing: [...host.querySelectorAll("[slot='trailing']")].map(box),
  };
});

const measureBottom = (page: Page) => page.evaluate(() => {
  const button = document.querySelector("m-bottom-app-bar m-icon-button")!;
  const rect = button.getBoundingClientRect();
  return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
});

const failures: string[] = [];
const round = (value: number) => value.toFixed(2);

const compare = (engine: string, direction: string, bar: string, action: string, before: Box, after: Box) => {
  const dx = after.x - before.x;
  const dy = after.y - before.y;
  const dw = after.w - before.w;
  const dh = after.h - before.h;
  const ok = Math.abs(dx) <= LIMIT && Math.abs(dy) <= LIMIT && Math.abs(dw) <= LIMIT && Math.abs(dh) <= LIMIT;
  const line = `${ok ? "ok" : "FAIL"} ${engine} ${direction} ${bar} ${action} before ${round(before.x)},${round(before.y)} ${round(before.w)}x${round(before.h)} after ${round(after.x)},${round(after.y)} ${round(after.w)}x${round(after.h)} d ${round(dx)},${round(dy)} ${round(dw)}x${round(dh)}`;
  console.log(line);
  if (!ok) failures.push(line);
};

const check = async (page: Page, engine: string) => {
  await page.setViewportSize({ width: 400, height: 800 });
  for (const [barIndex, bar] of bars.entries()) {
    for (const [dirIndex, direction] of directions.entries()) {
      const url = `http://127.0.0.1:${server.port}/?bar=${barIndex}&dir=${dirIndex}`;
      await page.goto(url, { waitUntil: "load" });
      const before = await measure(page);
      await page.addScriptTag({ url: "/elements.js", type: "module" });
      await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
      await page.evaluate(() => new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }));
      const after = await measure(page);
      compare(engine, direction.name, bar.name, "leading", before.leading, after.leading);
      assert.equal(before.trailing.length, after.trailing.length, `${bar.name} trailing count`);
      before.trailing.forEach((prior, index) => {
        compare(engine, direction.name, bar.name, `trailing ${index + 1}`, prior, after.trailing[index]!);
      });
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

const options = { viewport: { width: 400, height: 800 }, deviceScaleFactor: 1, reducedMotion: "reduce" as const };
try {
  const chromium = await launchChromium(options);
  try {
    await check(await chromium.newPage(), "chromium");
  } finally {
    await chromium.close();
  }
  const browser: Browser = await webkit.launch();
  try {
    const context: BrowserContext = await browser.newContext(options);
    await check(await context.newPage(), "webkit");
  } finally {
    await browser.close();
  }
} finally {
  server.stop(true);
}

if (failures.length) {
  console.error(`${failures.length} action box${failures.length === 1 ? "" : "es"} moved`);
  process.exit(1);
}
console.log("app bar actions hold");
