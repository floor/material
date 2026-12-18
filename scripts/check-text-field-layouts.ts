// The text field's three layouts from the m3.material.io text fields
// guidelines Layout section (read 2026-12-18):
//   - Single-line text scrolls horizontally as text reaches the edge.
//   - Multi-line text grows vertically as text is entered.
//   - Fixed-height text maintains an expanded vertical length and scrolls as
//     needed.
//
// For filled, outlined and baseline; factory and <m-text-field>; Chromium and
// WebKit. A long value is typed through the keyboard in every case; the check
// prints each measured height, scroll offset and label position and fails on
// any deviation.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Browser, type BrowserContext, type Page } from "playwright";
import * as sass from "sass";
import type createTextField from "../src/components/text-field";
import { launchChromium } from "./browser-profile";
import { settle } from "./browser-settle";
import { baseStyles, componentStyles } from "./style-manifest";

const root = resolve(import.meta.dir, "..");
const compile = (...entries: string[]): string => sass.compileString(
  entries.map((entry) => `@use "${entry}";`).join("\n"),
  { loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent },
).css;

const baseCss = compile(...baseStyles);
const sheets = {
  ripple: compile("utilities/ripple"),
  "text-field": compile(componentStyles["text-field"].source),
};
const pageCss = `${baseCss}\n${sheets.ripple}\n${sheets["text-field"]}`;

const componentBuilt = await Bun.build({
  entrypoints: [resolve(root, "src/components/text-field/index.ts")],
  target: "browser",
  format: "esm",
});
assert(componentBuilt.success, String(componentBuilt.logs));
const componentJs = await componentBuilt.outputs[0]!.text();

const elementsBuilt = await Bun.build({
  entrypoints: [resolve(root, "src/elements/index.ts")],
  target: "browser",
  format: "esm",
});
assert(elementsBuilt.success, String(elementsBuilt.logs));
const elementsJs = await elementsBuilt.outputs[0]!.text();

