// Run through scripts/check-ssr-upgrade.ts with --geometry or --preupgrade after a build.
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { webkit, type Browser, type Page } from "playwright";
import { elements } from "../../dist/elements/index.js";
import { renderElement } from "../../dist/ssr/index.js";
import { renderScaffold } from "material/components/scaffold/server";
import { launchChromium } from "../browser-profile";
import { THRESHOLD } from "../preupgrade-moves";
import { score, snapshot, type Snapshot } from "../preupgrade-score";
import { generalScaffoldCase, geometryCases, type GeometryCase } from "./ssr-upgrade-geometry-cases";
import { knownUpgradeFailures } from "./ssr-upgrade-known-failures";

const limit = 0.5;
const direction = process.argv.find((arg) => arg.startsWith("--dir="))?.slice("--dir=".length) ?? "ltr";
assert(direction === "ltr" || direction === "rtl", "--dir must be ltr or rtl");
const preupgrade = process.argv.includes("--preupgrade");
const sampleFirstFrame = !preupgrade || process.argv.includes("--first-frame");
const useKnownFailures = process.argv.includes("--known-failures");
assert(!useKnownFailures || sampleFirstFrame, "Known failures require the first-frame comparison");
const only = process.argv.find((arg) => arg.startsWith("--element="))?.slice("--element=".length);
const allCases = preupgrade ? geometryCases : [...geometryCases, generalScaffoldCase];
const cases = allCases.filter(({ element }) => !only || element === only);
const names = Object.values(elements).map(({ spec }) => spec.name);
const renderable = [...names, "scaffold", "segmented-button"];
assert.deepEqual([...new Set(geometryCases.map(({ element }) => element))].sort(), [...renderable].sort());
assert(cases.length, "No matching geometry fixtures");

const bundle = await Bun.build({
  entrypoints: ["scripts/fixtures/ssr-upgrade-geometry-client.ts"],
  target: "browser",
  format: "iife",
});
assert(bundle.success, String(bundle.logs));
const client = await bundle.outputs[0]!.text();

const attributes = (host: Element) => Object.fromEntries([...host.attributes].map(({ name, value }) => [name, value]));
const serverRender = ({ element, html, generalRenderer }: GeometryCase): string => {
  const document = parseHTML(`<html><body>${html}</body></html>`).document;
  const host = document.body.firstElementChild!;
  assert.equal(host.localName, `m-${element}`);
  if (element === "scaffold" && !generalRenderer) {
    const bar = host.querySelector("m-top-app-bar")!;
    const barMarkup = renderElement(bar.localName, attributes(bar), bar.innerHTML);
    bar.remove();
    return renderScaffold(attributes(host), host.innerHTML, { trustedChildren: barMarkup });
  }
  return renderElement(host.localName, attributes(host), host.innerHTML);
};

type Rendered = { fixture: GeometryCase; markup: string; error?: string };
const rendered: Rendered[] = cases.map((fixture) => {
  if (preupgrade) return { fixture, markup: fixture.html };
  try {
    return { fixture, markup: serverRender(fixture) };
  } catch (error) {
    // Preserve the actual server error. Authored HTML is used only for the
    // separate client probe so one bad tag cannot prevent all measurements.
    return { fixture, markup: fixture.html, error: error instanceof Error ? error.message : String(error) };
  }
});

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/upgrade.js") {
      return new Response(client, { headers: { "Content-Type": "application/javascript" } });
    }
    if (url.pathname === "/fixture-image.svg") {
      return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#758096"/></svg>', {
        headers: { "Content-Type": "image/svg+xml" },
      });
    }
    const styles: Record<string, string> = {
      "/base.css": preupgrade ? "dist/styles/base.css" : "dist/styles.css",
      "/preupgrade.css": "dist/elements/preupgrade.css",
      "/segments.css": "dist/styles/segmented-button.css",
    };
    if (styles[url.pathname]) {
      return new Response(Bun.file(styles[url.pathname]), { headers: { "Content-Type": "text/css" } });
    }
    const item = rendered[Number(url.searchParams.get("case"))];
    if (!item) return new Response("No fixture", { status: 404 });
    // The opt-in sheet supplies the segmented-button rules in both modes.
    const extra = item.fixture.element === "segmented-button"
      ? '<link rel="stylesheet" href="/segments.css">' : "";
    const width = item.fixture.element === "scaffold" ? 1024 : 760;
    const markup = url.searchParams.has("client-only") ? item.fixture.html : item.markup;
    const anchor = item.fixture.anchor ? '<button id="fixture-anchor">Edit actions</button>' : "";
    const stage = preupgrade
      ? 'body{margin:0;min-height:0}#stage{width:360px}#subject{display:contents}#fixture-anchor{display:block}'
      : `body{margin:0}#stage{box-sizing:border-box;width:min(${width}px,100%);padding:32px}#fixture-anchor{display:block}`;
    const siblings = preupgrade
      ? '<span id="after-subject">Next</span><div id="after-block">Following text</div>'
      : '<p id="after-subject">Following content</p>';
    return new Response(`<!doctype html><html lang="en" dir="${direction}" data-theme="baseline"><head>
<meta charset="utf-8"><link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/preupgrade.css">${extra}
<style>${stage}</style></head>
<body><main id="stage">${anchor}<div id="subject">${markup}</div>${siblings}</main></body></html>`, {
      headers: { "Content-Type": "text/html" },
    });
  },
});

