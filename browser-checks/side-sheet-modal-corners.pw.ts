// Browser check for docked modal side sheet all-four-corner rounding,
// outer corner pixel clarity (no overshoot-guard fill), opening motion frames,
// reduced motion, and unchanged controls (standard, detached, forced-colors).
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { inflateSync } from "node:zlib";
import * as sass from "sass";
import { engines, test, type Page } from "./fixtures";

const root = resolve(".");

const compile = (entry: string): string =>
  sass.compileString(`@use "${entry}";`, {
    loadPaths: [resolve(root, "src/styles")],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;

let sideSheetCss = "";
let iconButtonCss = "";
let bundleJs = "";

engines("chromium", "firefox", "webkit");

/** Minimal RGBA pixel reader for 8-bit RGB/RGBA PNGs returned by Playwright. */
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

const colorDist = (a: [number, number, number], b: [number, number, number]): number =>
  Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

const parseRgb = (css: string): [number, number, number] => {
  const m = css.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  assert(m, `could not parse rgb from ${css}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
};

test.beforeAll(async () => {
  sideSheetCss = compile("components/side-sheet");
  iconButtonCss = compile("components/icon-button");

  const built = await Bun.build({
    entrypoints: ["side-sheet-modal-corners-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [
      {
        name: "side-sheet-modal-corners-check",
        setup(plugin) {
          plugin.onResolve({ filter: /^side-sheet-modal-corners-entry\.ts$/ }, () => ({
            path: resolve(root, "side-sheet-modal-corners-entry.ts"),
          }));
          plugin.onLoad({ filter: /side-sheet-modal-corners-entry\.ts$/ }, () => ({
            contents: `
import createSideSheet from ${JSON.stringify(resolve(root, "src/components/side-sheet/index.ts"))};
import { defineSideSheet } from ${JSON.stringify(resolve(root, "src/elements/side-sheet.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};

registerStyles({
  "side-sheet": ${JSON.stringify(sideSheetCss)},
  "icon-button": ${JSON.stringify(iconButtonCss)},
});
defineSideSheet();
window.__sideSheet = { createSideSheet };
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

const html = (dir: "ltr" | "rtl"): string => `<!doctype html>
<html dir="${dir}">
<head>
<meta charset="utf-8">
<style>
:root {
  --mtrl-sys-color-surface: #ffffff;
  --mtrl-sys-color-surface-container-low: #f7f2fa;
  --mtrl-sys-color-on-surface: #1d1b20;
  --mtrl-sys-color-on-surface-variant: #49454f;
  --mtrl-sys-color-outline: #79747e;
  --mtrl-sys-color-scrim: #000000;
  --mtrl-sys-color-scrim-rgb: 0, 0, 0;
  --mtrl-sys-shape-corner-large: 16px;
}
html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #ffffff; }
${sideSheetCss}
${iconButtonCss}
</style>
</head>
<body><div id="stage"></div></body>
</html>`;

async function mountSheet(
  page: Page,
  opts: {
    api: "factory" | "element";
    position: "start" | "end";
    dir: "ltr" | "rtl";
    variant?: "modal" | "standard";
    detached?: boolean;
    openNow?: boolean;
  },
) {
  await page.setContent(html(opts.dir), { waitUntil: "load" });
  await page.addScriptTag({ content: bundleJs });
  await page.evaluate(({ api, position, variant, detached, openNow }) => {
    const stage = document.getElementById("stage")!;
    if (api === "factory") {
      const sheet = (window as unknown as {
        __sideSheet: {
          createSideSheet: (cfg: Record<string, unknown>) => { element: HTMLElement; open: () => void };
        };
      }).__sideSheet.createSideSheet({
        variant: variant ?? "modal",
        position,
        detached: !!detached,
        title: "Inspector",
        content: "Body copy",
        open: openNow !== false,
      });
      stage.appendChild(sheet.element);
      (window as unknown as { __inst?: { open: () => void } }).__inst = sheet;
    } else {
      const el = document.createElement("m-side-sheet");
      if ((variant ?? "modal") === "modal") el.setAttribute("modal", "");
      else el.setAttribute("variant", "standard");
      el.setAttribute("position", position);
      if (detached) el.setAttribute("detached", "");
      el.setAttribute("headline", "Inspector");
      el.textContent = "Body copy";
      if (openNow !== false) el.setAttribute("open", "");
      stage.appendChild(el);
      (window as unknown as { __inst?: HTMLElement }).__inst = el;
    }
  }, opts);
}

async function readSheetState(page: Page, api: "factory" | "element") {
  return page.evaluate((api) => {
    const stage = document.getElementById("stage")!;
    const root = api === "element" ? stage.querySelector("m-side-sheet")!.shadowRoot! : stage;
    const container = root.querySelector(".mtrl-side-sheet__container") as HTMLElement;
    const divider = root.querySelector(".mtrl-side-sheet__divider") as HTMLElement | null;
    const cs = getComputedStyle(container);
    const rect = container.getBoundingClientRect();
    return {
      tl: cs.borderTopLeftRadius,
      tr: cs.borderTopRightRadius,
      br: cs.borderBottomRightRadius,
      bl: cs.borderBottomLeftRadius,
      bg: cs.backgroundColor,
      boxShadow: cs.boxShadow,
      rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
      hasDivider: !!divider,
    };
  }, api);
}

test("docked modal side sheet rounds all four corners with clear outer cut-outs and smooth motion", async ({ launchBrowser, browserName }) => {
  const browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 800, height: 600 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  const shotDir = process.env.SIDE_SHEET_SHOT_DIR;
  if (shotDir) mkdirSync(shotDir, { recursive: true });

  try {
    // 1. All 8 combinations: start/end x LTR/RTL x factory/element (at rest, reduced motion)
    for (const api of ["factory", "element"] as const) {
      for (const dir of ["ltr", "rtl"] as const) {
        for (const position of ["start", "end"] as const) {
          await mountSheet(page, { api, position, dir, variant: "modal" });
          await page.waitForTimeout(40);
          const s = await readSheetState(page, api);
          const png = await page.screenshot();

          if (shotDir && browserName === "chromium" && api === "factory" && dir === "ltr") {
            writeFileSync(resolve(shotDir, `modal-${position}.png`), png);
          }

          // Determine physical outer edge (the edge docked to the viewport).
          const outerIsRight = (dir === "ltr" && position === "end") || (dir === "rtl" && position === "start");
          const outerX = outerIsRight ? s.rect.right - 2 : s.rect.left + 2;
          const topOuterPx = readPngPixel(png, outerX, s.rect.top + 2);
          const botOuterPx = readPngPixel(png, outerX, s.rect.bottom - 2);
          const sheetBodyPx = readPngPixel(png, (s.rect.left + s.rect.right) / 2, (s.rect.top + s.rect.bottom) / 2);
          const scrimX = outerIsRight ? 20 : 780;
          const scrimPx = readPngPixel(png, scrimX, 300);

          const label = `${browserName}/${api}/${dir}/${position}`;
          console.log(`${label.padEnd(32)} | radii=[${s.tl},${s.tr},${s.br},${s.bl}] | topOuter=${topOuterPx} botOuter=${botOuterPx} scrim=${scrimPx} body=${sheetBodyPx}`);

          assert.equal(s.tl, "16px", `${label}: top-left radius`);
          assert.equal(s.tr, "16px", `${label}: top-right radius`);
          assert.equal(s.br, "16px", `${label}: bottom-right radius`);
          assert.equal(s.bl, "16px", `${label}: bottom-left radius`);
          assert(s.boxShadow !== "none", `${label}: modal must keep elevation shadow`);
          // Outer corner pixels (2px inside the 16px corner cut-out) must show the scrim, NOT solid sheet background!
          assert(colorDist(topOuterPx, scrimPx) < colorDist(topOuterPx, sheetBodyPx),
            `${label}: top outer corner pixel ${topOuterPx} looks filled by sheet (${sheetBodyPx}) instead of scrim (${scrimPx})`);
          assert(colorDist(botOuterPx, scrimPx) < colorDist(botOuterPx, sheetBodyPx),
            `${label}: bottom outer corner pixel ${botOuterPx} looks filled by sheet (${sheetBodyPx}) instead of scrim (${scrimPx})`);
        }
      }
    }

    // 2. Controls: standard docked sheet stays square with divider; detached keeps 16px + 16px margins
    for (const position of ["start", "end"] as const) {
      await mountSheet(page, { api: "factory", position, dir: "ltr", variant: "standard" });
      await page.waitForTimeout(40);
      const std = await readSheetState(page, "factory");
      assert.deepEqual([std.tl, std.tr, std.br, std.bl], ["0px", "0px", "0px", "0px"], `standard ${position} must stay square`);
      assert.equal(std.hasDivider, true, `standard ${position} must keep divider`);

      await mountSheet(page, { api: "factory", position, dir: "ltr", variant: "modal", detached: true });
      await page.waitForTimeout(40);
      const det = await readSheetState(page, "factory");
      assert.deepEqual([det.tl, det.tr, det.br, det.bl], ["16px", "16px", "16px", "16px"], `detached ${position} keeps 16px`);
      assert.equal(Math.round(det.rect.top), 16, `detached ${position} keeps 16px top margin`);
      assert.equal(Math.round(det.rect.bottom), 600 - 16, `detached ${position} keeps 16px bottom margin`);
    }

    // 3. Deterministic subpixel seam check: pin the sheet's docked edge at
    // fixed subpixel positions (x.2, x.5, x.8) during overshoot across both
    // placements and both directions, and verify the container stays a
    // stacking context (isolation: isolate) in reduced motion.
    const bodyRgbSubpx = parseRgb("rgb(247, 242, 250)");
    for (const dir of ["ltr", "rtl"] as const) {
      for (const position of ["start", "end"] as const) {
        await mountSheet(page, { api: "factory", position, dir, variant: "modal" });
        await page.waitForTimeout(40);
        const isolation = await page.evaluate(() => getComputedStyle(document.querySelector(".mtrl-side-sheet__container")!).isolation);
        assert.equal(isolation, "isolate", `${browserName}/${dir}/${position}: modal container must isolate its stacking context`);
        const dockedRight = (dir === "ltr" && position === "end") || (dir === "rtl" && position === "start");
        for (const shift of [0.8, 0.5, 0.2, 5.8, 5.5, 5.2]) {
          // Shift inward away from the docked edge to simulate spring overshoot.
          const dx = dockedRight ? -shift : shift;
          await page.evaluate((x) => {
            const container = document.querySelector(".mtrl-side-sheet__container") as HTMLElement;
            container.style.transition = "none";
            container.style.transform = `translateX(${x}px)`;
          }, dx);
          await page.waitForTimeout(15);
          const s = await readSheetState(page, "factory");
          const png = await page.screenshot();
          const seamX = dockedRight ? Math.floor(s.rect.right) : Math.floor(s.rect.left);
          const edgeX = dockedRight ? 799 : 0;
          const seamPx = readPngPixel(png, seamX, 300);
          const edgePx = readPngPixel(png, edgeX, 300);
          assert(colorDist(seamPx, bodyRgbSubpx) <= 12,
            `${browserName}/${dir}/${position}(dx=${dx}): subpixel seam at x=${seamX} showed ${seamPx} instead of sheet ${bodyRgbSubpx}`);
          assert(colorDist(edgePx, bodyRgbSubpx) <= 12,
            `${browserName}/${dir}/${position}(dx=${dx}): docked edge at x=${edgeX} showed ${edgePx} instead of sheet ${bodyRgbSubpx}`);
        }
        console.log(`${browserName}/subpixel/${dir}/${position} | 6 fractional shifts clean (x.2/x.5/x.8)`);
      }
    }

    // 3b. Opening motion frames (prefers-reduced-motion: no-preference): no gap at docked mid-edge during spring overshoot, clear corners at rest
    const motionCtx = await browser.newContext({ viewport: { width: 800, height: 600 }, reducedMotion: "no-preference" });
    const motionPage = await motionCtx.newPage();
    try {
      await mountSheet(motionPage, { api: "factory", position: "end", dir: "ltr", variant: "modal", openNow: false });
      await motionPage.waitForTimeout(40);
      await motionPage.evaluate(() => {
        (window as unknown as { __inst: { open: () => void } }).__inst.open();
      });
      let sawOvershoot = false;
      const bodyRgb = parseRgb("rgb(247, 242, 250)");
      for (let i = 0; i < 16; i++) {
        await motionPage.waitForTimeout(30);
        const s = await readSheetState(motionPage, "factory");
        if (s.rect.right < 799.5 && s.rect.left < 600) {
          sawOvershoot = true;
          const png = await motionPage.screenshot();
          // Right at the viewport's right edge (x=799, y=300), the guard must paint sheet color (no scrim gap!)
          const edgePx = readPngPixel(png, 799, 300);
          assert(colorDist(edgePx, bodyRgb) <= 12,
            `${browserName}: overshoot frame ${i} (right=${s.rect.right.toFixed(1)}) showed gap pixel ${edgePx} instead of sheet ${bodyRgb}`);
        }
      }
      await motionPage.waitForTimeout(500);
      const settled = await readSheetState(motionPage, "factory");
      const settledPng = await motionPage.screenshot();
      const topOuterPx = readPngPixel(settledPng, settled.rect.right - 2, settled.rect.top + 2);
      const scrimPx = readPngPixel(settledPng, 20, 300);
      const bodyPx = readPngPixel(settledPng, (settled.rect.left + settled.rect.right) / 2, 300);
      console.log(`${browserName}/motion/end | sawOvershoot=${sawOvershoot} settledRight=${settled.rect.right.toFixed(1)} topOuter=${topOuterPx} scrim=${scrimPx}`);
      assert(colorDist(topOuterPx, scrimPx) < colorDist(topOuterPx, bodyPx),
        `${browserName}: settled motion top outer corner ${topOuterPx} not clear`);
    } finally {
      await motionCtx.close();
    }

    // 4. Forced colors control: modal side sheet keeps its high-contrast edge outline and all four 16px corners
    const hcCtx = await browser.newContext({ viewport: { width: 800, height: 600 }, reducedMotion: "reduce", forcedColors: "active" });
    const hcPage = await hcCtx.newPage();
    try {
      await mountSheet(hcPage, { api: "factory", position: "end", dir: "ltr", variant: "modal" });
      await hcPage.waitForTimeout(40);
      const hc = await hcPage.evaluate(() => {
        const container = document.querySelector(".mtrl-side-sheet__container") as HTMLElement;
        const cs = getComputedStyle(container);
        return {
          tl: cs.borderTopLeftRadius,
          tr: cs.borderTopRightRadius,
          br: cs.borderBottomRightRadius,
          bl: cs.borderBottomLeftRadius,
          outlineStyle: cs.outlineStyle,
          outlineWidth: cs.outlineWidth,
        };
      });
      assert.deepEqual([hc.tl, hc.tr, hc.br, hc.bl], ["16px", "16px", "16px", "16px"], `${browserName}: forced-colors modal corners`);
      assert.notEqual(hc.outlineStyle, "none", `${browserName}: forced-colors modal keeps high-contrast outline`);
      assert.notEqual(hc.outlineWidth, "0px", `${browserName}: forced-colors modal keeps non-zero outline width`);
    } finally {
      await hcCtx.close();
    }

    // 5. Transformed scrollable ancestor (e.g. a demo frame): the overshoot guard
    // must not expand scrollWidth beyond clientWidth for either placement in LTR or RTL.
    for (const dir of ["ltr", "rtl"] as const) {
      for (const position of ["start", "end"] as const) {
        await page.setContent(html(dir), { waitUntil: "load" });
        await page.addScriptTag({ content: bundleJs });
        const overflow = await page.evaluate(({ position }) => {
          const stage = document.getElementById("stage")!;
          const frame = document.createElement("div");
          frame.style.cssText = "width:480px;height:400px;overflow:auto;transform:translateZ(0);position:relative;";
          stage.appendChild(frame);
          const sheet = (window as unknown as {
            __sideSheet: {
              createSideSheet: (cfg: Record<string, unknown>) => { element: HTMLElement };
            };
          }).__sideSheet.createSideSheet({
            variant: "modal",
            position,
            title: "Inspector",
            content: "Body copy",
            open: true,
          });
          frame.appendChild(sheet.element);
          return { scrollWidth: frame.scrollWidth, clientWidth: frame.clientWidth };
        }, { position });
        console.log(`${browserName}/transformed-frame/${dir}/${position} | scrollWidth=${overflow.scrollWidth} clientWidth=${overflow.clientWidth}`);
        assert.equal(
          overflow.scrollWidth,
          overflow.clientWidth,
          `${browserName}/transformed-frame/${dir}/${position}: overshoot guard caused horizontal scroll overflow (${overflow.scrollWidth} > ${overflow.clientWidth})`,
        );
      }
    }
  } finally {
    await context.close();
    await browser.close();
  }
});
