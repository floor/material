// Browser check for modal drawer (side & bottom) and bottom sheet overshoot
// guard seams at fixed subpixel positions (x.2, x.5, x.8), stacking isolation,
// transformed scrollable ancestor overflow, forced-colors edges, and inner
// content/drag-handle integrity.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { inflateSync } from "node:zlib";
import * as sass from "sass";
import { engines, test } from "./fixtures";

const root = resolve(".");

const compile = (entry: string): string =>
  sass.compileString(`@use "${entry}";`, {
    loadPaths: [resolve(root, "src/styles")],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;

let drawerCss = "";
let bottomSheetCss = "";
let bundleJs = "";

engines("chromium", "firefox", "webkit");

function readPngPixel(png: Buffer, x: number, y: number): [number, number, number] {
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "not a PNG");
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  const idat: Buffer[] = [];
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.subarray(offset + 4, offset + 8).toString("ascii");
    const data = png.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9]!;
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset += 12 + length;
  }
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(idat));
  const recon = Buffer.alloc(height * stride);
  const paeth = (a: number, b: number, c: number) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let row = 0; row < height; row++) {
    const filter = raw[row * (stride + 1)]!;
    const srcStart = row * (stride + 1) + 1;
    const dstStart = row * stride;
    for (let i = 0; i < stride; i++) {
      const byte = raw[srcStart + i]!;
      const a = i >= bpp ? recon[dstStart + i - bpp]! : 0;
      const b = row > 0 ? recon[dstStart - stride + i]! : 0;
      const c = row > 0 && i >= bpp ? recon[dstStart - stride + i - bpp]! : 0;
      let val = byte;
      if (filter === 1) val = (byte + a) & 0xff;
      else if (filter === 2) val = (byte + b) & 0xff;
      else if (filter === 3) val = (byte + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (byte + paeth(a, b, c)) & 0xff;
      recon[dstStart + i] = val;
    }
  }
  const px = Math.max(0, Math.min(width - 1, Math.round(x)));
  const py = Math.max(0, Math.min(height - 1, Math.round(y)));
  const idx = py * stride + px * bpp;
  return [recon[idx]!, recon[idx + 1]!, recon[idx + 2]!];
}

const SHEET: [number, number, number] = [247, 242, 250];
const colorDist = (a: [number, number, number], b: [number, number, number]): number =>
  Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

test.beforeAll(async () => {
  drawerCss = compile("components/drawer");
  bottomSheetCss = compile("components/bottom-sheet");

  const built = await Bun.build({
    entrypoints: ["sheet-overshoot-seam-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [
      {
        name: "sheet-overshoot-seam-check",
        setup(plugin) {
          plugin.onResolve({ filter: /^sheet-overshoot-seam-entry\.ts$/ }, () => ({
            path: resolve(root, "sheet-overshoot-seam-entry.ts"),
          }));
          plugin.onLoad({ filter: /sheet-overshoot-seam-entry\.ts$/ }, () => ({
            contents: `
import createBottomSheet from ${JSON.stringify(resolve(root, "src/components/bottom-sheet/index.ts"))};
window.__createBottomSheet = createBottomSheet;
`,
            loader: "ts",
          }));
        },
      },
    ],
  });
  assert(built.success, String(built.logs));
  bundleJs = await built.outputs[0]!.text();
});

const pageHtml = (dir: "ltr" | "rtl", css: string, markup: string) => `<!doctype html>
<html dir="${dir}">
<head>
<meta charset="utf-8">
<style>
:root {
  --mtrl-sys-color-surface: #ffffff;
  --mtrl-sys-color-surface-container-low: #f7f2fa;
  --mtrl-sys-color-on-surface: #1d1b20;
  --mtrl-sys-color-on-surface-variant: #49454f;
  --mtrl-sys-color-secondary: #625b71;
  --mtrl-sys-color-outline: #79747e;
  --mtrl-sys-color-scrim: #000000;
  --mtrl-sys-shape-corner-large: 16px;
  --mtrl-sys-shape-corner-extra-large: 28px;
}
html, body { margin: 0; padding: 0; width: 800px; height: 600px; background: #ffffff; }
${css}
</style>
</head>
<body>${markup}</body>
</html>`;

