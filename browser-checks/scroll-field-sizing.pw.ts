/**
 * Scroll Field sizing browser check (Chromium and WebKit).
 *
 * Covers #1878:
 *  - Width hugs: max(size minimum width, widest value + padding) in scroll and
 *    input mode, so the active text box stays inside the container content box
 *    and typed text is not cut.
 *  - The default height crops the neighbouring rows at the container edges.
 *  - Fill and fixed sizing still override the hugged width.
 *  - SSR keeps 0 px shift on upgrade with the hugged width.
 *
 *   bun run scripts/check-scroll-field-sizing.ts
 */
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import type { Browser, Page } from "./fixtures";
import { renderElement } from "../dist/ssr/index.js";
import { engines, test } from "./fixtures";

engines("chromium", "webkit");

const root = resolve(import.meta.dir, "..");
const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

const ssrMarkup = renderElement("m-scroll-field", {
  label: "Amount",
  values: "0,500,2000",
  value: "2000",
  size: "medium",
});

const pageHtml = (body: string, script = "") =>
  `<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8">` +
  `<link rel="stylesheet" href="/dist/styles/base.css"><link rel="stylesheet" href="/dist/styles/scroll-field.css">` +
  `<style>body{margin:24px}</style></head><body>${body}${script}</body></html>`;

const harness = pageHtml(
  `<div id="host"></div>`,
  `<script type="module">
    import { createScrollField } from "/dist/components/scroll-field/index.js";
    import { defineScrollField } from "/dist/components/scroll-field/element.js";
    import "/dist/elements/css/scroll-field.js";
    window.__m = { createScrollField, defineScrollField };
  </script>`,
);

let server: ReturnType<typeof Bun.serve>;
let baseUrl: string;
test.beforeAll(() => {
server = Bun.serve({
  port: 0,
  async fetch(req) {
    const url = new URL(req.url);
    const path = decodeURIComponent(url.pathname);
    if (path === "/favicon.ico") return new Response("", { status: 204 });
    if (path === "/harness.html") return new Response(harness, { headers: { "content-type": mime[".html"]! } });
    if (path === "/ssr.html") {
      return new Response(
        pageHtml(
          `<div id="ssr-host">${ssrMarkup}</div>`,
          `<script type="module">
            import { defineScrollField } from "/dist/components/scroll-field/element.js";
            import "/dist/elements/css/scroll-field.js";
            window.__defineScrollField = defineScrollField;
          </script>`,
        ),
        { headers: { "content-type": mime[".html"]! } },
      );
    }
    const file = Bun.file(join(root, path));
    if (!(await file.exists())) return new Response("Not found", { status: 404 });
    const ext = path.slice(path.lastIndexOf("."));
    return new Response(file, { headers: { "content-type": mime[ext] ?? "application/octet-stream" } });
  },
});

baseUrl = `http://127.0.0.1:${server.port}`;
});
test.afterAll(() => { server.stop(); });
let failures: string[];
const check = (cond: boolean, msg: string): void => {
  if (!cond) failures.push(msg);
};
const round = (n: number): number => Math.round(n * 100) / 100;

