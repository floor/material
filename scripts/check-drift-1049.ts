// scripts/check-drift-1049.ts
// Proves #1049 (circular active-to-track gap = 4px on stroke centerline),
// #1050 (default 48px wavy circular amplitude = 1.6px), and
// #1051 (default 48px wavy circular wavelength = 15px) in Chromium and WebKit.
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
</head>
<body>
  <div id="stage"></div>
  <script type="module">
    import createProgress from "/dist/components/progress/index.js";

    window.__measure = async ({ shape, size, thickness }) => {
      const stage = document.getElementById("stage");
      stage.replaceChildren();
      const progress = createProgress({
        variant: "circular",
        shape,
        size,
        thickness,
        value: 50,
        showLabel: false,
        ariaLabel: "Upload",
      });
      progress.element.style.setProperty("--mtrl-progress-wave-speed", "0");
      stage.append(progress.element);

      const canvas = progress.element.querySelector("canvas");
      const ctx = canvas.getContext("2d");
      const strokes = [];
      let current = null;
      const origBegin = ctx.beginPath.bind(ctx);
      const origArc = ctx.arc.bind(ctx);
      const origMove = ctx.moveTo.bind(ctx);
      const origLine = ctx.lineTo.bind(ctx);
      const origStroke = ctx.stroke.bind(ctx);

      ctx.beginPath = () => {
        current = { points: [], arc: null };
        return origBegin();
      };
      ctx.arc = (cx, cy, r, start, end, ccw) => {
        if (current) current.arc = { cx, cy, r, start, end };
        return origArc(cx, cy, r, start, end, ccw);
      };
      ctx.moveTo = (x, y) => {
        if (current) current.points.push([x, y]);
        return origMove(x, y);
      };
      ctx.lineTo = (x, y) => {
        if (current) current.points.push([x, y]);
        return origLine(x, y);
      };
      ctx.stroke = () => {
        if (current) strokes.push({ ...current, lineWidth: ctx.lineWidth });
        return origStroke();
      };

      progress.setValue(51);
      progress.setValue(50);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

      const rect = canvas.getBoundingClientRect();
      const cx = rect.width / 2;
      const cy = rect.height / 2;
      progress.destroy();

      // strokes: [track (arc), active (arc or polyline)]
      const lastTwo = strokes.slice(-2);
      const track = lastTwo[0];
      const active = lastTwo[1];
      if (!track || !active || !track.arc) throw new Error("expected track arc and active stroke");

      const radius = track.arc.r;
      const strokeW = active.lineWidth;
      let gapPx;
      if (active.arc) {
        const angleGap = track.arc.start - active.arc.end;
        gapPx = angleGap * radius - strokeW;
      } else {
        const lastPt = active.points[active.points.length - 1];
        const activeEndAngle = Math.atan2(lastPt[1] - cy, lastPt[0] - cx);
        let diff = track.arc.start - activeEndAngle;
        while (diff < 0) diff += Math.PI * 2;
        while (diff > Math.PI) diff -= Math.PI * 2;
        gapPx = diff * radius - strokeW;
      }

      let amplitude = null;
      let wavelength = null;
      if (active.points.length > 10) {
        const radii = active.points.map(([x, y]) => Math.hypot(x - cx, y - cy));
        const maxR = Math.max(...radii);
        const minR = Math.min(...radii);
        amplitude = (maxR - minR) / 2;
        // Measure centerline arc length between consecutive positive radial peaks.
        const peaks = [];
        for (let i = 1; i < radii.length - 1; i++) {
          if (radii[i] >= radii[i - 1] && radii[i] > radii[i + 1] && radii[i] > radius + amplitude * 0.5) {
            const a = Math.atan2(active.points[i][1] - cy, active.points[i][0] - cx);
            peaks.push(a);
          }
        }
        if (peaks.length >= 2) {
          let sum = 0;
          for (let i = 1; i < peaks.length; i++) {
            let da = peaks[i] - peaks[i - 1];
            if (da < 0) da += Math.PI * 2;
            sum += da * radius;
          }
          wavelength = sum / (peaks.length - 1);
        }
      }

      return {
        gapPx: Math.round(gapPx * 100) / 100,
        amplitude: amplitude !== null ? Math.round(amplitude * 100) / 100 : null,
        wavelength: wavelength !== null ? Math.round(wavelength * 100) / 100 : null,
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

async function checkEngine(engine: "chromium" | "webkit", failures: string[]) {
  const browser = engine === "chromium" ? await launchChromium() : await webkit.launch();
  try {
    const page: Page = await browser.newPage();
    await page.goto(server.url.href, { waitUntil: "networkidle" });
    await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
    const run = (args: { shape: "flat" | "wavy"; size: number; thickness: number }) =>
      page.evaluate(
        (a) => (window as unknown as { __measure: (x: typeof a) => Promise<{ gapPx: number; amplitude: number | null; wavelength: number | null }> }).__measure(a),
        args,
      );

    // #1049: 40px flat (4px stroke), 44px thick flat (8px stroke), 48px wavy (4px stroke) -> all 4.0px gap
    for (const [label, args] of [
      ["flat/40/4", { shape: "flat" as const, size: 40, thickness: 4 }],
      ["flat/44/8", { shape: "flat" as const, size: 44, thickness: 8 }],
      ["wavy/48/4", { shape: "wavy" as const, size: 48, thickness: 4 }],
    ] as const) {
      const m = await run(args);
      const line = `${engine} ${label}: gap=${m.gapPx}px amp=${m.amplitude}px wave=${m.wavelength}px`;
      console.log(line);
      if (Math.abs(m.gapPx - 4) > 0.1) failures.push(`${line} (expected gap 4px)`);
      if (args.shape === "wavy") {
        if (m.amplitude === null || Math.abs(m.amplitude - 1.6) > 0.08) failures.push(`${line} (expected amplitude 1.6px)`);
        if (m.wavelength === null || Math.abs(m.wavelength - 15) > 0.3) failures.push(`${line} (expected wavelength 15px)`);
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
console.log("Passed #1049, #1050, #1051 circular progress gap, amplitude, and wavelength in Chromium and WebKit.");
