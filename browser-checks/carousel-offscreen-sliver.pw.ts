/**
 * Carousel off-screen anchor sliver check (#1618).
 *
 * Contained carousels (`hero`, `multi-browse`) pad the scroller by 16px on both
 * sides. A 10px anchor keyline sits 8px past the content edge ([-2px, +8px]
 * inside the padding band). Every off-screen slide must have its paint clipped
 * to `inset(50%)` — even when pinned in `pins` (`focused`, `beside ±1`,
 * `keyTarget`) — while staying mounted and reachable in the accessibility tree
 * (#1587) and tab/arrow order.
 *
 *   bun run scripts/check-carousel-offscreen-sliver.ts
 *
 * Converted from scripts/check-carousel-offscreen-sliver.ts: the Sass
 * compile, the bundle, the page and the server are made before the tests.
 * `checkEngine` takes the context the script opened, with the same viewport;
 * the rest of its lines are unchanged. The script's failing exit is a throw.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { engines, test, type Browser, type BrowserContext, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
let css: string;
let js: string;
let pageHtml: string;
let server: ReturnType<typeof Bun.serve>;

const svgData = (color: string, label: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="${color}"/><text x="300" y="200" font-size="48" fill="#fff" text-anchor="middle">${label}</text></svg>`)}`;

const colors = ["#b3261e", "#006a6a", "#6750a4", "#984061", "#386a20", "#7c5800", "#0061a4", "#625b71"];
const slidesJson = JSON.stringify(colors.map((c, i) => ({
  id: `s${i}`,
  title: `Slide ${i}`,
  image: svgData(c, `Slide ${i}`),
})));


test.beforeAll(async () => {
  css = sass.compileString('@use "components/carousel";', {
    loadPaths: [resolve(root, "src/styles")],
    logger: sass.Logger.silent,
  }).css;

  const bundle = await Bun.build({
    entrypoints: [resolve(root, "src/components/carousel/index.ts")],
    minify: true,
    target: "browser",
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0].text();

  pageHtml = `<!doctype html><html><head><style>
:root {
  --mtrl-sys-color-surface: #fef7ff;
  --mtrl-sys-color-surface-container: #f3edf7;
  --mtrl-sys-color-on-surface: #1d1b20;
  --mtrl-sys-color-secondary: #625b71;
  --mtrl-sys-color-scrim: #000000;
}
${css}
body { margin: 0; background: #1c1b1f; padding: 24px; }
#host { height: 280px; background: #e8e0ec; }
</style></head><body>
<div id="host"></div>
<script type="module">
import { createCarousel } from "/carousel.js";
window.__createCarousel = createCarousel;
window.__slides = ${slidesJson};
window.__ready = true;
</script></body></html>`;
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const path = new URL(req.url).pathname;
      if (path === "/carousel.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
      return new Response(pageHtml, { headers: { "Content-Type": "text/html" } });
    },
  });
});

test.afterAll(() => {
  server.stop();
});

interface ItemSnapshot {
  idx: number;
  w: number;
  relLeft: number;
  relRight: number;
  clipPath: string;
  visibility: string;
  display: string;
  focused: boolean;
  focusVisible: boolean;
  outlineStyle: string;
  outlineWidth: string;
}

interface PaddingHit {
  side: "left" | "right";
  x: number;
  hitSlide: boolean;
  hitDesc: string;
}

interface Snapshot {
  scrollerW: number;
  padL: number;
  padR: number;
  items: ItemSnapshot[];
  paddingHits: PaddingHit[];
}

const waitSettle = async (page: Page): Promise<void> => {
  await page.evaluate(async () => {
    const sig = () => Array.from(document.querySelectorAll<HTMLElement>(".mtrl-carousel__item"))
      .map(el => `${el.style.transform}|${el.style.width}|${el.style.clipPath}|${el.hasAttribute("data-offscreen")}`)
      .join(";");
    let prev = sig();
    let same = 0;
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 80));
      const cur = sig();
      if (cur === prev) {
        same++;
        if (same >= 5) return;
      } else {
        same = 0;
        prev = cur;
      }
    }
  });
};

const readSnapshot = (page: Page): Promise<Snapshot> => page.evaluate(() => {
  const scroller = document.querySelector<HTMLElement>(".mtrl-carousel__scroller")!;
  const sr = scroller.getBoundingClientRect();
  const scs = getComputedStyle(scroller);
  const padL = parseFloat(scs.paddingLeft) || 0;
  const padR = parseFloat(scs.paddingRight) || 0;
  const cy = sr.top + sr.height / 2;

  const items: ItemSnapshot[] = Array.from(document.querySelectorAll<HTMLElement>(".mtrl-carousel__item")).map((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      idx: Number(el.dataset.index),
      w: Number(r.width.toFixed(2)),
      relLeft: Number((r.left - sr.left).toFixed(2)),
      relRight: Number((sr.right - r.right).toFixed(2)),
      clipPath: cs.clipPath,
      visibility: cs.visibility,
      display: cs.display,
      focused: document.activeElement === el,
      focusVisible: el.matches(":focus-visible"),
      outlineStyle: cs.outlineStyle,
      outlineWidth: cs.outlineWidth,
    };
  });

  const probePoints: Array<{ side: "left" | "right"; x: number }> = [
    { side: "left", x: sr.left + 4 },
    { side: "left", x: sr.left + padL / 2 },
    { side: "right", x: sr.right - padR / 2 },
    { side: "right", x: sr.right - 4 },
  ];
  const paddingHits: PaddingHit[] = probePoints.map(({ side, x }) => {
    const hit = document.elementFromPoint(x, cy);
    const slide = hit?.closest(".mtrl-carousel__item");
    return {
      side,
      x: Math.round(x - sr.left),
      hitSlide: !!slide,
      hitDesc: hit ? `${hit.tagName.toLowerCase()}.${hit.className}` : "null",
    };
  });

  return { scrollerW: sr.width, padL, padR, items, paddingHits };
});

const isClippedHidden = (clipPath: string): boolean =>
  clipPath.replace(/\s+/g, "").startsWith("inset(50%");

const assertNoOffscreenPaint = (label: string, snap: Snapshot, failures: string[]): void => {
  for (const item of snap.items) {
    if (item.visibility !== "visible" || item.display === "none") {
      failures.push(`${label}: slide ${item.idx} removed from a11y tree (visibility=${item.visibility}, display=${item.display})`);
    }
    const outsideContent = item.relLeft + item.w <= snap.padL + 0.5 || item.relLeft >= snap.scrollerW - snap.padR - 0.5;
    if (outsideContent && !isClippedHidden(item.clipPath)) {
      failures.push(`${label}: off-screen slide ${item.idx} is not clipped (w=${item.w}, relLeft=${item.relLeft}, relRight=${item.relRight}, clipPath=${item.clipPath}, focused=${item.focused})`);
    }
  }
  for (const hit of snap.paddingHits) {
    if (hit.hitSlide) {
      failures.push(`${label}: elementFromPoint in ${hit.side} padding (x=${hit.x}) hit slide (${hit.hitDesc})`);
    }
  }
};

const cases = [
  { name: "hero-720-ltr", variant: "hero", width: 720, dir: "ltr" as const },
  { name: "hero-720-rtl", variant: "hero", width: 720, dir: "rtl" as const },
  { name: "mb-390-ltr", variant: "multi-browse", width: 390, dir: "ltr" as const },
  { name: "mb-390-rtl", variant: "multi-browse", width: 390, dir: "rtl" as const },
];

const failures: string[] = [];

const checkEngine = async (engine: "chromium" | "webkit", ctx: BrowserContext): Promise<void> => {
  const page = await ctx.newPage();
  try {
    for (const c of cases) {
      const tag = `${engine} ${c.name}`;
      await page.goto(server.url.href);
      await page.waitForFunction(() => Reflect.get(window, "__ready") === true);
      await page.evaluate(({ variant, width, dir }) => {
        document.documentElement.dir = dir;
        const host = document.getElementById("host")!;
        host.style.width = `${width}px`;
        const createCarousel = Reflect.get(window, "__createCarousel") as (cfg: Record<string, unknown>) => { element: HTMLElement };
        const slides = Reflect.get(window, "__slides") as unknown[];
        const carousel = createCarousel({ variant, slides });
        host.append(carousel.element);
        Reflect.set(window, "__carousel", carousel);
      }, c);
      await waitSettle(page);

      // 1. Pointer drag slide 0 forward so slide 0 moves to the leading anchor keyline while focused.
      const box = await page.locator(".mtrl-carousel__scroller").boundingBox();
      assert(box, `${tag}: missing scroller bounding box`);
      const startX = box.x + box.width * 0.5;
      const y = box.y + box.height * 0.5;
      const delta = c.dir === "rtl" ? 260 : -260;

      await page.mouse.move(startX, y);
      await page.mouse.down();
      for (let s = 1; s <= 10; s++) {
        await page.mouse.move(startX + (delta * s) / 10, y);
        await page.waitForTimeout(16);
      }
      await page.mouse.up();
      await waitSettle(page);

      const afterDrag = await readSnapshot(page);
      assertNoOffscreenPaint(`${tag} after-drag`, afterDrag, failures);

      // 2. Focus slide 1 with keyboard modality (:focus-visible) so slide 0 is pinned as beside(-1).
      await page.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
      await waitSettle(page);
      const afterFocus = await readSnapshot(page);
      assertNoOffscreenPaint(`${tag} beside(-1)-pinned`, afterFocus, failures);

      // 3. Navigate back onto the pinned off-screen slide 0 via Arrow key (previous slide):
      //    it must scroll back into view with a visible, unclipped :focus-visible ring.
      const prevKey = c.dir === "rtl" ? "ArrowRight" : "ArrowLeft";
      // Ensure we are on slide 1 first, then step back to slide 0.
      await page.locator('.mtrl-carousel__item[data-index="1"]').focus();
      await page.keyboard.press(prevKey);
      await waitSettle(page);

      const afterBack = await readSnapshot(page);
      assertNoOffscreenPaint(`${tag} after-arrow-back`, afterBack, failures);
      const s0 = afterBack.items.find((it) => it.idx === 0);
      if (!s0) {
        failures.push(`${tag} after-arrow-back: slide 0 not mounted`);
      } else {
        if (!s0.focused) failures.push(`${tag} after-arrow-back: slide 0 did not receive focus`);
        if (s0.w < 100) failures.push(`${tag} after-arrow-back: slide 0 did not scroll in (w=${s0.w})`);
        if (isClippedHidden(s0.clipPath)) failures.push(`${tag} after-arrow-back: slide 0 remained clipped (${s0.clipPath})`);
        if (!s0.focusVisible || s0.outlineStyle !== "solid" || s0.outlineWidth !== "3px") {
          failures.push(`${tag} after-arrow-back: slide 0 focus ring missing (focusVisible=${s0.focusVisible}, outline=${s0.outlineWidth} ${s0.outlineStyle})`);
        }
      }
      console.log(`${tag}: drag+beside(-1)+arrow-back checked (s0 w=${s0?.w ?? 0}, clip=${s0?.clipPath ?? "n/a"}, ring=${s0?.outlineWidth ?? ""} ${s0?.outlineStyle ?? ""})`);
    }
  } finally {
    await page.close();
  }
};

engines("chromium", "webkit");

test("carousel off-screen sliver", async ({ launch, browserName: engine }) => {
  let browser: Browser | undefined;
  const ctx: BrowserContext = engine === "chromium"
    ? await launch({ viewport: { width: 900, height: 600 } }) as BrowserContext
    : await (browser = await launch() as Browser).newContext({ viewport: { width: 900, height: 600 } });
  await checkEngine(engine as "chromium" | "webkit", ctx);

  if (failures.length > 0) {
    for (const f of failures) console.error("FAIL:", f);
    throw new Error(failures.map((f) => `FAIL: ${f}`).join("\n"));
  }
});