test("modal drawer (side & bottom) and bottom sheet have zero subpixel overshoot seam and clean controls", async ({ launchBrowser, browserName }) => {
  const browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 800, height: 600 }, reducedMotion: "reduce" });
  const page = await context.newPage();

  try {
    // 1. Held fractional edges (x.2, x.5, x.8) on modal drawer (side & bottom) and bottom sheet
    const seamCases: Array<{
      name: string;
      dir: "ltr" | "rtl";
      css: string;
      markup: string;
      sel: string;
      edge: "left" | "right" | "bottom";
    }> = [
      {
        name: "drawer/modal/ltr/start",
        dir: "ltr",
        css: drawerCss,
        markup: `<div class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--start mtrl-drawer--open"><div class="mtrl-drawer__scrim mtrl-drawer__scrim--visible"></div><div class="mtrl-drawer__sheet" style="width:280px"></div></div>`,
        sel: ".mtrl-drawer__sheet",
        edge: "left",
      },
      {
        name: "drawer/modal/ltr/end",
        dir: "ltr",
        css: drawerCss,
        markup: `<div class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--end mtrl-drawer--open"><div class="mtrl-drawer__scrim mtrl-drawer__scrim--visible"></div><div class="mtrl-drawer__sheet" style="width:280px"></div></div>`,
        sel: ".mtrl-drawer__sheet",
        edge: "right",
      },
      {
        name: "drawer/modal/rtl/start",
        dir: "rtl",
        css: drawerCss,
        markup: `<div class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--start mtrl-drawer--open"><div class="mtrl-drawer__scrim mtrl-drawer__scrim--visible"></div><div class="mtrl-drawer__sheet" style="width:280px"></div></div>`,
        sel: ".mtrl-drawer__sheet",
        edge: "right",
      },
      {
        name: "drawer/modal/rtl/end",
        dir: "rtl",
        css: drawerCss,
        markup: `<div class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--end mtrl-drawer--open"><div class="mtrl-drawer__scrim mtrl-drawer__scrim--visible"></div><div class="mtrl-drawer__sheet" style="width:280px"></div></div>`,
        sel: ".mtrl-drawer__sheet",
        edge: "left",
      },
      {
        name: "drawer/modal/bottom",
        dir: "ltr",
        css: drawerCss,
        markup: `<div class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--bottom mtrl-drawer--open"><div class="mtrl-drawer__scrim mtrl-drawer__scrim--visible"></div><div class="mtrl-drawer__sheet" style="height:280px"></div></div>`,
        sel: ".mtrl-drawer__sheet",
        edge: "bottom",
      },
      {
        name: "bottom-sheet/modal",
        dir: "ltr",
        css: bottomSheetCss,
        markup: `<div class="mtrl-bottom-sheet mtrl-bottom-sheet--modal mtrl-bottom-sheet--partial"><div class="mtrl-bottom-sheet__scrim"></div><div class="mtrl-bottom-sheet__container" style="height:280px"></div></div>`,
        sel: ".mtrl-bottom-sheet__container",
        edge: "bottom",
      },
    ];

    // 1. Held fractional edges (x.2, x.5, x.8) on modal drawer (side & bottom,
    // during opening motion where spring overshoot occurs) and bottom sheet
    // (at rest / reduced motion as well as motion).
    const motionCtx = await browser.newContext({ viewport: { width: 800, height: 600 }, reducedMotion: "no-preference" });
    const motionPage = await motionCtx.newPage();
    try {
      for (const c of seamCases) {
        const targetPage = c.name.startsWith("drawer/") ? motionPage : page;
        await targetPage.setContent(pageHtml(c.dir, c.css, c.markup), { waitUntil: "load" });
        const summary: string[] = [];
        for (const shift of [0.8, 0.5, 0.2, 5.8, 5.5, 5.2]) {
          await targetPage.evaluate(({ sel, edge, shift }) => {
            const el = document.querySelector(sel) as HTMLElement;
            el.style.transition = "none";
            if (edge === "right") el.style.transform = `translateX(${-shift}px)`;
            else if (edge === "left") el.style.transform = `translateX(${shift}px)`;
            else el.style.transform = `translateY(${-shift}px)`;
          }, { sel: c.sel, edge: c.edge, shift });
          await targetPage.waitForTimeout(15);
          const rect = await targetPage.evaluate((sel) => {
            const r = document.querySelector(sel)!.getBoundingClientRect();
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
          }, c.sel);
          const png = await targetPage.screenshot();
          const seamPx = c.edge === "right"
            ? readPngPixel(png, Math.floor(rect.right), 300)
            : c.edge === "left"
              ? readPngPixel(png, Math.floor(rect.left), 300)
              : readPngPixel(png, 400, Math.floor(rect.bottom));
          const edgePx = c.edge === "right"
            ? readPngPixel(png, 799, 300)
            : c.edge === "left"
              ? readPngPixel(png, 0, 300)
              : readPngPixel(png, 400, 599);
          const dSeam = colorDist(seamPx, SHEET);
          const dEdge = colorDist(edgePx, SHEET);
          const frac = c.edge === "right" ? rect.right.toFixed(1) : c.edge === "left" ? rect.left.toFixed(1) : rect.bottom.toFixed(1);
          summary.push(`${frac}:d=${dSeam}/${dEdge}`);
          assert.equal(dSeam, 0, `${browserName}/${c.name}(-${shift}): subpixel seam at ${frac} read ${seamPx} (d=${dSeam}) instead of ${SHEET}`);
          assert.equal(dEdge, 0, `${browserName}/${c.name}(-${shift}): docked edge read ${edgePx} (d=${dEdge}) instead of ${SHEET}`);
        }
        console.log(`${browserName}/${c.name.padEnd(24)} | ${summary.join(" ")}`);
      }
    } finally {
      await motionCtx.close();
    }

    // 2. Transformed scrollable ancestor: zero horizontal or vertical scroll overflow
    for (const c of seamCases) {
      const framed = `<div id="frame" style="width:480px;height:400px;overflow:auto;transform:translateZ(0);position:relative;">${c.markup}</div>`;
      await page.setContent(pageHtml(c.dir, c.css, framed), { waitUntil: "load" });
      const dims = await page.evaluate(() => {
        const f = document.getElementById("frame")!;
        return { sw: f.scrollWidth, cw: f.clientWidth, sh: f.scrollHeight, ch: f.clientHeight };
      });
      assert.equal(dims.sw, dims.cw, `${browserName}/${c.name}: transformed frame scrollWidth ${dims.sw} !== clientWidth ${dims.cw}`);
      assert.equal(dims.sh, dims.ch, `${browserName}/${c.name}: transformed frame scrollHeight ${dims.sh} !== clientHeight ${dims.ch}`);
    }

    // 3. Nothing clipped or restacked: drawer item at docked edge paints above ::before,
    // and bottom sheet drag handle is visible and draggable.
    await page.setContent(pageHtml("ltr", drawerCss,
      `<div class="mtrl-drawer mtrl-drawer--modal mtrl-drawer--start mtrl-drawer--open">` +
      `<div class="mtrl-drawer__scrim mtrl-drawer__scrim--visible"></div>` +
      `<div class="mtrl-drawer__sheet" style="width:280px">` +
      `<div id="marker" style="position:relative;width:12px;height:40px;margin-top:100px;background:#0066cc;"></div>` +
      `</div></div>`,
    ), { waitUntil: "load" });
    const drawerPng = await page.screenshot();
    // Sample at x=0 (the 1px overlap zone): #0066cc (0, 102, 204) must paint ABOVE ::before (z-index: -1)
    const markerPx = readPngPixel(drawerPng, 0, 120);
    assert(colorDist(markerPx, [0, 102, 204]) <= 4,
      `${browserName}: drawer child at x=0 was obscured by ::before (got ${markerPx})`);

    // Bottom sheet drag control + drag handle visibility
    await page.setContent(pageHtml("ltr", bottomSheetCss, `<div id="stage"></div>`), { waitUntil: "load" });
    await page.addScriptTag({ content: bundleJs });
    const dragResult = await page.evaluate(() => {
      const stage = document.getElementById("stage")!;
      const sheet = (window as unknown as {
        __createBottomSheet: (cfg: Record<string, unknown>) => { element: HTMLElement; open: () => void };
      }).__createBottomSheet({
        variant: "modal",
        dragHandle: true,
        content: "<p>Sheet body</p>",
      });
      stage.appendChild(sheet.element);
      sheet.open();
      const handle = sheet.element.querySelector(".mtrl-bottom-sheet__handle") as HTMLElement;
      const container = sheet.element.querySelector(".mtrl-bottom-sheet__container") as HTMLElement;
      const hr = handle.getBoundingClientRect();
      const cr = container.getBoundingClientRect();
      return { handleW: hr.width, handleH: hr.height, topBefore: cr.top, hx: hr.left + hr.width / 2, hy: hr.top + hr.height / 2 };
    });
    assert(dragResult.handleW > 0 && dragResult.handleH > 0, `${browserName}: bottom sheet drag handle must have positive box`);
    // Drag down 40px and verify container translates with the pointer
    await page.mouse.move(dragResult.hx, dragResult.hy);
    await page.mouse.down();
    await page.mouse.move(dragResult.hx, dragResult.hy + 40, { steps: 4 });
    const topMidDrag = await page.evaluate(() => document.querySelector(".mtrl-bottom-sheet__container")!.getBoundingClientRect().top);
    await page.mouse.up();
    assert(topMidDrag > dragResult.topBefore + 20, `${browserName}: dragging bottom sheet handle did not move container (${topMidDrag} vs ${dragResult.topBefore})`);

    // 4. Forced colors control: drawer keeps its 1px border, bottom sheet keeps
    // its high-contrast outline, and both suppress the overshoot border-image.
    const hcCtx = await browser.newContext({ viewport: { width: 800, height: 600 }, reducedMotion: "reduce", forcedColors: "active" });
    const hcPage = await hcCtx.newPage();
    try {
      await hcPage.setContent(pageHtml("ltr", drawerCss, seamCases[0]!.markup), { waitUntil: "load" });
      const drawerHc = await hcPage.evaluate(() => {
        const cs = getComputedStyle(document.querySelector(".mtrl-drawer__sheet")!);
        return { borderWidth: cs.borderTopWidth, borderStyle: cs.borderTopStyle, borderImageSource: cs.borderImageSource };
      });
      assert.equal(drawerHc.borderStyle, "solid", `${browserName}/drawer: forced-colors border missing`);
      assert.equal(drawerHc.borderWidth, "1px", `${browserName}/drawer: forced-colors 1px border lost`);
      assert.equal(drawerHc.borderImageSource, "none", `${browserName}/drawer: forced-colors must suppress border-image guard`);

      await hcPage.setContent(pageHtml("ltr", bottomSheetCss, seamCases[5]!.markup), { waitUntil: "load" });
      const bsHc = await hcPage.evaluate(() => {
        const cs = getComputedStyle(document.querySelector(".mtrl-bottom-sheet__container")!);
        return { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, borderImageSource: cs.borderImageSource };
      });
      assert.notEqual(bsHc.outlineStyle, "none", `${browserName}/bottom-sheet: forced-colors outline missing`);
      assert.notEqual(bsHc.outlineWidth, "0px", `${browserName}/bottom-sheet: forced-colors outline width 0`);
      assert.equal(bsHc.borderImageSource, "none", `${browserName}/bottom-sheet: forced-colors must suppress border-image guard`);
    } finally {
      await hcCtx.close();
    }

    // 5. User border preservation at rest: a 1px user border written via a
    // longhand/side shorthand (border-inline-end on side drawer, border-top on
    // bottom drawer and bottom sheet) must remain visibly painted at rest
    // (both in reduced motion and once the opening animation settles).
    const RED: [number, number, number] = [220, 0, 0];
    const borderCases: Array<{
      label: string;
      css: string;
      markup: string;
      sample: (r: { left: number; right: number; top: number; bottom: number }) => [number, number];
      sel: string;
    }> = [
      {
        label: "drawer/start border-inline-end",
        css: drawerCss + `.mtrl-drawer__sheet { border-inline-end: 1px solid rgb(220, 0, 0); }`,
        markup: seamCases[0]!.markup,
        sel: ".mtrl-drawer__sheet",
        sample: (r) => [Math.round(r.right) - 1, 300],
      },
      {
        label: "drawer/bottom border-top",
        css: drawerCss + `.mtrl-drawer__sheet { border-top: 1px solid rgb(220, 0, 0); }`,
        markup: seamCases[4]!.markup,
        sel: ".mtrl-drawer__sheet",
        sample: (r) => [400, Math.round(r.top)],
      },
      {
        label: "bottom-sheet border-top",
        css: bottomSheetCss + `.mtrl-bottom-sheet__container { border-top: 1px solid rgb(220, 0, 0); }`,
        markup: seamCases[5]!.markup,
        sel: ".mtrl-bottom-sheet__container",
        sample: (r) => [400, Math.round(r.top)],
      },
    ];
    for (const bc of borderCases) {
      await page.setContent(pageHtml("ltr", bc.css, bc.markup), { waitUntil: "load" });
      await page.waitForTimeout(30);
      const rect = await page.evaluate((s) => {
        const b = document.querySelector(s)!.getBoundingClientRect();
        return { left: b.left, right: b.right, top: b.top, bottom: b.bottom };
      }, bc.sel);
      const png = await page.screenshot();
      const [sx, sy] = bc.sample(rect);
      const px = readPngPixel(png, sx, sy);
      assert(colorDist(px, RED) < colorDist(px, SHEET),
        `${browserName}/${bc.label}: 1px user border at (${sx},${sy}) was suppressed (read ${px}, expected near ${RED})`);
    }
    // Also verify user border reappears at rest after the drawer opening animation finishes
    const settleCtx = await browser.newContext({ viewport: { width: 800, height: 600 }, reducedMotion: "no-preference" });
    const settlePage = await settleCtx.newPage();
    try {
      await settlePage.setContent(pageHtml("ltr", borderCases[0]!.css, borderCases[0]!.markup), { waitUntil: "load" });
      await settlePage.waitForTimeout(900);
      const rect = await settlePage.evaluate(() => {
        const b = document.querySelector(".mtrl-drawer__sheet")!.getBoundingClientRect();
        return { left: b.left, right: b.right, top: b.top, bottom: b.bottom };
      });
      const png = await settlePage.screenshot();
      const px = readPngPixel(png, Math.round(rect.right) - 1, 300);
      assert(colorDist(px, RED) < colorDist(px, SHEET),
        `${browserName}/drawer/post-motion: 1px user border at rest after animation was suppressed (read ${px}, expected near ${RED})`);
    } finally {
      await settleCtx.close();
    }
  } finally {
    await context.close();
    await browser.close();
  }
});
