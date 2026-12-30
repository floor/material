// scripts/check-heap-budgets.ts
// Standalone per-instance and per-event heap budget check against the built
// package (`dist/`) in headless Chromium. Runs nightly first to observe CI
// variance before gating `src/` pull requests.
//
// Split heap gate rule:
// - JS data (objects, closures, contexts, arrays, Set/Map/WeakMap backing,
//   strings — everything non-native except code and metadata) keeps the
//   written gates: live idle ceilings, factory sub-idle <= +160 B of JS data
//   plus code, zero surviving element hosts, per-event steady-state caps, and
//   repeated-cycle r2 - r1 JS data <= 4,096 B.
// - Code + metadata (V8 InstructionStream, BytecodeArray, FeedbackVector,
//   TrustedByteArray, ScopeInfo, constant pool) is measured separately against
//   its bounded allowance (16 KiB default over base at peaks and 1k -> 10k
//   batches; the late 10k -> 50k gate tests sustained growth through the
//   second-lowest 10k increment and the median net growth, both against 1 KiB;
//   single-page r2 - r1 code tiering is bounded per component so CI runner
//   tier-up timing does not mask or false-fail JS data leaks).
//
// Hidden verification flag: `--batch-retention=code` makes the batch fixture
// retain one unique compiled function per mounted <m-button> (never set by
// the normal CI check). check-heap-budgets-retention.ts runs it and expects
// the batch code saturation gate to fail.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { batchCodeGate, secondLowestLateIncrement } from "./heap-batch-statistic";
import {
  FACTORY_SUB_DELTA_MAX_B, factorySubIdleDelta, factorySubIdleOverLimit, splitHeapBytes,
} from "./heap-subidle";
import { mkdir } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import type { CDPSession, Page } from "playwright";
import { launchChromium } from "./browser-profile";
import {
  applyIdleCeilingEdits, CEILING_BLIND_SPOT, commitIdleCeiling, heapWarmupCount, idleRowIsNamedNoisy,
  NOISY_IDLE_ROWS, readIdleCeilingRuns, reviewIdleCeiling,
} from "./heap-ceiling";
import {
  formatIdle, HEAP_CALCULATION, HEAP_COMMAND, HEAP_JSON, HEAP_MARKDOWN, idleMeasurement, renderHeapMarkdown,
  type HeapBudgetReport,
} from "./heap-budget-report";

const root = resolve(import.meta.dir, "..");
const distDir = join(root, "dist");
const smoke = process.argv.includes("--smoke");
const reportOnly = process.argv.includes("--report");
const retentionArg = process.argv.find((arg) => arg.startsWith("--batch-retention="));
assert(retentionArg === undefined || retentionArg === "--batch-retention=code", "--batch-retention accepts only code");
const batchRetention = retentionArg === "--batch-retention=code";
const trials = smoke ? 1 : 3;
const write = process.argv.includes("--write");
assert(!batchRetention || (!smoke && !reportOnly && !write), "--batch-retention=code cannot be combined with --smoke, --report or --write");
assert(!write || (!smoke && !reportOnly), "--write requires a full heap budget run");
const ceilingRunsArg = process.argv.find((arg) => arg.startsWith("--ceiling-runs="))?.slice("--ceiling-runs=".length);
const ceilingReason = process.argv.find((arg) => arg.startsWith("--ceiling-reason="))?.slice("--ceiling-reason=".length);
const ceilingRuns = ceilingRunsArg === undefined ? undefined : readIdleCeilingRuns(readFileSync(ceilingRunsArg, "utf8"));
const version = process.argv.find(arg => arg.startsWith("--version="))?.slice("--version=".length);
const output = process.argv.find(arg => arg.startsWith("--output-dir="))?.slice("--output-dir=".length);
assert(write || (version === undefined && output === undefined), "Report options require --write");
const report: HeapBudgetReport | undefined = write ? {
  version: version ?? (await Bun.file(join(root, "package.json")).json()).version,
  measured: {
    commit: (await Bun.file(join(distDir, "tokens/catalogue.json")).json() as { sourceCommit: string }).sourceCommit,
    date: new Date().toISOString().slice(0, 10),
  },
  method: { browser: "", trials, calculation: HEAP_CALCULATION, statistic: "median", command: HEAP_COMMAND },
  components: [],
} : undefined;
if (report) {
  assert.match(report.version, /^\d+\.\d+\.\d+(?:-next\.\d+)?$/, "Expected a report version");
  assert.match(report.measured.commit, /^[a-f\d]{40}$/, "The built catalogue must record the measured commit");
}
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
  readonly factoryR2R1DataMaxB: number;
  readonly elementR2R1DataMaxB: number;
  readonly factoryR2R1CodeMaxB: number | null;
  readonly elementR2R1CodeMaxB: number | null;
}

