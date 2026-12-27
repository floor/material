import assert from "node:assert/strict";
import { resolve, sep } from "node:path";
import { settle } from "../scripts/browser-settle";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");
test.use({
  contextOptions: {
    viewport: { width: 640, height: 640 },
    reducedMotion: "reduce",
  },
});

const dist = resolve(process.env.DATEPICKER_DIST ?? resolve(import.meta.dir, "../dist"));
let server: ReturnType<typeof Bun.serve> | undefined;

test.beforeAll(async () => {
  assert(await Bun.file(resolve(dist, "styles.css")).exists(), "run bun run build first");
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/") {
        return new Response(`<!doctype html><html data-theme="baseline"><meta charset="utf-8">
          <link rel="stylesheet" href="/dist/styles.css">
          <style>body { margin: 24px; background: var(--mtrl-sys-color-surface); }</style>
          <main></main>`,
          { headers: { "Content-Type": "text/html" } });
      }
      const file = Bun.file(resolve(dist, pathname.slice("/dist/".length)));
      if (pathname.startsWith("/dist/") && file.name?.startsWith(dist + sep) && await file.exists()) {
        return new Response(file);
      }
      return new Response(null, { status: 404 });
    },
  });
});

test.afterAll(() => {
  server?.stop(true);
});

function parseRgba(color: string): [number, number, number, number] {
  const m = color.match(/[\d.]+/g);
  assert(m && m.length >= 3, `unexpected color: ${color}`);
  return [Number(m[0]), Number(m[1]), Number(m[2]), m[3] !== undefined ? Number(m[3]) : 1];
}

function composite(fg: [number, number, number, number], bg: [number, number, number]): [number, number, number] {
  const a = fg[3];
  return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a)];
}

function luminance([r, g, b]: [number, number, number]): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(fg: [number, number, number], bg: [number, number, number]): number {
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

async function measureScheme(page: Page, scheme: "light" | "dark") {
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
  await page.goto(server!.url.href);
  await page.evaluate(async (mode) => {
    document.documentElement.dataset.themeMode = mode;
    const mtrl = await import("/dist/index.js") as typeof import("../src/index");
    const dp = mtrl.createDatePicker({
      variant: "docked",
      value: new Date(2026, 11, 15),
      showOutsideDays: true,
    });
    document.querySelector("main")!.append(dp.element);
    dp.open();
  }, scheme);
  await settle(page);

  return page.evaluate(() => {
    const cal = document.querySelector(".mtrl-datepicker__calendar") as HTMLElement;
    const outside = document.querySelector(".mtrl-datepicker__day--outside") as HTMLElement;
    const inMonth = document.querySelector(".mtrl-datepicker__day:not(.mtrl-datepicker__day--outside):not(.mtrl-datepicker__day--selected):not(.mtrl-datepicker__day--today)") as HTMLElement;
    return {
      bg: getComputedStyle(cal).backgroundColor,
      outsideColor: getComputedStyle(outside).color,
      inMonthColor: getComputedStyle(inMonth).color,
    };
  });
}

test("outside-month days meet 4.5:1 contrast in light and dark mode", async ({ page, browserName }) => {
  const failures: string[] = [];
  for (const scheme of ["light", "dark"] as const) {
    const { bg, outsideColor, inMonthColor } = await measureScheme(page, scheme);
    const bgRgb = parseRgba(bg).slice(0, 3) as [number, number, number];
    const outRgb = composite(parseRgba(outsideColor), bgRgb);
    const inRgb = composite(parseRgba(inMonthColor), bgRgb);
    const outRatio = contrastRatio(outRgb, bgRgb);
    const inRatio = contrastRatio(inRgb, bgRgb);
    console.log(`${browserName} / ${scheme}: outside=${outsideColor} (${outRatio.toFixed(2)}:1), inMonth=${inMonthColor} (${inRatio.toFixed(2)}:1), bg=${bg}`);
    if (outRatio < 4.5) {
      failures.push(`${browserName} / ${scheme}: outside-month day contrast ${outRatio.toFixed(2)}:1 < 4.5:1 (${outsideColor} on ${bg})`);
    }
    if (inRatio < 4.5) {
      failures.push(`${browserName} / ${scheme}: in-month day contrast ${inRatio.toFixed(2)}:1 < 4.5:1`);
    }
  }
  assert.deepEqual(failures, [], failures.join("\n"));
});