type Box = { x: number; y: number; width: number; height: number };
type Part = { name: string; box: Box };
type Reading = {
  parts: Record<string, Part>;
  missingRoots: string[];
  text: string[];
  frame: boolean;
  images: number;
  mixed: boolean;
  defined: boolean;
  shadowText: string;
  animations?: string[];
};

// Playwright evaluates this probe even in the no-script context. The document
// itself contains no scripts. Compare composed boxes so discarded declarations
// and unassigned light children never count as a drawn part.
const probe = (page: Page, mode: "read" | "arm" | "first", inspectAnimations = false) => page.evaluate(({ tags, plain, mode, inspectAnimations }) => {
  const fixture = window as Window & { geometryFirstFrame?: Promise<Reading> };
  if (mode === "first") {
    if (!fixture.geometryFirstFrame) throw new Error("First-frame probe was not armed");
    return fixture.geometryFirstFrame;
  }

  const measure = (): Reading => {
    const subject = document.querySelector("#subject")!.firstElementChild!;
    const parts: Reading["parts"] = {};
    const missingRoots: string[] = [];
    const text: string[] = [];
    const textCounts = new Map<string, number>();
    const registered = new Set(tags.map((name) => `m-${name}`));
    let frame = false;
    let images = 0;
    let mixed = false;

    const save = (key: string, name: string, rect: DOMRectReadOnly) => {
      parts[key] = { name, box: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } };
    };
    const rects = (key: string, name: string, rectangles: DOMRectList) => {
      for (const [index, rect] of Array.from(rectangles).entries()) {
        if (rect.width > 0 && rect.height > 0) save(`${key}:${index}`, name, rect);
      }
    };
    const nameOf = (element: Element) => {
      const part = element.getAttribute("part")?.trim().split(/\s+/)[0];
      // Upgrade can add a direction class to the same part in RTL. Keep
      // its identity stable so the bounding boxes can still be compared.
      const block = [...element.classList].find((name) =>
        name.startsWith("mtrl-") && !name.includes("--") && name !== "mtrl-ltr" && name !== "mtrl-rtl");
      // A server SVG frame can be replaced by a canvas occupying the same part.
      const graphic = element.matches("svg,canvas") && subject.matches("m-progress,m-loading-indicator") ? "frame" : "";
      return graphic || part || block || (element instanceof HTMLSlotElement ? `slot(${element.name || "default"})` : element.localName);
    };
    const visible = (element: Element) => {
      const style = getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden" &&
        style.visibility !== "collapse" && Number(style.opacity) !== 0;
    };
    const paintFrame = (element: Element): boolean => {
      if (element instanceof HTMLCanvasElement) {
        if (!element.width || !element.height) return false;
        const data = element.getContext("2d")?.getImageData(0, 0, element.width, element.height).data;
        return data?.some((value, index) => index % 4 === 3 && value !== 0) ?? false;
      }
      if (!(element instanceof SVGSVGElement)) return false;
      return [...element.querySelectorAll<SVGGeometryElement>("path[d],circle,rect,ellipse,line,polygon,polyline")].some((shape) => {
        const css = getComputedStyle(shape);
        return visible(shape) && shape.getTotalLength() > 0 &&
          ((css.fill !== "none" && Number(css.fillOpacity) > 0) || (css.stroke !== "none" && Number(css.strokeOpacity) > 0));
      });
    };

    // The slot wrapper is added on upgrade but the authored element is still
    // a light child. Key it by its authored path to compare the same box.
    const lightKey = (element: Element): string => {
      const path: string[] = [];
      for (let node: Element | null = element; node && node !== subject; node = node.parentElement) {
        let index = 0;
        for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
          if (sibling.localName === node.localName) index++;
        }
        path.unshift(`${node.localName}[${index}]`);
      }
      return `light/${path.join("/")}`;
    };

    const walk = (nodes: NodeListOf<ChildNode> | ChildNode[], parent: string): void => {
      const counts = new Map<string, number>();
      for (const node of Array.from(nodes)) {
        if (node instanceof Text) {
          const value = node.textContent?.trim().replace(/\s+/g, " ");
          if (!value) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          const key = `#text:${counts.get("#text") ?? 0}`;
          counts.set("#text", (counts.get("#text") ?? 0) + 1);
          const boxes = range.getClientRects();
          if (!Array.from(boxes).some(({ width, height }) => width > 0 && height > 0)) continue;
          text.push(value);
          if (plain) {
            // A declaration can become generated text instead of retaining a
            // literal slot. Match visible text by its value and occurrence.
            const index = textCounts.get(value) ?? 0;
            textCounts.set(value, index + 1);
            rects(`text/${JSON.stringify(value)}/${index}`, `text “${value}”`, boxes);
          } else {
            rects(`${parent}/${key}`, `${parent.split("/").at(-1)} text`, boxes);
          }
          continue;
        }
        if (!(node instanceof Element) || node.matches("script,style,link,template")) continue;
        const name = nameOf(node);
        const index = counts.get(name) ?? 0;
        counts.set(name, index + 1);
        const key = plain && subject.contains(node) ? lightKey(node) : `${parent}/${name}[${index}]`;
        if (registered.has(node.localName) && !node.shadowRoot) missingRoots.push(key);
        if (!visible(node)) continue;
        rects(key, `${name}[${index}]`, node.getClientRects());
        if (node.matches("svg,canvas")) {
          const box = node.getBoundingClientRect();
          // Vector glyphs are a single measured graphic part. Path bounds
          // inside that coordinate system are part of its paint, not layout.
          if (box.width > 0 && box.height > 0 && paintFrame(node)) frame = true;
          continue;
        }
        if (node.matches(".mtrl-checkbox--indeterminate .mtrl-checkbox__icon")) {
          const dash = getComputedStyle(node, "::after");
          mixed ||= dash.content !== "none" && dash.content !== "normal" &&
            parseFloat(dash.width) > 0 && parseFloat(dash.height) > 0 && Number(dash.opacity) > 0;
        }
        if (node instanceof HTMLImageElement && node.naturalWidth && node.getClientRects().length) images++;
        if (node instanceof HTMLInputElement && node.value) text.push(node.value);
        if (node instanceof HTMLTextAreaElement && node.value) text.push(node.value);
        if (node instanceof HTMLSlotElement) {
          const assigned = node.assignedNodes({ flatten: true }) as ChildNode[];
          walk(assigned.length ? assigned : node.childNodes, key);
        } else {
          walk(node.shadowRoot?.childNodes ?? node.childNodes, node.shadowRoot ? `${key}/shadow` : key);
        }
      }
    };

    save("host", subject.localName, subject.getBoundingClientRect());
    for (const id of ["after-subject", "after-block"]) {
      const sibling = document.getElementById(id);
      if (sibling) save(id, sibling.textContent ?? id, sibling.getBoundingClientRect());
    }
    if (!subject.shadowRoot) missingRoots.push(subject.localName);
    walk(subject.shadowRoot?.childNodes ?? subject.childNodes, subject.shadowRoot ? "host/shadow" : "host");
    // Top-layer factories may briefly move a surface to a document sibling
    // instead of keeping it under the host. Include real boxes from such roots.
    walk([...document.body.children].filter((node) => node.id !== "stage"), "portal");
    const reading: Reading = { parts, missingRoots, text, frame, images, mixed, defined: subject.matches(":defined"),
      shadowText: subject.shadowRoot?.textContent?.trim() ?? "" };
    if (inspectAnimations) {
      const roots: (Document | ShadowRoot)[] = [document];
      for (const root of roots) {
        for (const node of root.querySelectorAll("*")) if (node.shadowRoot) roots.push(node.shadowRoot);
      }
      const running = new Set(roots.flatMap((root) => root.getAnimations()));
      reading.animations = [...running].flatMap((animation) => {
        if (animation.playState !== "running" && !animation.pending) return [];
        const effect = animation.effect;
        if (!(effect instanceof KeyframeEffect)) return [];
        const target = effect.target;
        const isRipple = target instanceof Element && (
        target.closest(".mtrl-ripple") ||
        (target.hasAttribute("data-ripple") && Reflect.get(effect, "pseudoElement") === "::after")
      );
        if (isRipple) return [];
        const name = animation instanceof CSSTransition ? animation.transitionProperty
          : animation instanceof CSSAnimation ? animation.animationName : "Web Animation";
        return [`${target instanceof Element ? nameOf(target) : "unknown target"}: ${name}`];
      });
    }
    return reading;
  };

  if (mode === "arm") {
    // Capture in the browser's first paint callback after definition. A
    // separate Playwright round trip after injection can miss that frame.
    fixture.geometryFirstFrame = new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error("No first frame after upgrade")), 4000);
      window.addEventListener("geometry-fixture-upgraded", () => requestAnimationFrame(() => {
        window.clearTimeout(timeout);
        try {
          resolve(measure());
        } catch (error) {
          reject(error);
        }
      }), { once: true });
    });
    return null;
  }
  return measure();
}, { tags: renderable, plain: preupgrade, mode, inspectAnimations });

