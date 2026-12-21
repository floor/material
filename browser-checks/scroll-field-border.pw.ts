/**
 * Scroll Field error and active border layering check (Chromium and WebKit).
 *
 * Covers #1907:
 *  - Error and active borders paint above the scrolling list items and input,
 *    so neighbouring values ("4" and "6" around "5") pass under the 2 px
 *    border instead of breaking it.
 *  - Verified in light and dark schemes, LTR and RTL, custom element and
 *    factory, reduced motion, and active+error precedence.
 */
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { engines, test, type Browser, type BrowserContext, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

const pageHtml = `<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8">
<link rel="stylesheet" href="/dist/styles/base.css">
<link rel="stylesheet" href="/dist/styles/scroll-field.css">
<style>
  body { margin: 24px; background: var(--mtrl-sys-color-surface); }
  .mtrl-scroll-field[data-probe-active-visible] .mtrl-scroll-field__list { visibility: visible !important; }
</style>
</head><body><div id="host"></div>
<script type="module">
  import { createScrollField } from "/dist/components/scroll-field/index.js";
  import { defineScrollField } from "/dist/components/scroll-field/element.js";
  import "/dist/elements/css/scroll-field.js";
  window.__m = { createScrollField, defineScrollField };
</script></body></html>`;

let server: ReturnType<typeof Bun.serve>;
let baseUrl: string;

test.beforeAll(() => {
  server = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const path = decodeURIComponent(url.pathname);
      if (path === "/favicon.ico") return new Response("", { status: 204 });
      if (path === "/harness.html") return new Response(pageHtml, { headers: { "content-type": mime[".html"]! } });
      const file = Bun.file(join(root, path));
      if (!(await file.exists())) return new Response("Not found", { status: 404 });
      const ext = path.slice(path.lastIndexOf("."));
      return new Response(file, { headers: { "content-type": mime[ext] ?? "application/octet-stream" } });
    },
  });
  baseUrl = `http://127.0.0.1:${server.port}`;
});

test.afterAll(() => {
  server?.stop();
});

const failures: string[] = [];
const check = (cond: boolean, msg: string): void => {
  if (!cond) failures.push(msg);
};

interface StripSample {
  width: number;
  pixels: [number, number, number][];
}

async function sampleHorizontalLine(page: Page, x: number, y: number, width: number): Promise<StripSample> {
  const shot = await page.screenshot({ clip: { x, y, width, height: 1 }, animations: "disabled" });
  return page.evaluate(
    async ({ source, w }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = 1;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(image, 0, 0, w, 1);
      const data = ctx.getImageData(0, 0, w, 1).data;
      const pixels: [number, number, number][] = [];
      for (let i = 0; i < w; i++) {
        pixels.push([data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!]);
      }
      return { width: w, pixels };
    },
    { source: `data:image/png;base64,${shot.toString("base64")}`, w: width },
  );
}

async function resolveTokenRgb(page: Page, cssVar: string): Promise<[number, number, number]> {
  return page.evaluate((token) => {
    const probe = document.createElement("div");
    probe.style.color = `var(${token})`;
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    const m = color.match(/[\d.]+/g);
    if (!m || m.length < 3) throw new Error(`Unparseable color ${color} for ${token}`);
    return [Math.round(Number(m[0])), Math.round(Number(m[1])), Math.round(Number(m[2]))] as [number, number, number];
  }, cssVar);
}

function maxChannelDiff(a: [number, number, number], b: [number, number, number]): number {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
}

interface BorderGeometry {
  container: { left: number; top: number; right: number; bottom: number; width: number; height: number; radius: number };
  aboveLabel: { left: number; right: number; top: number; bottom: number } | null;
  belowLabel: { left: number; right: number; top: number; bottom: number } | null;
}

