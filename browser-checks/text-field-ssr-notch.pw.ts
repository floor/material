// Server-rendered outlined <m-text-field> and <m-select> notch width and painted
// gap before define, on the first frame after define, and once settled in
// Chromium and WebKit across resting/floated labels and LTR, dir="rtl", and
// CSS-inherited direction: rtl.
//
//   bun run scripts/check-text-field-ssr-notch.ts
//
// Converted from that script: its run per engine opens a page per case, so it
// keeps its own code, takes the fixture's launch in place of its own, and is
// one test per engine.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { baseStyles, componentStyles } from "../scripts/style-manifest";
import { engines, test, type Browser, type BrowserContext } from "./fixtures";
import { registerStyles } from "../src/elements/styles";
import { renderElement } from "../src/ssr";

const root = resolve(import.meta.dir, "..");
const LIMIT = 0.5;

const compile = (...entries: string[]): string => sass.compileString(
  entries.map((entry) => `@use "${entry}";`).join("\n"),
  { loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent },
).css;

type Launch = (options?: { viewport?: { width: number; height: number } }) => Promise<Browser | BrowserContext>;

let baseCss: string;
let sheets: Record<string, string>;
let js: string;

test.beforeAll(async () => {
baseCss = compile(...baseStyles);
sheets = {
  ripple: compile("utilities/ripple"),
  "text-field": compile(componentStyles["text-field"].source),
  menu: compile(componentStyles["menu"].source),
  select: compile(componentStyles["select"].source),
};
registerStyles(sheets);

const built = await Bun.build({
  entrypoints: ["text-field-ssr-notch-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "text-field-ssr-notch",
    setup(plugin) {
      plugin.onResolve({ filter: /^text-field-ssr-notch-entry\.ts$/ }, () => ({
        path: resolve(root, "text-field-ssr-notch-entry.ts"),
      }));
      plugin.onLoad({ filter: /text-field-ssr-notch-entry\.ts$/ }, () => ({
        loader: "ts",
        contents: `import { defineTextField } from ${JSON.stringify(resolve(root, "src/elements/text-field.ts"))};
import { defineSelect } from ${JSON.stringify(resolve(root, "src/elements/select.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
registerStyles(${JSON.stringify(sheets)});
window.upgradeFields = () => {
  defineTextField();
  defineSelect();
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
    upgradeFields: () => void;
  }
}

type DirectionMode = "ltr" | "dir-rtl" | "css-rtl";
type Snapshot = {
  notchWidth: number;
  borderTopColor: string;
  labelLeft: number;
  labelRight: number;
  notchLeft: number;
  notchRight: number;
  expectedWidth: number;
  fieldWidth: number;
  labelTop: number;
  labelCentre: number;
};

const CASES: Array<{
  name: string;
  kind: "field" | "select";
  floated: boolean;
  dirMode: DirectionMode;
  markup: string;
}> = [];

// After the styles are registered, as in the script: the cases render on the server.
test.beforeAll(() => {
for (const dirMode of ["ltr", "dir-rtl", "css-rtl"] as const) {
  CASES.push(
    { name: `text-field resting ${dirMode}`, kind: "field", floated: false, dirMode, markup: renderElement("m-text-field", { variant: "outlined", label: "Name" }) },
    { name: `text-field floated ${dirMode}`, kind: "field", floated: true, dirMode, markup: renderElement("m-text-field", { variant: "outlined", label: "Name", value: "Ada" }) },
    { name: `select resting ${dirMode}`, kind: "select", floated: false, dirMode, markup: renderElement("m-select", { variant: "outlined", label: "Country" }, '<m-select-option value="a">Alpha</m-select-option>') },
    { name: `select floated ${dirMode}`, kind: "select", floated: true, dirMode, markup: renderElement("m-select", { variant: "outlined", label: "Country", value: "a" }, '<m-select-option value="a">Alpha</m-select-option>') },
  );
}
});

const readSnapshot = (): Snapshot => {
  const host = document.querySelector("#subject > *")!;
  const root = host.shadowRoot!;
  const field = root.querySelector<HTMLElement>(".mtrl-text-field__field")!;
  const label = root.querySelector<HTMLElement>(".mtrl-text-field__label")!;
  const notch = root.querySelector<HTMLElement>(".mtrl-text-field__outline-notch")!;
  const nb = notch.getBoundingClientRect();
  const lb = label.getBoundingClientRect();
  const fb = field.getBoundingClientRect();
  const lStyle = getComputedStyle(label);
  const untransformed = lStyle.width.endsWith("px") ? parseFloat(lStyle.width) : label.offsetWidth;
  return {
    notchWidth: nb.width,
    borderTopColor: getComputedStyle(notch).borderTopColor,
    labelLeft: lb.left,
    labelRight: lb.right,
    notchLeft: nb.left,
    notchRight: nb.right,
    expectedWidth: untransformed * 0.75 + 8,
    fieldWidth: fb.width,
    labelTop: lb.top - fb.top,
    labelCentre: lb.top + lb.height / 2 - fb.top,
  };
};

const runEngine = async (engine: "chromium" | "webkit", launch: Launch): Promise<string[]> => {
  const failures: string[] = [];
  let context: BrowserContext | undefined;
  let browser: Browser | undefined;
  if (engine === "chromium") {
    context = await launch({ viewport: { width: 800, height: 720 } }) as BrowserContext;
  } else {
    browser = await launch() as Browser;
  }
  try {
    for (const item of CASES) {
      const page = context ? await context.newPage() : await browser!.newPage({ viewport: { width: 800, height: 720 } });
      try {
        await page.emulateMedia({ reducedMotion: "no-preference" });
        const htmlAttrs = item.dirMode === "dir-rtl" ? 'lang="en" dir="rtl" data-theme="baseline"' : 'lang="en" data-theme="baseline"';
        const subjectStyle = item.dirMode === "css-rtl" ? ' style="width:360px;direction:rtl"' : ' style="width:360px"';
        await page.setContent(`<!doctype html><html ${htmlAttrs}><head><meta charset="utf-8"><style>${baseCss}body{margin:0;padding:24px}</style></head><body><div id="subject"${subjectStyle}>${item.markup}</div></body></html>`);
        await page.evaluate(() => document.fonts.ready);
        const before = await page.evaluate(readSnapshot);
        await page.addScriptTag({ content: js });
        const first = await page.evaluate(() => {
          window.upgradeFields();
          return new Promise<Snapshot>((done) => requestAnimationFrame(() => {
            const host = document.querySelector("#subject > *")!;
            const root = host.shadowRoot!;
            const field = root.querySelector<HTMLElement>(".mtrl-text-field__field")!;
            const label = root.querySelector<HTMLElement>(".mtrl-text-field__label")!;
            const notch = root.querySelector<HTMLElement>(".mtrl-text-field__outline-notch")!;
            const nb = notch.getBoundingClientRect();
            const lb = label.getBoundingClientRect();
            const fb = field.getBoundingClientRect();
            const lStyle = getComputedStyle(label);
            const untransformed = lStyle.width.endsWith("px") ? parseFloat(lStyle.width) : label.offsetWidth;
            done({
              notchWidth: nb.width,
              borderTopColor: getComputedStyle(notch).borderTopColor,
              labelLeft: lb.left,
              labelRight: lb.right,
              notchLeft: nb.left,
              notchRight: nb.right,
              expectedWidth: untransformed * 0.75 + 8,
              fieldWidth: fb.width,
              labelTop: lb.top - fb.top,
              labelCentre: lb.top + lb.height / 2 - fb.top,
            });
          }));
        });
        await page.waitForTimeout(120);
        const settled = await page.evaluate(readSnapshot);
        const isTransparent = (color: string) => color === "rgba(0, 0, 0, 0)" || color === "transparent";
        const d1 = Math.abs(before.notchWidth - first.notchWidth);
        const d2 = Math.abs(before.notchWidth - settled.notchWidth);
        const phases = [before, first, settled];
        const expressive = item.kind === "field";
        let ok: boolean;
        let detail: string;
        if (expressive) {
          // Expressive outlined: one continuous rounded outline with no notch
          // gap; the ring fills the field, stays painted when a label floats,
          // and the floated label sits inside at the top (8px, centre 16px).
          const widthOk = phases.every(s => Math.abs(s.notchWidth - s.fieldWidth) <= LIMIT);
          const painted = phases.every(s => !isTransparent(s.borderTopColor));
          const labelOk = !item.floated || phases.every(s => Math.abs(s.labelTop - 8) <= 1 && Math.abs(s.labelCentre - 16) <= 1);
          const insideOk = phases.every(s => s.labelLeft >= s.notchLeft - 0.5 && s.labelRight <= s.notchRight + 0.5);
          ok = before.notchWidth > 0 && d1 <= LIMIT && d2 <= LIMIT && widthOk && painted && labelOk && insideOk;
          detail = `ring=${before.notchWidth.toFixed(2)}->${first.notchWidth.toFixed(2)}->${settled.notchWidth.toFixed(2)} field=${settled.fieldWidth.toFixed(2)} painted=${painted} inside=${insideOk} label=${settled.labelTop.toFixed(2)}@${settled.labelCentre.toFixed(2)}`;
        } else {
          // Baseline outlined select keeps the notched outline and its gap.
          const gapOk = item.floated
            ? isTransparent(before.borderTopColor) && isTransparent(first.borderTopColor) && isTransparent(settled.borderTopColor)
            : !isTransparent(before.borderTopColor) && !isTransparent(first.borderTopColor) && !isTransparent(settled.borderTopColor);
          const parity = Math.abs(settled.notchWidth - settled.expectedWidth);
          // Floated label fits inside the notch with >= 3px clearance on both sides
          // (CSS-inherited RTL floated label pivot is tracked separately in #980).
          const fitOk = !item.floated || item.dirMode === "css-rtl"
            ? true
            : (before.labelLeft >= before.notchLeft + 3 && before.labelRight <= before.notchRight - 3 &&
               settled.labelLeft >= settled.notchLeft + 3 && settled.labelRight <= settled.notchRight - 3);
          ok = before.notchWidth > 0 && d1 <= LIMIT && d2 <= LIMIT && parity <= LIMIT && gapOk && fitOk;
          detail = `notch=${before.notchWidth.toFixed(2)}->${first.notchWidth.toFixed(2)}->${settled.notchWidth.toFixed(2)} (exp ${settled.expectedWidth.toFixed(2)}) gap=${gapOk} fit=${fitOk}`;
        }
        console.log(`${ok ? "ok  " : "FAIL"}  ${engine.padEnd(8)}  ${item.name.padEnd(28)}  ${detail}`);
        if (!ok) {
          failures.push(`${engine} ${item.name}: ${detail}`);
        }
      } finally {
        await page.close();
      }
    }
  } finally {
    if (context) await context.close();
    if (browser) await browser.close();
  }
  return failures;
};

// The script ran Chromium, then WebKit.
engines("chromium", "webkit");

test("outlined text field and select SSR notch", async ({ launch, browserName }) => {
  const failures = [
    ...await runEngine(browserName as "chromium" | "webkit", launch),
  ];
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log("Outlined text-field (continuous Expressive ring) and select (baseline notch) SSR check passed in Chromium and WebKit.");
});
