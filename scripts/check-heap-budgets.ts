// scripts/check-heap-budgets.ts
// Standalone per-instance and per-event heap budget check against the built
// package (`dist/`) in headless Chromium. Runs nightly first to observe CI
// variance before gating `src/` pull requests.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import type { CDPSession, Page } from "playwright";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const distDir = join(root, "dist");
const smoke = process.argv.includes("--smoke");
const reportOnly = process.argv.includes("--report");
const trials = smoke ? 1 : 3;
const teardownWaitMs = smoke ? 100 : 400;

interface ComponentBudget {
  readonly id: string;
  readonly tag: string;
  readonly factory: string;
  readonly html: string;
  readonly event: string;
  readonly n: number;
  readonly factoryIdleMaxB: number;
  readonly elementIdleMaxB: number;
  readonly factoryR2R1MaxB: number | null;
  readonly elementR2R1MaxB: number | null;
}

// Five leading components from the memory specification:
// textField, carousel, button, switch, checkbox.
// Ceilings = ceil(measured + max(100 B, 3%)) for live idle bytes/instance,
// and max(mean_of_pass_medians, 0) + 4,096 B for repeated-cycle round2 - round1.
// `null` marks cells recorded on nightly until their baseline is locked.
const COMPONENT_BUDGETS: readonly ComponentBudget[] = [
  {
    id: "textField",
    tag: "m-text-field",
    factory: 'M.createTextField({ label: "Name" })',
    html: '<m-text-field label="Name"></m-text-field>',
    event: "input",
    n: 1000,
    factoryIdleMaxB: 12864,
    elementIdleMaxB: 14505,
    factoryR2R1MaxB: 4096,
    elementR2R1MaxB: 10666,
  },
  {
    id: "carousel",
    tag: "m-carousel",
    factory: 'M.createCarousel({ variant: "multi-browse", slides: [{ title: "S1" }, { title: "S2" }, { title: "S3" }] })',
    html: '<m-carousel variant="multi-browse"><m-carousel-item label="S1"></m-carousel-item><m-carousel-item label="S2"></m-carousel-item><m-carousel-item label="S3"></m-carousel-item></m-carousel>',
    event: "change",
    n: 200,
    factoryIdleMaxB: 10133,
    elementIdleMaxB: 11368,
    factoryR2R1MaxB: null,
    elementR2R1MaxB: null,
  },
  {
    id: "button",
    tag: "m-button",
    factory: 'M.createButton({ text: "Save" })',
    html: "<m-button>Save</m-button>",
    event: "click",
    n: 1000,
    factoryIdleMaxB: 5989,
    elementIdleMaxB: 7031,
    factoryR2R1MaxB: 4096,
    elementR2R1MaxB: 8878,
  },
  {
    id: "switch",
    tag: "m-switch",
    factory: 'M.createSwitch({ label: "Dark" })',
    html: "<m-switch>Dark</m-switch>",
    event: "change",
    n: 1000,
    factoryIdleMaxB: 6157,
    elementIdleMaxB: 7116,
    factoryR2R1MaxB: 4096,
    elementR2R1MaxB: 8870,
  },
  {
    id: "checkbox",
    tag: "m-checkbox",
    factory: 'M.createCheckbox({ label: "Accept" })',
    html: "<m-checkbox>Accept</m-checkbox>",
    event: "change",
    n: 1000,
    factoryIdleMaxB: 5030,
    elementIdleMaxB: 5970,
    factoryR2R1MaxB: null,
    elementR2R1MaxB: null,
  },
];

const FACTORY_SUB_DELTA_MAX_B = 160;

interface EventBudget {
  readonly kind: "ripple-press" | "row-setText" | "row-replace";
  readonly count: number;
  readonly maxBytesPerEvent: number;
}

// Per-event steady-state caps (carousel scroll deferred until the carousel
// engine work lands).
const EVENT_BUDGETS: readonly EventBudget[] = [
  { kind: "ripple-press", count: 200, maxBytesPerEvent: 1350 },
  { kind: "row-setText", count: 1000, maxBytesPerEvent: 160 },
  { kind: "row-replace", count: 1000, maxBytesPerEvent: 10700 },
];

const read = (filePath: string): string => readFileSync(filePath, "utf8");

