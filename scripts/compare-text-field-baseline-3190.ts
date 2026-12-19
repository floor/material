// Compares the `baseline` filled text field with the stable 3.19.0 filled
// field, per state, in Chromium and WebKit.
//
// Usage: MTRL_3190_DIST=/path/to/v3.19.0/dist bun scripts/compare-text-field-baseline-3190.ts
// The 3.19.0 dist is served at /v3190/ and this checkout's dist at /cur/.
import { resolve, join } from "node:path";
import { webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const dist = resolve(root, "dist");
const old = process.env.MTRL_3190_DIST;
if (!old) throw new Error("MTRL_3190_DIST is required");

const html = `<!doctype html><html data-theme="baseline" data-theme-mode="light"><meta charset="utf-8">
<body style="margin:0;padding:32px"></body></html>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(req) {
    const p = new URL(req.url).pathname;
    if (p === "/") return new Response(html, { headers: { "content-type": "text/html" } });
    const map = p.startsWith("/v3190/") ? [old, p.slice(7)] : p.startsWith("/cur/") ? [dist, p.slice(5)] : null;
    if (map) {
      const filename = resolve(join(map[0], map[1]));
      if (filename.startsWith(map[0])) {
        const file = Bun.file(filename);
        if (await file.exists()) return new Response(file);
      }
    }
    return new Response("", { status: 404 });
  },
});

const STATES = ["rest", "hover", "focus", "error", "error-hover", "disabled"] as const;
type State = (typeof STATES)[number];

type Reading = Record<string, string | number>;

const read = (page: Page): Promise<Reading> => page.evaluate(() => {
  const rootEl = document.querySelector<HTMLElement>(".mtrl-text-field")!;
  const field = rootEl.querySelector<HTMLElement>(".mtrl-text-field__field")!;
  const input = rootEl.querySelector<HTMLElement>(".mtrl-text-field__input")!;
  const label = rootEl.querySelector<HTMLElement>(".mtrl-text-field__label")!;
  const supporting = rootEl.querySelector<HTMLElement>(".mtrl-text-field__supporting")!;
  const is = getComputedStyle(input);
  const ls = getComputedStyle(label);
  const ss = getComputedStyle(supporting);
  const before = getComputedStyle(field, "::before");
  const rootBox = rootEl.getBoundingClientRect();
  const labelBox = label.getBoundingClientRect();
  const fieldBox = field.getBoundingClientRect();
  const r = (n: number) => Math.round(n * 100) / 100;
  return {
    radius: [is.borderTopLeftRadius, is.borderTopRightRadius, is.borderBottomRightRadius, is.borderBottomLeftRadius].join(" "),
    background: is.backgroundColor,
    backgroundImage: is.backgroundImage,
    inputColor: is.color,
    caret: is.caretColor,
    inputPadding: [is.paddingTop, is.paddingRight, is.paddingBottom, is.paddingLeft].join(" "),
    indicator: [is.borderBottomWidth, is.borderBottomColor].join(" "),
    before: [before.content, before.opacity, before.height, before.backgroundColor, before.borderTopWidth, before.borderTopColor].join(" "),
    labelColor: ls.color,
    labelOpacity: ls.opacity,
    labelBox: [r(labelBox.left - rootBox.left), r(labelBox.top - fieldBox.top), r(labelBox.top + labelBox.height / 2 - fieldBox.top)].join(" "),
    supportColor: ss.color,
    supportOpacity: ss.opacity,
    supportPadding: [ss.paddingTop, ss.paddingRight, ss.paddingLeft].join(" "),
    supportLineHeight: ss.lineHeight,
  };
});

const mount = async (page: Page, state: State, mode: "v3190" | "baseline"): Promise<void> => {
  await page.evaluate(async ({ state, mode }) => {
    document.body.replaceChildren();
    const href = mode === "v3190" ? "/v3190/styles.css" : "/cur/styles.css";
    if (document.querySelector("link[data-mode]")?.getAttribute("data-mode") !== mode) {
      for (const l of document.querySelectorAll("link[data-mode]")) l.remove();
      await new Promise<void>((res, rej) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = href;
        link.setAttribute("data-mode", mode);
        link.onload = () => res();
        link.onerror = () => rej(new Error(`styles ${href}`));
        document.head.append(link);
      });
    }
    const url = mode === "v3190" ? "/v3190/components/text-field/index.js" : "/cur/components/text-field/index.js";
    const mod = await import(url) as { default?: (c: object) => { element: HTMLElement }; createTextField?: (c: object) => { element: HTMLElement } };
    const create = mode === "v3190" ? (mod.default ?? mod.createTextField)! : (mod.createTextField ?? mod.default)!;
    const error = state === "error" || state === "error-hover";
    const disabled = state === "disabled";
    const field = create({ ...(mode === "baseline" ? { variant: "baseline" } : {}), label: "Name", supportingText: "Help", error, disabled });
    field.element.style.width = "280px";
    document.body.append(field.element);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, { state, mode });
  if (state === "hover" || state === "error-hover") await page.locator(".mtrl-text-field").hover();
  if (state === "focus") await page.locator(".mtrl-text-field__input").focus();
  await page.waitForTimeout(250);
};

const run = async (name: string, page: Page): Promise<void> => {
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light", forcedColors: "none" });
  await page.goto(`http://127.0.0.1:${server.port}/`);
  await page.waitForFunction(() => document.readyState === "complete");
  console.log(`== ${name}`);
  let equal = 0;
  for (const state of STATES) {
    const hovered = state === "hover" || state === "error-hover";
    // Leave the pointer outside the field for every state that is not a hover
    // one, so a replaced field under the pointer does not pick up :hover.
    if (!hovered) await page.mouse.move(0, 0);
    await mount(page, state, "v3190");
    if (!hovered) await page.mouse.move(0, 0);
    await page.waitForTimeout(200);
    const a = await read(page);
    await mount(page, state, "baseline");
    if (!hovered) await page.mouse.move(0, 0);
    await page.waitForTimeout(200);
    const b = await read(page);
    for (const key of Object.keys(a)) {
      if (a[key] === b[key]) { equal++; continue; }
      console.log(`${name} ${state}.${key}: v3.19.0=${a[key]} | baseline=${b[key]}`);
    }
  }
  console.log(`${name}: identical properties=${equal}`);
};

const chromium = await launchChromium({ viewport: { width: 800, height: 600 } });
try {
  await run("chromium", await chromium.newPage());
} finally {
  await chromium.close();
}
let wk: Awaited<ReturnType<typeof webkit.launch>> | null = null;
try {
  wk = await webkit.launch({ headless: true });
  const page = await wk.newPage({ viewport: { width: 800, height: 600 } });
  await run("webkit", page);
} finally {
  if (wk) await wk.close();
  server.stop(true);
}
