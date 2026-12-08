#!/usr/bin/env bun
// scripts/check-button-group-lazy-press.ts
/**
 * A cold lazy press-motion chunk must not change what a press looks like.
 *
 * The button-group entry chunk loads press-motion dynamically (#1130). The
 * static-import base and the lazy build are bundled from the same checkout —
 * the base with the button-group and press-motion sources of `next`, the lazy
 * one with this tree — mounted side by side, and pressed in the same task
 * with synthetic pointers while the chunk response is deliberately held.
 *
 * There is no fallback animation: a press that beats the load is held, and
 * when the chunk lands the real motion joins the static timeline from the
 * press's first rendering frame. Measured frame by frame, in Chromium and
 * WebKit, at CSS zoom 1 and 0.8, normal and reduced motion:
 *
 * 1. warm chunk: every frame of press and release equals the base's;
 * 2. chunk held to mid-press: the lazy group rests at neutral until the chunk
 *    lands, then equals the base at every frame from its first moved one —
 *    the catch-up frame included — through the release;
 * 3. released while still held: the lazy group never leaves neutral, and the
 *    late chunk starts no motion.
 *
 * The group width never moves in any case.
 *
 *   bun run scripts/check-button-group-lazy-press.ts
 *   bun run scripts/check-button-group-lazy-press.ts --scenario=held
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

import * as sass from "sass";
import { webkit, type BrowserContext, type Page } from "playwright";

import { launchChromium } from "./browser-profile";
import { directionArmsPrelude, sassOptions } from "./build-styles";

const repoRoot = resolve(import.meta.dir, "..");
const groupFolder = resolve(repoRoot, "src/components/button-group");

const atNext = (file: string): string =>
  execFileSync("git", ["show", `origin/next:src/components/button-group/${file}`], { encoding: "utf8" });

// The static-import base: the `next` sources of exactly the two files this
// change touches, resolved against this checkout's identical remaining graph.
const nextButtonGroup = atNext("button-group.ts");
const nextPressMotion = atNext("press-motion.ts");

const build = async (name: string, base: boolean): Promise<{ entry: string; chunks: Map<string, string> }> => {
  const entryName = `${name}-entry.ts`;
  const entryFilter = new RegExp(`${entryName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
  const bundle = await Bun.build({
    entrypoints: [entryName],
    target: "browser",
    format: "esm",
    splitting: true,
    plugins: [
      {
        name: `${name}-virtual-entry`,
        setup(builder) {
          builder.onResolve({ filter: new RegExp(`^${entryName}$`) }, () => ({
            path: resolve(repoRoot, entryName),
          }));
          builder.onLoad({ filter: entryFilter }, () => ({
            contents: `import { createButtonGroup } from ${JSON.stringify(groupFolder)};\nwindow.__bg = window.__bg ?? {};\nwindow.__bg.${name} = createButtonGroup;\n`,
            loader: "ts",
          }));
          if (!base) return;
          builder.onLoad({ filter: /components\/button-group\/button-group\.ts$/ }, (args) =>
            args.path === resolve(groupFolder, "button-group.ts")
              ? { contents: nextButtonGroup, loader: "ts" }
              : undefined);
          builder.onLoad({ filter: /components\/button-group\/press-motion\.ts$/ }, (args) =>
            args.path === resolve(groupFolder, "press-motion.ts")
              ? { contents: nextPressMotion, loader: "ts" }
              : undefined);
        },
      },
    ],
  });
  assert(bundle.success, String(bundle.logs));
  const entry = bundle.outputs.find(output => output.kind === "entry-point");
  assert(entry, `no entry output for ${name}`);
  const chunks = new Map<string, string>();
  for (const output of bundle.outputs) {
    if (output.kind === "chunk") chunks.set(output.path.replace(/^.*\//, ""), await output.text());
  }
  return { entry: await entry.text(), chunks };
};

const baseBuild = await build("base", true);
const lazyBuild = await build("lazy", false);
// Splitting shares more than press-motion: only the chunk that carries the
// pressing class is the held one; the rest load at once.
const heldChunks = [...lazyBuild.chunks].filter(([, text]) => text.includes("button-group--pressing"));
assert.equal(heldChunks.length, 1, `expected one press-motion chunk, found ${heldChunks.length}`);
const heldChunk = heldChunks[0]![0];

const css = sass.compileString(directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()), sassOptions()).css;

// The gate holds the chunk response: a press can land while it is closed.
let gateOpen: Promise<void> = Promise.resolve();
let openGate: () => void = () => {};
const holdGate = (): void => {
  gateOpen = new Promise(resolve => { openGate = resolve; });
};

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/") {
      return new Response(
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${css.replaceAll("\u0000", "\\u0000")}</style></head>` +
        `<body><div id="base-scene"></div><div id="lazy-scene"></div>` +
        `<script type="module" src="/base.js"></script><script type="module" src="/lazy.js"></script></body></html>`,
        { headers: { "Content-Type": "text/html" } },
      );
    }
    if (path === "/base.js") return new Response(baseBuild.entry, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/lazy.js") return new Response(lazyBuild.entry, { headers: { "Content-Type": "text/javascript" } });
    const chunkName = path.replace(/^\//, "");
    const chunk = lazyBuild.chunks.get(chunkName) ?? baseBuild.chunks.get(chunkName);
    if (chunk !== undefined) {
      if (chunkName === heldChunk) await gateOpen;
      return new Response(chunk, { headers: { "Content-Type": "text/javascript" } });
    }
    return new Response("not found", { status: 404 });
  },
});
const origin = `http://127.0.0.1:${server.port}`;

type Frame = { t: number; base: number[]; lazy: number[] };

const LABELS = ["Categorisation and filters", "Show related products", "Accessibility and more"];

const mountGroups = (page: Page, zoom: number) => page.evaluate(
  ({ labels, zoom }) => {
    const w = window as unknown as { __bg: { base: (c: object) => { element: HTMLElement }; lazy: (c: object) => { element: HTMLElement } } };
    for (const [id, create] of [["base-scene", w.__bg.base], ["lazy-scene", w.__bg.lazy]] as const) {
      const scene = document.getElementById(id)!;
      scene.style.cssText = `zoom: ${zoom}; margin: 16px;`;
      const group = create({ kind: "standard", size: "m", buttons: labels.map((text: string) => ({ text })) }).element;
      group.id = `${id}-group`;
      scene.append(group);
    }
    window.__frames = [];
    const base = document.getElementById("base-scene-group")!;
    const lazy = document.getElementById("lazy-scene-group")!;
    const snap = (group: HTMLElement) => [
      group.getBoundingClientRect().width,
      ...[...group.querySelectorAll("button")].map(button => button.getBoundingClientRect().width),
    ];
    window.__record = true;
    const tick = (t: number) => {
      if (!window.__record) return;
      window.__frames.push({ t, base: snap(base), lazy: snap(lazy) });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  },
  { labels: LABELS, zoom },
);

// Both groups take the pointer in the same task: a task boundary can fall on
// a different rendering frame and put one side a frame behind the other.
const pointer = (page: Page, phase: "pointerdown" | "pointerup") => page.evaluate(
  ({ phase }) => {
    for (const id of ["base-scene", "lazy-scene"]) {
      const group = document.getElementById(`${id}-group`)!;
      const button = group.querySelectorAll("button")[1]!;
      button.dispatchEvent(new PointerEvent(phase, { button: 0, pointerId: 7, bubbles: true, cancelable: true, isPrimary: true }));
    }
  },
  { phase },
);

const frames = async (page: Page): Promise<Frame[]> => page.evaluate(async () => {
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  window.__record = false;
  return window.__frames;
});

const warmTheChunk = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    const w = window as unknown as { __bg: { lazy: (c: object) => { element: HTMLElement } } };
    const scene = document.getElementById("lazy-scene")!;
    const group = w.__bg.lazy({ kind: "standard", size: "m", buttons: [{ text: "Warm" }, { text: "up" }, { text: "group" }] }).element;
    group.id = "warm-group";
    scene.append(group);
    const neutral = group.querySelectorAll("button")[1]!.getBoundingClientRect().width;
    group.querySelectorAll("button")[1]!.dispatchEvent(new PointerEvent("pointerdown", { button: 0, pointerId: 9, bubbles: true, cancelable: true, isPrimary: true }));
    (window as unknown as { __warmNeutral: number }).__warmNeutral = neutral;
  });
  await page.waitForFunction(() => {
    const group = document.getElementById("warm-group")!;
    const pressed = group.querySelectorAll("button")[1]!;
    const neutral = (window as unknown as { __warmNeutral: number }).__warmNeutral;
    return pressed.getBoundingClientRect().width > neutral + 1;
  }, undefined, { timeout: 4000 });
  await page.evaluate(() => {
    const group = document.getElementById("warm-group")!;
    document.dispatchEvent(new PointerEvent("pointerup", { button: 0, pointerId: 9, bubbles: true }));
    group.remove();
  });
  await page.waitForTimeout(600);
};

const WIDTHS = ["group", "first", "pressed", "last"];
const TOLERANCE = 0.5;

const assertStableGroup = (caseName: string, recorded: Frame[]): void => {
  for (const frame of recorded) {
    for (const side of ["base", "lazy"] as const) {
      assert.ok(
        Math.abs(frame[side][0]! - recorded[0]![side][0]!) <= TOLERANCE,
        `${caseName}: the ${side} group width moved during the gesture (${recorded[0]![side][0]!} → ${frame[side][0]!})`,
      );
    }
  }
};

const assertSameFrame = (caseName: string, recorded: Frame[], from: number): void => {
  for (let f = from; f < recorded.length; f++) {
    for (let i = 1; i < 4; i++) {
      const base = recorded[f]!.base[i]!;
      const lazy = recorded[f]!.lazy[i]!;
      assert.ok(
        Math.abs(base - lazy) <= TOLERANCE,
        `${caseName}: frame ${f} (${(recorded[f]!.t - recorded[0]!.t).toFixed(1)} ms) ${WIDTHS[i]} width — base ${base.toFixed(2)} px, lazy ${lazy.toFixed(2)} px`,
      );
    }
  }
};

const scenarioWarm = async (page: Page, zoom: number, reduced: boolean, caseName: string): Promise<void> => {
  await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
  await mountGroups(page, zoom);
  await warmTheChunk(page);
  await pointer(page, "pointerdown");
  await page.waitForTimeout(250);
  await pointer(page, "pointerup");
  await page.waitForTimeout(700);
  const recorded = await frames(page);
  const moved = recorded.some(frame => Math.abs(frame.base[2]! - recorded[0]!.base[2]!) > 1);
  assert.ok(moved, `${caseName}: the base press never moved; the case proves nothing`);
  assertStableGroup(caseName, recorded);
  assertSameFrame(caseName, recorded, 0);
};

const scenarioHeldToMidPress = async (page: Page, zoom: number, reduced: boolean, caseName: string): Promise<void> => {
  await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
  holdGate();
  await mountGroups(page, zoom);
  await page.waitForTimeout(50);
  await pointer(page, "pointerdown");
  await page.waitForTimeout(80);
  openGate();
  await page.waitForTimeout(170);
  await pointer(page, "pointerup");
  await page.waitForTimeout(700);
  const recorded = await frames(page);
  const neutral = recorded[0]!.lazy;
  const moved = recorded.some(frame => Math.abs(frame.base[2]! - recorded[0]!.base[2]!) > 1);
  assert.ok(moved, `${caseName}: the base press never moved; the case proves nothing`);
  const arrival = recorded.findIndex(frame => Math.abs(frame.lazy[2]! - neutral[2]!) > 0.1);
  assert.ok(arrival > 0, `${caseName}: the lazy group never joined the press`);
  for (let f = 0; f < arrival; f++) {
    for (let i = 1; i < 4; i++) {
      assert.ok(
        Math.abs(recorded[f]!.lazy[i]! - neutral[i]!) <= TOLERANCE,
        `${caseName}: the held group moved before the chunk landed (frame ${f}, ${WIDTHS[i]} ${neutral[i]!} → ${recorded[f]!.lazy[i]!})`,
      );
    }
  }
  assertStableGroup(caseName, recorded);
  assertSameFrame(caseName, recorded, arrival);
};

const scenarioReleasedWhileHeld = async (page: Page, zoom: number, reduced: boolean, caseName: string): Promise<void> => {
  await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
  holdGate();
  await mountGroups(page, zoom);
  await page.waitForTimeout(50);
  await pointer(page, "pointerdown");
  await page.waitForTimeout(250);
  await pointer(page, "pointerup");
  await page.waitForTimeout(150);
  openGate();
  await page.waitForTimeout(700);
  const recorded = await frames(page);
  const neutral = recorded[0]!.lazy;
  const moved = recorded.some(frame => Math.abs(frame.base[2]! - recorded[0]!.base[2]!) > 1);
  assert.ok(moved, `${caseName}: the base press never moved; the case proves nothing`);
  assertStableGroup(caseName, recorded);
  for (let f = 0; f < recorded.length; f++) {
    for (let i = 1; i < 4; i++) {
      assert.ok(
        Math.abs(recorded[f]!.lazy[i]! - neutral[i]!) <= TOLERANCE,
        `${caseName}: the lazy group left neutral with the press released before the chunk landed (frame ${f}, ${WIDTHS[i]} ${neutral[i]!} → ${recorded[f]!.lazy[i]!})`,
      );
    }
  }
};

const runCase = async (page: Page, scenario: string, zoom: number, reduced: boolean): Promise<void> => {
  const caseName = `${scenario}, zoom ${zoom}, ${reduced ? "reduced" : "normal"} motion`;
  await page.goto(origin, { waitUntil: "load" });
  await page.waitForFunction(() => {
    const w = window as unknown as { __bg?: { base?: unknown; lazy?: unknown } };
    return Boolean(w.__bg?.base && w.__bg?.lazy);
  }, undefined, { timeout: 8000 });
  if (scenario === "warm") await scenarioWarm(page, zoom, reduced, caseName);
  else if (scenario === "held") await scenarioHeldToMidPress(page, zoom, reduced, caseName);
  else await scenarioReleasedWhileHeld(page, zoom, reduced, caseName);
  await page.evaluate(() => {
    document.getElementById("base-scene")!.replaceChildren();
    document.getElementById("lazy-scene")!.replaceChildren();
  });
};

// One scenario can be run alone, so a base can be shown red for each proof
// without the first failure ending the run.
const scenarios = ["warm", "held", "released-held"] as const;
const askedScenario = process.argv.find(arg => arg.startsWith("--scenario="))?.slice("--scenario=".length);
if (askedScenario !== undefined && !(scenarios as readonly string[]).includes(askedScenario)) {
  throw new Error(`Unknown --scenario ${askedScenario}; use ${scenarios.join(", ")}`);
}
const selectedScenarios: readonly string[] = askedScenario === undefined ? scenarios : [askedScenario];
const askedZoom = process.argv.find(arg => arg.startsWith("--zoom="))?.slice("--zoom=".length);
if (askedZoom !== undefined && askedZoom !== "1" && askedZoom !== "0.8") throw new Error("Unknown --zoom; use 1 or 0.8");
const zooms: readonly number[] = askedZoom === undefined ? [1, 0.8] : [Number(askedZoom)];
const askedMotion = process.argv.includes("--reduced") ? true : process.argv.includes("--normal") ? false : undefined;
const motions: readonly boolean[] = askedMotion === undefined ? [false, true] : [askedMotion];

const run = async (context: BrowserContext, engine: string): Promise<void> => {
  const page = await context.newPage();
  page.on("pageerror", error => pageErrors.push(`${engine}: ${error.message}`));
  try {
    for (const reduced of motions) {
      for (const zoom of zooms) {
        for (const scenario of selectedScenarios) {
          await runCase(page, scenario, zoom, reduced);
          console.log(`${engine}: ${scenario} at zoom ${zoom}, ${reduced ? "reduced" : "normal"} motion matches the static base`);
        }
      }
    }
  } finally {
    await page.close();
  }
};

const pageErrors: string[] = [];
const chromium = await launchChromium({ headless: true });
try {
  await run(chromium, "chromium");
} finally {
  await chromium.close();
}

const fox = await webkit.launch({ headless: true });
try {
  await run(await fox.newContext(), "webkit");
} finally {
  await fox.close();
}

assert.deepEqual(pageErrors, [], `page errors during the check: ${pageErrors.join(" | ")}`);
server.stop(true);
console.log("Button group lazy press-motion check passed.");
