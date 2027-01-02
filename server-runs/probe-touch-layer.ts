// Run after bun run build, from the checkout with the repaired check.
// bun server-runs/probe-touch-layer.ts > touch-layer.jsonl
import { Worker } from "node:worker_threads";
import { chromium, firefox, webkit, type Page } from "playwright";

const file = "scripts/check-ripple-browser.ts";
const original = Bun.spawnSync(["git", "show", "df2614de7:" + file]);
if (original.exitCode) throw new Error("Cannot read the original check");

// Instrument the exact read in memory, leaving both assertions intact.
async function probe(source: string): Promise<(page: Page) => Promise<void>> {
  const marker = 'assert.deepEqual(await first.evaluate(node => ({\n    layer: Number(getComputedStyle(node, "::before").opacity),\n    wave:';
  if (source.split(marker).length !== 2) throw new Error("Missing touch read");
  const instrumented = source.replace(marker, `assert.deepEqual(await first.evaluate(node => ({
    ...(() => {
      const corner = document.elementFromPoint(0, 0);
      console.log("touch-read " + JSON.stringify({
        hover: node.matches(":hover"), focusVisible: node.matches(":focus-visible"),
        corner: corner && { tag: corner.tagName, id: corner.id, classes: corner.className, first: corner === node },
        active: node.matches(":active"), focus: node.matches(":focus"),
        layer: Number(getComputedStyle(node, "::before").opacity),
        wave: Number(getComputedStyle(node.querySelector(".mtrl-ripple-wave.active")!).opacity),
        animations: node.getAnimations({ subtree: true }).map(a => ({
          type: a.constructor.name, state: a.playState, pending: a.pending, time: a.currentTime,
          property: a instanceof CSSTransition ? a.transitionProperty : undefined,
          name: a instanceof CSSAnimation ? a.animationName : undefined,
        })),
      }));
      return {};
    })(),
    layer: Number(getComputedStyle(node, "::before").opacity),
    wave:`);
  const js = new Bun.Transpiler({ loader: "ts" }).transformSync(instrumented);
  const module = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
  return module.checkRippleIsThePress;
}

const checks = { before: await probe(original.stdout.toString()), after: await probe(await Bun.file(file).text()) };
const css = await Bun.file("dist/styles.css").text();
const js = `import * as core from "/dist/index.js"; window.core = window.openers = core;`;
const engines = { chromium, firefox, webkit };
for (const [engine, launcher] of Object.entries(engines)) {
  const browser = await launcher.launch({ headless: true });
  try {
    for (const load of ["quiet", "busy"]) {
      const worker = load === "busy" ? new Worker("for (;;) Math.sqrt(Math.random())", { eval: true }) : null;
      try {
        for (const [version, check] of Object.entries(checks)) {
          for (let run = 1; run <= 40; run++) {
            const page = await browser.newPage({ viewport: { width: 600, height: 300 }, reducedMotion: "reduce" });
            page.setDefaultTimeout(5000);
            let read: unknown;
            page.on("console", message => {
              const text = message.text();
              if (text.startsWith("touch-read ")) read = JSON.parse(text.slice(11));
            });
            let error: string | undefined;
            try {
              await page.route("http://localhost/**", route => {
                const path = new URL(route.request().url()).pathname;
                if (path === "/") return route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" });
                if (!path.startsWith("/dist/")) return route.abort();
                return route.fulfill({ path: "." + path, contentType: "text/javascript" });
              });
              await page.goto("http://localhost/");
              await page.addStyleTag({ content: css });
              await page.addScriptTag({ type: "module", content: js });
              await page.waitForFunction(() => "core" in window);
              await check(page);
              if (!read) throw new Error("Missing touch sample");
            } catch (failure) {
              error = String(failure);
              process.exitCode = 1;
            } finally {
              console.log(JSON.stringify({ engine, load, version, run, read, error }));
              await page.close();
            }
          }
        }
      } finally {
        await worker?.terminate();
      }
    }
  } finally {
    await browser.close();
  }
}
