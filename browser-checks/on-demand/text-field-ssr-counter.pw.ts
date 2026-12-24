// A text field drawn on the server, then upgraded.
// The document is the markup renderElement writes, with no script in it, so the
// first boxes are that paint. The script is loaded afterwards, the same
// server-render-then-upgrade order as scripts/check-app-bar-ssr-shift.ts, and
// the boxes and counter text are read again once upgrade settles.
// Chromium and WebKit.
//
// Converted from scripts/check-text-field-ssr-counter.ts: its loop over the two
// engines is gone, and each project runs the body once.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { registerStyles } from "../../src/elements/styles";
import { renderElement } from "../../src/ssr/index";
import { componentStyles } from "../../scripts/style-manifest";
import { engines, test, type Browser, type Page } from "../fixtures";

const root = resolve(import.meta.dir, "../..");
const LIMIT = 0.5;

const CASES = [
  {
    name: "maxlength",
    attrs: { label: "Nickname", value: "Ada", maxlength: "20" },
    expectedCounter: "3/20",
    expectedHelper: null,
  },
  {
    name: "maxlength-empty",
    attrs: { label: "Nickname", maxlength: "20" },
    expectedCounter: "0/20",
    expectedHelper: null,
  },
  {
    name: "maxlength-supporting",
    attrs: { label: "Nickname", value: "Ada", maxlength: "20", "supporting-text": "Shown on your profile" },
    expectedCounter: "3/20",
    expectedHelper: "Shown on your profile",
  },
  {
    name: "supporting-control",
    attrs: { label: "Nickname", value: "Ada", "supporting-text": "Shown on your profile" },
    expectedCounter: null,
    expectedHelper: "Shown on your profile",
  },
] as const;