const measureField = async (page: Page, id: string) =>
  page.evaluate((id) => {
    const root = document.getElementById(id)!;
    const container = root.querySelector(".mtrl-scroll-field__container") as HTMLElement;
    const cs = getComputedStyle(container);
    const cr = container.getBoundingClientRect();
    const borderL = parseFloat(cs.borderLeftWidth) || 0;
    const borderR = parseFloat(cs.borderRightWidth) || 0;
    const borderT = parseFloat(cs.borderTopWidth) || 0;
    const borderB = parseFloat(cs.borderBottomWidth) || 0;
    const padL = parseFloat(cs.paddingLeft) || 0;
    const padR = parseFloat(cs.paddingRight) || 0;
    const padT = parseFloat(cs.paddingTop) || 0;
    const padB = parseFloat(cs.paddingBottom) || 0;
    const content = {
      left: cr.left + borderL + padL,
      right: cr.right - borderR - padR,
      top: cr.top + borderT + padT,
      bottom: cr.bottom - borderB - padB,
    };
    const box = (r: DOMRect) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height });
    const selected = root.querySelector(".mtrl-scroll-field__item[data-selected]") as HTMLElement | null;
    const selectedLabel = selected?.querySelector(".mtrl-scroll-field__label") as HTMLElement | null;
    const occurrence = selected ? Number(selected.dataset.occurrence) : NaN;
    const rowAt = (offset: number) => {
      const row = root.querySelector(`.mtrl-scroll-field__item[data-occurrence="${occurrence + offset}"]`) as HTMLElement | null;
      const label = row?.querySelector(".mtrl-scroll-field__label") as HTMLElement | null;
      return { row: row ? box(row.getBoundingClientRect()) : null, label: label ? box(label.getBoundingClientRect()) : null };
    };
    const input = root.querySelector(".mtrl-scroll-field__input") as HTMLInputElement;
    const ics = getComputedStyle(input);
    const measureText = (text: string, style: CSSStyleDeclaration) => {
      const span = document.createElement("span");
      span.style.cssText = "position:absolute;visibility:hidden;white-space:pre;left:-100000px;top:0";
      span.style.font = style.font;
      span.style.fontFamily = style.fontFamily;
      span.style.fontSize = style.fontSize;
      span.style.fontWeight = style.fontWeight;
      span.style.letterSpacing = style.letterSpacing;
      span.style.lineHeight = style.lineHeight;
      span.textContent = text;
      document.body.append(span);
      const width = span.getBoundingClientRect().width;
      span.remove();
      return width;
    };
    const inputRect = input.getBoundingClientRect();
    const inputPadL = parseFloat(ics.paddingLeft) || 0;
    const inputPadR = parseFloat(ics.paddingRight) || 0;
    const inputContent = {
      left: inputRect.left + inputPadL,
      right: inputRect.right - inputPadR,
      width: inputRect.width - inputPadL - inputPadR,
    };
    return {
      container: box(cr),
      content,
      activeLabel: selectedLabel ? box(selectedLabel.getBoundingClientRect()) : null,
      selectedOccurrence: occurrence,
      above: rowAt(-1),
      below: rowAt(1),
      input: {
        rect: box(inputRect),
        content: inputContent,
        value: input.value,
        textWidth: measureText(input.value, ics),
      },
      activeTextStyleWidth: selectedLabel
        ? measureText(selectedLabel.textContent ?? "", getComputedStyle(selectedLabel))
        : 0,
    };
  }, id);

type Measure = Awaited<ReturnType<typeof measureField>>;

interface Case { id: string; size: "small" | "medium" | "large"; values: (string | number)[]; value: string | number; typed?: string }

const cases: Case[] = [
  { id: "small", size: "small", values: ["0", "100", "200"], value: "200" },
  { id: "medium", size: "medium", values: ["Jan", "Feb", "Jun", "Nov", "Dec"], value: "Jun", typed: "6400" },
  { id: "large", size: "large", values: ["0", "5000", "64000"], value: "64000" },
];

const MIN_WIDTH = { small: 100, medium: 120, large: 186 } as const;
const PADDING = { small: 16, medium: 16, large: 24 } as const;

const report = (engine: string, label: string, m: Measure): void => {
  console.log(
    `${engine} ${label}: container ${round(m.container.width)}x${round(m.container.height)} ` +
    `content [${round(m.content.left)}..${round(m.content.right)}] ` +
    `active text [${m.activeLabel ? `${round(m.activeLabel.left)}..${round(m.activeLabel.right)} w=${round(m.activeLabel.width)}` : "none"}] ` +
    `input text w=${round(m.input.textWidth)} in [${round(m.input.content.left)}..${round(m.input.content.right)}]`,
  );
};