const read = async (page: Page, mode: "read" | "first" = "read"): Promise<Reading> => {
  const reading = await probe(page, mode);
  assert(reading, "Missing geometry reading");
  return reading;
};

const settle = (page: Page) => page.evaluate(async () => {
  const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
  const roots = (): (Document | ShadowRoot)[] => {
    const result: (Document | ShadowRoot)[] = [document];
    for (const root of result) {
      for (const node of root.querySelectorAll("*")) if (node.shadowRoot) result.push(node.shadowRoot);
    }
    return result;
  };
  await document.fonts.ready;
  await Promise.all(roots().flatMap((root) => [...root.querySelectorAll("img[loading=eager]")].map((image) =>
    (image as HTMLImageElement).decode().catch(() => undefined),
  )));
  await frame();
  await frame();
  const animations = () => [...new Set(roots().flatMap((root) => root.getAnimations()))];
  const deadline = performance.now() + 4000;
  for (;;) {
    const pending = animations().filter((animation) => {
      if (animation.effect?.getComputedTiming().endTime === Infinity) {
        animation.pause();
        animation.currentTime = 0;
        return false;
      }
      return animation.playState === "running" || animation.pending;
    });
    if (!pending.length) break;
    if (performance.now() > deadline) throw new Error("Finite animations did not settle");
    await frame();
  }
  await frame();
});