// Five leading components from the memory specification:
// textField, carousel, button, switch, checkbox.
// Live idle ceilings = ceil(max of 5 gate runs + max(150 B, 2% of that max)).
// The reading compared with a ceiling stays the median of 3 trials. A ceiling
// cannot see a loss under the margin plus swing, about 150-300 B per leaf.
// timepicker element and divider element stay noisy until that spread's cause
// is known. The warm-up count stays at most 200: 500 and 1,000 inflate the
// 200-instance checkbox reading. A 159 B gap against a report is that report
// harness at warm-up 20. One 56 B step in five runs at 1,000 instances is
// noise; the ceiling still uses the max.
// Repeated-cycle r2 - r1 JS data ceiling = 4,096 B (objects, closures,
// contexts, arrays, Set/WeakMap backing; excludes V8 code/metadata).
// Repeated-cycle r2 - r1 code+metadata ceiling = bounded allowance for V8
// tier-up between round 1 and round 2 (null = record-only on nightly until
// runner baseline is locked).
const COMPONENT_BUDGETS: readonly ComponentBudget[] = [
  {
    id: "textField",
    tag: "m-text-field",
    factory: 'M.createTextField({ label: "Name" })',
    html: '<m-text-field label="Name"></m-text-field>',
    event: "input",
    n: 1000,
    factoryIdleMaxB: 9875,
    elementIdleMaxB: 11579,
    factoryR2R1DataMaxB: 4096,
    elementR2R1DataMaxB: 4096,
    factoryR2R1CodeMaxB: 32768,
    elementR2R1CodeMaxB: 32768,
  },
  {
    id: "carousel",
    tag: "m-carousel",
    factory: 'M.createCarousel({ variant: "multi-browse", slides: [{ title: "S1" }, { title: "S2" }, { title: "S3" }] })',
    html: '<m-carousel variant="multi-browse"><m-carousel-item label="S1"></m-carousel-item><m-carousel-item label="S2"></m-carousel-item><m-carousel-item label="S3"></m-carousel-item></m-carousel>',
    event: "change",
    n: 200,
    factoryIdleMaxB: 13312,
    elementIdleMaxB: 14530,
    factoryR2R1DataMaxB: 4096,
    elementR2R1DataMaxB: 4096,
    factoryR2R1CodeMaxB: null,
    elementR2R1CodeMaxB: null,
  },
  {
    id: "button",
    tag: "m-button",
    factory: 'M.createButton({ text: "Save" })',
    html: "<m-button>Save</m-button>",
    event: "click",
    n: 1000,
    factoryIdleMaxB: 5217,
    elementIdleMaxB: 6250,
    factoryR2R1DataMaxB: 4096,
    elementR2R1DataMaxB: 4096,
    factoryR2R1CodeMaxB: 32768,
    elementR2R1CodeMaxB: 32768,
  },
  {
    id: "switch",
    tag: "m-switch",
    factory: 'M.createSwitch({ label: "Dark" })',
    html: "<m-switch>Dark</m-switch>",
    event: "change",
    n: 1000,
    factoryIdleMaxB: 5315,
    elementIdleMaxB: 6337,
    factoryR2R1DataMaxB: 4096,
    elementR2R1DataMaxB: 4096,
    factoryR2R1CodeMaxB: 32768,
    elementR2R1CodeMaxB: 32768,
  },
  {
    id: "checkbox",
    tag: "m-checkbox",
    factory: 'M.createCheckbox({ label: "Accept" })',
    html: "<m-checkbox>Accept</m-checkbox>",
    event: "change",
    n: 1000,
    factoryIdleMaxB: 4867,
    elementIdleMaxB: 5898,
    factoryR2R1DataMaxB: 4096,
    elementR2R1DataMaxB: 4096,
    factoryR2R1CodeMaxB: 32768,
    elementR2R1CodeMaxB: 32768,
  },
];

