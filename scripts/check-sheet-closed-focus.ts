import assert from "node:assert/strict";
import { resolve } from "node:path";
import { firefox, webkit, type BrowserContext, type Page } from "playwright";
import { launchChromium } from "./browser-profile";
import type * as SSR from "../dist/ssr/index.js";

const dist = resolve(process.env.SHEET_FOCUS_DIST ?? resolve(import.meta.dir, "../dist"));
const { renderElement } = await import(resolve(dist, "ssr/index.js")) as typeof SSR;
const kinds = ["bottom-sheet", "side-sheet"] as const;
const variants = ["standard", "modal"] as const;
type Kind = (typeof kinds)[number];
type Mode = "factory" | "factory-top" | "element" | "server" | "pre-upgrade";
type Phase = "never" | "open" | "closing" | "closed";
const content = '<button id="inside-first">First in the sheet</button><input id="inside-input" aria-label="Inside input"><button id="inside-last">Last in the sheet</button>';
const serverMarkup = new Map(kinds.flatMap(kind => variants.flatMap(variant => {
  const attrs = { id: "sheet", headline: "Sheet", ...(variant === "modal" ? { modal: true } : {}) };
  return [
    [`${kind}/${variant}`, renderElement(`m-${kind}`, attrs, content)],
    [`${kind}/${variant}/headline`, renderElement(`m-${kind}`, attrs)],
  ];
})));
const implementation = String.raw`
const params = new URLSearchParams(location.search);
const kind = params.get("kind");
const variant = params.get("variant");
const mode = params.get("mode");
const sheetStage = document.querySelector("#stage");
let sheet = document.querySelector("#sheet");
let surface;
let show;
let close;
if (mode === "factory" || mode === "factory-top") {
  const mod = await import("/dist/components/" + kind + "/index.js");
  const create = mod[kind === "bottom-sheet" ? "createBottomSheet" : "createSideSheet"];
  const content = document.createElement("div");
  content.innerHTML = document.querySelector("#content").innerHTML;
  const api = create({ variant, title: "Sheet", content, ...(mode === "factory-top" ? { layer: "top" } : {}) });
  sheet = surface = api.element;
  sheetStage.append(sheet);
  show = () => api.open();
  close = () => api.close();
} else {
  if (mode !== "pre-upgrade") {
    await import("/dist/elements/css/" + kind + ".js");
    const mod = await import("/dist/elements/" + kind + ".js");
    mod[kind === "bottom-sheet" ? "defineBottomSheet" : "defineSideSheet"]();
  }
  if (mode === "element") {
    sheet = document.createElement("m-" + kind);
    sheet.id = "sheet";
    sheet.setAttribute("headline", "Sheet");
    sheet.toggleAttribute("modal", variant === "modal");
    sheet.append(document.querySelector("#content").content.cloneNode(true));
    sheetStage.append(sheet);
  }
  surface = sheet.shadowRoot.querySelector(".mtrl-" + kind);
  show = () => sheet.show();
  close = () => sheet.close();
}
const pane = surface.querySelector(".mtrl-" + kind + "__container");
const measureNode = node => [node.localName, node.getAttribute("aria-hidden"), node.inert, getComputedStyle(node).display];
const focus = () => {
  let node = document.activeElement;
  while (node?.shadowRoot?.activeElement) node = node.shadowRoot.activeElement;
  if (!node || node === document.body) return "body";
  if (node.id) return node.id;
  if (node === pane) return "container";
  if (node === surface) return "surface";
  return node.getAttribute("aria-label") || node.className || node.localName;
};
const rootsAnimations = () => surface.getAnimations({ subtree: true });
const tick = () => new Promise(resolve => requestAnimationFrame(resolve));
const settle = async () => {
  await tick();
  await tick();
  await Promise.all(rootsAnimations().map(animation => animation.finished.catch(() => {})));
};
window.sheetFocus = {
  focus,
  read: () => ({
    host: sheet === surface ? null : measureNode(sheet),
    surface: measureNode(surface), pane: measureNode(pane),
    openAttribute: surface.hasAttribute("open"),
    animations: rootsAnimations().filter(a => a.playState !== "finished").map(a => [a.transitionProperty ?? "", a.effect.getTiming().duration]),
    rect: [pane.getBoundingClientRect().x, pane.getBoundingClientRect().y],
  }),
  settle,
  async show() {
    document.querySelector("#before").focus();
    show();
    pane.getBoundingClientRect();
    await tick();
  },
  focusInside() { document.querySelector("#inside-first").focus(); return focus(); },
  close() {
    close();
    pane.getBoundingClientRect();
  },
  pause() { for (const animation of rootsAnimations()) animation.pause(); },
  async finish() {
    for (const animation of rootsAnimations()) animation.finish();
    await tick();
    await tick();
  },
};
`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/dist/")) {
      const file = Bun.file(resolve(dist, url.pathname.slice(6)));
      return new Response(file);
    }
    if (url.pathname === "/blank") return new Response("<!doctype html><body>", { headers: { "Content-Type": "text/html" } });
    if (url.pathname === "/fixture.js") return new Response(implementation, { headers: { "Content-Type": "text/javascript" } });
    const sheet = url.searchParams.get("mode")?.match(/^(server|pre-upgrade)$/)
      ? serverMarkup.get(`${url.searchParams.get("kind")}/${url.searchParams.get("variant")}${url.searchParams.has("headline-only") ? "/headline" : ""}`) : "";
    return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<link rel="stylesheet" href="/dist/styles.css"><link rel="stylesheet" href="/dist/elements/preupgrade.css">