// Hand-written markup reserves page space. Shadow parts start existing only
// once the browser defines the element, so they cannot gate this path.
const pageBoxes = new Set(["host", "after-subject", "after-block"]);
type Geometry = { worst: number; part: string; moved: number; missing: string[]; vanished: string[] };
const compare = (before: Reading, after: Reading): Geometry => {
  const result: Geometry = { worst: 0, part: "—", moved: 0, missing: [], vanished: [] };
  for (const [key, part] of Object.entries(after.parts)) {
    const earlier = before.parts[key];
    if (!earlier) {
      result.missing.push(key);
      continue;
    }
    if (preupgrade && !pageBoxes.has(key)) continue;
    const dimensions = ["x", "y", "width", "height"] as const;
    const deltas = dimensions.map((dimension) => Math.abs(part.box[dimension] - earlier.box[dimension]));
    const delta = Math.max(...deltas);
    if (delta > limit) result.moved++;
    if (delta > result.worst) {
      result.worst = delta;
      result.part = `${part.name} ${dimensions[deltas.indexOf(delta)]}`;
    }
  }
  result.vanished = Object.keys(before.parts).filter((key) => !after.parts[key]);
  return result;
};

const painted = (fixture: GeometryCase, reading: Reading): string[] => {
  const issues: string[] = [];
  const text = reading.text.join(" ");
  for (const label of fixture.text ?? []) if (!text.includes(label)) issues.push(`undrawn text “${label}”`);
  if (fixture.images && reading.images < fixture.images) issues.push(`expected ${fixture.images} drawn images, got ${reading.images}`);
  if (fixture.graphic === "frame" && !reading.frame) issues.push("undrawn canvas/SVG frame");
  if (fixture.graphic === "mixed checkbox" && !reading.mixed) issues.push("undrawn indeterminate mark");
  // The tooltip and snackbar begin closed by API design. Their contents must
  // exist as part of the rendered tree, but should not draw until opened.
  if (fixture.element === "tooltip" && !reading.shadowText.includes("Help text")) issues.push("missing tooltip content");
  if (fixture.element === "snackbar" && !reading.shadowText.includes("Message sent")) issues.push("missing snackbar content");
  return issues;
};