const BATCH_DATA_MAX_B = 4096;
// 1k -> 10k batch code+metadata allowance (16 KiB single-revision tier-up
// baseline + 16 KiB default allowance over base). The late 10k -> 50k gate
// requires both 4 * median_trials(second-lowest clamped 10k increment) <=
// 1024 B and median_trials(b50-b10 net codeTotal) <= 1024 B.
const BATCH_CODE_MAX_B = 32768;
const BATCH_CODE_SATURATION_MAX_B = 1024;
// Before the 1k baseline each page disposes this many hosts so V8 tier-up
// and concurrent compilation land before the measured saturation checkpoints.
// 70,000 mounts crosses the ~64 KiB/2^16 loop/bytecode tiering thresholds
// while keeping the next 2^17 threshold beyond the 50,000 measured span; GC
// runs every five pre-cycle batches to keep the extra work bounded.
const BATCH_PRECYCLE_COUNT = 70000;
const BATCH_PRECYCLE_GC_EVERY = 5;
const BATCH_PRECYCLE_SETTLE_MS = 1500;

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

const fixtureScript = (mode: "factory" | "element", checkShape: boolean): string =>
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
    ...(batchRetention ? [
      "const retainedCode = [];",
      "window.__retainedCode = retainedCode;",
      "let retainedIndex = 0;",
      "const retainCompiledCode = () => {",
      '  const fn = new Function("return " + retainedIndex++ + ";");',
      "  fn();",
      "  retainedCode.push(fn);",
      "};",
    ] : []),
    ...(checkShape ? [
      'const hasFast = new Function("object", "return %HasFastProperties(object)");',
      "const fastControl = { a: 1, b: 2, c: 3 };",
      "const dictionaryControl = { a: 1, b: 2, c: 3, d: 4 };",
      "delete dictionaryControl.b;",
    ] : []),
    "window.heapBench = {",
    ...(checkShape ? [
      "  shapeControls() {",
      "    return [hasFast(fastControl), hasFast(dictionaryControl)];",
      "  },",
    ] : []),
    "  async mount(id, count, subscribed, retain = false) {",
    '    if (mounted.length) throw Error("Previous cohort is still mounted");',
    "    const spec = SPECS[id];",
    "    const make = MAKERS[id];",
    "    for (let i = 0; i < count; i++) {",
    '      const section = document.createElement("section");',
    "      bench.append(section);",
    ...(batchRetention ? ["      if (retain) retainCompiledCode();"] : []),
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
    ...(checkShape ? [
      '    if (id === "switch" || id === "button" || id === "textField") {',
      "      let fastCount = 0;",
      "      for (const item of mounted) if (hasFast(isFactory ? item : item.component)) fastCount++;",
      '      const shape = id + " " + (isFactory ? "factory" : "element") + " fast properties " + fastCount + "/" + mounted.length;',
      '      console.log("[shape] " + shape + (id === "textField" ? " (report only)" : ""));',
      '      if (id !== "textField" && fastCount !== mounted.length) throw Error(shape);',
      "    }",
    ] : []),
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
    const { pathname: path, search } = new URL(request.url);
    const shape = search === "?shape";
    if (path === "/material.js") {
      return new Response(bundle, { headers: { "Content-Type": "text/javascript" } });
    }
    for (const mode of ["factory", "element"] as const) {
      if (path === `/${mode}.css`) return new Response(styles[mode], { headers: { "Content-Type": "text/css" } });
      if (path === `/${mode}.js`) return new Response(fixtureScript(mode, shape), { headers: { "Content-Type": "text/javascript" } });
      if (path === `/${mode}`) {
        return new Response(
          `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/${mode}.css">` +
            `<style>#bench{display:flex;flex-wrap:wrap}#bench>section{width:280px;min-height:48px}</style>` +
            `<div id="bench"></div><script type="module" src="/${mode}.js${shape ? "?shape" : ""}"></script>`,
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

interface RawHeapSnapshot {
  snapshot: {
    meta: {
      node_fields: string[];
      node_types: (string | string[])[];
    };
  };
  nodes: number[];
  strings: string[];
}

interface SnapshotSplit {
  jsDataBytes: number;
  codeBytes: number;
}

const takeSnapshot = async (cdp: CDPSession): Promise<string> => {
  const chunks: string[] = [];
  const onChunk = (params: { chunk: string }): void => {
    chunks.push(params.chunk);
  };
  cdp.on("HeapProfiler.addHeapSnapshotChunk", onChunk);
  try {
    await cdp.send("HeapProfiler.takeHeapSnapshot", { reportProgress: false });
  } finally {
    cdp.off("HeapProfiler.addHeapSnapshotChunk", onChunk);
  }
  return chunks.join("");
};

// Split non-native, non-synthetic V8 heap nodes into:
// - jsDataBytes: objects, closures, system / Context*, arrays, Set/Map/WeakMap
//   backing, strings — everything except V8 code and internal metadata.
// - codeBytes: type === "code", "(constant pool)", and "system / *" metadata
//   (excluding "system / Context*" which holds JS closure scopes).
const summarizeSnapshot = (raw: string): SnapshotSplit => {
  const parsed = JSON.parse(raw) as RawHeapSnapshot;
  const nodeFields = parsed.snapshot.meta.node_fields;
  const stride = nodeFields.length;
  const typeIdx = nodeFields.indexOf("type");
  const nameIdx = nodeFields.indexOf("name");
  const selfSizeIdx = nodeFields.indexOf("self_size");
  const typeNames = parsed.snapshot.meta.node_types[typeIdx] as string[];
  const { nodes, strings } = parsed;

  let jsDataBytes = 0;
  let codeBytes = 0;

  for (let i = 0; i < nodes.length; i += stride) {
    const selfSize = nodes[i + selfSizeIdx];
    if (selfSize === 0) continue;
    const type = typeNames[nodes[i + typeIdx]];
    if (type === "native" || type === "synthetic") continue;
    const name = strings[nodes[i + nameIdx]];
    const isCodeOrMeta =
      type === "code" ||
      name === "(constant pool)" ||
      (name.startsWith("system / ") && !name.startsWith("system / Context"));
    if (isCodeOrMeta) {
      codeBytes += selfSize;
    } else {
      jsDataBytes += selfSize;
    }
  }

  return { jsDataBytes, codeBytes };
};

const gcAndSplit = async (cdp: CDPSession): Promise<{ cdpBytes: number; split: SnapshotSplit }> => {
  const cdpBytes = await gc(cdp);
  const split = summarizeSnapshot(await takeSnapshot(cdp));
  return { cdpBytes, split };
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
  checkShape = false,
  extraArgs: readonly string[] = [],
): Promise<T> => {
  const args = [...(checkShape ? ["--js-flags=--allow-natives-syntax"] : []), ...extraArgs];
  const context = await launchChromium({
    headless: true,
    ...(args.length ? { args } : {}),
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 1,
  });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    if (checkShape) {
      page.on("console", (message) => {
        if (message.text().startsWith("[shape] ")) console.log(message.text());
      });
    }
    const cdp = await context.newCDPSession(page);
    await cdp.send("HeapProfiler.enable");
    await page.goto(new URL(checkShape ? `${mode}?shape` : mode, server.url).href);
    if (checkShape) {
      assert.deepEqual(errors, [], `Browser setup errors in ${mode}`);
      const controls = await page.evaluate(() => (window as unknown as WindowBench).heapBench.shapeControls());
      assert.equal(controls[0], true, "Three-key literal must have fast properties");
      assert.equal(controls[1], false, "Deleting a middle key must leave dictionary properties");
    } else {
      await page.waitForFunction(() => Boolean((window as unknown as { heapBench?: unknown }).heapBench));
    }
    const res = await fn(page, cdp);
    assert.deepEqual(errors, [], `Browser errors in ${mode}`);
    return res;
  } finally {
    await context.close();
  }
};

interface WindowBench {
  heapBench: {
    shapeControls(): [boolean, boolean];
    mount(id: string, count: number, subscribed: boolean, retain?: boolean): Promise<number>;
    teardown(waitMs: number): Promise<void>;
    setupEvent(kind: string): Promise<void>;
  };
  _evRun(count: number): Promise<void>;
}

const failures: string[] = [];
const ceilingEdits: { id: string; kind: "factory" | "element"; ceiling: number }[] = [];

try {
  console.log(`[ceiling] noisy until the cause is known: ${NOISY_IDLE_ROWS.map((row) => `${row.id} ${row.kind}`).join(", ")}`);
  console.log(`[ceiling] ${CEILING_BLIND_SPOT}`);
  console.log("[sub-idle] factory sub-idle is subscribed minus idle, JS data plus code");
  // Part 1: Five components (idle live B/inst, factory subscription delta,
  // zero surviving element hosts, and repeated-cycle round2 - round1).
  for (const spec of COMPONENT_BUDGETS) {
    const n = smoke ? 20 : spec.n;
    // The text field keeps its live DOM accessor and remains report-only.
    const checkShape = ["switch", "button", "textField"].includes(spec.id);
    const warmup = heapWarmupCount(n, smoke);

    const facIdleLive: number[] = [];
    const facIdleSplit: number[] = [];
    const facSubSplit: number[] = [];
    const elIdleLive: number[] = [];
    const facR2R1Cdp: number[] = [];
    const facR2R1Data: number[] = [];
    const facR2R1Code: number[] = [];
    const elR2R1Cdp: number[] = [];
    const elR2R1Data: number[] = [];
    const elR2R1Code: number[] = [];
    let maxSurv = 0;

    for (let trial = 1; trial <= trials; trial++) {
      // Factory idle + repeated cycle (round1 -> round2)
      await withFreshPage("factory", async (page, cdp) => {
        if (report && !report.method.browser) report.method.browser = (await cdp.send("Browser.getVersion")).product;
        await page.evaluate(
          ([id, cnt]) => (window as unknown as WindowBench).heapBench.mount(id, cnt, false),
          [spec.id, warmup] as const,
        );
        await page.evaluate((ms) => (window as unknown as WindowBench).heapBench.teardown(ms), teardownWaitMs);
        const before = await gcAndSplit(cdp);
        await page.evaluate(
          ([id, cnt]) => (window as unknown as WindowBench).heapBench.mount(id, cnt, false),
          [spec.id, n] as const,
        );
        const mounted = await gcAndSplit(cdp);
        facIdleLive.push((mounted.cdpBytes - before.cdpBytes) / n);
        facIdleSplit.push((splitHeapBytes(mounted.split) - splitHeapBytes(before.split)) / n);
        await page.evaluate((ms) => (window as unknown as WindowBench).heapBench.teardown(ms), teardownWaitMs);
        const r1 = await gcAndSplit(cdp);
        await page.evaluate(
          ([id, cnt]) => (window as unknown as WindowBench).heapBench.mount(id, cnt, false),
          [spec.id, n] as const,
        );
        await page.evaluate((ms) => (window as unknown as WindowBench).heapBench.teardown(ms), teardownWaitMs);
        const r2 = await gcAndSplit(cdp);
        facR2R1Cdp.push(r2.cdpBytes - r1.cdpBytes);
        facR2R1Data.push(r2.split.jsDataBytes - r1.split.jsDataBytes);
        facR2R1Code.push(r2.split.codeBytes - r1.split.codeBytes);
      }, checkShape);

      // Factory subscribed (live only)
      await withFreshPage("factory", async (page, cdp) => {
        await page.evaluate(
          ([id, cnt]) => (window as unknown as WindowBench).heapBench.mount(id, cnt, true),
          [spec.id, warmup] as const,
        );
        await page.evaluate((ms) => (window as unknown as WindowBench).heapBench.teardown(ms), teardownWaitMs);
        const before = await gcAndSplit(cdp);
        await page.evaluate(
          ([id, cnt]) => (window as unknown as WindowBench).heapBench.mount(id, cnt, true),
          [spec.id, n] as const,
        );
        const mounted = await gcAndSplit(cdp);
        facSubSplit.push((splitHeapBytes(mounted.split) - splitHeapBytes(before.split)) / n);
      }, checkShape);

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
        const r1 = await gcAndSplit(cdp);
        await page.evaluate(
          ([id, cnt]) => (window as unknown as WindowBench).heapBench.mount(id, cnt, false),
          [spec.id, n] as const,
        );
        await page.evaluate((ms) => (window as unknown as WindowBench).heapBench.teardown(ms), teardownWaitMs);
        const r2 = await gcAndSplit(cdp);
        elR2R1Cdp.push(r2.cdpBytes - r1.cdpBytes);
        elR2R1Data.push(r2.split.jsDataBytes - r1.split.jsDataBytes);
        elR2R1Code.push(r2.split.codeBytes - r1.split.codeBytes);
        const surv = await countElements(cdp, spec.tag);
        if (surv > maxSurv) maxSurv = surv;
      }, checkShape);
    }

    const medFacIdle = median(facIdleLive);
    const medElIdle = median(elIdleLive);
    const medFacR2R1Cdp = median(facR2R1Cdp);
    const medFacR2R1Data = median(facR2R1Data);
    const medFacR2R1Code = median(facR2R1Code);
    const medElR2R1Cdp = median(elR2R1Cdp);
    const medElR2R1Data = median(elR2R1Data);
    const medElR2R1Code = median(elR2R1Code);
    const facSubDelta = factorySubIdleDelta(facIdleSplit, facSubSplit);
    const ceilingOf = (kind: "factory" | "element", stored: number): number => {
      const runs = ceilingRuns?.find((row) => row.id === spec.id && row.kind === kind)?.runs;
      if (!runs) return stored;
      const review = reviewIdleCeiling(stored, runs, idleRowIsNamedNoisy(spec.id, kind));
      const committed = commitIdleCeiling(review, ceilingReason);
      console.log(
        `[ceiling] ${spec.id} ${kind} stored=${stored} max=${review.max} next=${review.next} ` +
          `${review.noisy ? "noisy" : review.action}${review.stale ? " stale" : ""}`,
      );
      if (committed.failure) {
        if (!smoke && !reportOnly) failures.push(`${spec.id} ${kind} ceiling: ${committed.failure}`);
        return stored;
      }
      if (committed.ceiling !== stored) {
        if (write) ceilingEdits.push({ id: spec.id, kind, ceiling: committed.ceiling });
        else if (!smoke && !reportOnly) failures.push(`${spec.id} ${kind} ceiling ${stored} must become ${committed.ceiling} in this edit`);
        return write ? committed.ceiling : stored;
      }
      return stored;
    };
    const factory = idleMeasurement(medFacIdle, ceilingOf("factory", spec.factoryIdleMaxB));
    const element = idleMeasurement(medElIdle, ceilingOf("element", spec.elementIdleMaxB));
    report?.components.push({ component: spec.id, instances: n, factory, element });

    console.log(
      `[instance] ${spec.id.padEnd(10)} n=${String(n).padStart(4)} ` +
        `fac=${formatIdle(factory)} el=${formatIdle(element)} ` +
        `facSubΔ=${facSubDelta.toFixed(1)}/${FACTORY_SUB_DELTA_MAX_B} data+code ` +
        `r2-r1[data(F/E)=${medFacR2R1Data}/${medElR2R1Data} ` +
        `code(F/E)=${medFacR2R1Code}/${medElR2R1Code} ` +
        `cdp(F/E)=${medFacR2R1Cdp}/${medElR2R1Cdp}] surv=${maxSurv}`,
    );

    if (!smoke && !reportOnly) {
      if (!factory.pass) {
        failures.push(`${spec.id} factory idle ${medFacIdle.toFixed(1)} B > ${spec.factoryIdleMaxB} B`);
      }
      if (!element.pass) {
        failures.push(`${spec.id} element idle ${medElIdle.toFixed(1)} B > ${spec.elementIdleMaxB} B`);
      }
      if (factorySubIdleOverLimit(facSubDelta)) {
        failures.push(`${spec.id} factory sub-idle ${facSubDelta.toFixed(1)} B of JS data plus code > ${FACTORY_SUB_DELTA_MAX_B} B`);
      }
      if (maxSurv !== 0) {
        failures.push(`${spec.id} surviving elements ${maxSurv} !== 0`);
      }
      if (medFacR2R1Data > spec.factoryR2R1DataMaxB) {
        failures.push(`${spec.id} factory r2-r1 data ${medFacR2R1Data} B > ${spec.factoryR2R1DataMaxB} B`);
      }
      if (medElR2R1Data > spec.elementR2R1DataMaxB) {
        failures.push(`${spec.id} element r2-r1 data ${medElR2R1Data} B > ${spec.elementR2R1DataMaxB} B`);
      }
      if (spec.factoryR2R1CodeMaxB !== null && medFacR2R1Code > spec.factoryR2R1CodeMaxB) {
        failures.push(`${spec.id} factory r2-r1 code ${medFacR2R1Code} B > ${spec.factoryR2R1CodeMaxB} B`);
      }
      if (spec.elementR2R1CodeMaxB !== null && medElR2R1Code > spec.elementR2R1CodeMaxB) {
        failures.push(`${spec.id} element r2-r1 code ${medElR2R1Code} B > ${spec.elementR2R1CodeMaxB} B`);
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

  // Part 3: Batch saturation gate (1,000 -> 10,000 -> 50,000 disposed <m-button>
  // hosts). Measures JS data against the written 4,096 B gate and V8
  // code+metadata against the bounded, saturating allowance (16 KiB default
  // growth by 10,000; saturating within 1 KiB between 10,000 and 50,000).
  // A pre-cycle disposes hosts before the 1k baseline so V8 tier-up and
  // concurrent compilation land before the measured checkpoints; the late
  // gate checks both the second-lowest clamped 10k increment (tolerant of one
  // flat interval and one tier-up spike) and the median net b50-b10 code
  // growth (a steady leak offset by code losses inside intervals still fails).
  const batchSize = smoke ? 20 : 1000;
  const batchCheckpoints = smoke
    ? { b1: 1, b10: 3, b20: 4, b30: 5, b40: 6, b50: 7 }
    : { b1: 1, b10: 10, b20: 20, b30: 30, b40: 40, b50: 50 };
  const batchB10Data: number[] = [];
  const batchB10Code: number[] = [];
  const batchB10Cdp: number[] = [];
  const batchB50Data: number[] = [];
  const batchB50Cdp: number[] = [];
  const batchLateIncrements: number[][] = [];
  let maxBatchSurv = 0;

  for (let trial = 1; trial <= trials; trial++) {
    await withFreshPage("element", async (page, cdp) => {
      await page.evaluate(
        ([id, cnt, retain]) => (window as unknown as WindowBench).heapBench.mount(id, cnt, false, retain),
        ["button", smoke ? 10 : 200, false] as const,
      );
      await page.evaluate((ms) => (window as unknown as WindowBench).heapBench.teardown(ms), teardownWaitMs);

      if (!smoke) {
        for (let batch = 1; batch <= BATCH_PRECYCLE_COUNT / batchSize; batch++) {
          await page.evaluate(
            ([id, cnt, retain]) => (window as unknown as WindowBench).heapBench.mount(id, cnt, false, retain),
            ["button", batchSize, false] as const,
          );
          await page.evaluate((ms) => (window as unknown as WindowBench).heapBench.teardown(ms), 0);
          if (batch % BATCH_PRECYCLE_GC_EVERY === 0 || batch === BATCH_PRECYCLE_COUNT / batchSize) {
            await gc(cdp);
          }
        }
      }
      if (!smoke && BATCH_PRECYCLE_SETTLE_MS > 0) {
        await page.evaluate(
          (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
          BATCH_PRECYCLE_SETTLE_MS,
        );
        await gc(cdp);
      }

      const snapshots: Partial<Record<"b1" | "b10" | "b20" | "b30" | "b40" | "b50", { cdpBytes: number; split: SnapshotSplit }>> = {};
      const checkpointAt = new Map<number, "b1" | "b10" | "b20" | "b30" | "b40" | "b50">([
        [batchCheckpoints.b1, "b1"],
        [batchCheckpoints.b10, "b10"],
        [batchCheckpoints.b20, "b20"],
        [batchCheckpoints.b30, "b30"],
        [batchCheckpoints.b40, "b40"],
        [batchCheckpoints.b50, "b50"],
      ]);

      for (let batch = 1; batch <= batchCheckpoints.b50; batch++) {
        await page.evaluate(
          ([id, cnt, retain]) => (window as unknown as WindowBench).heapBench.mount(id, cnt, false, retain),
          ["button", batchSize, batchRetention] as const,
        );
        const checkpoint = checkpointAt.get(batch);
        await page.evaluate(
          (ms) => (window as unknown as WindowBench).heapBench.teardown(ms),
          checkpoint ? teardownWaitMs : 0,
        );
        if (checkpoint) snapshots[checkpoint] = await gcAndSplit(cdp);
        else await gc(cdp);
      }

      const b1 = snapshots.b1 as { cdpBytes: number; split: SnapshotSplit };
      const b10 = snapshots.b10 as { cdpBytes: number; split: SnapshotSplit };
      const b20 = snapshots.b20 as { cdpBytes: number; split: SnapshotSplit };
      const b30 = snapshots.b30 as { cdpBytes: number; split: SnapshotSplit };
      const b40 = snapshots.b40 as { cdpBytes: number; split: SnapshotSplit };
      const b50 = snapshots.b50 as { cdpBytes: number; split: SnapshotSplit };

      const d20 = b20.split.codeBytes - b10.split.codeBytes;
      const d30 = b30.split.codeBytes - b20.split.codeBytes;
      const d40 = b40.split.codeBytes - b30.split.codeBytes;
      const d50 = b50.split.codeBytes - b40.split.codeBytes;

      batchB10Data.push(b10.split.jsDataBytes - b1.split.jsDataBytes);
      batchB10Code.push(b10.split.codeBytes - b1.split.codeBytes);
      batchB10Cdp.push(b10.cdpBytes - b1.cdpBytes);
      batchB50Data.push(b50.split.jsDataBytes - b10.split.jsDataBytes);
      batchB50Cdp.push(b50.cdpBytes - b10.cdpBytes);
      batchLateIncrements.push([d20, d30, d40, d50]);

      const surv = await countElements(cdp, "m-button");
      if (surv > maxBatchSurv) maxBatchSurv = surv;
      // Concurrent recompilation lets optimizing code land in arbitrary late
      // intervals depending on runner load; synchronous recompilation with
      // the long pre-cycle makes V8's code steps deterministic so the
      // second-lowest statistic reports baseline zero.
    }, false, ["--js-flags=--no-concurrent-recompilation"]);
  }

  const medB10Data = median(batchB10Data);
  const medB10Code = median(batchB10Code);
  const medB10Cdp = median(batchB10Cdp);
  const medB50Data = median(batchB50Data);
  const medB50Cdp = median(batchB50Cdp);
  const medD20 = median(batchLateIncrements.map((values) => values[0]!));
  const medD30 = median(batchLateIncrements.map((values) => values[1]!));
  const medD40 = median(batchLateIncrements.map((values) => values[2]!));
  const medD50 = median(batchLateIncrements.map((values) => values[3]!));
  const medB50Second = median(batchLateIncrements.map(secondLowestLateIncrement));
  // Second-lowest clamped late 10k code increment per trial, median across
  // trials and scaled to the 40k span, alongside the original median net
  // b50-b10 code growth. One flat interval and one tier-up spike are tolerated
  // by the saturation bound; a steady per-instance leak is caught by the net
  // bound even when V8 code losses offset retained bytes in the intervals.
  const codeGate = batchCodeGate(batchLateIncrements, BATCH_CODE_SATURATION_MAX_B);
  const medB50Code = codeGate.saturation;
  const medB50CodeTotal = codeGate.net;

  // Per-trial rows so the recorded evidence carries each trial's own four
  // late increments and second-lowest value (the [batch] row reports medians).
  batchLateIncrements.forEach((values, index) => {
    console.log(
      `[batch-trial] button trial=${index + 1} lateCode[d20=${values[0]} d30=${values[1]} d40=${values[2]} d50=${values[3]} second=${secondLowestLateIncrement(values)}]`,
    );
  });
  console.log(
    `[batch]    button     ${batchCheckpoints.b1 * batchSize}->${batchCheckpoints.b10 * batchSize}->${batchCheckpoints.b50 * batchSize} ` +
      `b10-b1[data=${medB10Data}/${BATCH_DATA_MAX_B} code=${medB10Code}/${BATCH_CODE_MAX_B} cdp=${medB10Cdp}] ` +
      `b50-b10[data=${medB50Data}/${BATCH_DATA_MAX_B} cdp=${medB50Cdp}] ` +
      `lateCode[d20=${medD20} d30=${medD30} d40=${medD40} d50=${medD50} second=${medB50Second} sat=${medB50Code}/${BATCH_CODE_SATURATION_MAX_B} net=${medB50CodeTotal}/${BATCH_CODE_SATURATION_MAX_B}] surv=${maxBatchSurv}`,
  );

  if (!smoke && !reportOnly) {
    if (medB10Data > BATCH_DATA_MAX_B) {
      failures.push(`batch 10k-1k data ${medB10Data} B > ${BATCH_DATA_MAX_B} B`);
    }
    if (medB50Data > BATCH_DATA_MAX_B) {
      failures.push(`batch 50k-10k data ${medB50Data} B > ${BATCH_DATA_MAX_B} B`);
    }
    if (medB10Code > BATCH_CODE_MAX_B) {
      failures.push(`batch 10k-1k code ${medB10Code} B > ${BATCH_CODE_MAX_B} B`);
    }
    if (medB50Code > BATCH_CODE_SATURATION_MAX_B) {
      failures.push(`batch 50k-10k code saturation ${medB50Code} B > ${BATCH_CODE_SATURATION_MAX_B} B`);
    }
    if (medB50CodeTotal > BATCH_CODE_SATURATION_MAX_B) {
      failures.push(`batch 50k-10k code net ${medB50CodeTotal} B > ${BATCH_CODE_SATURATION_MAX_B} B`);
    }
    if (maxBatchSurv !== 0) {
      failures.push(`batch surviving m-button elements ${maxBatchSurv} !== 0`);
    }
  } else if (maxBatchSurv !== 0) {
    failures.push(`batch surviving m-button elements ${maxBatchSurv} !== 0`);
  }

  if (write) {
    const source = read(join(root, "scripts/check-heap-budgets.ts"));
    const rewritten = applyIdleCeilingEdits(source, failures, ceilingEdits);
    if (rewritten !== undefined) await Bun.write(join(root, "scripts/check-heap-budgets.ts"), rewritten);
  }
  if (report) {
    const directory = output ? resolve(output) : root;
    await mkdir(directory, { recursive: true });
    await Bun.write(join(directory, HEAP_MARKDOWN), renderHeapMarkdown(report));
    await Bun.write(join(directory, HEAP_JSON), `${JSON.stringify(report, null, 2)}\n`);
  }
  assert.deepEqual(failures, [], `Heap budget violations:\n${failures.join("\n")}`);
  console.log("Heap budgets check passed.");
} finally {
  server.stop(true);
}