const cssDir = join(distDir, "elements/css");
const styleEntries = Object.fromEntries(
  readdirSync(cssDir)
    .filter((file) => file.endsWith(".css"))
    .map((file) => [file.slice(0, -4), read(join(cssDir, file))]),
);

const entrySource = [
  `export * as components from ${JSON.stringify(join(distDir, "components/index.js"))};`,
  `export { defineAll, registerStyles } from ${JSON.stringify(join(distDir, "elements/index.js"))};`,
].join("\n");

const built = await Bun.build({
  entrypoints: ["virtual:heap-budgets-entry.js"],
  target: "browser",
  format: "esm",
  minify: false,
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "virtual-heap-budgets-entry",
      setup(build) {
        build.onResolve({ filter: /^virtual:heap-budgets-entry\.js$/ }, () => ({
          path: join(root, "virtual-heap-budgets-entry.js"),
          namespace: "virtual",
        }));
        build.onLoad({ filter: /.*/, namespace: "virtual" }, () => ({
          contents: entrySource,
          loader: "js",
          resolveDir: root,
        }));
      },
    },
  ],
});
assert(built.success, built.logs.join("\n"));
const bundle = await built.outputs[0].text();

const marks: [number, string | null][] = [];
bundle.split("\n").forEach((line, index) => {
  const match = /^\/\/ (\S+\.[cm]?js)$/.exec(line);
  if (!match) return;
  const rel = relative(root, resolve(root, match[1]));
  marks.push([index, rel.startsWith("dist/") ? rel : null]);
});
assert(marks.some(([, file]) => file !== null), "Bundle did not contain dist/ module markers");

const sourceAt = (line: number): string | null => {
  let owner: string | null = null;
  for (const [offset, label] of marks) {
    if (offset > line) break;
    owner = label;
  }
  return owner;
};

const styles = {
  factory: read(join(distDir, "styles.css")),
  element: read(join(distDir, "styles/base.css")),
};

const specsMap = Object.fromEntries(
  COMPONENT_BUDGETS.map((c) => [c.id, { tag: c.tag, factory: c.factory, html: c.html, event: c.event }]),
);

const fixtureScript = (mode: "factory" | "element"): string =>
  [
    'import { components as M, defineAll, registerStyles } from "/material.js";',
    mode === "element" ? `registerStyles(${JSON.stringify(styleEntries)}); defineAll();` : "",
    `const SPECS = ${JSON.stringify(specsMap)};`,
    `const MAKERS = Object.fromEntries(Object.entries(SPECS).map(([id, s]) => [id, new Function("M", "return " + s.factory)]));`,
    'const bench = document.querySelector("#bench");',
    `const isFactory = ${String(mode === "factory")};`,
    "const callback = () => {};",
    "const frame = () => new Promise(requestAnimationFrame);",
    "const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));",
    "const settle = async () => { await delay(0); await frame(); await frame(); };",
    "let mounted = [];",
    "window.heapBench = {",
    "  async mount(id, count, subscribed) {",
    '    if (mounted.length) throw Error("Previous cohort is still mounted");',
    "    const spec = SPECS[id];",
    "    const make = MAKERS[id];",
    "    for (let i = 0; i < count; i++) {",
    '      const section = document.createElement("section");',
    "      bench.append(section);",
    "      if (isFactory) {",
    "        const comp = make(M);",
    "        if (subscribed) {",
    '          if (typeof comp.on === "function") comp.on(spec.event, callback);',
    "          else comp.element.addEventListener(spec.event, callback);",
    "        }",
    "        section.append(comp.element);",
    "        mounted.push(comp);",
    "      } else {",
    "        section.innerHTML = spec.html;",
    "        const host = section.firstElementChild;",
    "        if (subscribed) host.addEventListener(spec.event, callback);",
    "        mounted.push(host);",
    "      }",
    "    }",
    "    await settle();",
    '    if (!isFactory && mounted.some((host) => !host.component)) throw Error("Unbuilt " + spec.tag);',
    "    return mounted.length;",
    "  },",
    "  async teardown(waitMs) {",
    "    if (isFactory) for (const comp of mounted) comp.destroy?.();",
    "    bench.replaceChildren();",
    "    mounted = [];",
    "    await settle();",
    "    await delay(waitMs);",
    "  },",
    "  async setupEvent(kind) {",
    "    bench.replaceChildren();",
    "    mounted = [];",
    '    if (kind === "ripple-press") {',
    '      const btn = M.createButton({ text: "Save" });',
    "      bench.append(btn.element);",
    "      await settle();",
    "      const box = btn.element.getBoundingClientRect();",
    "      const x = box.left + 10, y = box.top + 10;",
    "      window._evRun = async (count) => {",
    "        for (let i = 0; i < count; i++) {",
    '          for (const type of ["pointerdown", "pointerup"]) {',
    "            btn.element.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 1, button: 0 }));",
    "          }",
    "          await frame();",
    "        }",
    "      };",
    '    } else if (kind === "row-setText") {',
    '      const btn = M.createButton({ text: "Save" });',
    "      bench.append(btn.element);",
    "      await settle();",
    '      const texts = ["Save", "Send"];',
    "      window._evRun = async (count) => {",
    "        for (let i = 0; i < count; i++) btn.setText(texts[i & 1]);",
    "      };",
    '    } else if (kind === "row-replace") {',
    '      let btn = M.createButton({ text: "Save" });',
    "      bench.append(btn.element);",
    "      await settle();",
    "      window._evRun = async (count) => {",
    "        for (let i = 0; i < count; i++) {",
    "          btn.destroy();",
    "          btn.element.remove();",
    '          btn = M.createButton({ text: "Save" });',
    "          bench.append(btn.element);",
    "        }",
    "      };",
    "    }",
    "    await window._evRun(30);",
    "    await delay(400);",
    "  },",
    "};",
  ].join("\n");

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/material.js") {
      return new Response(bundle, { headers: { "Content-Type": "text/javascript" } });
    }
    for (const mode of ["factory", "element"] as const) {
      if (path === `/${mode}.css`) return new Response(styles[mode], { headers: { "Content-Type": "text/css" } });
      if (path === `/${mode}.js`) return new Response(fixtureScript(mode), { headers: { "Content-Type": "text/javascript" } });
      if (path === `/${mode}`) {
        return new Response(
          `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/${mode}.css">` +
            `<style>#bench{display:flex;flex-wrap:wrap}#bench>section{width:280px;min-height:48px}</style>` +
            `<div id="bench"></div><script type="module" src="/${mode}.js"></script>`,
          { headers: { "Content-Type": "text/html" } },
        );
      }
    }
    return new Response(null, { status: 404 });
  },
});