type Report = { engine: string; component: string; case: string; issues: string[]; first?: Geometry; geometry?: Geometry; cls?: number };
const clsSnapshot = (page: Page): Promise<Snapshot> =>
  snapshot(page, "#subject > :first-child", "#after-subject, #after-block");
const upgrade = async (page: Page, url: string, needsFrame: boolean, firstFrame: boolean, openOverlay: boolean) => {
  await page.goto(url);
  if (firstFrame) {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await probe(page, "arm", openOverlay);
  }
  await page.addScriptTag({ url: new URL("/upgrade.js", server.url).href });
  const first = firstFrame ? await read(page, "first") : undefined;
  await settle(page);
  let reading = await read(page);
  // A canvas can get its first width from ResizeObserver after mount. The
  // drawing code debounces that callback by 100 ms, independently of CSS.
  const deadline = performance.now() + 750;
  while (needsFrame && !reading.frame && performance.now() < deadline) {
    await page.waitForTimeout(50);
    reading = await read(page);
  }
  return { first, settled: reading };
};

const overlayTags = new Set(["menu", "dialog", "drawer", "fab-menu", "bottom-sheet", "side-sheet"]);

const run = async (browser: Browser, engine: string): Promise<Report[]> => {
  const options = preupgrade
    ? { viewport: { width: 400, height: 800 } }
    : { viewport: { width: 1024, height: 768 }, reducedMotion: "reduce" as const };
  const inert = await browser.newContext({ ...options, javaScriptEnabled: false });
  const active = await browser.newContext(options);
  const rows: Report[] = [];
  try {
    console.log(`Measuring ${rendered.length} ${preupgrade ? "hand-written" : "SSR"} geometry cases in ${engine}, dir=${direction}`);
    for (const [index, item] of rendered.entries()) {
      const { fixture, error } = item;
      const row: Report = { engine, component: fixture.element, case: fixture.name, issues: [] };
      const url = new URL(`/?case=${index}`, server.url).href;
      const openOverlay = !preupgrade && overlayTags.has(fixture.element);
      let firstPaint: Reading | undefined;
      let firstCls: Snapshot | undefined;
      if (error) {
        row.issues.push(`renderElement threw: ${error}`);
      } else {
        const page = await inert.newPage();
        try {
          if (openOverlay) await page.emulateMedia({ reducedMotion: "no-preference" });
          await page.goto(url);
          // A script-disabled document does not run requestAnimationFrame
          // callbacks, even when Playwright invokes one from its probe.
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          firstPaint = await read(page);
          if (firstPaint.defined) row.issues.push("already defined on the server paint");
          if (preupgrade) {
            if (!firstPaint.missingRoots.includes(`m-${fixture.element}`)) {
              row.issues.push("plain markup unexpectedly had a shadow root");
            }
            firstCls = await clsSnapshot(page);
          } else {
            for (const host of firstPaint.missingRoots) row.issues.push(`no SSR shadow root: ${host}`);
            row.issues.push(...painted(fixture, firstPaint));
          }
        } catch (readError) {
          row.issues.push(`server paint probe: ${String(readError)}`);
        } finally {
          await page.close();
        }
      }

      const page = await active.newPage();
      page.on("pageerror", (pageError) => row.issues.push(`client error: ${pageError.message}`));
      try {
        if (openOverlay) await page.emulateMedia({ reducedMotion: "no-preference" });
        const { first, settled: upgraded } = await upgrade(page, url, fixture.graphic === "frame", sampleFirstFrame && Boolean(firstPaint), openOverlay);
        if (first && firstPaint) {
          row.first = compare(firstPaint, first);
          const { moved } = row.first;
          const missing = row.first.missing.filter((key) => !preupgrade || pageBoxes.has(key));
          const vanished = row.first.vanished.filter((key) => !preupgrade || pageBoxes.has(key));
          if (!first.defined) row.issues.push("host undefined at first frame");
          if (moved) row.issues.push(`first frame: ${moved} parts moved > ${limit} px`);
          if (missing.length) row.issues.push(`first frame: ${missing.length} boxes appeared (${missing[0]})`);
          if (vanished.length) row.issues.push(`first frame: ${vanished.length} boxes disappeared (${vanished[0]})`);
          if (!preupgrade) row.issues.push(...painted(fixture, first).map((issue) => `first frame: ${issue}`));
          if (first.animations?.length) row.issues.push(`opening animations: ${[...new Set(first.animations)].join(", ")}`);
        }
        if (firstCls) row.cls = score(firstCls, await clsSnapshot(page));
        if (!upgraded.defined) row.issues.push("client did not define the host");
        for (const host of upgraded.missingRoots) row.issues.push(`no upgraded shadow root: ${host}`);
        if (!preupgrade) {
          row.issues.push(...painted(fixture, upgraded).map((issue) => `after upgrade: ${issue}`));
          if (!upgraded.frame && fixture.graphic === "frame" && firstPaint) {
            const { settled: fresh } = await upgrade(page, `${url}&client-only=1`, true, false, false);
            row.issues.push(fresh.frame ? "fresh client draws the frame" : "fresh client frame also missing");
          }
        }
        if (firstPaint) {
          row.geometry = compare(firstPaint, upgraded);
          const { moved, missing, vanished } = row.geometry;
          if (moved) row.issues.push(`${moved} parts moved > ${limit} px`);
          const required = (key: string) => !preupgrade || pageBoxes.has(key);
          const missingRequired = missing.filter(required);
          const vanishedRequired = vanished.filter(required);
          if (missingRequired.length) row.issues.push(`${missingRequired.length} boxes missing before (${missingRequired[0]})`);
          if (vanishedRequired.length) row.issues.push(`${vanishedRequired.length} boxes disappeared (${vanishedRequired[0]})`);
        }
      } catch (upgradeError) {
        row.issues.push(`upgrade probe: ${String(upgradeError)}`);
      } finally {
        await page.close();
      }
      rows.push(row);
    }
  } finally {
    await active.close();
    await inert.close();
  }
  return rows;
};