</head><body><button id="before">Before</button><div id="stage">${sheet}</div><button id="after">After</button>
<template id="content">${content}</template><script type="module" src="/fixture.js"></script></body></html>`,
    { headers: { "Content-Type": "text/html" } });
  },
});

type Reading = {
  host: [string, string | null, boolean, string] | null;
  surface: [string, string | null, boolean, string];
  pane: [string, string | null, boolean, string];
  openAttribute: boolean;
  animations: [string, number][];
  rect: [number, number];
};
declare global {
  interface Window {
    sheetFocus: {
      focus: () => string;
      read: () => Reading;
      settle: () => Promise<void>;
      show: () => Promise<void>;
      focusInside: () => string;
      close: () => void;
      pause: () => void;
      finish: () => Promise<void>;
    };
  }
}

async function tabs(page: Page, key: string, count: number): Promise<string[]> {
  const names = [];
  for (let step = 0; step < count; step++) {
    await page.keyboard.press(key);
    names.push(await page.evaluate(() => window.sheetFocus.focus()));
  }
  return names;
}

/** Check the same declarative surface before definition, in its new realm and after upgrade. */
async function checkAdoption(page: Page, kind: Kind, key: string): Promise<void> {
  await page.evaluate(async () => {
    const frame = document.createElement("iframe");
    const loaded = new Promise<void>(done => frame.addEventListener("load", () => done(), { once: true }));
    frame.src = "/blank";
    document.body.append(frame);
    await loaded;
    const host = document.querySelector("#sheet")!;
    const root = host.shadowRoot!;
    if (!root || !host.hasAttribute("data-mtrl-ssr")) throw new Error("Missing declarative shadow root");
    frame.contentDocument!.body.append(host);
  });
  const frame = page.frames().at(-1)!;
  const result = await frame.evaluate(async (name) => {
    const host = document.getElementById("sheet")!;
    const root = host.shadowRoot!;
    const state = () => {
      const surface = root.querySelector<HTMLElement>(`.mtrl-${name}`)!;
      return [surface.inert, surface.getAttribute("aria-hidden")];
    };
    const adopted = state();
    await import("/dist/elements/css/" + name + ".js");
    const mod = await import("/dist/elements/" + name + ".js");
    mod[name === "bottom-sheet" ? "defineBottomSheet" : "defineSideSheet"]();
    const before = document.createElement("input");
    before.id = "frame-before";
    before.setAttribute("aria-label", "Before");
    const after = document.createElement("input");
    after.id = "frame-after";
    after.setAttribute("aria-label", "After");
    host.before(before);
    host.after(after);
    return { adopted, upgraded: state(), sameRoot: root === host.shadowRoot };
  }, kind);
  assert.deepEqual(result, { adopted: [true, "true"], upgraded: [true, "true"], sameRoot: true });
  await frame.locator("#frame-before").click();
  await frame.locator("#frame-before").focus();
  assert.equal(await frame.evaluate(() => document.activeElement?.id), "frame-before");
  await page.keyboard.press(key);
  assert.equal(await frame.evaluate(() => document.activeElement?.id), "frame-after");
}

async function checkAppInert(page: Page): Promise<void> {
  const retained = await page.evaluate(async () => {
    await window.sheetFocus.show();
    const root = document.querySelector<HTMLElement>("#stage > .mtrl-bottom-sheet, #stage > .mtrl-side-sheet")!;
    const inside = root.querySelector<HTMLElement>("#inside-input")!;
    inside.inert = true;
    root.inert = true;
    window.sheetFocus.close();
    await window.sheetFocus.show();
    const reopened = [root.inert, inside.inert, root.getAttribute("aria-hidden")];
    root.inert = false;
    window.sheetFocus.close();
    const libraryClosed = root.inert;
    await window.sheetFocus.show();
    const dismissed = [root.inert, inside.inert];
    window.sheetFocus.close();
    root.setAttribute("inert", "app");
    await window.sheetFocus.show();
    return { reopened, libraryClosed, dismissed, explicit: root.getAttribute("inert") };
  });
  assert.deepEqual(retained, {
    reopened: [true, true, "false"], libraryClosed: true, dismissed: [false, true], explicit: "app",
  });
}

async function checkModalLifecycle(page: Page, kind: Kind, key: string): Promise<void> {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => window.sheetFocus.show());
  assert.equal(await page.evaluate(() => window.sheetFocus.focus()), "container", "opening focus lands on the sheet");
  await page.mouse.click(12, 12);
  const dismissed = await page.evaluate(() => ({
    inert: window.sheetFocus.read().surface[2],
    focus: window.sheetFocus.focus(),
    motion: window.sheetFocus.read().animations,
  }));
  assert.deepEqual(dismissed, { inert: true, focus: "before", motion: [] }, "reduced-motion scrim close");

  await page.emulateMedia({ reducedMotion: "no-preference" });
  const interrupted = await page.evaluate(async () => {
    await window.sheetFocus.show();
    window.sheetFocus.close();
    const closed = window.sheetFocus.read().surface[2];
    await window.sheetFocus.show();
    const reopened = window.sheetFocus.read().surface[2];
    const outerButton = document.querySelector<HTMLElement>("#inside-first")!;
    const child = document.createElement(document.getElementById("sheet")!.localName) as HTMLElement & {
      show(): void;
      close(): void;
    };
    child.setAttribute("modal", "");
    child.setAttribute("headline", "Nested sheet");
    outerButton.after(child);
    outerButton.focus();
    child.show();
    const childSurface = child.shadowRoot!.querySelector<HTMLElement>(".mtrl-bottom-sheet, .mtrl-side-sheet")!;
    const childOpen = childSurface.inert;
    child.close();
    const childClosed = childSurface.inert;
    const nestedReturn = window.sheetFocus.focus();
    document.getElementById("before")!.remove();
    window.sheetFocus.close();
    return { closed, reopened, childOpen, childClosed, nestedReturn };
  });
  assert.deepEqual(interrupted, {
    closed: true, reopened: false, childOpen: false, childClosed: true, nestedReturn: "inside-first",
  }, kind);
  // Engines may blur the now-inert focused node at the next style update.
  await page.waitForFunction(() => window.sheetFocus.focus() === "body");
  assert.equal((await tabs(page, key, 1))[0], "after", "Tab after close with the opener gone");
}

async function checkHeadlineOnly(page: Page, kind: Kind, variant: (typeof variants)[number], key: string): Promise<void> {
  const label = `${kind} ${variant} without body content`;
  const url = new URL(server.url);
  for (const mode of ["pre-upgrade", "server"]) {
    url.search = new URLSearchParams({ kind, variant, mode, "headline-only": "yes" }).toString();
    await page.goto(url.href);
    await page.waitForFunction(() => !!window.sheetFocus);
    const reading = await page.evaluate(() => {
      const host = document.getElementById("sheet")!;
      const surface = host.shadowRoot!.querySelector(".mtrl-bottom-sheet, .mtrl-side-sheet")!;
      return [host.isConnected, surface.getAttribute("aria-hidden"), surface.getAttribute("inert")];
    });
    assert.deepEqual(reading, [true, "true", ""], `${label} ${mode} has an inert surface`);
    await page.locator("#before").focus();
    assert.equal((await tabs(page, key, 1))[0], "after", `${label} ${mode} skips the closed sheet`);
  }
  await page.evaluate(() => window.sheetFocus.show());
  assert.deepEqual(await page.evaluate(() => window.sheetFocus.read().surface.slice(1, 3)), ["false", false], label);
  assert.equal((await tabs(page, key, 1))[0], kind === "bottom-sheet" ? "Expand sheet" : "Close", `${label} first Tab after opening`);
}

async function checkInertReasons(page: Page): Promise<void> {
  await page.goto(new URL("/blank", server.url).href);
  const result = await page.evaluate(async () => {
    const bottom = "/dist/components/bottom-sheet/index.js";
    const side = "/dist/components/side-sheet/index.js";
    const { createBottomSheet } = await import(bottom) as typeof import("../src/components/bottom-sheet");
    const { createSideSheet } = await import(side) as typeof import("../src/components/side-sheet");

    const background = createBottomSheet({ variant: "standard", content: "Background" });
    const content = document.createElement("div");
    const parent = createSideSheet({ variant: "modal", content });
    const child = createBottomSheet({ variant: "modal", content: "Nested modal" });
    content.append(child.element);
    document.body.append(background.element, parent.element);

    parent.open();
    parent.close();
    const closeFirst = background.element.inert;
    background.open();
    const opened = background.element.inert;

    parent.open();
    child.open();
    const both = background.element.inert;
    child.close();
    const one = background.element.inert;
    background.close();
    parent.close();
    const modalFirst = background.element.inert;

    background.open();
    parent.open();
    background.element.remove();
    background.close();
    parent.close();
    const detached = background.element.inert;
    document.body.append(background.element);
    const reattached = background.element.inert;

    return { closeFirst, opened, both, one, modalFirst, detached, reattached };
  });
  assert.deepEqual(result, {
    closeFirst: true, opened: false, both: true, one: true, modalFirst: true, detached: true, reattached: true,
  }, "each inert reason releases independently");
}

async function checkOtherModalWriters(page: Page): Promise<void> {
  await page.goto(new URL("/blank", server.url).href);
  const results = await page.evaluate(async () => {
    const bottom = "/dist/components/bottom-sheet/index.js";
    const dialogModule = "/dist/components/dialog/index.js";
    const drawerModule = "/dist/components/drawer/index.js";
    const { createBottomSheet } = await import(bottom) as typeof import("../src/components/bottom-sheet");
    const { createDialog } = await import(dialogModule) as typeof import("../src/components/dialog");
    const { createDrawer } = await import(drawerModule) as typeof import("../src/components/drawer");
    const results = [];
    for (const writer of ["dialog", "drawer"]) {
      const waitForHold = async (sheet: HTMLElement) => {
        for (let frame = 0; frame < 30 && !sheet.inert; frame++) {
          await new Promise<void>(done => requestAnimationFrame(() => done()));
        }
        return sheet.inert;
      };
      const sheet = createBottomSheet({ variant: "standard", content: "Sheet" });
      const modal = writer === "dialog"
        ? createDialog({ title: "Modal", content: "Page dialog" })
        : createDrawer({ variant: "modal", items: [{ id: "item", label: "Item" }] });
      const witness = document.createElement("button");
      document.body.append(sheet.element, witness);
      if (writer === "drawer") document.body.append(modal.element);
      sheet.open();
      modal.open();
      const held = await waitForHold(witness) && sheet.element.inert;
      sheet.close();
      modal.close();
      const modalFirst = sheet.element.inert;
      modal.open();
      const whileClosed = await waitForHold(witness) && sheet.element.inert;
      modal.close();
      const closeFirst = sheet.element.inert;
      sheet.open();
      const reopened = sheet.element.inert;
      modal.destroy();
      sheet.destroy();
      witness.remove();
      results.push({ writer, held, modalFirst, whileClosed, closeFirst, reopened });
    }
    return results;
  });
  assert.deepEqual(results, ["dialog", "drawer"].map(writer => ({
    writer, held: true, modalFirst: true, whileClosed: true, closeFirst: true, reopened: false,
  })), "page dialog and drawer release only their own inert reason");
}

const report = process.argv.includes("--report");
const overlapOnly = process.argv.includes("--overlap-only");
const writersOnly = process.argv.includes("--writers-only");
const selectedEngine = process.argv.find(arg => arg.startsWith("--engine="))?.split("=")[1];
const failures: string[] = [];
let count = 0;
const engines = ["chromium", "firefox", "webkit"] as const;
async function run(engine: (typeof engines)[number], context: BrowserContext): Promise<void> {
  const page = await context.newPage();
  if (writersOnly) {
    await checkOtherModalWriters(page);
    return;
  }
  if (overlapOnly) {
    await checkInertReasons(page);
    return;
  }
  const key = engine === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const kind of kinds) {
    for (const variant of variants) {
      const modes: Mode[] = ["factory", "element", "server", "pre-upgrade"];
      if (variant === "modal") modes.push("factory-top");
      for (const mode of modes) {
        const url = new URL(server.url);
        url.search = new URLSearchParams({ kind, variant, mode }).toString();
        await page.goto(url.href);
        await page.waitForFunction(() => !!window.sheetFocus, { timeout: 5000 });
        const row = async (phase: Phase, returnFocus?: string) => {
          await page.locator("#before").focus();
          const reading = await page.evaluate(() => window.sheetFocus.read());
          const order = await tabs(page, key, 6);
          console.log(JSON.stringify({ engine, kind, variant, mode, phase, returnFocus, reading, order }));
          count++;
          if (phase !== "open" && (order[0] !== "after" || !order.every(name => ["before", "after", "body"].includes(name)) || reading.surface[1] !== "true" || !reading.surface[2])) {
            failures.push(`${engine} ${kind} ${variant} ${mode} ${phase}: ${order.join(" → ")}`);
          }
          if (phase === "open" && (reading.surface[1] !== "false" || reading.surface[2] || !order.some(name => name.startsWith("inside-")))) {
            failures.push(`${engine} ${kind} ${variant} ${mode} open: the contents cannot be reached`);
          }
          if ((phase === "open" || phase === "closing") && !reading.animations.some(([property]) => property === "transform")) {
            failures.push(`${engine} ${kind} ${variant} ${mode} ${phase}: the transform did not animate`);
          }
          if (variant === "modal" && phase === "closing" && returnFocus !== "before") {
            failures.push(`${engine} ${kind} ${variant} ${mode} closing: focus returned to ${returnFocus}`);
          }
        };
        await page.evaluate(() => window.sheetFocus.settle());
        await row("never");
        if (mode === "pre-upgrade") {
          if (!report) await checkAdoption(page, kind, key);
          continue;
        }
        await page.evaluate(() => window.sheetFocus.show());
        await row("open");
        await page.evaluate(() => window.sheetFocus.settle());
        assert.equal(await page.evaluate(() => window.sheetFocus.focusInside()), "inside-first");
        const returnFocus = await page.evaluate(() => {
          window.sheetFocus.close();
          window.sheetFocus.pause();
          return window.sheetFocus.focus();
        });
        await row("closing", returnFocus);
        await page.evaluate(() => window.sheetFocus.finish());
        await row("closed");
        if (!report && mode === "factory" && variant === "standard") await checkAppInert(page);
        if (!report && mode === "element" && variant === "modal") await checkModalLifecycle(page, kind, key);
      }
      if (!report) await checkHeadlineOnly(page, kind, variant, key);
    }
  }
  assert.deepEqual(errors, []);
  if (!report) {
    await checkInertReasons(page);
    await checkOtherModalWriters(page);
  }
}

try {
  for (const engine of engines) {
    if (selectedEngine && engine !== selectedEngine) continue;
    const browser = engine === "chromium" ? undefined : await { firefox, webkit }[engine].launch();
    const context = browser ? await browser.newContext() : await launchChromium({ headless: true });
    try { await run(engine, context); }
    finally {
      await context.close();
      await browser?.close();
    }
  }
} finally {
  server.stop(true);
}
console.log(`${count} rows, ${failures.length} failures`);
if (!report) assert.deepEqual(failures, [], "Closed sheets leave the Tab order and restore modal focus.");