const gc = async (cdp: CDPSession): Promise<number> => {
  await cdp.send("HeapProfiler.collectGarbage");
  await cdp.send("HeapProfiler.collectGarbage");
  return (await cdp.send("Runtime.getHeapUsage")).usedSize;
};

const countElements = async (cdp: CDPSession, tag: string): Promise<number> => {
  const objectGroup = "heap-budget-survivors";
  try {
    const { result: proto } = await cdp.send("Runtime.evaluate", {
      expression: `customElements.get(${JSON.stringify(tag)}).prototype`,
      objectGroup,
    });
    assert(proto.objectId, `Missing ${tag} prototype`);
    const { objects } = await cdp.send("Runtime.queryObjects", {
      prototypeObjectId: proto.objectId,
      objectGroup,
    });
    const { result, exceptionDetails } = await cdp.send("Runtime.callFunctionOn", {
      objectId: objects.objectId,
      functionDeclaration: "function () { return this.length; }",
      returnByValue: true,
    });
    assert(!exceptionDetails && Number.isInteger(result.value), `Invalid ${tag} survivor count`);
    return result.value as number;
  } finally {
    await cdp.send("Runtime.releaseObjectGroup", { objectGroup });
  }
};

interface ProfileNode {
  callFrame: { url: string; lineNumber: number };
  selfSize: number;
  children?: ProfileNode[];
}

const scriptUrl = new URL("material.js", server.url).href;
const attributeEvent = (head: ProfileNode, count: number): number => {
  let library = 0;
  const walk = (node: ProfileNode, inherited: string | null): void => {
    const { url, lineNumber } = node.callFrame;
    const owner = url === scriptUrl ? sourceAt(lineNumber) : url ? null : inherited;
    if (owner) library += node.selfSize;
    for (const child of node.children ?? []) walk(child, owner);
  };
  walk(head, null);
  return library / count;
};

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