const report: Report[] = [];
try {
  const chromium = await launchChromium({ headless: true });
  try {
    report.push(...await run(chromium.browser()!, "chromium"));
  } finally {
    await chromium.close();
  }
  const browser = await webkit.launch({ headless: true });
  try {
    report.push(...await run(browser, "webkit"));
  } finally {
    await browser.close();
  }
} finally {
  server.stop(true);
}

assert.equal(report.length, cases.length * 2);
const safe = (value: string) => value.replaceAll("|", "\\|").replace(/\s+/g, " ");
const extraColumns = preupgrade ? " CLS score | Other box changes (info) |" : "";
const firstColumn = sampleFirstFrame ? " First-frame delta and part |" : "";
console.log(`| Component | Case | Engine | Result | Worst delta and part |${extraColumns}${firstColumn}`);
console.log(`| --- | --- | --- | --- | --- |${preupgrade ? " --- | --- |" : ""}${sampleFirstFrame ? " --- |" : ""}`);
for (const { component, case: name, engine, issues, first, geometry, cls } of report) {
  const outcome = issues.length ? `FAIL (${issues.join("; ")})` : "pass";
  const delta = geometry ? `${geometry.worst.toFixed(2)} px ${geometry.part}` : "—";
  const firstDelta = first ? `${first.worst.toFixed(2)} px ${first.part}` : "—";
  let clsVerdict = "—";
  if (cls !== undefined) {
    clsVerdict = `${cls.toFixed(6)} ${cls < THRESHOLD ? "pass" : "fail"}`;
    if (cls < THRESHOLD && geometry) {
      if (geometry.moved) clsVerdict += ", box movement fails";
    }
  }
  const info: string[] = [];
  if (preupgrade && geometry) {
    const appeared = geometry.missing.filter((key) => !pageBoxes.has(key));
    const disappeared = geometry.vanished.filter((key) => !pageBoxes.has(key));
    if (appeared.length) info.push(`${appeared.length} appeared (${appeared[0]})`);
    if (disappeared.length) info.push(`${disappeared.length} disappeared (${disappeared[0]})`);
  }
  console.log(`| ${component} | ${name} | ${engine} | ${safe(outcome)} | ${safe(delta)} |${preupgrade ? ` ${clsVerdict} | ${safe(info.join("; ") || "—")} |` : ""}${sampleFirstFrame ? ` ${safe(firstDelta)} |` : ""}`);
}
const output = process.argv.find((arg) => arg.startsWith("--geometry-report="))?.slice("--geometry-report=".length);
if (output) await Bun.write(output, JSON.stringify(report, null, 2));
const mode = preupgrade ? "preupgrade" : "geometry";
const expected = new Map<string, { issue: string; findings: readonly string[] }>();
const rowKey = ({ engine, component, case: name }: Pick<Report, "engine" | "component" | "case">) =>
  `${engine} / ${component} / ${name}`;