const compile = (entry: string): string => sass.compileString(`@use "${entry}";`, {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;

let themeCss: string;
let sheets: { ripple: string; "text-field": string };
let js: string;

test.beforeAll(async () => {
  themeCss = compile("themes/baseline");
  sheets = {
    ripple: compile("utilities/ripple"),
    "text-field": compile(componentStyles["text-field"].source),
  };
  registerStyles(sheets);

  const built = await Bun.build({
    entrypoints: ["text-field-ssr-counter-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "text-field-ssr-counter",
      setup(plugin) {
        plugin.onResolve({ filter: /^text-field-ssr-counter-entry\.ts$/ }, () => ({
          path: resolve(root, "text-field-ssr-counter-entry.ts"),
        }));
        plugin.onLoad({ filter: /text-field-ssr-counter-entry\.ts$/ }, () => ({
          loader: "ts",
          contents: `import { defineTextField } from ${JSON.stringify(resolve(root, "src/elements/text-field.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
registerStyles(${JSON.stringify(sheets)});
window.defineTextFields = () => {
  defineTextField();
};
`,
        }));
      },
    }],
  });
  assert(built.success, String(built.logs));
  js = await built.outputs[0]!.text();
});

declare global {
  interface Window {
    defineTextFields: () => void;
  }
}

type Box = { x: number; y: number; width: number; height: number };
type Reading = {
  host: Box | null;
  field: Box | null;
  supporting: Box | null;
  helperText: string | null;
  counterPresent: boolean;
  counterText: string | null;
};

const shell = (markup: string): string =>
  `<!doctype html><html><head><style>${themeCss}body{margin:0;padding:16px}m-text-field{display:block;width:504px}</style></head><body>${markup}</body></html>`;

const readState = (): Reading | null => {
  const host = document.querySelector("m-text-field") as HTMLElement | null;
  if (!host) return null;
  const rect = (element: Element | null): Box | null => {
    if (!element) return null;
    const box = element.getBoundingClientRect();
    return { x: box.x, y: box.y, width: box.width, height: box.height };
  };
  const shadow = host.shadowRoot;
  const counter = shadow?.querySelector('[part="counter"], .mtrl-text-field__counter') ?? null;
  const helper = shadow?.querySelector('[part="helper"], .mtrl-text-field__helper') ?? null;
  return {
    host: rect(host),
    field: rect(shadow?.querySelector('[part="text-field"], .mtrl-text-field') ?? null),
    supporting: rect(shadow?.querySelector('[part="supporting"], .mtrl-text-field__supporting') ?? null),
    helperText: helper ? (helper.textContent ?? "").trim() : null,
    counterPresent: counter !== null,
    counterText: counter ? (counter.textContent ?? "").trim() : null,
  };
};

const settle = async (page: Page): Promise<void> => {
  await page.evaluate(async () => {
    window.defineTextFields();
    const pending = (): ReturnType<Document["getAnimations"]> => document.getAnimations().filter((animation) => {
      const end = animation.effect?.getComputedTiming().endTime;
      return end !== Infinity;
    });
    for (let pass = 0; pass < 5; pass++) {
      await new Promise<void>((done) => { requestAnimationFrame(() => done()); });
      const running = pending();
      if (running.length === 0) return;
      await Promise.all(running.map((animation) => animation.finished.catch(() => undefined)));
    }
  });
};

const fmtBox = (box: Box | null): string =>
  box ? `${box.width.toFixed(1)}x${box.height.toFixed(1)}` : "missing";
const fmtDelta = (before: Box | null, after: Box | null): string => {
  if (!before || !after) return "missing";
  const dh = after.height - before.height;
  return `${dh > 0 ? "+" : ""}${dh.toFixed(2)}`;
};

type SummaryRow = {
  engine: string;
  caseName: string;
  ssrHasCounterHtml: string;
  beforeBox: string;
  afterBox: string;
  dh: string;
  beforeCounter: string;
  afterCounter: string;
};

engines("chromium", "webkit");

test("text field SSR counter", async ({ launchBrowser, browserName: name }) => {
  const rows: SummaryRow[] = [];
  const failures: string[] = [];

  const browser: Browser = await launchBrowser();
  for (const entry of CASES) {
    const markup = renderElement("m-text-field", entry.attrs);
    const ssrHasCounterHtml = markup.includes('part="counter"');
    const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    try {
      await page.setContent(shell(markup), { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => done()); }));
      const before = await page.evaluate(readState);
      await page.addScriptTag({ content: js });
      await settle(page);
      const after = await page.evaluate(readState);

      rows.push({
        engine: name,
        caseName: entry.name,
        ssrHasCounterHtml: ssrHasCounterHtml ? "yes" : "no",
        beforeBox: fmtBox(before?.host ?? null),
        afterBox: fmtBox(after?.host ?? null),
        dh: fmtDelta(before?.host ?? null, after?.host ?? null),
        beforeCounter: before?.counterPresent ? JSON.stringify(before.counterText) : "none",
        afterCounter: after?.counterPresent ? JSON.stringify(after.counterText) : "none",
      });

      if (errors.length) failures.push(`${name} ${entry.name}: pageerror ${errors.join("; ")}`);
      if (!before?.host || !after?.host) {
        failures.push(`${name} ${entry.name}: missing host box`);
      } else if (Math.abs(after.host.height - before.host.height) > LIMIT) {
        failures.push(`${name} ${entry.name}: host height shifted ${before.host.height.toFixed(2)} -> ${after.host.height.toFixed(2)} (${fmtDelta(before.host, after.host)} px)`);
      }
      if (entry.expectedCounter !== null) {
        if (!ssrHasCounterHtml || !before?.counterPresent || before.counterText !== entry.expectedCounter) {
          failures.push(`${name} ${entry.name}: SSR counter expected ${JSON.stringify(entry.expectedCounter)}, got present=${before?.counterPresent} text=${JSON.stringify(before?.counterText)}`);
        }
        if (!after?.counterPresent || after.counterText !== entry.expectedCounter) {
          failures.push(`${name} ${entry.name}: upgraded counter expected ${JSON.stringify(entry.expectedCounter)}, got present=${after?.counterPresent} text=${JSON.stringify(after?.counterText)}`);
        }
      } else {
        if (before?.counterPresent || after?.counterPresent) {
          failures.push(`${name} ${entry.name}: control should not render counter`);
        }
      }
      if (entry.expectedHelper !== null) {
        if (before?.helperText !== entry.expectedHelper || after?.helperText !== entry.expectedHelper) {
          failures.push(`${name} ${entry.name}: helper expected ${JSON.stringify(entry.expectedHelper)}, got before=${JSON.stringify(before?.helperText)} after=${JSON.stringify(after?.helperText)}`);
        }
      }
    } finally {
      await page.close();
    }
  }

  const header = ["engine", "case", "ssr-html-counter", "before-box", "after-box", "dh", "before-counter", "after-counter"];
  const table = [
    header,
    ...rows.map((r) => [r.engine, r.caseName, r.ssrHasCounterHtml, r.beforeBox, r.afterBox, r.dh, r.beforeCounter, r.afterCounter]),
  ];
  const widths = header.map((_, i) => Math.max(...table.map((row) => row[i]!.length)));
  console.log(table.map((row) => row.map((cell, i) => cell.padEnd(widths[i]!)).join("  ")).join("\n"));

  for (const failure of failures) console.error(failure);
  assert.equal(failures.length, 0, `${failures.length} SSR counter assertion(s) failed`);
  console.log("Text field SSR counter check passed.");
});