const checkSsr = async (page: Page, engine: "chromium" | "webkit"): Promise<void> => {
  await page.goto(`${baseUrl}/ssr.html`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => typeof (window as unknown as Record<string, unknown>).__defineScrollField === "function");
  const measure = () =>
    page.evaluate(() => {
      const host = document.querySelector("m-scroll-field") as HTMLElement;
      const container = host.shadowRoot!.querySelector(".mtrl-scroll-field__container") as HTMLElement;
      const cr = container.getBoundingClientRect();
      const rows = Array.from(host.shadowRoot!.querySelectorAll(".mtrl-scroll-field__item"), row => {
        const r = row.getBoundingClientRect();
        const tx = new DOMMatrixReadOnly(getComputedStyle(row).transform).m42;
        return { label: row.textContent?.trim(), x: r.x, y: r.y, width: r.width, height: r.height, tx };
      }).sort((a, b) => a.tx - b.tx);
      return { width: cr.width, height: cr.height, x: cr.x, y: cr.y, rows };
    });
  const before = await measure();
  await page.evaluate(() => (window as unknown as { __defineScrollField: () => void }).__defineScrollField());
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const after = await measure();
  console.log(`${engine} SSR: container before ${round(before.width)}x${round(before.height)} after ${round(after.width)}x${round(after.height)}`);
  check(after.width > MIN_WIDTH.medium,
    `${engine} SSR: container width ${round(after.width)} did not hug "2000" (min ${MIN_WIDTH.medium})`);
  check(round(before.width) === round(after.width) && round(before.height) === round(after.height),
    `${engine} SSR: container box changed on upgrade ${round(before.width)}x${round(before.height)} -> ${round(after.width)}x${round(after.height)}`);
  check(JSON.stringify(before.rows) === JSON.stringify(after.rows),
    `${engine} SSR: rows shifted on upgrade`);
};

