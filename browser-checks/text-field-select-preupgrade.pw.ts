// Hand-written <m-text-field> and <m-select> with base + preupgrade styles.
// Measures host, following inline sibling ("Next"), and following block sibling
// before and after client upgrade in Chromium and WebKit. The floated label's
// inline edge is also sampled in Firefox. Every box must stay within 0.5 px.
//
// Converted from scripts/check-text-field-select-preupgrade.ts.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { baseStyles, componentStyles } from "../scripts/style-manifest";
import { registerStyles } from "../src/elements/styles";
import { renderElement } from "../src/ssr";
import { knownFirstPaintVerdict, missingKnownRows, type KnownOutcome } from "../scripts/preupgrade-known-rows";
import { test, type Browser, type BrowserContext, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
const LIMIT = 0.5;
const only: string[] = [];

const compile = (...entries: string[]): string => sass.compileString(
  entries.map((entry) => `@use "${entry}";`).join("\n"),
  { loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent },
).css;

let baseCss: string;
let preupgradeCss: string;
let js: string;

test.beforeAll(async () => {
  baseCss = compile(...baseStyles);
  preupgradeCss = compile("elements");
  const sheets = {
    ripple: compile("utilities/ripple"),
    "text-field": compile(componentStyles["text-field"].source),
    menu: compile(componentStyles["menu"].source),
    select: compile(componentStyles["select"].source),
  };
  registerStyles(sheets);

  const built = await Bun.build({
    entrypoints: ["text-field-select-preupgrade-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "text-field-select-preupgrade",
      setup(plugin) {
        plugin.onResolve({ filter: /^text-field-select-preupgrade-entry\.ts$/ }, () => ({
          path: resolve(root, "text-field-select-preupgrade-entry.ts"),
        }));
        plugin.onLoad({ filter: /text-field-select-preupgrade-entry\.ts$/ }, () => ({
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

const CASES = [
  { name: "text-field default", html: `<m-text-field label="Name"></m-text-field>` },
  { name: "text-field maxlength", html: `<m-text-field label="Name" maxlength="20"></m-text-field>` },
  { name: "text-field supporting-text", html: `<m-text-field label="Name" supporting-text="Help"></m-text-field>` },
  { name: "text-field outlined", html: `<m-text-field variant="outlined" label="Name"></m-text-field>` },
  { name: "text-field compact", html: `<m-text-field density="compact" label="Name"></m-text-field>` },
  { name: "text-field rows 3", html: `<m-text-field label="Name" type="multiline" rows="3"></m-text-field>` },
  { name: "text-field rows 3 5 lines", html: `<m-text-field label="Name" type="multiline" rows="3" value="Ada\nLovelace\nByron\nClara\nGrace"></m-text-field>` },
  { name: "text-field rows 3 outlined", html: `<m-text-field variant="outlined" label="Name" type="multiline" rows="3"></m-text-field>` },
  { name: "text-field rows 3 supporting", html: `<m-text-field label="Name" type="multiline" rows="3" supporting-text="Help"></m-text-field>` },
  { name: "text-field rows 2 compact", html: `<m-text-field density="compact" label="Name" type="multiline" rows="2"></m-text-field>` },
  { name: "text-field rows 2 no label", html: `<m-text-field aria-label="Name" type="multiline" rows="2"></m-text-field>` },
  { name: "text-field max-rows 3 5 lines", html: `<m-text-field label="Name" type="multiline" max-rows="3" value="Ada\nLovelace\nByron\nClara\nGrace"></m-text-field>` },
  { name: "text-field max-rows 3 2 lines", html: `<m-text-field label="Name" type="multiline" max-rows="3" value="Ada\nLovelace"></m-text-field>` },
  { name: "text-field max-rows 2 outlined compact", html: `<m-text-field variant="outlined" density="compact" label="Name" type="multiline" max-rows="2" value="Ada\nLovelace\nByron"></m-text-field>` },
  { name: "text-field rows 2 max-rows 5", html: `<m-text-field label="Name" type="multiline" rows="2" max-rows="5"></m-text-field>` },
  { name: "text-field max-rows 3 supporting 5 lines", html: `<m-text-field label="Name" type="multiline" max-rows="3" supporting-text="Help" value="Ada\nLovelace\nByron\nClara\nGrace"></m-text-field>` },
  { name: "text-field max-rows 3 maxlength 5 lines", html: `<m-text-field label="Name" type="multiline" max-rows="3" maxlength="20" value="Ada\nLovelace\nByron\nClara\nGrace"></m-text-field>` },
  { name: "text-field max-rows 2 compact supporting 4 lines", html: `<m-text-field density="compact" label="Name" type="multiline" max-rows="2" supporting-text="Help" value="Ada\nLovelace\nByron\nClara"></m-text-field>` },
  { name: "text-field max-rows 2 compact outlined maxlength 4 lines", html: `<m-text-field density="compact" variant="outlined" label="Name" type="multiline" max-rows="2" maxlength="40" value="Ada\nLovelace\nByron\nClara"></m-text-field>` },
  { name: "select default", html: `<m-select label="Country"><m-select-option value="a">Alpha</m-select-option></m-select>` },
  { name: "select supporting-text", html: `<m-select label="Country" supporting-text="Choose one"><m-select-option value="a">Alpha</m-select-option></m-select>` },
] as const;

type Box = { x: number; y: number; width: number; height: number };
type Reading = { host: Box; next: Box; block: Box };

const shell = (markup: string): string => `<!doctype html>
<html lang="en" dir="ltr" data-theme="baseline">
<head><meta charset="utf-8"><style>${baseCss}${preupgradeCss}body{margin:0;min-height:0}#stage{width:360px}#subject{display:contents}</style></head>
<body><main id="stage"><div id="subject">${markup}</div><span id="after-subject">Next</span><div id="after-block">Following text</div></main></body>
</html>`;

const readBoxes = (): Reading => {
  const rect = (selector: string): Box => {
    const b = document.querySelector(selector)!.getBoundingClientRect();
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  };
  return { host: rect("#subject > *"), next: rect("#after-subject"), block: rect("#after-block") };
};

const worstDelta = (before: Reading, after: Reading): { delta: number; label: string } => {
  let worst = { delta: 0, label: "none" };
  for (const [part, a, b] of [
    ["host", before.host, after.host],
    ["Next", before.next, after.next],
    ["Following", before.block, after.block],
  ] as const) {
    for (const axis of ["x", "y", "width", "height"] as const) {
      const d = Math.abs(b[axis] - a[axis]);
      if (d > worst.delta) worst = { delta: d, label: `${part} ${axis}` };
    }
  }
  return worst;
};

const longText = "WWWWMMMM repeated to cross the field boundary ".repeat(20);
const paintShell = (markup: string, rules = ""): string => `<!doctype html>
<html lang="en" dir="ltr" data-theme="baseline">
<head><meta charset="utf-8"><style>${baseCss}${preupgradeCss}
body{margin:0;padding:32px;background:#fff}
${rules}
</style></head>
<body><div id="subject">${markup}</div></body></html>`;

type Strip = { x: number; y: number; width: number; height: number };
const changedPixels = (page: Page, reference: Buffer, candidate: Buffer, strips: Strip[]): Promise<number[]> =>
  page.evaluate(async ({ images, strips }) => {
    const bitmaps = await Promise.all(images.map(async (encoded) => {
      const img = new Image();
      img.src = `data:image/png;base64,${encoded}`;
      await img.decode();
      return img;
    }));
    return strips.map((strip) => {
      const [reference, candidate] = bitmaps.map((img) => {
        const dpr = img.width / window.innerWidth;
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(strip.width * dpr);
        canvas.height = Math.ceil(strip.height * dpr);
        const context = canvas.getContext("2d")!;
        context.drawImage(img, -Math.round(strip.x * dpr), -Math.round(strip.y * dpr));
        return context.getImageData(0, 0, canvas.width, canvas.height).data;
      });
      let changed = 0;
      for (let i = 0; i < reference!.length; i += 4) {
        if ([0, 1, 2].some(channel => reference![i + channel] !== candidate![i + channel])) changed++;
      }
      return changed;
    });
  }, { images: [reference.toString("base64"), candidate.toString("base64")], strips });

const checkOverflow = async (page: Page, html: string, tag: string, attribute: "label" | "value") => {
  await page.setContent(paintShell(html), { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  const field = page.locator(tag);
  const box = await field.boundingBox();
  assert(box, "missing pre-upgrade field");
  const reference = await page.screenshot();
  await field.evaluate((element, input) => element.setAttribute(input.attribute, input.text), { attribute, text: longText });
  const candidate = await page.screenshot();
  const edge = Math.ceil(box.x + box.width);
  return changedPixels(page, reference, candidate, [
    { x: edge + 1, y: box.y - 12, width: 256, height: box.height + 16 },
    { x: box.x + 1, y: box.y - 12, width: edge - box.x - 2, height: box.height + 16 },
  ]).then(([outside, inside]) => {
    // The select surrogate reserves the value's space until options upgrade.
    const expectedInside = attribute === "label" || tag === "m-text-field";
    return { outside, inside, ok: outside === 0 && (expectedInside ? inside! > 0 : inside === 0) };
  });
};

test("text field and select pre-upgrade", async ({ launch, browserName: engine }) => {
  const edgeOnly = engine === "firefox";
  // The known first-paint rows of issue #1066 live in preupgrade-known-rows.ts,
  // with the verdict that keeps the waiver on the first paint alone: a listed
  // row's settled geometry still asserts, and a listed row that heals fails the
  // stale check so its entry is removed with the fix.
  const knownOutcomes = new Map<string, KnownOutcome>();
  const handle = engine === "chromium"
    ? await launch({ viewport: { width: 800, height: 720 } })
    : await launch();
  const context: BrowserContext | null = engine === "chromium" ? handle as BrowserContext : null;
  const browser: Browser | null = engine === "chromium" ? null : handle as Browser;
  const failures: string[] = [];
  try {
    for (const entry of CASES) {
      if (edgeOnly || only.length > 0) break;
      const page: Page = context ? await context.newPage() : await browser!.newPage({ viewport: { width: 800, height: 720 } });
      try {
        await page.setContent(shell(entry.html), { waitUntil: "load" });
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
        const before = await page.evaluate(readBoxes);
        await page.addScriptTag({ content: js });
        await page.evaluate(() => window.upgradeFields());
        await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
        const after = await page.evaluate(readBoxes);
        const worst = worstDelta(before, after);
        const status = worst.delta <= LIMIT ? "ok" : "FAIL";
        console.log(`${status.padEnd(4)}  ${engine.padEnd(8)}  ${entry.name.padEnd(26)}  worst=${worst.delta.toFixed(2)}px (${worst.label})`);
        if (worst.delta > LIMIT) failures.push(`${engine} ${entry.name}: ${worst.delta.toFixed(2)}px (${worst.label})`);
      } finally {
        await page.close();
      }
    }

    for (const tag of ["m-text-field", "m-select"] as const) {
      if (edgeOnly || only.length > 0) break;
      for (const variant of ["filled", "outlined"] as const) {
        for (const attribute of ["label", "value"] as const) {
          const label = `${tag} ${variant} long ${attribute}`;
          const page = context ? await context.newPage() : await browser!.newPage({ viewport: { width: 800, height: 720 } });
          try {
            const html = `<${tag} variant="${variant}" label="" value="${attribute === "label" ? "a" : " "}"></${tag}>`;
            const { outside, inside, ok } = await checkOverflow(page, html, tag, attribute);
            console.log(`${ok ? "ok  " : "FAIL"}  ${engine.padEnd(8)}  ${label}  outside=${outside} inside=${inside}`);
            if (!ok) failures.push(`${engine} ${label}: outside=${outside}, inside=${inside}`);
          } finally {
            await page.close();
          }
        }
      }
    }

    const paintCss = sass.compileString(`@use "abstract/mixins" as m;
#subject > :focus-visible { outline: auto; outline-offset: 3px; }
#subject > [data-elevated] { @include m.elevation(2); }`, {
      loadPaths: [resolve(root, "src/styles")], logger: sass.Logger.silent,
    }).css;
    for (const tag of ["m-text-field", "m-select"] as const) {
      if (edgeOnly || only.length > 0) break;
      for (const variant of ["filled", "outlined"] as const) {
        const page = context ? await context.newPage() : await browser!.newPage({ viewport: { width: 800, height: 720 } });
        const label = `${tag} ${variant} host paint`;
        try {
          await page.setContent(paintShell(`<${tag} variant="${variant}" tabindex="0" label="Name"></${tag}>`, paintCss));
          await page.evaluate(() => document.fonts.ready);
          const host = page.locator(tag);
          const box = await host.boundingBox();
          assert(box, `${engine} ${label}: missing bounding box`);
          const reference = await page.screenshot();
          await page.keyboard.press("Tab");
          assert(await host.evaluate(element => element.matches(":focus-visible")), `${engine} ${label}: keyboard focus`);
          const focused = await page.screenshot();
          const [outline] = await changedPixels(page, reference, focused, [
            { x: box.x + 8, y: box.y - 7, width: box.width - 16, height: 7 },
          ]);
          await host.evaluate(element => {
            (element as HTMLElement).blur();
            element.setAttribute("data-elevated", "");
          });
          const elevated = await page.screenshot();
          const [shadow] = await changedPixels(page, reference, elevated, [
            { x: box.x + 8, y: Math.ceil(box.y + box.height) + 1, width: box.width - 16, height: 10 },
          ]);
          const ok = outline! > 0 && shadow! > 0;
          console.log(`${ok ? "ok  " : "FAIL"}  ${engine.padEnd(8)}  ${label}  outline=${outline} shadow=${shadow}`);
          if (!ok) failures.push(`${engine} ${label}: outline=${outline}, shadow=${shadow}`);
        } finally {
          await page.close();
        }
      }
    }

    // RTL server-rendered (first frame + settled) and hand-written pre-upgrade label placement.
    // Covers `dir="rtl"` (resting and floated) and CSS-inherited `direction: rtl`
    // (resting and already floated), filled and outlined, for text-field and select.
    const ssrRtlCases = [
      { name: "SSR dir=rtl text-field filled resting", dirAttr: true, markup: renderElement("m-text-field", { label: "Name" }), hasTrailing: false },
      { name: "SSR dir=rtl text-field filled floated", dirAttr: true, markup: renderElement("m-text-field", { label: "Email address", value: "ada@example.com" }), hasTrailing: false },
      { name: "SSR dir=rtl text-field maxlength", dirAttr: true, markup: renderElement("m-text-field", { label: "Name", maxlength: 20 }), hasTrailing: false },
      { name: "SSR dir=rtl text-field outlined resting", dirAttr: true, markup: renderElement("m-text-field", { variant: "outlined", label: "Name" }), hasTrailing: false },
      { name: "SSR dir=rtl text-field outlined floated", dirAttr: true, markup: renderElement("m-text-field", { variant: "outlined", label: "Email address", value: "ada@example.com" }), hasTrailing: false },
      { name: "SSR dir=rtl select filled resting", dirAttr: true, markup: renderElement("m-select", { label: "Country" }, '<m-select-option value="a">Alpha</m-select-option>'), hasTrailing: true },
      { name: "SSR dir=rtl select filled floated", dirAttr: true, markup: renderElement("m-select", { label: "Favorite country", value: "a" }, '<m-select-option value="a">Alpha</m-select-option>'), hasTrailing: true },
      { name: "SSR dir=rtl select outlined floated", dirAttr: true, markup: renderElement("m-select", { variant: "outlined", label: "Favorite country", value: "a" }, '<m-select-option value="a">Alpha</m-select-option>'), hasTrailing: true },
      { name: "SSR css-rtl text-field filled resting", dirAttr: false, markup: renderElement("m-text-field", { label: "Email address" }), hasTrailing: false },
      { name: "SSR css-rtl text-field outlined resting", dirAttr: false, markup: renderElement("m-text-field", { variant: "outlined", label: "Email address" }), hasTrailing: false },
      { name: "SSR css-rtl select filled resting", dirAttr: false, markup: renderElement("m-select", { label: "Favorite country" }, '<m-select-option value="a">Alpha</m-select-option>'), hasTrailing: true },
      { name: "SSR css-rtl select outlined resting", dirAttr: false, markup: renderElement("m-select", { variant: "outlined", label: "Favorite country" }, '<m-select-option value="a">Alpha</m-select-option>'), hasTrailing: true },
      { name: "SSR css-rtl text-field filled floated", dirAttr: false, markup: renderElement("m-text-field", { label: "Email address", value: "ada@example.com" }), hasTrailing: false },
      { name: "SSR css-rtl text-field outlined floated", dirAttr: false, markup: renderElement("m-text-field", { variant: "outlined", label: "Email address", value: "ada@example.com" }), hasTrailing: false },
      { name: "SSR css-rtl select filled floated", dirAttr: false, markup: renderElement("m-select", { label: "Favorite country", value: "a" }, '<m-select-option value="a">Alpha</m-select-option>'), hasTrailing: true },
      { name: "SSR css-rtl select outlined floated", dirAttr: false, markup: renderElement("m-select", { variant: "outlined", label: "Favorite country", value: "a" }, '<m-select-option value="a">Alpha</m-select-option>'), hasTrailing: true },
    ] as const;
    const rtlRows = edgeOnly ? [] : only.length === 0 ? ssrRtlCases : ssrRtlCases.filter((item) => only.some((arg) => item.name.includes(arg)));
    for (const item of rtlRows) {
      const page = context ? await context.newPage() : await browser!.newPage({ viewport: { width: 800, height: 720 } });
      try {
        await page.emulateMedia({ reducedMotion: "no-preference" });
        const htmlAttrs = item.dirAttr ? 'lang="en" dir="rtl" data-theme="baseline"' : 'lang="en" data-theme="baseline"';
        const subjectStyle = item.dirAttr ? "" : ' style="direction:rtl"';
        await page.setContent(`<!doctype html><html ${htmlAttrs}><head><meta charset="utf-8"><style>${baseCss}body{margin:0;padding:24px}</style></head><body><div id="subject"${subjectStyle}>${item.markup}</div></body></html>`);
        await page.evaluate(() => document.fonts.ready);
        const snap = (withTrailing: boolean) => {
          const host = document.querySelector("#subject > *")!;
          const root = host.shadowRoot!;
          const hb = host.getBoundingClientRect();
          const label = root.querySelector<HTMLElement>(".mtrl-text-field__label")!;
          const lb = label.getBoundingClientRect();
          const trailing = withTrailing ? root.querySelector<HTMLElement>(".mtrl-text-field__trailing-icon") : null;
          const tb = trailing ? trailing.getBoundingClientRect() : null;
          return {
            label: { x: lb.x, y: lb.y, width: lb.width, height: lb.height },
            rightInset: hb.right - lb.right,
            trailing: tb ? { x: tb.x, y: tb.y, width: tb.width, height: tb.height } : null,
          };
        };
        const before = await page.evaluate(snap, item.hasTrailing);
        await page.addScriptTag({ content: js });
        const first = await page.evaluate((withTrailing) => {
          window.upgradeFields();
          return new Promise<ReturnType<typeof snap>>((done) => requestAnimationFrame(() => {
            const host = document.querySelector("#subject > *")!;
            const root = host.shadowRoot!;
            const hb = host.getBoundingClientRect();
            const label = root.querySelector<HTMLElement>(".mtrl-text-field__label")!;
            const lb = label.getBoundingClientRect();
            const trailing = withTrailing ? root.querySelector<HTMLElement>(".mtrl-text-field__trailing-icon") : null;
            const tb = trailing ? trailing.getBoundingClientRect() : null;
            done({
              label: { x: lb.x, y: lb.y, width: lb.width, height: lb.height },
              rightInset: hb.right - lb.right,
              trailing: tb ? { x: tb.x, y: tb.y, width: tb.width, height: tb.height } : null,
            });
          }));
        }, item.hasTrailing);
        await page.waitForTimeout(120);
        const settled = await page.evaluate(snap, item.hasTrailing);
        const maxD = (a: Box, b: Box) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.width - b.width), Math.abs(a.height - b.height));
        const nonXLabelD = (a: Box, b: Box) => Math.max(Math.abs(a.y - b.y), Math.abs(a.width - b.width), Math.abs(a.height - b.height));
        const d1 = Math.max(maxD(before.label, first.label), before.trailing && first.trailing ? maxD(before.trailing, first.trailing) : 0);
        const d2 = Math.max(maxD(before.label, settled.label), before.trailing && settled.trailing ? maxD(before.trailing, settled.trailing) : 0);
        const otherDelta = Math.max(
          nonXLabelD(before.label, first.label),
          nonXLabelD(before.label, settled.label),
          before.trailing && first.trailing ? maxD(before.trailing, first.trailing) : 0,
          before.trailing && settled.trailing ? maxD(before.trailing, settled.trailing) : 0,
        );
        const insetOk = Math.abs(before.rightInset - 16) <= 1 && Math.abs(settled.rightInset - 16) <= 1;
        const ok = d1 <= LIMIT && d2 <= LIMIT && insetOk;
        const knownKey = `${engine} ${item.name}`;
        // The waiver covers the documented #1066 first-paint inline-end inset
        // mismatch alone. Every other geometry failure stays active, and a
        // listed row that passes the entire predicate is reported as stale.
        const verdict = knownFirstPaintVerdict(knownKey, {
          firstPaint: d1,
          settled: d2,
          beforeRightInset: before.rightInset,
          firstRightInset: first.rightInset,
          settledRightInset: settled.rightInset,
          expectedRightInset: 16,
          settledLabelWidth: settled.label.width,
          otherDelta,
        });
        if (verdict.kind === "known") {
          knownOutcomes.set(knownKey, "known");
          console.log(`known  ${engine.padEnd(8)}  ${item.name.padEnd(40)}  d1=${d1.toFixed(2)}px d2=${d2.toFixed(2)}px rightInset=${before.rightInset.toFixed(1)}->${settled.rightInset.toFixed(1)}  #1066`);
          continue;
        }
        if (verdict.kind === "stale") {
          knownOutcomes.set(knownKey, "stale");
          console.log(`FAIL  ${engine.padEnd(8)}  ${item.name.padEnd(40)}  d1=${d1.toFixed(2)}px d2=${d2.toFixed(2)}px rightInset=${before.rightInset.toFixed(1)}->${settled.rightInset.toFixed(1)}  stale known row, ${verdict.reason}`);
          failures.push(`${engine} ${item.name}: stale known row (#1066), ${verdict.reason}`);
          continue;
        }
        if (verdict.kind === "regression") {
          knownOutcomes.set(knownKey, "regression");
          console.log(`FAIL  ${engine.padEnd(8)}  ${item.name.padEnd(40)}  d1=${d1.toFixed(2)}px d2=${d2.toFixed(2)}px rightInset=${before.rightInset.toFixed(1)}->${settled.rightInset.toFixed(1)}  known row, ${verdict.reason}`);
          failures.push(`${engine} ${item.name}: known row (#1066), ${verdict.reason}`);
          continue;
        }
        console.log(`${ok ? "ok  " : "FAIL"}  ${engine.padEnd(8)}  ${item.name.padEnd(40)}  d1=${d1.toFixed(2)}px d2=${d2.toFixed(2)}px rightInset=${before.rightInset.toFixed(1)}->${settled.rightInset.toFixed(1)}`);
        if (!ok) failures.push(`${engine} ${item.name}: d1=${d1.toFixed(2)}px d2=${d2.toFixed(2)}px rightInset=${before.rightInset.toFixed(1)}->${settled.rightInset.toFixed(1)}`);
      } finally {
        await page.close();
      }
    }

    for (const [name, markup] of edgeOnly || only.length > 0 ? [] : [
      ["preupgrade RTL text-field", `<m-text-field label="Name"></m-text-field>`],
      ["preupgrade RTL select", `<m-select label="Country"><m-select-option value="a">Alpha</m-select-option></m-select>`],
    ] as const) {
      const page = context ? await context.newPage() : await browser!.newPage({ viewport: { width: 800, height: 720 } });
      try {
        await page.setContent(`<!doctype html><html lang="en" dir="rtl" data-theme="baseline"><head><meta charset="utf-8"><style>${baseCss}${preupgradeCss}body{margin:0;padding:24px}</style></head><body><div id="subject">${markup}</div></body></html>`);
        await page.evaluate(() => document.fonts.ready);
        const beforeRight = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector("#subject > *")!, "::after").right));
        await page.addScriptTag({ content: js });
        await page.evaluate(() => window.upgradeFields());
        await page.waitForTimeout(120);
        const afterRight = await page.evaluate(() => {
          const host = document.querySelector("#subject > *")!;
          const label = host.shadowRoot!.querySelector<HTMLElement>(".mtrl-text-field__label")!;
          return host.getBoundingClientRect().right - label.getBoundingClientRect().right;
        });
        const delta = Math.abs(beforeRight - afterRight);
        const ok = delta <= LIMIT;
        console.log(`${ok ? "ok  " : "FAIL"}  ${engine.padEnd(8)}  ${name.padEnd(28)}  right=${beforeRight.toFixed(2)}->${afterRight.toFixed(2)} delta=${delta.toFixed(2)}px`);
        if (!ok) failures.push(`${engine} ${name}: right ${beforeRight.toFixed(2)} -> ${afterRight.toFixed(2)} (delta ${delta.toFixed(2)}px)`);
      } finally {
        await page.close();
      }
    }

    // Transform-only float motion (no label layout reflow, no live outline notch
    // overshoot) and settled LTR outlined box parity (16px height, M3 Body Small).
    // Expressive outlined floats the label inside 8px from the top for both the
    // text field and the select, which uses the same variant rendering.
    for (const item of edgeOnly || only.length > 0 ? [] : [
      { name: "float motion text-field filled", markup: `<m-text-field label="Billing reference (optional)"></m-text-field>`, outlined: false, expectedHeight: 16, expectedTop: 0 },
      { name: "float motion text-field outlined", markup: `<m-text-field variant="outlined" label="Billing reference (optional)"></m-text-field>`, outlined: true, expectedHeight: 16, expectedTop: 8 },
      { name: "float motion select filled", markup: `<m-select label="Billing reference (optional)"><m-select-option value="a">Alpha</m-select-option></m-select>`, outlined: false, expectedHeight: 16, expectedTop: 0 },
      { name: "float motion select outlined", markup: `<m-select variant="outlined" label="Billing reference (optional)"><m-select-option value="a">Alpha</m-select-option></m-select>`, outlined: true, expectedHeight: 16, expectedTop: 8 },
    ] as const) {
      const page = context ? await context.newPage() : await browser!.newPage({ viewport: { width: 800, height: 720 } });
      try {
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await page.setContent(`<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"><style>${baseCss}body{margin:0;padding:24px}</style></head><body><div id="subject">${item.markup}</div></body></html>`);
        await page.evaluate(() => document.fonts.ready);
        await page.addScriptTag({ content: js });
        await page.evaluate(() => window.upgradeFields());
        await page.waitForTimeout(80);
        const result = await page.evaluate((outlined) => new Promise<{
          maxWidthDrift: number;
          maxNotchDrift: number;
          settledHeight: number;
          settledTop: number;
        }>((done) => {
          const host = document.querySelector("#subject > *")!;
          const root = host.shadowRoot!;
          const field = root.querySelector<HTMLElement>(".mtrl-text-field__field")!;
          const input = root.querySelector<HTMLElement>(".mtrl-text-field__input")!;
          const label = root.querySelector<HTMLElement>(".mtrl-text-field__label")!;
          const notch = outlined ? root.querySelector<HTMLElement>(".mtrl-text-field__outline-notch") : null;
          const initialWidth = parseFloat(getComputedStyle(label).width);
          const initialNotch = notch ? notch.getBoundingClientRect().width : 0;
          let maxWidthDrift = 0;
          let maxNotchDrift = 0;
          input.focus();
          const start = performance.now();
          const sample = () => {
            const w = parseFloat(getComputedStyle(label).width);
            maxWidthDrift = Math.max(maxWidthDrift, Math.abs(w - initialWidth));
            if (notch) {
              const nw = notch.getBoundingClientRect().width;
              maxNotchDrift = Math.max(maxNotchDrift, Math.abs(nw - initialNotch));
            }
            if (performance.now() - start < 350) {
              requestAnimationFrame(sample);
            } else {
              const lb = label.getBoundingClientRect();
              const fb = field.getBoundingClientRect();
              done({
                maxWidthDrift,
                maxNotchDrift,
                settledHeight: lb.height,
                settledTop: lb.top - fb.top,
              });
            }
          };
          requestAnimationFrame(sample);
        }), item.outlined);
        const widthOk = result.maxWidthDrift <= 0.1;
        const notchOk = !item.outlined || result.maxNotchDrift <= 0.5;
        const boxOk = !item.outlined || (Math.abs(result.settledHeight - item.expectedHeight) <= 0.5 && Math.abs(result.settledTop - item.expectedTop) <= 0.5);
        const ok = widthOk && notchOk && boxOk;
        console.log(`${ok ? "ok  " : "FAIL"}  ${engine.padEnd(8)}  ${item.name.padEnd(36)}  widthDrift=${result.maxWidthDrift.toFixed(2)}px notchDrift=${result.maxNotchDrift.toFixed(2)}px box=${result.settledHeight.toFixed(2)}px@${result.settledTop.toFixed(2)}px`);
        if (!ok) failures.push(`${engine} ${item.name}: widthDrift=${result.maxWidthDrift.toFixed(2)}px notchDrift=${result.maxNotchDrift.toFixed(2)}px box=${result.settledHeight.toFixed(2)}px@${result.settledTop.toFixed(2)}px`);
      } finally {
        await page.close();
      }
    }

    // The floated label's inline-start edge through focus and blur. Width can
    // stay put while the box translates, so the motion rows above do not see it.
    const edgeCases = [
      { name: "edge ltr text-field filled", dir: "ltr", markup: `<m-text-field label="Account reference"></m-text-field>` },
      { name: "edge dir-rtl text-field filled", dir: "dir-rtl", markup: `<m-text-field label="Account reference"></m-text-field>` },
      { name: "edge css-rtl text-field filled", dir: "css-rtl", markup: `<m-text-field label="Account reference"></m-text-field>` },
      { name: "edge ltr select filled", dir: "ltr", markup: `<m-select label="Account reference"><m-select-option value="a">Alpha</m-select-option></m-select>` },
      { name: "edge dir-rtl select filled", dir: "dir-rtl", markup: `<m-select label="Account reference"><m-select-option value="a">Alpha</m-select-option></m-select>` },
      { name: "edge css-rtl select filled", dir: "css-rtl", markup: `<m-select label="Account reference"><m-select-option value="a">Alpha</m-select-option></m-select>` },
      ...(["ltr", "css-rtl"] as const).flatMap(dir => [
        { name: `edge SSR ${dir} text-field filled`, dir, initiallyFloated: true, markup: renderElement("m-text-field", { label: "Account reference", value: "Ada" }) },
        { name: `edge SSR ${dir} select filled`, dir, initiallyFloated: true, markup: renderElement("m-select", { label: "Account reference", value: "a" }, '<m-select-option value="a">Alpha</m-select-option>') },
      ]),
    ] as const;
    const edgeRows = only.length === 0 ? edgeCases : edgeCases.filter((item) => only.some((arg) => item.name.includes(arg)));
    if (only.length > 0 && rtlRows.length === 0 && edgeRows.length === 0) failures.push(`${engine} no row matched ${only.join(", ")}`);
    for (const item of edgeRows) {
      const page = context ? await context.newPage() : await browser!.newPage({ viewport: { width: 800, height: 720 } });
      try {
        await page.emulateMedia({ reducedMotion: "no-preference" });
        const htmlDir = item.dir === "dir-rtl" ? ' dir="rtl"' : "";
        const subjectStyle = item.dir === "css-rtl" ? ' style="direction:rtl"' : "";
        await page.setContent(`<!doctype html><html lang="en"${htmlDir} data-theme="baseline"><head><meta charset="utf-8"><style>${baseCss}body{margin:0;padding:24px}</style></head><body><div id="subject"${subjectStyle}>${item.markup}</div></body></html>`);
        await page.evaluate(() => document.fonts.ready);
        await page.addScriptTag({ content: js });
        await page.evaluate(() => window.upgradeFields());
        await page.waitForTimeout(80);
        const result = await page.evaluate(initiallyFloated => new Promise<{
          rest: number;
          focusExtreme: number;
          blurExtreme: number;
          focusDrift: number;
          blurDrift: number;
          restInset: number;
          insetExtreme: number;
          insetDrift: number;
          restLayoutEdge: number;
          layoutEdgeExtreme: number;
          layoutEdgeDrift: number;
          transitions: string[];
        }>((done) => {
          const host = document.querySelector("#subject > *")! as HTMLElement & { value: string | null };
          const root = host.shadowRoot!;
          const field = root.querySelector<HTMLElement>(".mtrl-text-field__field")!;
          const input = root.querySelector<HTMLElement>(".mtrl-text-field__input")!;
          const label = root.querySelector<HTMLElement>(".mtrl-text-field__label")!;
          const edge = () => {
            const fb = field.getBoundingClientRect();
            const lb = label.getBoundingClientRect();
            return getComputedStyle(field).direction === "rtl" ? fb.right - lb.right : lb.left - fb.left;
          };
          const inset = () => parseFloat(getComputedStyle(label).insetInlineStart);
          const rest = edge();
          const restInset = inset();
          // A populated label may use narrower type. In RTL, the physical left
          // can move as its width changes even when the logical anchor is fixed.
          const rtl = getComputedStyle(field).direction === "rtl";
          const layoutEdge = () => label.offsetLeft + (rtl ? label.offsetWidth : 0);
          const restLayoutEdge = layoutEdge();
          let focusExtreme = rest;
          let blurExtreme = rest;
          let insetExtreme = restInset;
          let layoutEdgeExtreme = restLayoutEdge;
          const seenTransitions = new Set<string>();
          const track = (which: "focus" | "blur") => {
            const value = edge();
            if (which === "focus" && Math.abs(value - rest) > Math.abs(focusExtreme - rest)) focusExtreme = value;
            if (which === "blur" && Math.abs(value - rest) > Math.abs(blurExtreme - rest)) blurExtreme = value;
            const curInset = inset();
            if (Math.abs(curInset - restInset) > Math.abs(insetExtreme - restInset)) insetExtreme = curInset;
            const currentLayoutEdge = layoutEdge();
            if (Math.abs(currentLayoutEdge - restLayoutEdge) > Math.abs(layoutEdgeExtreme - restLayoutEdge)) layoutEdgeExtreme = currentLayoutEdge;
            for (const anim of label.getAnimations()) {
              const prop = (anim as { transitionProperty?: string }).transitionProperty;
              if (prop) seenTransitions.add(prop);
            }
          };
          // For a floated SSR label, clear first to exercise the first unfloat
          // after upgrade, then refloat. The ordinary fixture starts at rest.
          if (initiallyFloated) host.value = host.localName === "m-select" ? null : "";
          else input.focus();
          const started = performance.now();
          let reversed = false;
          const sample = () => {
            if (!reversed && performance.now() - started >= 350) {
              if (initiallyFloated) input.focus();
              else input.blur();
              reversed = true;
            }
            track(reversed === initiallyFloated ? "focus" : "blur");
            if (performance.now() - started < 700) requestAnimationFrame(sample);
            else done({
              rest,
              focusExtreme,
              blurExtreme,
              focusDrift: Math.abs(focusExtreme - rest),
              blurDrift: Math.abs(blurExtreme - rest),
              restInset,
              insetExtreme,
              insetDrift: Math.abs(insetExtreme - restInset),
              restLayoutEdge,
              layoutEdgeExtreme,
              layoutEdgeDrift: Math.abs(layoutEdgeExtreme - restLayoutEdge),
              transitions: [...seenTransitions].sort(),
            });
          };
          requestAnimationFrame(sample);
        }), "initiallyFloated" in item && item.initiallyFloated);
        const layoutTransitions = result.transitions.filter((p) => /^(left|right|top|bottom|inset-|width|height)/.test(p));
        const ok = result.focusDrift <= LIMIT
          && result.blurDrift <= LIMIT
          && result.insetDrift <= 0.01
          && result.layoutEdgeDrift === 0
          && layoutTransitions.length === 0;
        const line = `rest=${result.rest.toFixed(2)} focus ${result.rest.toFixed(2)}→${result.focusExtreme.toFixed(2)} blur ${result.rest.toFixed(2)}→${result.blurExtreme.toFixed(2)} inset=${result.restInset.toFixed(2)}→${result.insetExtreme.toFixed(2)} layoutEdge=${result.restLayoutEdge}→${result.layoutEdgeExtreme} transitions=[${result.transitions.join(",")}]`;
        console.log(`${ok ? "ok  " : "FAIL"}  ${engine.padEnd(8)}  ${item.name.padEnd(32)}  ${line}`);
        if (!ok) failures.push(`${engine} ${item.name}: ${line}`);
      } finally {
        await page.close();
      }
    }
  } finally {
    if (context) await context.close();
    if (browser) await browser.close();
  }

  // Every listed key for this engine must be exercised in a full run; stale and
  // regressed keys are already recorded explicitly above, so only genuinely
  // unvisited keys are reported as missing here.
  if (only.length === 0) {
    const missing = missingKnownRows(knownOutcomes).filter((key) => key.startsWith(`${engine} `));
    if (missing.length) {
      failures.push(`known first-paint rows missing from the full run (#1066): ${missing.join(", ")}`);
    }
  }
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log(`Text field and select pre-upgrade check passed in ${engine}, with the filed first-paint rows known (#1066).`);
});

test("raised SSR labels do not animate on upgrade", async ({ page }) => {
  const fixtures = [
    ["text-field filled", renderElement("m-text-field", { label: "Email address", value: "ada@example.com" })],
    ["text-field outlined", renderElement("m-text-field", { variant: "outlined", label: "Email address", value: "ada@example.com" })],
    ["select filled", renderElement("m-select", { label: "Favorite country", value: "a" }, '<m-select-option value="a">Alpha</m-select-option>')],
    ["select outlined", renderElement("m-select", { variant: "outlined", label: "Favorite country", value: "a" }, '<m-select-option value="a">Alpha</m-select-option>')],
  ] as const;
  const failures: string[] = [];
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    await page.emulateMedia({ reducedMotion });
    // Custom elements cannot be undefined, so each motion mode needs its own
    // document. A navigation resets the registry even when using the same page.
    await page.goto("about:blank");
    const markup = ["ltr", "dir-rtl", "css-rtl"].flatMap(direction => fixtures.map(([name, html]) =>
      `<div data-case="${direction} ${name}" ${direction === "dir-rtl" ? 'dir="rtl"' : direction === "css-rtl" ? 'style="direction:rtl"' : ""}>${html}</div>`,
    )).join("");
    await page.setContent(paintShell(markup, "#subject{display:grid;grid-template-columns:repeat(3,240px);gap:8px}"));
    await page.evaluate(() => document.fonts.ready);
    await page.addScriptTag({ content: js });
    const results = await page.evaluate(async (lateFields) => {
      const fieldBox = (row: HTMLElement) => {
        const root = row.firstElementChild!.shadowRoot!;
        const label = root.querySelector<HTMLElement>(".mtrl-text-field__label")!;
        const box = label.getBoundingClientRect();
        const field = root.querySelector(".mtrl-text-field__field")!.getBoundingClientRect();
        const style = getComputedStyle(label);
        return {
          box: [box.x - field.x, box.y - field.y, box.width, box.height],
          origin: style.transformOrigin,
          transitions: label.getAnimations().map(anim => (anim as CSSTransition).transitionProperty).filter(Boolean),
          raised: style.transform !== "none" && Math.abs(new DOMMatrixReadOnly(style.transform).a - 0.75) <= 0.001,
        };
      };
      const nextFrame = () => new Promise<number>(resolve => requestAnimationFrame(resolve));
      const sample = async (rows: HTMLElement[], before?: ReturnType<typeof fieldBox>[]) => {
        // Sample after the upgrade's microtasks, before the next paint.
        await Promise.resolve();
        const frames = [rows.map(fieldBox)];
        const start = performance.now();
        do {
          await nextFrame();
          frames.push(rows.map(fieldBox));
        } while (performance.now() - start < 350);
        const settled = frames.at(-1)!;
        return rows.map((row, index) => {
          const observations = frames.map(frame => frame[index]!);
          const initial = before?.[index] ?? observations[0]!;
          const final = settled[index]!;
          const delta = (a: number[], b: number[]) => a.map((value, i) => Math.abs(value - b[i]!));
          return {
            name: row.dataset.case!,
            frames: frames.length,
            beforeToSettled: delta(initial.box, final.box),
            drift: final.box.map((_, axis) => Math.max(...observations.map(frame => delta(frame.box, final.box)[axis]!))),
            transitions: [...new Set(observations.flatMap(frame => frame.transitions))],
            origin: [initial.origin, observations[0]!.origin, final.origin],
            raised: initial.raised && observations.every(frame => frame.raised),
          };
        });
      };

      const rows = [...document.querySelectorAll<HTMLElement>("[data-case]")];
      await nextFrame();
      const before = rows.map(fieldBox);
      await nextFrame();
      window.upgradeFields();
      const readings = await sample(rows, before);

      // Each server-rendered control joins the page by itself after both
      // definitions and the original upgrade batch have finished.
      for (const [name, markup] of lateFields) {
        const detached = Document.parseHTMLUnsafe(markup).body.firstElementChild!;
        if (!detached.shadowRoot) throw new Error(`Missing declarative root for late ${name}`);
        const row = document.createElement("div");
        row.style.direction = "rtl";
        row.dataset.case = `late css-rtl ${name}`;
        row.append(detached);
        document.getElementById("subject")!.append(row);
        if (!detached.matches(":defined")) throw new Error(`The late ${name} did not upgrade`);
        const [late] = await sample([row]);
        const original = readings.find(reading => reading.name === `css-rtl ${name}`)!;
        if (late!.origin[1] !== original.origin[2]) throw new Error(`The late ${name} did not use the RTL pivot before paint`);
        readings.push(late!);
        row.remove();
      }
      return readings;
    }, fixtures.filter(([name]) => name.endsWith("filled")));
    for (const row of results) {
      const info = `${reducedMotion} ${row.name}: ${row.frames} frames, SSR → settled [${row.beforeToSettled.map(n => n.toFixed(2))}], peak [${row.drift.map(n => n.toFixed(2))}] px, transitions [${row.transitions}], raised=${row.raised}, SSR / first / settled origin [${row.origin.join(" / ")}]`;
      console.log(info);
      if (!row.raised || row.transitions.length || row.drift.some(n => n > LIMIT)) failures.push(info);
    }
  }
  assert.equal(failures.length, 0, failures.join("\n"));
});
