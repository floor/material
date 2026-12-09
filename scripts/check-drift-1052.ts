// scripts/check-drift-1052.ts
// Proves #1052: wavy linear progress places its stop indicator at 0px trailing
// inset for 4px stroke (LinearProgressIndicatorTokens.StopTrailingSpace = 0dp;
// LinearWavyProgressModifiers.kt:649-659) and 2px trailing inset for 8px stroke,
// in both Chromium and WebKit, LTR and CSS-RTL.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const dist = resolve(root, "dist");

const pageHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="/dist/styles.css">
  <style>
    body { margin: 24px; }
    .host { width: 320px; }
  </style>
</head>
<body>
  <div id="stage"></div>
  <script type="module">
    import createProgress from "/dist/components/progress/index.js";

    window.__measure = async ({ shape, thickness, dir }) => {
      const stage = document.getElementById("stage");
      stage.replaceChildren();
      const wrap = document.createElement("div");
      wrap.className = "host";
      if (dir === "rtl") wrap.style.direction = "rtl";
      stage.append(wrap);

      const progress = createProgress({
        variant: "linear",
        shape,
        thickness,
        value: 50,
        showStopIndicator: true,
        showLabel: false,
        ariaLabel: "Upload",
      });
      wrap.append(progress.element);

      const canvas = progress.element.querySelector("canvas");
      const ctx = canvas.getContext("2d");
      let lastArc = null;
      let stopArc = null;
      const origArc = ctx.arc.bind(ctx);
      const origFill = ctx.fill.bind(ctx);
      ctx.arc = (x, y, radius, startAngle, endAngle, ccw) => {
        lastArc = { x, y, radius };
        return origArc(x, y, radius, startAngle, endAngle, ccw);
      };
      ctx.fill = (...args) => {
        if (lastArc) stopArc = { ...lastArc };
        return origFill(...args);
      };

      // Trigger a fresh draw through the intercepted context.
      progress.setValue(51);
      progress.setValue(50);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

      const width = canvas.getBoundingClientRect().width;
      progress.destroy();
      if (!stopArc) throw new Error("stop indicator arc was not drawn");
      const trailingInset = dir === "rtl"
        ? stopArc.x - stopArc.radius
        : width - (stopArc.x + stopArc.radius);
      return {
        width,
        x: stopArc.x,
        radius: stopArc.radius,
        trailingInset: Math.round(trailingInset * 100) / 100,
      };
    };
    window.__ready = true;
  </script>
</body>
</html>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/") return new Response(pageHtml, { headers: { "content-type": "text/html; charset=utf-8" } });
    const file = resolve(root, `.${path}`);
    if (file.startsWith(`${dist}/`)) return new Response(Bun.file(file));
    return new Response(null, { status: 404 });
  },
});

const cases: Array<{ shape: "wavy" | "flat"; thickness: 4 | 8; expected: number }> = [
  { shape: "wavy", thickness: 4, expected: 0 },
  { shape: "wavy", thickness: 8, expected: 2 },
  { shape: "flat", thickness: 4, expected: 0 },
  { shape: "flat", thickness: 8, expected: 2 },
];

async function checkEngine(engine: "chromium" | "webkit", failures: string[]) {
  const browser = engine === "chromium" ? await launchChromium() : await webkit.launch();
  try {
    const page: Page = await browser.newPage();
    await page.goto(server.url.href, { waitUntil: "networkidle" });
    await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
    for (const dir of ["ltr", "rtl"] as const) {
      for (const c of cases) {
        const res = await page.evaluate(
          (args) => (window as unknown as { __measure: (a: typeof args) => Promise<{ trailingInset: number; radius: number }> }).__measure(args),
          { shape: c.shape, thickness: c.thickness, dir },
        );
        const line = `${engine} ${dir} ${c.shape}/${c.thickness}px: trailingInset=${res.trailingInset}px (expected ${c.expected}px)`;
        console.log(line);
        if (Math.abs(res.trailingInset - c.expected) > 0.05) failures.push(line);
      }
    }
  } finally {
    await browser.close();
  }
}

try {
  const failures: string[] = [];
  await checkEngine("chromium", failures);
  await checkEngine("webkit", failures);
  assert.equal(failures.length, 0, failures.join("\n"));
} finally {
  server.stop(true);
}
console.log("Passed #1052 linear wavy stop indicator trailing inset in Chromium and WebKit (LTR + CSS-RTL).");