const runEngine = async (engine: "chromium" | "webkit", launch: (options?: { viewport: { width: number; height: number } }) => Promise<Browser | import("./fixtures").BrowserContext>): Promise<void> => {
  let browser: Browser | undefined;
  const open = async () => {
    if (engine === "chromium") return launch({ viewport: { width: 960, height: 720 } });
    if (!browser) browser = await launch() as Browser;
    return browser.newContext({ viewport: { width: 960, height: 720 } });
  };

  const ssrCtx = await open();
  try {
    await checkSsr(await ssrCtx.newPage(), engine);
  } finally {
    await ssrCtx.close();
  }

  const ctx = await open();
  try {
    const page = await ctx.newPage();
    await page.goto(`${baseUrl}/harness.html`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => Boolean((window as unknown as Record<string, unknown>).__m));

    for (const c of cases) {
      await page.evaluate((c) => {
        const { createScrollField } = (window as unknown as { __m: { createScrollField: (c: Record<string, unknown>) => unknown } }).__m;
        const host = document.getElementById("host")!;
        host.replaceChildren();
        const sf = createScrollField({ values: c.values, value: c.value, size: c.size }) as {
          element: HTMLElement; setMode: (m: string) => void; destroy: () => void;
        };
        sf.element.id = c.id;
        host.append(sf.element);
        (window as unknown as Record<string, unknown>).__fields ||= {};
        ((window as unknown as Record<string, { [k: string]: unknown }>).__fields)[c.id] = sf;
      }, c);
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      const scroll = await measureField(page, c.id);
      report(engine, `${c.id} scroll`, scroll);
      const widest = await page.evaluate(({ id, texts }) => {
        const root = document.getElementById(id)!;
        const label = root.querySelector(".mtrl-scroll-field__item[data-selected] .mtrl-scroll-field__label") as HTMLElement;
        const cs = getComputedStyle(label);
        const measure = (text: string) => {
          const span = document.createElement("span");
          span.style.cssText = "position:absolute;visibility:hidden;white-space:pre;left:-100000px;top:0";
          span.style.font = cs.font;
          span.style.fontFamily = cs.fontFamily;
          span.style.fontSize = cs.fontSize;
          span.style.fontWeight = cs.fontWeight;
          span.style.letterSpacing = cs.letterSpacing;
          span.style.lineHeight = cs.lineHeight;
          span.textContent = text;
          document.body.append(span);
          const width = span.getBoundingClientRect().width;
          span.remove();
          return width;
        };
        return Math.max(...texts.map(text => measure(String(text))));
      }, { id: c.id, texts: c.values });
      const minW = MIN_WIDTH[c.size];
      const hugWidth = Math.max(minW, widest + PADDING[c.size] * 2);
      console.log(`${engine} ${c.id} widest text ${round(widest)} -> hug width ${round(hugWidth)}`);
      check(Math.abs(scroll.container.width - hugWidth) <= 1,
        `${engine} ${c.id} scroll: container ${round(scroll.container.width)}, expected hug width ${round(hugWidth)} (min ${minW}, widest ${round(widest)} + ${PADDING[c.size] * 2})`);
      check(Boolean(scroll.activeLabel && scroll.activeLabel.left >= scroll.content.left - 0.5 && scroll.activeLabel.right <= scroll.content.right + 0.5),
        `${engine} ${c.id} scroll: active text ${scroll.activeLabel ? `${round(scroll.activeLabel.left)}..${round(scroll.activeLabel.right)}` : "none"} not inside content box ${round(scroll.content.left)}..${round(scroll.content.right)}`);

      await page.evaluate((id) => {
        const sf = (window as unknown as { __fields: Record<string, { setMode: (m: string) => void }> }).__fields[id]!;
        sf.setMode("input");
      }, c.id);
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      const inputMode = await measureField(page, c.id);
      report(engine, `${c.id} input`, inputMode);
      check(Math.abs(inputMode.container.width - scroll.container.width) <= 0.5,
        `${engine} ${c.id} input: width changed on mode switch ${round(scroll.container.width)} -> ${round(inputMode.container.width)}`);
      check(inputMode.input.textWidth <= inputMode.input.content.width + 0.5,
        `${engine} ${c.id} input: value "${inputMode.input.value}" text ${round(inputMode.input.textWidth)} wider than content ${round(inputMode.input.content.width)}`);
      if (c.typed) {
        await page.evaluate(({ id, typed }) => {
          const sf = (window as unknown as { __fields: Record<string, { element: HTMLElement }> }).__fields[id]!;
          const input = sf.element.querySelector(".mtrl-scroll-field__input") as HTMLInputElement;
          input.value = typed;
          input.dispatchEvent(new Event("input", { bubbles: true }));
        }, { id: c.id, typed: c.typed });
        await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        const typedMode = await measureField(page, c.id);
        report(engine, `${c.id} input typed "${c.typed}"`, typedMode);
        check(typedMode.input.textWidth <= typedMode.input.content.width + 0.5,
          `${engine} ${c.id} input typed "${c.typed}": text ${round(typedMode.input.textWidth)} wider than content ${round(typedMode.input.content.width)}`);
      }
    }

    // Default height: neighbours are painted across both edges.
    await page.evaluate(() => {
      const { createScrollField } = (window as unknown as { __m: { createScrollField: (c: Record<string, unknown>) => unknown } }).__m;
      const host = document.getElementById("host")!;
      host.replaceChildren();
      const sf = createScrollField({ values: ["A", "B", "C", "D", "E"], value: "C" }) as { element: HTMLElement };
      sf.element.id = "default";
      host.append(sf.element);
    });
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const def = await measureField(page, "default");
    console.log(
      `${engine} default: container ${round(def.container.width)}x${round(def.container.height)} ` +
      `edges ${round(def.content.top)}..${round(def.content.bottom)} ` +
      `above label ${def.above.label ? `${round(def.above.label.top)}..${round(def.above.label.bottom)}` : "none"} ` +
      `below label ${def.below.label ? `${round(def.below.label.top)}..${round(def.below.label.bottom)}` : "none"}`,
    );
    check(def.above.label !== null && def.above.label.top < def.content.top && def.above.label.bottom > def.content.top,
      `${engine} default: row above does not cross the top edge`);
    check(def.below.label !== null && def.below.label.bottom > def.content.bottom && def.below.label.top < def.content.bottom,
      `${engine} default: row below does not cross the bottom edge`);
    check(def.container.height >= 120 - 0.5,
      `${engine} default: height ${round(def.container.height)} below the 120dp minimum`);

    // Fill and fixed sizing still override hug.
    await page.evaluate(() => {
      const { createScrollField } = (window as unknown as { __m: { createScrollField: (c: Record<string, unknown>) => unknown } }).__m;
      const host = document.getElementById("host")!;
      host.replaceChildren();
      const wrap = document.createElement("div");
      wrap.style.width = "360px";
      const fill = createScrollField({ values: ["0", "500", "2000"], value: "2000", size: "medium", sizing: "fill" }) as { element: HTMLElement };
      fill.element.id = "fill";
      const fixed = createScrollField({ values: ["0", "500", "2000"], value: "2000", size: "medium", sizing: "fixed" }) as { element: HTMLElement };
      fixed.element.id = "fixed";
      fixed.element.style.setProperty("--mtrl-scroll-field-width", "150px");
      wrap.append(fill.element, fixed.element);
      host.append(wrap);
    });
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const fill = await measureField(page, "fill");
    const fixed = await measureField(page, "fixed");
    console.log(`${engine} fill width ${round(fill.container.width)} fixed width ${round(fixed.container.width)}`);
    check(Math.abs(fill.container.width - 360) <= 0.5, `${engine} fill: width ${round(fill.container.width)}, expected 360`);
    check(Math.abs(fixed.container.width - 150) <= 0.5, `${engine} fixed: width ${round(fixed.container.width)}, expected 150`);

    // #2333: --mtrl-scroll-field-padding-inline overrides inline padding at every size
    // for both the factory class and the custom element, while defaults stay 16/16/24px.
    const paddingResults = await page.evaluate(() => {
      const { createScrollField, defineScrollField } = (window as unknown as {
        __m: {
          createScrollField: (c: Record<string, unknown>) => { element: HTMLElement };
          defineScrollField: () => void;
        };
      }).__m;
      defineScrollField();
      const host = document.getElementById("host")!;
      host.replaceChildren();
      const sizes: Array<["small" | "medium" | "large", number]> = [
        ["small", 16],
        ["medium", 16],
        ["large", 24],
      ];
      const out: Array<{ label: string; expected: number; left: number; right: number }> = [];
      for (const [size, defPad] of sizes) {
        for (const custom of [null, "36px"] as const) {
          const expected = custom ? 36 : defPad;
          const sf = createScrollField({ values: ["0", "500"], value: "500", size });
          if (custom) sf.element.style.setProperty("--mtrl-scroll-field-padding-inline", custom);
          host.append(sf.element);
          const container = sf.element.querySelector(".mtrl-scroll-field__container") as HTMLElement;
          const cs = getComputedStyle(container);
          out.push({
            label: `class ${size} ${custom ? "custom" : "default"}`,
            expected,
            left: parseFloat(cs.paddingLeft) || 0,
            right: parseFloat(cs.paddingRight) || 0,
          });

          const el = document.createElement("m-scroll-field");
          el.setAttribute("size", size);
          el.setAttribute("values", "0,500");
          el.setAttribute("value", "500");
          if (custom) el.style.setProperty("--mtrl-scroll-field-padding-inline", custom);
          host.append(el);
          const elContainer = el.shadowRoot!.querySelector(".mtrl-scroll-field__container") as HTMLElement;
          const elCs = getComputedStyle(elContainer);
          out.push({
            label: `element ${size} ${custom ? "custom" : "default"}`,
            expected,
            left: parseFloat(elCs.paddingLeft) || 0,
            right: parseFloat(elCs.paddingRight) || 0,
          });
        }
      }
      return out;
    });
    for (const r of paddingResults) {
      check(
        Math.abs(r.left - r.expected) <= 0.5 && Math.abs(r.right - r.expected) <= 0.5,
        `${engine} padding-inline ${r.label}: got ${round(r.left)}/${round(r.right)}px, expected ${r.expected}px`,
      );
    }
    await page.close();
  } finally {
    await ctx.close();
  }
  if (browser) await browser.close();
  console.log(`${engine}: scroll-field sizing check complete`);
};

test("scroll field sizing", async ({ launch, browserName }) => {
failures = [];
  await runEngine(browserName as "chromium" | "webkit", launch);

for (const f of failures) console.error("FAIL:", f);
assert.deepEqual(failures, [], `Scroll-field sizing browser check: ${failures.length} failures`);
console.log("Scroll-field sizing browser check passed in Chromium and WebKit.");
});