const withFreshPage = async <T>(
  mode: "factory" | "element",
  fn: (page: Page, cdp: CDPSession) => Promise<T>,
): Promise<T> => {
  const context = await launchChromium({
    headless: true,
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 1,
  });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    const cdp = await context.newCDPSession(page);
    await cdp.send("HeapProfiler.enable");
    await page.goto(new URL(mode, server.url).href);
    await page.waitForFunction(() => Boolean((window as unknown as { heapBench?: unknown }).heapBench));
    const res = await fn(page, cdp);
    assert.deepEqual(errors, [], `Browser errors in ${mode}`);
    return res;
  } finally {
    await context.close();
  }
};

interface WindowBench {
  heapBench: {
    mount(id: string, count: number, subscribed: boolean): Promise<number>;
    teardown(waitMs: number): Promise<void>;
    setupEvent(kind: string): Promise<void>;
  };
  _evRun(count: number): Promise<void>;
}

const failures: string[] = [];

try {
  // Part 1: Five components (idle live B/inst, factory subscription delta,
  // zero surviving element hosts, and repeated-cycle round2 - round1).
  for (const spec of COMPONENT_BUDGETS) {
    const n = smoke ? 20 : spec.n;
    const warmup = smoke ? 5 : Math.min(200, Math.max(20, Math.floor(n / 5)));

    const facIdleLive: number[] = [];
    const facSubLive: number[] = [];
    const elIdleLive: number[] = [];
    const facR2R1: number[] = [];
    const elR2R1: number[] = [];
    let maxSurv = 0;

    for (let trial = 1; trial <= trials; trial++) {
      // Factory idle + repeated cycle (round1 -> round2)
      await withFreshPage("factory", async (page, cdp) => {
        await page.evaluate(
          ([id, cnt]) => (window as unknown as WindowBench).heapBench.mount(id, cnt, false),
          [spec.id, warmup] as const,
        );
        await page.evaluate((ms) => (window as unknown as WindowBench).heapBench.teardown(ms), teardownWaitMs);
        const before = await gc(cdp);
        await page.evaluate(
          ([id, cnt]) => (window as unknown as WindowBench).heapBench.mount(id, cnt, false),
          [spec.id, n] as const,
        );
        const mounted = await gc(cdp);
        facIdleLive.push((mounted - before) / n);
        await page.evaluate((ms) => (window as unknown as WindowBench).heapBench.teardown(ms), teardownWaitMs);
        const r1 = await gc(cdp);
        await page.evaluate(
          ([id, cnt]) => (window as unknown as WindowBench).heapBench.mount(id, cnt, false),
          [spec.id, n] as const,
        );
        await page.evaluate((ms) => (window as unknown as WindowBench).heapBench.teardown(ms), teardownWaitMs);
        const r2 = await gc(cdp);
        facR2R1.push(r2 - r1);
      });

      // Factory subscribed (live only)
      await withFreshPage("factory", async (page, cdp) => {
        await page.evaluate(
          ([id, cnt]) => (window as unknown as WindowBench).heapBench.mount(id, cnt, true),
          [spec.id, warmup] as const,
        );
        await page.evaluate((ms) => (window as unknown as WindowBench).heapBench.teardown(ms), teardownWaitMs);
        const before = await gc(cdp);
        await page.evaluate(
          ([id, cnt]) => (window as unknown as WindowBench).heapBench.mount(id, cnt, true),
          [spec.id, n] as const,
        );
        const mounted = await gc(cdp);
        facSubLive.push((mounted - before) / n);
      });

      // Element idle + repeated cycle (round1 -> round2) + surviving host count
      await withFreshPage("element", async (page, cdp) => {
        await page.evaluate(
          ([id, cnt]) => (window as unknown as WindowBench).heapBench.mount(id, cnt, false),
          [spec.id, warmup] as const,
        );
        await page.evaluate((ms) => (window as unknown as WindowBench).heapBench.teardown(ms), teardownWaitMs);
        const before = await gc(cdp);
        await page.evaluate(
          ([id, cnt]) => (window as unknown as WindowBench).heapBench.mount(id, cnt, false),
          [spec.id, n] as const,
        );
        const mounted = await gc(cdp);
        elIdleLive.push((mounted - before) / n);
        await page.evaluate((ms) => (window as unknown as WindowBench).heapBench.teardown(ms), teardownWaitMs);
        const r1 = await gc(cdp);
        await page.evaluate(
          ([id, cnt]) => (window as unknown as WindowBench).heapBench.mount(id, cnt, false),
          [spec.id, n] as const,
        );
        await page.evaluate((ms) => (window as unknown as WindowBench).heapBench.teardown(ms), teardownWaitMs);
        const r2 = await gc(cdp);
        elR2R1.push(r2 - r1);
        const surv = await countElements(cdp, spec.tag);
        if (surv > maxSurv) maxSurv = surv;
      });
    }

    const medFacIdle = median(facIdleLive);
    const medFacSub = median(facSubLive);
    const medElIdle = median(elIdleLive);
    const medFacR2R1 = median(facR2R1);
    const medElR2R1 = median(elR2R1);
    const facSubDelta = medFacSub - medFacIdle;

    console.log(
      `[instance] ${spec.id.padEnd(10)} n=${String(n).padStart(4)} ` +
        `fac=${medFacIdle.toFixed(1)}/${spec.factoryIdleMaxB} ` +
        `el=${medElIdle.toFixed(1)}/${spec.elementIdleMaxB} ` +
        `facSubΔ=${facSubDelta.toFixed(1)}/${FACTORY_SUB_DELTA_MAX_B} ` +
        `r2-r1(F/E)=${medFacR2R1}/${medElR2R1} surv=${maxSurv}`,
    );

    if (!smoke && !reportOnly) {
      if (medFacIdle > spec.factoryIdleMaxB) {
        failures.push(`${spec.id} factory idle ${medFacIdle.toFixed(1)} B > ${spec.factoryIdleMaxB} B`);
      }
      if (medElIdle > spec.elementIdleMaxB) {
        failures.push(`${spec.id} element idle ${medElIdle.toFixed(1)} B > ${spec.elementIdleMaxB} B`);
      }
      if (facSubDelta > FACTORY_SUB_DELTA_MAX_B) {
        failures.push(`${spec.id} factory sub-idle ${facSubDelta.toFixed(1)} B > ${FACTORY_SUB_DELTA_MAX_B} B`);
      }
      if (maxSurv !== 0) {
        failures.push(`${spec.id} surviving elements ${maxSurv} !== 0`);
      }
      if (spec.factoryR2R1MaxB !== null && medFacR2R1 > spec.factoryR2R1MaxB) {
        failures.push(`${spec.id} factory r2-r1 ${medFacR2R1} B > ${spec.factoryR2R1MaxB} B`);
      }
      if (spec.elementR2R1MaxB !== null && medElR2R1 > spec.elementR2R1MaxB) {
        failures.push(`${spec.id} element r2-r1 ${medElR2R1} B > ${spec.elementR2R1MaxB} B`);
      }
    } else if (maxSurv !== 0) {
      failures.push(`${spec.id} surviving elements ${maxSurv} !== 0`);
    }
  }

  // Part 2: Per-event steady-state allocation budgets (carousel scroll deferred).
  for (const ev of EVENT_BUDGETS) {
    const count = smoke ? 20 : ev.count;
    const vals: number[] = [];
    for (let trial = 1; trial <= trials; trial++) {
      await withFreshPage("factory", async (page, cdp) => {
        await page.evaluate((kind) => (window as unknown as WindowBench).heapBench.setupEvent(kind), ev.kind);
        await cdp.send("HeapProfiler.collectGarbage");
        await cdp.send("HeapProfiler.startSampling", {
          samplingInterval: 32,
          includeObjectsCollectedByMajorGC: true,
          includeObjectsCollectedByMinorGC: true,
        });
        await page.evaluate((cnt) => (window as unknown as WindowBench)._evRun(cnt), count);
        const { profile } = await cdp.send("HeapProfiler.stopSampling");
        vals.push(attributeEvent(profile.head as ProfileNode, count));
      });
    }
    const medEv = median(vals);
    console.log(`[event]    ${ev.kind.padEnd(13)} n=${String(count).padStart(4)} ${medEv.toFixed(1)}/${ev.maxBytesPerEvent} B/ev`);
    if (!smoke && !reportOnly && medEv > ev.maxBytesPerEvent) {
      failures.push(`${ev.kind} ${medEv.toFixed(1)} B/ev > ${ev.maxBytesPerEvent} B/ev`);
    }
  }

  assert.deepEqual(failures, [], `Heap budget violations:\n${failures.join("\n")}`);
  console.log("Heap budgets check passed.");
} finally {
  server.stop(true);
}