const pageHtml = `<!doctype html><html data-theme="baseline"><head><meta charset="utf-8"><style>${pageCss}
  body { margin: 0; padding: 24px; } #stage { display: flex; flex-direction: column; gap: 16px; width: 360px; }
</style></head><body><div id="stage"></div><script type="module">
  const { default: createTextField } = await import("/component.js");
  const elements = await import("/elements.js");
  elements.registerStyles(${JSON.stringify(sheets)});
  elements.defineTextField();
  window.tfLayouts = { createTextField };
  window.ready = true;
</script></body></html>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/component.js") return new Response(componentJs, { headers: { "Content-Type": "text/javascript" } });
    if (pathname === "/elements.js") return new Response(elementsJs, { headers: { "Content-Type": "text/javascript" } });
    if (pathname === "/") return new Response(pageHtml, { headers: { "Content-Type": "text/html" } });
    return new Response(null, { status: 404 });
  },
});

type Api = "factory" | "element";
type Variant = "filled" | "outlined" | "baseline";
type Layout = "single-line" | "multi-line" | "fixed-height";
const APIS: Api[] = ["factory", "element"];
const VARIANTS: Variant[] = ["filled", "outlined", "baseline"];
const LAYOUTS: Layout[] = ["single-line", "multi-line", "fixed-height"];

type Reading = {
  hostHeight: number;
  rootHeight: number;
  fieldHeight: number;
  inputHeight: number;
  inputTop: number;
  inputClientTop: number;
  inputClientHeight: number;
  inputScrollTop: number;
  inputScrollLeft: number;
  inputScrollHeight: number;
  inputScrollWidth: number;
  inputClientWidth: number;
  scrollportTop: number;
  labelTop: number | null;
  labelBottom: number | null;
  paddingTop: string;
  borderTopWidth: string;
};

const round = (value: number): number => Math.round(value * 100) / 100;

async function readLayout(page: Page): Promise<Reading> {
  return page.evaluate(() => {
    const host = document.getElementById("subject") as HTMLElement;
    const root = (host.shadowRoot?.querySelector<HTMLElement>(".mtrl-text-field") ?? host);
    const field = root.querySelector<HTMLElement>(".mtrl-text-field__field")!;
    const input = root.querySelector<HTMLTextAreaElement | HTMLInputElement>(".mtrl-text-field__input")!;
    const label = root.querySelector<HTMLElement>(".mtrl-text-field__label");
    const fb = field.getBoundingClientRect();
    const ib = input.getBoundingClientRect();
    const lb = label?.getBoundingClientRect();
    const cs = getComputedStyle(input);
    const r = (v: number) => Math.round(v * 100) / 100;
    return {
      hostHeight: r(host.getBoundingClientRect().height),
      rootHeight: r(root.getBoundingClientRect().height),
      fieldHeight: r(fb.height),
      inputHeight: r(ib.height),
      inputTop: r(ib.top - fb.top),
      inputClientTop: input.clientTop,
      inputClientHeight: input.clientHeight,
      inputScrollTop: input.scrollTop,
      inputScrollLeft: input.scrollLeft,
      inputScrollHeight: input.scrollHeight,
      inputScrollWidth: input.scrollWidth,
      inputClientWidth: input.clientWidth,
      scrollportTop: r((ib.top - fb.top) + Number.parseFloat(cs.borderTopWidth)),
      labelTop: lb ? r(lb.top - fb.top) : null,
      labelBottom: lb ? r(lb.bottom - fb.top) : null,
      paddingTop: cs.paddingTop,
      borderTopWidth: cs.borderTopWidth,
    };
  });
}

async function mount(page: Page, api: Api, variant: Variant, layout: Layout): Promise<void> {
  await page.evaluate(({ api, variant, layout }) => {
    const stage = document.getElementById("stage")!;
    stage.replaceChildren();
    const w = window as unknown as { tfLayouts?: { createTextField: typeof createTextField } };
    if (api === "factory") {
      const field = w.tfLayouts!.createTextField({
        label: "Notes",
        variant,
        ...(layout === "single-line" ? {} : { type: "multiline" as const }),
      });
      field.element.id = "subject";
      field.element.style.width = "280px";
      if (layout === "fixed-height") field.element.style.height = "160px";
      stage.append(field.element);
    } else {
      const host = document.createElement("m-text-field");
      host.id = "subject";
      host.setAttribute("label", "Notes");
      host.setAttribute("variant", variant);
      if (layout !== "single-line") host.setAttribute("type", "multiline");
      host.style.cssText = `display:inline-block;width:280px${layout === "fixed-height" ? ";height:160px" : ""}`;
      stage.append(host);
    }
  }, { api, variant, layout });
  await settle(page, { target: "#subject" });
}

const typeLines = async (page: Page, lines: string[]): Promise<void> => {
  for (let i = 0; i < lines.length; i++) {
    if (i > 0) await page.keyboard.press("Enter");
    await page.keyboard.type(lines[i]!);
    if (i === 0) await settle(page, { target: "#subject" });
  }
};

async function run(browser: Browser | BrowserContext, engine: string, failures: string[]): Promise<void> {
  const page = await browser.newPage();
  await page.setViewportSize({ width: 900, height: 900 });
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(server.url.href);
    await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);

    const fail = (message: string) => failures.push(`${engine} ${message}`);
    const near = (a: number, b: number, tolerance = 0.5) => Math.abs(a - b) <= tolerance;

    for (const variant of VARIANTS) for (const api of APIS) {
      const id = `${api} ${variant}`;
      let singleHeight = 56;
      for (const layout of LAYOUTS) {
        await mount(page, api, variant, layout);
        const before = await readLayout(page);
        await page.evaluate(() => {
          const host = document.getElementById("subject") as HTMLElement;
          const root = host.shadowRoot?.querySelector<HTMLElement>(".mtrl-text-field") ?? host;
          root.querySelector<HTMLElement>(".mtrl-text-field__input")!.focus();
        });
        let after = before;
        let firstLineLabelTop: number | null = null;
        let scrollPos = { top: 0, left: 0 };
        if (layout === "single-line") {
          singleHeight = before.fieldHeight;
          if (!near(before.fieldHeight, 56)) fail(`${id} single-line initial height ${before.fieldHeight} expected 56`);
          await typeLines(page, ["A long single-line value that keeps typing past the right edge of the field and goes on"]);
          after = await readLayout(page);
          if (!near(after.fieldHeight, before.fieldHeight)) fail(`${id} single-line height grew from ${before.fieldHeight} to ${after.fieldHeight} while typing`);
          if (!(after.inputScrollWidth > after.inputClientWidth)) fail(`${id} single-line did not scroll horizontally (${after.inputScrollWidth} <= ${after.inputClientWidth})`);
          const labelBefore = after.labelTop;
          await page.evaluate(() => {
            const host = document.getElementById("subject") as HTMLElement;
            const root = host.shadowRoot?.querySelector<HTMLElement>(".mtrl-text-field") ?? host;
            const input = root.querySelector<HTMLInputElement>(".mtrl-text-field__input")!;
            input.scrollLeft = input.scrollWidth;
          });
          await settle(page, { target: "#subject" });
          const scrolled = await readLayout(page);
          scrollPos = { top: scrolled.inputScrollTop, left: scrolled.inputScrollLeft };
          if (labelBefore !== null && scrolled.labelTop !== null && !near(labelBefore, scrolled.labelTop)) fail(`${id} single-line label moved with horizontal scroll (${labelBefore} -> ${scrolled.labelTop})`);
          after = scrolled;
        } else if (layout === "multi-line") {
          if (!near(before.fieldHeight, singleHeight)) fail(`${id} multi-line initial height ${before.fieldHeight} expected the single-line height ${singleHeight}`);
          await typeLines(page, ["First line of notes that is long enough to wrap across the field width"]);
          const one = await readLayout(page);
          firstLineLabelTop = one.labelTop;
          await page.keyboard.press("Enter");
          await typeLines(page, ["Second line", "Third line", "Fourth line", "Fifth line"]);
          after = await readLayout(page);
          if (!(after.fieldHeight > before.fieldHeight + 24)) fail(`${id} multi-line did not grow: ${before.fieldHeight} -> ${after.fieldHeight}`);
          if (!near(after.inputHeight, after.fieldHeight)) fail(`${id} multi-line textarea height ${after.inputHeight} differs from the field ${after.fieldHeight}`);
          if (after.inputScrollHeight > after.inputClientHeight + 1) fail(`${id} multi-line scrolls internally (${after.inputScrollHeight} > ${after.inputClientHeight})`);
          if (after.inputScrollTop !== 0) fail(`${id} multi-line scrollTop=${after.inputScrollTop} expected 0`);
          if (firstLineLabelTop !== null && after.labelTop !== null && !near(firstLineLabelTop, after.labelTop)) fail(`${id} multi-line label moved while the field grew (${firstLineLabelTop} -> ${after.labelTop})`);
          scrollPos = { top: after.inputScrollTop, left: 0 };
        } else {
          for (const [name, value] of [["field", before.fieldHeight], ["input", before.inputHeight], ["host", before.hostHeight]] as const) {
            if (!near(value, 160)) fail(`${id} fixed-height ${name} height ${value} expected 160`);
          }
          await typeLines(page, ["First line"]);
          const one = await readLayout(page);
          firstLineLabelTop = one.labelTop;
          await page.keyboard.press("Enter");
          await typeLines(page, ["Second line", "Third line", "Fourth line", "Fifth line", "Sixth line", "Seventh line", "Eighth line"]);
          after = await readLayout(page);
          if (!near(after.fieldHeight, 160)) fail(`${id} fixed-height field grew with typing: ${after.fieldHeight}`);
          if (!near(after.inputHeight, 160)) fail(`${id} fixed-height textarea height ${after.inputHeight} expected 160`);
          if (!near(after.inputHeight, after.fieldHeight)) fail(`${id} fixed-height textarea height ${after.inputHeight} differs from the field ${after.fieldHeight}`);
          if (!(after.inputScrollHeight > after.inputClientHeight)) fail(`${id} fixed-height did not scroll inside (${after.inputScrollHeight} <= ${after.inputClientHeight})`);
          if (!(after.inputScrollTop > 0)) fail(`${id} fixed-height scrollTop=${after.inputScrollTop} expected > 0 after typing`);
          scrollPos = { top: after.inputScrollTop, left: 0 };
          if (firstLineLabelTop !== null && after.labelTop !== null && !near(firstLineLabelTop, after.labelTop)) fail(`${id} fixed-height label moved while the field scrolled (${firstLineLabelTop} -> ${after.labelTop})`);
        }
        if (layout !== "single-line" && after.labelBottom !== null && after.scrollportTop < after.labelBottom - 0.5) {
          fail(`${id} ${layout} text can scroll behind the label: scrollport top ${after.scrollportTop} is above the floated label bottom ${after.labelBottom} (padding-top ${after.paddingTop}, border-top ${after.borderTopWidth})`);
        }
        console.log(
          `${engine} ${id} ${layout}: height ${before.fieldHeight}->${after.fieldHeight}px, input ${before.inputHeight}->${after.inputHeight}px, ` +
          `scroll ${scrollPos.top}px (${after.inputScrollHeight}/${after.inputClientHeight}), ` +
          `h-scroll ${after.inputScrollWidth}/${after.inputClientWidth}, label ${before.labelTop}->${after.labelTop}px, ` +
          `scrollport ${after.scrollportTop}px label-bottom ${after.labelBottom}px`,
        );
      }
    }
    await page.evaluate(() => document.getElementById("stage")!.replaceChildren());
  } finally {
    await page.close();
  }
}

const failures: string[] = [];
const chromium = await launchChromium({ viewport: { width: 900, height: 900 } });
try {
  await run(chromium, "chromium", failures);
} finally {
  await chromium.close();
}
let wk: Browser | null = null;
try {
  wk = await webkit.launch({ headless: true });
  await run(wk, "webkit", failures);
} finally {
  if (wk) await wk.close();
}
server.stop(true);

if (failures.length) {
  console.error(failures.join("\n"));
  assert.fail(`${failures.length} text field layout assertion(s) failed`);
}
console.log("Text field layouts check passed.");