async function measureBorderGeometry(page: Page, id: string, shadow: boolean): Promise<BorderGeometry> {
  return page.evaluate(
    ({ id, shadow }) => {
      const host = document.getElementById(id)!;
      const root: ParentNode = shadow ? host.shadowRoot! : host;
      const container = root.querySelector(".mtrl-scroll-field__container") as HTMLElement;
      const cr = container.getBoundingClientRect();
      const radius = parseFloat(getComputedStyle(container).borderTopLeftRadius) || 16;
      const selected = root.querySelector(".mtrl-scroll-field__item[data-selected]") as HTMLElement | null;
      const occ = selected ? Number(selected.dataset.occurrence) : NaN;
      const labelBox = (offset: number) => {
        const el = root.querySelector(`.mtrl-scroll-field__item[data-occurrence="${occ + offset}"] > .mtrl-scroll-field__label`) as HTMLElement | null;
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      };
      return {
        container: { left: cr.left, top: cr.top, right: cr.right, bottom: cr.bottom, width: cr.width, height: cr.height, radius },
        aboveLabel: labelBox(-1),
        belowLabel: labelBox(1),
      };
    },
    { id, shadow },
  );
}

async function checkBorderUnderItems(
  page: Page,
  label: string,
  id: string,
  shadow: boolean,
  expectedRgb: [number, number, number],
): Promise<void> {
  const geom = await measureBorderGeometry(page, id, shadow);
  const { container, aboveLabel, belowLabel } = geom;
  assert(aboveLabel && belowLabel, `${label}: missing neighbouring item labels`);
  check(aboveLabel.top < container.top + 2 && aboveLabel.bottom > container.top, `${label}: above label does not cross top border`);
  check(belowLabel.top < container.bottom && belowLabel.bottom > container.bottom - 2, `${label}: below label does not cross bottom border`);

  const straightLeft = Math.ceil(container.left + container.radius + 2);
  const straightRight = Math.floor(container.right - container.radius - 2);
  assert(straightRight > straightLeft, `${label}: container too narrow for straight border span`);

  // Sample the inner row of the 2 px inset border along the straight top & bottom edges
  // (where the neighbouring "4" and "6" glyphs cross).
  const topY = Math.round(container.top) + 1;
  const bottomY = Math.round(container.bottom) - 2;
  const spanWidth = straightRight - straightLeft;

  const topStrip = await sampleHorizontalLine(page, straightLeft, topY, spanWidth);
  const bottomStrip = await sampleHorizontalLine(page, straightLeft, bottomY, spanWidth);

  let topWorst = 0;
  let topBadCount = 0;
  let topWorstRgb: [number, number, number] = expectedRgb;
  for (const px of topStrip.pixels) {
    const d = maxChannelDiff(px, expectedRgb);
    if (d > topWorst) {
      topWorst = d;
      topWorstRgb = px;
    }
    if (d > 4) topBadCount++;
  }

  let bottomWorst = 0;
  let bottomBadCount = 0;
  let bottomWorstRgb: [number, number, number] = expectedRgb;
  for (const px of bottomStrip.pixels) {
    const d = maxChannelDiff(px, expectedRgb);
    if (d > bottomWorst) {
      bottomWorst = d;
      bottomWorstRgb = px;
    }
    if (d > 4) bottomBadCount++;
  }

  console.log(
    `${label}: expected [${expectedRgb}], top maxDiff=${topWorst} (${topBadCount}/${spanWidth} off, worst [${topWorstRgb}]), ` +
      `bottom maxDiff=${bottomWorst} (${bottomBadCount}/${spanWidth} off, worst [${bottomWorstRgb}])`,
  );
  check(topBadCount === 0, `${label}: top border broken by item (${topBadCount}/${spanWidth} pixels differ from [${expectedRgb}], worst [${topWorstRgb}])`);
  check(bottomBadCount === 0, `${label}: bottom border broken by item (${bottomBadCount}/${spanWidth} pixels differ from [${expectedRgb}], worst [${bottomWorstRgb}])`);
}

engines("chromium", "webkit");