if (useKnownFailures) {
  for (const { issue, component, name, mode: failureMode, samples, findings } of knownUpgradeFailures) {
    if (failureMode !== mode || (only && component !== only)) continue;
    for (const sample of samples) {
      const [dir, engine] = sample.split("/");
      if (dir !== direction) continue;
      const key = rowKey({ engine: engine!, component, case: name });
      assert(!expected.has(key), `Duplicate expected failure: ${key}`);
      expected.set(key, { issue, findings });
    }
  }
}

const unexpected: string[] = [];
let matched = 0;
for (const row of report) {
  const key = rowKey(row);
  const known = expected.get(key);
  expected.delete(key);
  if (!known) {
    if (row.issues.length) unexpected.push(`${key}: ${row.issues.join("; ")}`);
    continue;
  }
  if (!row.issues.length) {
    unexpected.push(`${key}: ${known.issue} now passes; remove the expected failure`);
    continue;
  }
  const actual = [...row.issues].sort();
  const findings = [...known.findings].sort();
  if (actual.length !== findings.length || actual.some((issue, index) => issue !== findings[index])) {
    unexpected.push(`${key}: ${known.issue} expected ${JSON.stringify(findings)}, got ${JSON.stringify(actual)}`);
    continue;
  }
  matched++;
  console.log(`Expected failure ${known.issue}: ${direction} / ${key}`);
}
for (const [key, { issue }] of expected) unexpected.push(`${key}: expected-failure row for ${issue} was not measured`);
for (const failure of unexpected) console.error(failure);
assert.equal(unexpected.length, 0, `SSR upgrade geometry: ${unexpected.length} unexpected results across ${report.length} engine/cases (${matched} expected failures)`);
console.log(preupgrade ? "Hand-written upgrade geometry passed." : "SSR upgrade geometry and first-paint content passed.");
