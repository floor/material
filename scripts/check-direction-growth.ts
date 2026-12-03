// Run against a built dist. --report records all ratios without enforcing
// the nightly ceiling. MTRL_DIRECTION_DIST selects another built tree.
import assert from "node:assert/strict";
import { firefox, webkit, type BrowserContext } from "playwright";
import { launchChromium } from "./browser-profile";
import { directionDefinitions } from "./direction-check-support";

const dist = process.env.MTRL_DIRECTION_DIST ?? "dist";
const report = process.argv.includes("--report");
const tags = ["m-text-field", "m-button"];
const modes = ["parser-first", "parser-last", "one-task", ...(report ? ["parser-hidden"] : [])];
const definitions = await directionDefinitions(dist, { "text-field": "defineTextField", button: "defineButton" });

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/definitions.js") return new Response(definitions, { headers: { "Content-Type": "text/javascript" } });
    const tag = url.searchParams.get("tag");
    const mode = url.searchParams.get("mode");
    const n = Number(url.searchParams.get("n"));
    if (!tag || !tags.includes(tag) || !mode || !modes.includes(mode) || ![250, 1000].includes(n)) {
      return new Response("Unknown fixture", { status: 400 });
    }
    const define = '<script src="/definitions.js"></script>';
    const lateDefine = '<script src="/definitions.js" defer></script>';
    const host = `<${tag} label="Name"></${tag}>`;
    return new Response(`<!doctype html><meta charset="utf-8"><style>body { direction: rtl }</style><body>
      ${mode === "parser-last" ? "" : define}
      <script>window.directionStart = performance.now();
      window.directionDefinedFirst = !!customElements.get(${JSON.stringify(tag)});</script>
      <main id="bench">${mode === "one-task" ? "" : host.repeat(n)}</main>
      <script>window.directionParsed = performance.now() - window.directionStart;</script>
      ${mode === "parser-last" ? lateDefine : ""}
      <script>
        function measure() {
          if (${mode === "one-task"}) {
            window.directionStart = performance.now();
            const bench = document.getElementById("bench");
            for (let index = 0; index < ${n}; index++) {
              const host = document.createElement(${JSON.stringify(tag)});
              host.setAttribute("label", "Name");
              bench.append(host);
            }
          }
          window.directionMounted = performance.now() - window.directionStart;
          requestAnimationFrame(() => {
            window.directionHeight = document.getElementById("bench").offsetHeight;
            window.directionMs = performance.now() - window.directionStart;
            const hosts = document.querySelectorAll("#bench > " + ${JSON.stringify(tag)});
            window.directionReady = Array.from(hosts).filter((host) => host.shadowRoot?.firstElementChild).length;
            window.directionCorrected = document.querySelectorAll("#bench > .mtrl-rtl").length;
          });
        }
        if (${mode === "parser-first" || mode === "parser-hidden"}) measure();
        else document.addEventListener("DOMContentLoaded", measure, { once: true });
      </script>`, { headers: { "Content-Type": "text/html" } });
  },
});

declare global {
  interface Window {
    directionMs?: number;
    directionHeight?: number;
    directionCorrected?: number;
    directionParsed?: number;
    directionMounted?: number;
    directionReads?: number;
    directionReady?: number;
    directionDefinedFirst?: boolean;
  }
}

const median = (values: number[]): number => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
const engines = ["chromium", "firefox", "webkit"] as const;
const selectedEngine = process.argv.find((arg) => arg.startsWith("--engine="))?.slice(9);
const launch = async (name: typeof engines[number]): Promise<BrowserContext> => {
  const options = { headless: true, viewport: { width: 1280, height: 900 } };
  if (name === "chromium") return launchChromium(options);
  return (await (name === "firefox" ? firefox : webkit).launch(options)).newContext(options);
};

try {
  console.log("Page under a stylesheet’s direction with one layout");
  if (report) console.log("Hidden fixture overrides document.hidden to exercise background parsing without UI throttling.");
  const failed: string[] = [];
  for (const engine of engines) {
    if (selectedEngine && selectedEngine !== engine) continue;
    const context = await launch(engine);
    const browser = context.browser();
    try {
      const page = await context.newPage();
      await page.addInitScript(() => {
        window.directionReads = 0;
        const params = new URL(location.href).searchParams;
        const tag = params.get("tag");
        if (params.get("mode") === "parser-hidden") Object.defineProperty(document, "hidden", { value: true });
        const compute = window.getComputedStyle;
        window.getComputedStyle = (element, pseudo) => {
          if (element.localName === tag) window.directionReads!++;
          return compute(element, pseudo);
        };
      });
      const errors: Error[] = [];
      page.on("pageerror", (error) => errors.push(error));
      for (const tag of tags) {
        for (const mode of modes) {
          const samples = { 250: [] as number[], 1000: [] as number[] };
          const mounts = { 250: [] as number[], 1000: [] as number[] };
          const parses = { 250: [] as number[], 1000: [] as number[] };
          const reads: number[] = [];
          const corrected: number[] = [];
          for (let trial = 0; trial < 3; trial++) {
            for (const n of trial % 2 ? [1000, 250] as const : [250, 1000] as const) {
              const params = new URLSearchParams({ tag, mode, n: String(n) });
              await page.goto(new URL(`?${params}`, server.url).href, { timeout: 90_000 });
              await page.waitForFunction(() => window.directionMs !== undefined);
              const result = await page.evaluate(() => ({
                ms: window.directionMs!, ready: window.directionReady, definedFirst: window.directionDefinedFirst,
                parse: window.directionParsed!, mount: window.directionMounted!, reads: window.directionReads!,
                height: window.directionHeight!, corrected: window.directionCorrected!,
              }));
              assert.equal(result.definedFirst, mode !== "parser-last", `${engine} ${mode} definition order`);
              assert.equal(result.ready, n, `${engine} ${mode} built hosts`);
              assert.equal(result.corrected, n, `${engine} ${mode} stylesheet direction`);
              assert(result.height > 0, `${engine} ${mode} produced a layout`);
              assert.deepEqual(errors, []);
              samples[n].push(result.ms);
              mounts[n].push(result.mount);
              parses[n].push(result.parse);
              if (n === 1000) {
                reads.push(result.reads);
                corrected.push(result.corrected);
              }
            }
          }
          const small = median(samples[250]);
          const large = median(samples[1000]);
          const ratio = large / small;
          const label = `${engine} ${tag} ${mode}`;
          const pair = (counts: typeof mounts) => `${median(counts[250]).toFixed(1)} → ${median(counts[1000]).toFixed(1)}`;
          console.log(`${label} parse ${pair(parses)} ms, mount ${pair(mounts)} ms, settled ${small.toFixed(1)} → ${large.toFixed(1)} ms (${ratio.toFixed(2)}×), reads@1000 ${reads.join("/")}, corrected@1000 ${corrected.join("/")}`);
          if (ratio > 6 && mode !== "parser-hidden") failed.push(label);
        }
      }
      await page.close();
    } finally {
      if (engine === "chromium") await context.close();
      else await browser!.close();
    }
  }
  if (report) console.log("Parsed-page and one-task direction ratios recorded.");
  else {
    assert.deepEqual(failed, [], "Direction growth must stay at or below 6×");
    console.log("Direction growth check passed.");
  }
} finally {
  server.stop(true);
}