test("scroll field border layering", async ({ launch, browserName: engine }) => {
  failures.length = 0;
  let webkitBrowser: Browser | undefined;
  const configs: Array<{ scheme: "light" | "dark"; dir: "ltr" | "rtl"; reducedMotion: boolean }> = [
    { scheme: "light", dir: "ltr", reducedMotion: false },
    { scheme: "dark", dir: "ltr", reducedMotion: false },
    { scheme: "light", dir: "rtl", reducedMotion: false },
    { scheme: "light", dir: "ltr", reducedMotion: true },
  ];

  try {
    for (const cfg of configs) {
      const tag = `${engine}/${cfg.scheme}/${cfg.dir}${cfg.reducedMotion ? "/reduced-motion" : ""}`;
      const ctxOptions = {
        viewport: { width: 900, height: 600 },
        deviceScaleFactor: 1,
        reducedMotion: (cfg.reducedMotion ? "reduce" : "no-preference") as "reduce" | "no-preference",
      };
      const context = engine === "chromium"
        ? (await launch(ctxOptions)) as BrowserContext
        : await (webkitBrowser ??= (await launch()) as Browser).newContext(ctxOptions);
      const page = await context.newPage();
      try {
        await page.goto(`${baseUrl}/harness.html`, { waitUntil: "networkidle" });
        await page.evaluate(
          ({ scheme, dir }) => {
            document.documentElement.dataset.themeMode = scheme;
            document.documentElement.dir = dir;
            const { defineScrollField, createScrollField } = (window as unknown as {
              __m: {
                defineScrollField: () => void;
                createScrollField: (c: Record<string, unknown>) => { element: HTMLElement; setMode: (m: string) => void };
              };
            }).__m;
            defineScrollField();
            const host = document.getElementById("host")!;
            host.style.display = "flex";
            host.style.gap = "24px";

            // 1. Custom element error repro (#1907)
            const elErr = document.createElement("m-scroll-field");
            elErr.id = "el-err";
            elErr.setAttribute("values", "1,2,3,4,5,6,7,8,9,10");
            elErr.setAttribute("value", "5");
            elErr.setAttribute("error", "Up to 10 guests");
            host.append(elErr);

            // 2. Factory error repro (#1907)
            const facErr = createScrollField({
              values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
              value: 5,
              error: "Up to 10 guests",
            });
            facErr.element.id = "fac-err";
            host.append(facErr.element);

            // 3. Factory active (primary) border with items visible over it
            const facActive = createScrollField({
              values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
              value: 5,
              allowTextInput: true,
            });
            facActive.element.id = "fac-active";
            facActive.element.setAttribute("data-probe-active-visible", "");
            facActive.setMode("input");
            host.append(facActive.element);

            // 4. Active + error precedence (error wins over primary)
            const facBoth = createScrollField({
              values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
              value: 5,
              allowTextInput: true,
              error: "Up to 10 guests",
            });
            facBoth.element.id = "fac-both";
            facBoth.element.setAttribute("data-probe-active-visible", "");
            facBoth.setMode("input");
            host.append(facBoth.element);
          },
          { scheme: cfg.scheme, dir: cfg.dir },
        );

        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

        const errorRgb = await resolveTokenRgb(page, "--mtrl-sys-color-error");
        const primaryRgb = await resolveTokenRgb(page, "--mtrl-sys-color-primary");

        await checkBorderUnderItems(page, `${tag} element-error`, "el-err", true, errorRgb);
        await checkBorderUnderItems(page, `${tag} factory-error`, "fac-err", false, errorRgb);
        await checkBorderUnderItems(page, `${tag} factory-active`, "fac-active", false, primaryRgb);
        await checkBorderUnderItems(page, `${tag} factory-active+error`, "fac-both", false, errorRgb);

        // Verify pointer-events pass through ::after to container (real click enters input mode)
        if (cfg.scheme === "light" && cfg.dir === "ltr" && !cfg.reducedMotion) {
          const box = await page.evaluate(() => {
            const el = document.getElementById("el-err")!;
            const container = el.shadowRoot!.querySelector(".mtrl-scroll-field__container") as HTMLElement;
            const r = container.getBoundingClientRect();
            return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
          });
          await page.mouse.click(box.x, box.y);
          const clickedActive = await page.evaluate(() => {
            const el = document.getElementById("el-err")!;
            return el.shadowRoot!.querySelector(".mtrl-scroll-field")!.classList.contains("mtrl-scroll-field--active");
          });
          check(clickedActive, `${tag}: clicking error scroll-field container did not enter active input mode`);
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    if (webkitBrowser) await webkitBrowser.close();
  }

  if (failures.length > 0) {
    console.error(`\n${failures.length} failure(s):`);
    for (const f of failures) console.error(`  - ${f}`);
    throw new Error(`${failures.length} failure(s):\n${failures.map((f) => `  - ${f}`).join("\n")}`);
  }
  console.log("\nAll scroll-field border layering checks passed (Chromium + WebKit).");
});
