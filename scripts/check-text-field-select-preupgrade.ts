// Hand-written <m-text-field> and <m-select> with base + preupgrade styles.
// Measures host, following inline sibling ("Next"), and following block sibling
// before and after client upgrade in Chromium and WebKit. Every box must stay
// within 0.5 px.
//
//   bun run scripts/check-text-field-select-preupgrade.ts
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Browser, type BrowserContext, type Page } from "playwright";
import * as sass from "sass";
import { launchChromium } from "./browser-profile";
import { baseStyles, componentStyles } from "./style-manifest";

const root = resolve(import.meta.dir, "..");
const LIMIT = 0.5;

const compile = (...entries: string[]): string => sass.compileString(
  entries.map((entry) => `@use "${entry}";`).join("\n"),
  { loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent },
).css;

const baseCss = compile(...baseStyles);
const preupgradeCss = compile("elements");
const sheets = {
  ripple: compile("utilities/ripple"),
  "text-field": compile(componentStyles["text-field"].source),
  menu: compile(componentStyles["menu"].source),
  select: compile(componentStyles["select"].source),
};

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
const js = await built.outputs[0]!.text();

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

const checkOverflow = async (page: Page, html: string, tag: string, variant: string, attribute: "label" | "value") => {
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
    return { outside, inside, ok: outside === 0 && (expectedInside ? inside! > 0 : inside === 0), variant };
  });
};

const runEngine = async (engine: "chromium" | "webkit") => {
  const context: BrowserContext | null = engine === "chromium" ? await launchChromium({ headless: true, viewport: { width: 800, height: 720 } }) : null;
  const browser: Browser | null = engine === "webkit" ? await webkit.launch({ headless: true }) : null;
  const failures: string[] = [];
  try {
    for (const entry of CASES) {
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
      for (const variant of ["filled", "outlined"] as const) {
        for (const attribute of ["label", "value"] as const) {
          const label = `${tag} ${variant} long ${attribute}`;
          const page = context ? await context.newPage() : await browser!.newPage({ viewport: { width: 800, height: 720 } });
          try {
            const html = `<${tag} variant="${variant}" label="" value="${attribute === "label" ? "a" : " "}"></${tag}>`;
            const { outside, inside, ok } = await checkOverflow(page, html, tag, variant, attribute);
            console.log(`${ok ? "ok  " : "FAIL"}  ${engine.padEnd(8)}  ${label}  outside=${outside} inside=${inside}`);
            if (!ok) failures.push(`${engine} ${label}: outside=${outside}, inside=${inside}`);
          } finally {
            await page.close();
          }
        }
      }
    }

    // Verify authored outside outline and box-shadow on undefined hosts stay
    // unclipped in both engines (host has no clip-path / overflow clip).
    for (const [label, html] of [
      ["text-field host paint", `<m-text-field tabindex="0" label="Name"></m-text-field>`],
      ["select host paint", `<m-select tabindex="0" label="Country"><m-select-option value="a">Alpha</m-select-option></m-select>`],
    ] as const) {
      const page: Page = context ? await context.newPage() : await browser!.newPage({ viewport: { width: 800, height: 720 } });
      try {
        await page.setContent(`<!doctype html>
<html lang="en" dir="ltr" data-theme="baseline">
<head><meta charset="utf-8"><style>${baseCss}${preupgradeCss}
body{margin:0;padding:32px;background:#fff}
#subject > *{outline:3px solid rgb(255,0,0);outline-offset:3px;box-shadow:0 12px 0 0 rgb(0,0,255)}
</style></head>
<body><div id="subject">${html}</div></body></html>`, { waitUntil: "load" });
        await page.evaluate(() => document.fonts.ready);
        const box = await page.locator("#subject > *").boundingBox();
        assert(box, `${engine} ${label}: missing bounding box`);
        const shot = await page.screenshot({ type: "png" });
        const samples = await page.evaluate(async ({ base64, box }) => {
          const img = new Image();
          img.src = `data:image/png;base64,${base64}`;
          await img.decode();
          const canvas = document.createElement("canvas");
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext("2d")!;
          ctx.drawImage(img, 0, 0);
          const dpr = img.width / window.innerWidth;
          const px = (x: number, y: number) => Array.from(ctx.getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data.slice(0, 3));
          // 4.5 px above top border: inside the 3px outline offset by 3px (red).
          // 9 px below bottom border: clear of the 6px outline band, inside the 12px bottom box-shadow (blue).
          return {
            outline: px(box.x + box.width / 2, box.y - 4.5),
            shadow: px(box.x + box.width / 2, box.y + box.height + 9),
          };
        }, { base64: shot.toString("base64"), box });
        const outlineOk = samples.outline[0]! > 200 && samples.outline[1]! < 50 && samples.outline[2]! < 50;
        const shadowOk = samples.shadow[2]! > 200 && samples.shadow[0]! < 50 && samples.shadow[1]! < 50;
        const ok = outlineOk && shadowOk;
        console.log(`${ok ? "ok  " : "FAIL"}  ${engine.padEnd(8)}  ${label.padEnd(26)}  outline=rgb(${samples.outline.join(",")}) shadow=rgb(${samples.shadow.join(",")})`);
        if (!ok) failures.push(`${engine} ${label}: clipped host paint outline=${JSON.stringify(samples.outline)} shadow=${JSON.stringify(samples.shadow)}`);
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

const failures = [
  ...await runEngine("chromium"),
  ...await runEngine("webkit"),
];
assert.equal(failures.length, 0, failures.join("\n"));
console.log("Text field and select pre-upgrade check passed in Chromium and WebKit.");
