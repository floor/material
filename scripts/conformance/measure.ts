#!/usr/bin/env bun
// scripts/conformance/measure.ts
/**
 * The "ours" half of a conformance table: one Playwright harness that mounts a
 * component, applies a case (variant, size, state, density, zoom), and returns
 * the computed style and rects of the parts it names — so a component's own
 * script is only a list of cases.
 *
 * A case says what to mount (page-side, against the component's creators) and
 * which parts to read; the harness serves the built package from `dist/` when
 * there is one (`bun run build`), and otherwise bundles the component's source
 * so the same script runs before a build — the JSON says which it read.
 *
 *   import { createConformanceHarness } from "./measure";
 *
 *   const harness = await createConformanceHarness({ component: "button" });
 *   const rows = await harness.measure([
 *     {
 *       id: "filled/m/rest",
 *       mount: (mtrl, host) => {
 *         const button = mtrl.createButton({ label: "Label" });
 *         host.append(button.element);
 *       },
 *       parts: [{ name: "root", selector: ".mtrl-button" }, { name: "label", selector: "span" }],
 *     },
 *   ]);
 *   await harness.close();
 *
 * A press may paint two things: the `::before` state layer (hover's opacity)
 * and the ripple wave the press mounts (`.mtrl-ripple-wave`, the pressed
 * opacity). Read both when the table has a pressed row — the wave is where the
 * press opacity lives.
 *
 * Density is the stylesheet's `--mtrl-density` variable (0, -1, -2, -3): the
 * harness sets it on the mount root, as the pages do. Zoom is the document's
 * `zoom`, for the cases where the property is checked under a scaled preview.
 *
 *   bun run scripts/conformance/measure.ts button     # the worked example
 */
import { appendFileSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import * as sass from "sass";
import { chromium, firefox, webkit, type Browser, type Page } from "playwright";

import { directionArmsPrelude, sassOptions } from "../build-styles";
import { settle } from "../browser-settle";
import { THEME_ROLES } from "../../src/core/theme/tokens";
import { matrixSeed, parseColour, type ThemePalettes } from "./matrix-colours";
import { pascal, shapeOverrides, typographyRoles, type TypographyDetails } from "./matrix-metrics";
import { createSnapshotCapture, type DeclaredProbeGap, type SnapshotCase } from "./probe-snapshot";
import type { BoundPart, StockParts } from "./real-theme-parts";
import { driveState, readState, stateProperties, type State, type StateProbe, type StateReading } from "./state-driver";
export type { State } from "./state-driver";

const root = resolve(import.meta.dir, "..", "..");

/** The computed properties a conformance row usually needs. */
export const CONFORMANCE_PROPERTIES = [
  "height", "width", "minHeight", "maxWidth",
  "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "gap", "columnGap", "rowGap",
  "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
  "borderTopColor", "borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius",
  "backgroundColor", "color", "opacity", "boxShadow", "outlineStyle", "outlineWidth", "outlineColor", "outlineOffset",
  "fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing",
  "transform", "transition", "cursor",
  // A state layer or a focus ring lives on a pseudo-element: read its own box
  // and paint, not the host's.
  "content", "display", "insetTop", "insetRight", "insetBottom", "insetLeft",
] as const;

export type ConformanceProperty = (typeof CONFORMANCE_PROPERTIES)[number];

export type Part = {
  name: string;
  /** Exact address proven by the probe sweep. */
  bound?: BoundPart;
  /** A selector inside the mount root; `>>>` steps into a shadow root. */
  selector: string;
  /** A portalled part within the current browser document. */
  document?: boolean;
  /** Read the element's own `::before` or `::after`, where state layers live. */
  pseudo?: "::before" | "::after" | "::placeholder" | "::backdrop";
  /** Use the pseudo-element's computed size when it is centred on its host. */
  centeredPseudoBox?: boolean;
  /** Include occupied, near-opaque regions of the canvas bitmap in CSS pixels. */
  bitmap?: boolean;
  /** Measure the pointer hit height centred on this part. */
  centredHitHeight?: boolean;
  /** Measure the pointer hit width centred on this part. */
  centredHitWidth?: boolean;
  /**
   * Styles to report in the element's painted size: a floated label keeps its
   * computed font metrics and scales with a transform, so the listed px values
   * are multiplied by the resolved transform scale.
   */
  applyScaleTo?: string[];
  /**
   * Read the typescale role names referenced by matching typography
   * declarations, to distinguish roles that share identical computed metrics.
   */
  roleDeclarations?: boolean;
};

export type Case = {
  /** The row id the table uses, e.g. "filled/m/rest". */
  id: string;
  /**
   * Page-side: mount the component into `host` through the module namespace.
   * `config` is the case's own data, which crosses as JSON: a closure cannot.
   */
  mount: (mtrl: Record<string, (...args: never[]) => unknown>, host: HTMLElement, config?: unknown) => void;
  /** The case's data for `mount`. */
  config?: unknown;
  /** Parts unavailable at this case's captured state, for the probe binder. */
  declaredGaps?: readonly DeclaredProbeGap[];
  /** The parts to read, relative to the mount root. */
  parts: Part[];
  state?: State;
  /** An explicit interaction target, state proof and optional paint probes. */
  stateProbe?: StateProbe;
  /** Tab through intervening stops until this light-DOM selector owns focus. */
  focusTarget?: string;
  /** Real keyboard input applied after the mounted component settles. */
  keys?: string[];
  /** The stylesheet's `--mtrl-density`: 0, -1, -2 or -3. */
  density?: number;
  /** `documentElement.style.zoom` for a case that checks a scaled preview. */
  zoom?: number;
  viewport?: { width: number; height: number };
  /** The theme mode for the colour rows: `light` (default) or `dark`. */
  scheme?: "light" | "dark";
  /**
   * Milliseconds to wait after the mount before the state is applied, for a
   * component whose parts animate in (a list that reveals its items): a state
   * aimed at a part still at width 0 has nowhere to land.
   */
  before?: number;
  /** Wait for CSS transitions on the first part before reading its settled state. */
  settleTransitions?: boolean;
  /** Properties to read in place of the default set. */
  properties?: readonly string[];
  /** Extra CSS for this case, such as a token-profile sheet for role evidence. */
  styles?: string;
};

type Paint = {
  pixels: number;
  bounds: [number, number, number, number];
  radius: number;
  verticalTravel: number;
  centerRuns: [number, number][];
};

export type PartResult = {
  rect: { x: number; y: number; width: number; height: number };
  style: Record<string, string>;
  /** Typescale roles named by matching typography declarations, when requested. */
  roleDeclarations?: string[];
  bitmap?: { width: number; height: number; colours: Record<string, Paint> };
};

export type CaseResult = {
  id: string;
  state: State;
  stateReading?: StateReading;
  density: number;
  zoom: number;
  parts: Record<string, PartResult | null>;
  themes?: {
    palettes: ThemePalettes;
    light: CaseResult["parts"];
    dark: CaseResult["parts"];
    seed: CaseResult["parts"];
  };
  metrics?: {
    compact: CaseResult["parts"];
    shapeProfile: CaseResult["parts"];
    typography: Record<string, TypographyDetails>;
  };
};

export type Harness = {
  source: "dist" | "src";
  url: string;
  measure: (cases: Case[]) => Promise<CaseResult[]>;
  /** A raw page for a measurement the case shape does not cover. */
  page: Page;
  close: () => Promise<void>;
};

/**
 * Fail loudly on a fixture that did not mount what a row names: every part a
 * case asked for must be found, and its box must have a size. A null part or
 * a zero box is a broken mount or a wrong selector, never a conformance
 * result, so the table is never written from one.
 */
export const assertFixture = (rows: CaseResult[]): void => {
  for (const row of rows) {
    for (const [name, part] of Object.entries(row.parts)) {
      if (!part) throw new Error(`${row.id}: part ${JSON.stringify(name)} was not found`);
      if (!(part.rect.width > 0 && part.rect.height > 0)) {
        throw new Error(`${row.id}: part ${JSON.stringify(name)} has no box (${part.rect.width}×${part.rect.height})`);
      }
    }
  }
};

/** Common CLI options. The positional filter remains supported for direct runs. */
export function fixtureEngine(): Engine {
  if (process.argv.includes("--firefox")) return "firefox";
  return process.argv.includes("--webkit") ? "webkit" : "chromium";
}

let snapshotCaseIds: Set<string> | undefined;

export const selectFixtureCases = <T extends { id: string }>(cases: T[]): T[] => {
  const args = process.argv.slice(2);
  const exact = args.find(arg => arg.startsWith("--cases="));
  let selected: T[];
  if (exact) {
    const ids = new Set<string>(JSON.parse(exact.slice("--cases=".length)));
    selected = cases.filter(row => ids.has(row.id));
    for (const row of selected) ids.delete(row.id);
    if (ids.size || !selected.length) throw new Error(`Missing fixture cases: ${JSON.stringify([...ids])}`);
  } else {
    const flag = args.find(arg => arg.startsWith("--case="));
    const filter = flag ? flag.slice("--case=".length) : args.find(arg => !arg.startsWith("--"));
    selected = filter === undefined ? cases : cases.filter(row => filter && row.id.includes(filter));
    if (!selected.length) throw new Error(filter ? `No case matches ${JSON.stringify(filter)}` : "No fixture cases selected");
  }
  const planning = process.env.MATERIAL_CONFORMANCE_SNAPSHOT_PLAN === "1";
  if (planning || process.env.MATERIAL_CONFORMANCE_SNAPSHOT_FILE) {
    snapshotCaseIds = new Set(selected.map(row => row.id));
    if (snapshotCaseIds.size !== selected.length) throw new Error("Duplicate snapshot fixture case ID");
  }
  if (planning) {
    writeFileSync(1, JSON.stringify(selected.map(row => ({ id: row.id, state: ("state" in row && row.state) || "rest" }))) + "\n");
    process.exit(0);
  }
  return selected;
};

const browserTypes = { chromium, firefox, webkit };
export type Engine = keyof typeof browserTypes;

export type HarnessOptions = {
  /** The `src/components/<name>` folder and the `dist/components/<name>` entry. */
  component: string;
  /** Load the package entry when a case composes factories from several subpaths. */
  packageEntry?: boolean;
  /** `chromium` (default), `webkit`, or `firefox`. */
  engine?: Engine;
  /** Read every engine and return the rows of each, one block per engine. */
  engines?: Engine[];
  /** The viewport, 900×600 by default: enough for a dialog or a menu. */
  viewport?: { width: number; height: number };
  /**
   * Opt-in stylesheets the default sheet leaves out, by `material/styles/<name>`
   * key: an opt-in component draws only with its own sheet loaded.
   */
  optInStyles?: string[];
  /**
   * The sheet under the opt-in ones: `full` (default) is `material/styles`, the
   * all-in-one sheet; `base` is `material/styles/base`, the selective start.
   * `base` needs a build.
   */
  baseSheet?: "full" | "base";
};


/** `dist/components/<name>/index.js` when it exists, else a bundle of the source. */
const loadEntry = async (options: HarnessOptions, dist = join(root, "dist")): Promise<{ source: "dist" | "src"; code: string }> => {
  const folder = options.packageEntry ? [] : ["components", options.component];
  const built = join(dist, ...folder, "index.js");
  const source = existsSync(built) && statSync(built).size > 0 ? "dist" : "src";
  const entry = source === "dist" ? built : resolve(root, "src", ...folder, "index.ts");
  const bundle = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm", minify: true });
  if (!bundle.success) throw new Error(`bundling ${options.component}: ${bundle.logs.join("\n")}`);
  return { source, code: await bundle.outputs[0]!.text() };
};

/**
 * The stylesheet the component draws with: the built one, else a compiled
 * source sheet, followed by any opt-in sheets the component needs.
 */
const loadStyles = (optIn: readonly string[] = [], baseSheet: "full" | "base" = "full", probeStyles?: string): string => {
  const dist = probeStyles ?? join(root, "dist");
  const built = join(dist, "styles.css");
  if (baseSheet === "base") {
    return [join(dist, "styles", "base.css"), ...optIn.map(name => join(dist, "styles", `${name}.css`))]
      .map(path => readFileSync(path, "utf8")).join("\n");
  }
  if (probeStyles || existsSync(built)) {
    return [built, ...optIn.map(name => join(dist, "styles", `${name}.css`))]
      .map(path => readFileSync(path, "utf8")).join("\n");
  }
  return [
    sass.compileString(directionArmsPrelude() + readFileSync(join(root, "src/styles/main.scss"), "utf8"), sassOptions()).css,
    ...optIn.map(name => sass.compile(join(root, "src/styles/components", `_${name}.scss`), sassOptions()).css),
  ].join("\n");
};

/** The page: one mount root, the component's namespace on `window`. */
const PAGE = `<!doctype html><html data-theme="baseline"><head>
<link rel="stylesheet" href="/__styles.css">
<style>body{margin:0;padding:24px;font-family:sans-serif}#mount{display:inline-block}</style></head>
<body><div id="mount"></div>
<script type="module">
  const module = await import("/__component.js");
  window.mtrl = module.default && typeof module.default === "object" ? { ...module, ...module.default } : { ...module };
  window.__ready = true;
</script></body></html>`;

const serve = (entryCode: string, themeCode: string | undefined, styles: () => string) =>
  Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/__styles.css") return new Response(styles(), { headers: { "Content-Type": "text/css" } });
      if (path === "/__component.js") return new Response(entryCode, { headers: { "Content-Type": "text/javascript" } });
      if (path === "/__theme.js" && themeCode) return new Response(themeCode, { headers: { "Content-Type": "text/javascript" } });
      return new Response(PAGE, { headers: { "Content-Type": "text/html" } });
    },
  });

/**
 * Boot one harness: a page that imports the component, and a `measure` that
 * runs the cases. The caller closes it.
 */
export const createConformanceHarness = async (options: HarnessOptions): Promise<Harness> => {
  if (process.env.MATERIAL_CONFORMANCE_SNAPSHOT_PLAN === "1") {
    throw new Error("Select the declared fixture cases before opening a browser");
  }
  const snapshotFile = process.env.MATERIAL_CONFORMANCE_SNAPSHOT_FILE;
  const probeStyles = snapshotFile ? process.env.MATERIAL_CONFORMANCE_PROBE_STYLES : undefined;
  const probeDist = probeStyles && existsSync(join(probeStyles, "index.js")) ? probeStyles : undefined;
  const probeVariables = snapshotFile && process.env.MATERIAL_CONFORMANCE_PROBE_VARIABLES
    ? Object.entries(JSON.parse(process.env.MATERIAL_CONFORMANCE_PROBE_VARIABLES) as Record<string, string>) : [];
  const entry = await loadEntry(options, probeDist);
  const selectedCases = (flag: string) => {
    const arg = process.argv.find(arg => arg.startsWith(flag));
    return new Set<string>(arg ? JSON.parse(arg.slice(flag.length)) : []);
  };
  const boundPartsFile = process.env.MATERIAL_CONFORMANCE_STOCK_PARTS;
  if (boundPartsFile && snapshotFile) throw new Error("Bound reads require the stock theme");
  const boundParts: StockParts = boundPartsFile ? JSON.parse(readFileSync(boundPartsFile, "utf8")) : {};
  const themeCases = selectedCases("--theme-cases=");
  const metricCases = selectedCases("--metric-cases=");
  const requestedEngines = options.engines ?? [options.engine ?? "chromium"];
  if (snapshotFile && (entry.source !== "dist" || !probeStyles || themeCases.size || metricCases.size ||
    requestedEngines.length !== 1 || requestedEngines[0] !== "chromium")) {
    throw new Error("Snapshot capture requires a built package, probe stylesheets and one Chromium pass");
  }
  let themeCode: string | undefined;
  if (themeCases.size) {
    const bundle = await Bun.build({ entrypoints: [join(root, "dist", "theme", "index.js")], target: "browser", format: "esm" });
    if (!bundle.success) throw new Error(`bundling the runtime theme: ${bundle.logs.join("\n")}`);
    themeCode = await bundle.outputs[0]!.text();
  }
  const styles = () => loadStyles(options.optInStyles, options.baseSheet, probeStyles);
  // A probe read must fail before navigation if any of its selected sheets are missing.
  const snapshotCss = probeStyles ? styles() : undefined;
  const server = serve(entry.code, themeCode, () => snapshotCss ?? styles());
  const url = `http://127.0.0.1:${server.port}`;
  const engines = requestedEngines.map(engine => browserTypes[engine]);
  const browsers: Browser[] = [];
  const pages: Page[] = [];
  for (const engine of engines) {
    const browser = await engine.launch({ headless: true });
    browsers.push(browser);
    const page = await browser.newPage({ viewport: options.viewport ?? { width: 900, height: 600 } });
    await page.goto(url);
    await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
    pages.push(page);
  }

  const pointerLocks = new WeakMap<Browser, Promise<void>>();
  const withPointerLock = async <T>(browser: Browser | null, fn: () => Promise<T>): Promise<T> => {
    if (!browser) return fn();
    const prev = pointerLocks.get(browser) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const tail = prev.then(() => gate);
    pointerLocks.set(browser, tail);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (pointerLocks.get(browser) === tail) pointerLocks.delete(browser);
    }
  };

  const captureSnapshot = snapshotFile ? await createSnapshotCapture(pages[0]!) : undefined;
  const measureOn = async (page: Page, cases: Case[], scheme?: "light" | "dark", densityOverride?: number, themeLabel?: string): Promise<CaseResult[]> => {
    const rows: CaseResult[] = [];
    const defaultViewport = page.viewportSize()!;
    for (const testCase of cases) {
      const viewport = testCase.viewport ?? defaultViewport;
      const currentViewport = page.viewportSize();
      if (currentViewport?.width !== viewport.width || currentViewport.height !== viewport.height) {
        await page.setViewportSize(viewport);
      }
      const state = testCase.state ?? "rest";
      // The mount is a function, so it crosses as source and is rebuilt
      // inside the page, where the module namespace lives.
      await page.evaluate(
        async ({ mountSource, mountConfig, density, zoom, scheme, probeVariables, caseStyles }) => {
          const host = document.querySelector<HTMLElement>("#mount")!;
          host.replaceChildren();
          for (const style of document.querySelectorAll("style[data-case-styles]")) style.remove();
          if (caseStyles) {
            const style = document.createElement("style");
            style.setAttribute("data-case-styles", "");
            style.textContent = caseStyles;
            document.head.append(style);
          }
          document.documentElement.style.zoom = String(zoom);
          document.documentElement.setAttribute("data-theme-mode", scheme);
          if (density === null) document.documentElement.style.removeProperty("--mtrl-density");
          else document.documentElement.style.setProperty("--mtrl-density", String(density));
          const mtrl = (window as unknown as { mtrl: Record<string, (...args: never[]) => unknown> }).mtrl;
          const mount = new Function("mtrl", "host", "config", `return (${mountSource})(mtrl, host, config);`) as (
            mtrl: unknown,
            host: HTMLElement,
            config: unknown,
          ) => void;
          mount(mtrl, host, mountConfig);
          for (const [property, value] of probeVariables) document.documentElement.style.setProperty(property, value);
          // A mount that returns before its layout settles (a font, an image,
          // a transition's first frame) gets two frames to commit.
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        },
        {
          mountSource: testCase.mount.toString(),
          mountConfig: testCase.config ?? null,
          density: densityOverride ?? testCase.density ?? null,
          zoom: testCase.zoom ?? 1,
          scheme: scheme ?? testCase.scheme ?? "light",
          probeVariables,
          caseStyles: testCase.styles ?? null,
        },
      );
      if (testCase.before) await page.waitForTimeout(testCase.before);
      for (const key of testCase.keys ?? []) await page.keyboard.press(key);
      const addressedParts: Part[] = Object.entries(boundParts[testCase.id] ?? {}).map(([name, bound]) => ({
        name, selector: "", bound,
      }));
      const partsToRead = [...testCase.parts, ...addressedParts];
      const properties = [...new Set([...(testCase.properties ?? CONFORMANCE_PROPERTIES), ...stateProperties(testCase.stateProbe),
        ...(addressedParts.length ? CONFORMANCE_PROPERTIES : []), ...addressedParts.map(part => part.bound!.property)])];
      // Settle running animations, including a colour transition that starts on
      // a later frame, then the scrollers and the measured parts. Indefinite
      // loading indicators redraw their canvas on every frame and are excluded
      // from the frame-to-frame bitmap stability poll.
      const readParts = (excludeIndefinite = false) => page.evaluate(
        ({ parts, properties, excludeIndefinite, state }) => {
          const root = document.querySelector<HTMLElement>("#mount")!;
          // `a >>> b` enters a's shadow root for b, then b's for the next.
          const resolve = (selector: string, documentScope = false): HTMLElement | null => {
            if (selector === ":root") return root;
            let scope: ParentNode = documentScope ? document : root;
            let found: Element | null = null;
            for (const step of selector.split(">>>").map((part) => part.trim())) {
              found = scope.querySelector(step);
              if (!found) return null;
              scope = found.shadowRoot ?? found;
            }
            return found as HTMLElement | null;
          };
          const result: Record<string, unknown> = {};
          const declaredTypescaleRoles = (element: Element): string[] => {
            const properties = ["font-family", "font-size", "font-weight", "line-height", "letter-spacing"];
            // A component can match a broad default type rule and a more
            // specific role rule at once. Take the cascade winner for each
            // property (important, specificity, then source order) so only
            // declarations that shape the element's computed style count.
            const winners = new Map<string, { role?: string; important: number; specificity: number; order: number }>();
            const specificity = (selector: string): number => {
              const s = selector.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, "");
              const ids = (s.match(/#[\w-]+/g) ?? []).length;
              const classes = (s.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g) ?? []).length;
              const elements = (s.replace(/::?[\w-]+(?:\((?:[^()]|\([^()]*\))*\))?|\[[^\]]*\]|[.#][\w-]+/g, " ")
                .match(/\b[a-zA-Z][\w-]*\b/g) ?? []).length;
              const pseudoElements = (s.match(/::[\w-]+|:(?:before|after|first-line|first-letter)\b/g) ?? []).length;
              return ids * 10000 + classes * 100 + pseudoElements + elements;
            };
            let order = 0;
            const visit = (rules: CSSRuleList | undefined): void => {
              if (!rules) return;
              for (const rule of Array.from(rules)) {
                if (typeof CSSMediaRule !== "undefined" && rule instanceof CSSMediaRule) {
                  if (window.matchMedia(rule.conditionText).matches) visit(rule.cssRules);
                  continue;
                }
                if (typeof CSSSupportsRule !== "undefined" && rule instanceof CSSSupportsRule) {
                  if (CSS.supports(rule.conditionText)) visit(rule.cssRules);
                  continue;
                }
                if (rule instanceof CSSStyleRule) {
                  order++;
                  let spec = -1;
                  for (const selector of rule.selectorText.split(",")) {
                    try {
                      if (element.matches(selector.trim())) spec = Math.max(spec, specificity(selector));
                    } catch { /* an unsupported selector cannot choose the element */ }
                  }
                  if (spec >= 0) {
                    for (const property of properties) {
                      const value = rule.style.getPropertyValue(property);
                      if (!value) continue;
                      const match = /--mtrl-sys-typescale-([a-z0-9-]+)-(?:font-size|font-weight|line-height|letter-spacing|font)\b/.exec(value);
                      const important = rule.style.getPropertyPriority(property) === "important" ? 1 : 0;
                      const previous = winners.get(property);
                      if (!previous || important > previous.important ||
                          (important === previous.important && (spec > previous.specificity ||
                            (spec === previous.specificity && order > previous.order)))) {
                        winners.set(property, { role: match?.[1], important, specificity: spec, order });
                      }
                    }
                  }
                }
                const nested = (rule as CSSGroupingRule).cssRules;
                if (nested) visit(nested);
              }
            };
            for (const sheet of Array.from(document.styleSheets)) {
              let rules: CSSRuleList | undefined;
              try { rules = sheet.cssRules; } catch { rules = undefined; }
              visit(rules);
            }
            return [...new Set([...winners.values()].map(winner => winner.role).filter((role): role is string => Boolean(role)))].sort();
          };
          function readBitmap(canvas: HTMLCanvasElement, box: DOMRect): PartResult["bitmap"] {
            const { width, height } = canvas;
            const ctx = canvas.getContext("2d");
            if (!ctx || !width || !height || !box.width || !box.height) return undefined;
            const data = ctx.getImageData(0, 0, width, height).data;
            const scaleX = box.width / width;
            const scaleY = box.height / height;
            const colours = new Map<number, Paint & { columns: Map<number, [number, number]> }>();
            for (let y = 0; y < height; y++) {
              for (let x = 0; x < width; x++) {
                const i = (y * width + x) * 4;
                if (data[i + 3]! < 230) continue;
                const key = data[i]! * 65536 + data[i + 1]! * 256 + data[i + 2]!;
                let c = colours.get(key);
                if (!c) {
                  c = { pixels: 0, bounds: [x, y, x + 1, y + 1], radius: 0, verticalTravel: 0, centerRuns: [], columns: new Map() };
                  colours.set(key, c);
                }
                c.pixels++;
                c.bounds[0] = Math.min(x, c.bounds[0]);
                c.bounds[1] = Math.min(y, c.bounds[1]);
                c.bounds[2] = Math.max(x + 1, c.bounds[2]);
                c.bounds[3] = Math.max(y + 1, c.bounds[3]);
                c.radius = Math.max(c.radius, Math.hypot((x + .5 - width / 2) * scaleX, (y + .5 - height / 2) * scaleY));
                const column = c.columns.get(x);
                if (column) column[1] = y;
                else c.columns.set(x, [y, y]);
                if (y === Math.floor(height / 2)) {
                  const last = c.centerRuns.at(-1);
                  if (last && last[1] === x) last[1]++;
                  else c.centerRuns.push([x, x + 1]);
                }
              }
            }
            const paint: Record<string, Paint> = {};
            for (const [key, c] of colours) {
              if (c.pixels < 4) continue;
              const centres = [...c.columns.values()].map(([a, b]) => (a + b) / 2);
              paint[`#${key.toString(16).padStart(6, "0").toUpperCase()}`] = {
                pixels: c.pixels,
                bounds: [c.bounds[0] * scaleX, c.bounds[1] * scaleY, c.bounds[2] * scaleX, c.bounds[3] * scaleY],
                radius: c.radius,
                verticalTravel: (Math.max(...centres) - Math.min(...centres)) * scaleY,
                centerRuns: c.centerRuns.map(([a, b]) => [a * scaleX, b * scaleX]),
              };
            }
            return { width, height, colours: paint };
          }
          function centredHitSize(element: Element, rect: DOMRect, vertical: boolean): string {
            const x = rect.x + rect.width / 2;
            const y = rect.y + rect.height / 2;
            const hitAt = (offset: number) =>
              document.elementFromPoint(vertical ? x : x + offset, vertical ? y + offset : y);
            const halves = [-1, 1].map(direction => {
              let pixels = 0;
              while (element.contains(hitAt(direction * (pixels + 0.5)))) pixels += 1;
              return pixels;
            });
            return `${2 * Math.min(...halves)}px`;
          }
          const addressed = (path: string, identity?: BoundPart["identity"]): Element | null => {
            let scope: ParentNode = document;
            let element: Element | null = null;
            let index = 0;
            for (const step of path.split("/")) {
              if (step === "shadow") {
                if (!element?.shadowRoot) return null;
                scope = element.shadowRoot;
                continue;
              }
              element = scope.children.item(Number(step));
              if (!element) return null;
              const expected = identity?.[index++];
              if (expected && (element.localName !== expected.tag ||
                  expected.classes.some(name => !element!.classList.contains(name)))) return null;
              scope = element;
            }
            return element;
          };
          for (const part of parts) {
            const proof = part.bound;
            const [path, pseudo] = proof?.path.split("::") ?? [];
            const interaction = proof?.interaction;
            const entered = !proof || (proof.state === state &&
              (!interaction || addressed(interaction.path)?.matches(interaction.selector)));
            const element = !entered ? null : proof ? addressed(path!, proof.identity) : resolve(part.selector, part.document);
            if (!element) {
              result[part.name] = null;
              continue;
            }
            const rect = element.getBoundingClientRect();
            // A pseudo-element has no rect of its own through the DOM: its
            // inset is read as the style, and its box is the host's.
            const computed = getComputedStyle(element, pseudo ? `::${pseudo}` : part.pseudo);
            if (proof) {
              const invisible = computed.display === "none" || computed.visibility !== "visible" ||
                Number(computed.opacity) <= 0 || rect.width <= 0 || rect.height <= 0;
              const absentPseudo = (pseudo === "before" || pseudo === "after") &&
                (computed.content === "none" || computed.content === "normal");
              if (invisible || absentPseudo || (pseudo === "placeholder" && !element.matches(":placeholder-shown"))) {
                result[part.name] = null;
                continue;
              }
            }
            const style: Record<string, string> = {};
            for (const property of properties) {
              style[property] = computed.getPropertyValue(property) || computed[property as keyof CSSStyleDeclaration]?.toString() || "";
            }
            if (part.applyScaleTo?.length) {
              const matrix = /^matrix\(([^,]+),/.exec(computed.transform);
              const scale = matrix ? Number.parseFloat(matrix[1]!) : 1;
              if (Number.isFinite(scale) && scale !== 1) {
                for (const property of part.applyScaleTo) {
                  const px = /^([\d.]+)px$/.exec(style[property] ?? "");
                  if (px) style[property] = `${Math.round(Number.parseFloat(px[1]!) * scale * 100) / 100}px`;
                }
              }
            }
            if (part.centredHitHeight) style.centredHitHeight = centredHitSize(element, rect, true);
            if (part.centredHitWidth) style.centredHitWidth = centredHitSize(element, rect, false);
            const isIndefinite = excludeIndefinite && !!element.closest(".mtrl-loading-indicator:not(.mtrl-loading-indicator--determinate)");
            const bitmap = !isIndefinite && part.bitmap && element instanceof HTMLCanvasElement ? readBitmap(element, rect) : undefined;
            const box = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
            if (part.centeredPseudoBox) {
              const width = Number.parseFloat(computed.width);
              const height = Number.parseFloat(computed.height);
              if (!part.pseudo || !Number.isFinite(width) || !Number.isFinite(height)) {
                throw new Error(`${part.name}: missing centred pseudo-element size`);
              }
              box.x += (box.width - width) / 2;
              box.y += (box.height - height) / 2;
              box.width = width;
              box.height = height;
            }
            const roleDeclarations = part.roleDeclarations ? declaredTypescaleRoles(element) : undefined;
            result[part.name] = {
              rect: box, style, bitmap,
              ...(roleDeclarations?.length ? { roleDeclarations } : {}),
            };
          }
          return result;
        },
        { parts: partsToRead, properties, excludeIndefinite, state: testCase.state ?? "rest" },
      );
      let snapshot: SnapshotCase | undefined;
      const runDrive = () => driveState(page, {
        id: testCase.id,
        state,
        firstPart: testCase.parts[0]?.selector,
        focusTarget: testCase.focusTarget,
        probe: testCase.stateProbe,
      }, async () => {
        // A keyboard state lands after its key: a menu's ArrowDown opens the menu
        // and moves focus to its first item a frame or more later, and a read
        // taken at the first quiet frame sees an unfocused item -- in WebKit on a
        // cold page that was an `outline-style: none` ring in the seed theme,
        // which resolved to transparent (#00000000). The case's own state
        // selector is the contract that the state landed; wait for it before
        // settling, so the read is of the state the case names.
        const verified = testCase.parts.find((part) => part.name === "verifiedState");
        if (verified) {
          // The same resolver and scope the read uses: the part's document flag,
          // and `>>>` crossing into a shadow root.
          const landed = await page.waitForFunction(
            ({ selector, documentScope }) => {
              const mount = document.querySelector("#mount");
              if (!mount) return false;
              if (selector === ":root") return true;
              let scope: ParentNode = documentScope ? document : mount;
              let found: Element | null = null;
              for (const step of selector.split(">>>").map((entry) => entry.trim())) {
                found = scope.querySelector(step);
                if (!found) return false;
                scope = found.shadowRoot ?? found;
              }
              return found !== null;
            },
            { selector: verified.selector, documentScope: verified.document ?? false },
            { timeout: 5000, polling: 100 },
          ).catch(() => null);
          if (!landed) {
            const theme = themeLabel ?? testCase.scheme ?? "light";
            throw new Error(`${testCase.id} (${theme}): the verified state never landed: no element matches ${verified.selector}`);
          }
        }
        const isIndefiniteLoading = options.component === "loading-indicator" && testCase.id.includes("indeterminate");
        if (!isIndefiniteLoading) {
          await settle(page, { read: () => readParts(true) });
        } else {
          await settle(page);
        }
        const parts = await readParts(false);
        // The state can also go away between the wait and this read: a finite
        // animation that carries the marker can complete during the settle.
        // The read is the state the case names only if the marker is still
        // there, so a vanished one throws with the same diagnostics.
        if (verified && !parts[verified.name]) {
          const theme = themeLabel ?? testCase.scheme ?? "light";
          throw new Error(`${testCase.id} (${theme}): the verified state vanished before the read: no element matches ${verified.selector}`);
        }
        if (captureSnapshot && snapshotCaseIds?.has(testCase.id)) {
          snapshot = await captureSnapshot(testCase);
          const rootStyle = snapshot.nodes[0]?.style;
          for (const [property, value] of probeVariables) {
            if (rootStyle?.[property]?.trim().toLowerCase() !== value.toLowerCase()) {
              throw new Error(`${testCase.id}: the probe override for ${property} was lost`);
            }
          }
        }
        return parts as CaseResult["parts"];
      });
      // Serialize pointer-pressed/dragged states per non-Chromium browser
      // instance (WebKit and Firefox) so concurrent theme tabs in the same
      // browser do not race on :active. Chromium is 0/50 without the lock.
      const browser = page.context().browser();
      const parts = (state === "pressed" || state === "dragged") && browser?.browserType().name() !== "chromium"
        ? await withPointerLock(browser, runDrive)
        : await runDrive();
      if (snapshotFile && snapshot) appendFileSync(snapshotFile, JSON.stringify(snapshot) + "\n");
      rows.push({
        id: testCase.id,
        state,
        density: testCase.density ?? 0,
        zoom: testCase.zoom ?? 1,
        parts,
        ...(testCase.stateProbe && { stateReading: readState(testCase.stateProbe, parts, testCase.id) }),
      });
    }
    return rows;
  };

  async function readTheme(
    browser: Browser, viewport: { width: number; height: number }, cases: Case[],
    theme: "dark" | "seed" | "compact" | "shapeProfile",
  ) {
    const page = await browser.newPage({ viewport });
    try {
      await page.goto(url);
      await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
      const palette = async () => {
        const values = await page.evaluate(roles => {
          const style = getComputedStyle(document.documentElement);
          return roles.map(role => style.getPropertyValue(`--mtrl-sys-color-${role}`).trim());
        }, THEME_ROLES);
        return Object.fromEntries(THEME_ROLES.map((key, index) => [
          pascal(key),
          parseColour(values[index]!).hex,
        ]));
      };
      const light = await palette();
      if (theme === "seed") {
        await page.evaluate(async seed => {
          const path = "/__theme.js";
          const { applyScheme, createScheme } = await import(path);
          applyScheme(createScheme(seed), document.documentElement);
        }, matrixSeed);
      } else if (theme === "shapeProfile") {
        await page.evaluate(overrides => {
          for (const [property, value] of Object.entries(overrides)) document.documentElement.style.setProperty(property, value);
        }, shapeOverrides);
      }
      const rows = await measureOn(page, cases, theme === "dark" ? "dark" : "light", theme === "compact" ? -2 : undefined, theme);
      const typography = theme === "compact" ? await page.evaluate(roles => {
        const style = getComputedStyle(document.documentElement);
        return roles.map(role => {
          const value = (key: string) => style.getPropertyValue(`--mtrl-sys-typescale-${role}-${key}`).trim();
          return { size: value("font-size"), weight: value("font-weight"), lineHeight: value("line-height"), tracking: value("letter-spacing") };
        });
      }, typographyRoles) : [];
      return {
        light, palette: await palette(), rows,
        typography: Object.fromEntries(typography.map((metrics, i) => [pascal(typographyRoles[i]!), metrics])),
      };
    } finally {
      await page.close();
    }
  }

  return {
    source: entry.source,
    url,
    page: pages[0]!,
    measure: async (cases: Case[]): Promise<CaseResult[]> => {
      const all: CaseResult[] = [];
      const selected = cases.filter(testCase => themeCases.has(testCase.id));
      const metrics = selected.filter(testCase => metricCases.has(testCase.id));
      for (const [index, page] of pages.entries()) {
        if (!selected.length) {
          all.push(...await measureOn(page, cases));
          continue;
        }
        if (selected.some(testCase => testCase.scheme === "dark")) {
          throw new Error("Three-theme cases must start in the baseline light theme");
        }
        const viewport = page.viewportSize()!;
        const browser = browsers[index]!;
        const [rows, dark, seed, compact, shape] = await Promise.all([
          measureOn(page, cases),
          readTheme(browser, viewport, selected, "dark"),
          readTheme(browser, viewport, selected, "seed"),
          metrics.length ? readTheme(browser, viewport, metrics, "compact") : undefined,
          metrics.length ? readTheme(browser, viewport, metrics, "shapeProfile") : undefined,
        ]);
        const palettes = { light: dark.light, dark: dark.palette, seed: seed.palette };
        const byId = new Map(rows.map(row => [row.id, row]));
        for (const [i, testCase] of selected.entries()) {
          const row = byId.get(testCase.id)!;
          row.themes = { palettes, light: row.parts, dark: dark.rows[i]!.parts, seed: seed.rows[i]!.parts };
        }
        if (compact && shape) for (const [i, testCase] of metrics.entries()) {
          byId.get(testCase.id)!.metrics = {
            compact: compact.rows[i]!.parts, shapeProfile: shape.rows[i]!.parts, typography: compact.typography,
          };
        }
        all.push(...rows);
      }
      return all;
    },
    close: async () => {
      for (const browser of browsers) await browser.close();
      server.stop(true);
    },
  };
};

// ── The worked example: `bun run scripts/conformance/measure.ts button` ──

if (import.meta.main) {
  const component = process.argv[2] ?? "button";
  const harness = await createConformanceHarness({ component, engine: fixtureEngine() });
  const cases: Case[] = [
    {
      id: "filled/m/rest",
      mount: (mtrl, host) => {
        const create = mtrl.createButton as unknown as (config: Record<string, unknown>) => { element: HTMLElement };
        const button = create({ label: "Label" });
        // The factory's `label` is the accessible name; the visible text is
        // the button's content.
        button.element.append(Object.assign(document.createElement("span"), { textContent: "Label" }));
        host.append(button.element);
      },
      parts: [
        { name: "root", selector: ".mtrl-button" },
        { name: "label", selector: "span" },
      ],
    },
    {
      id: "filled/m/hover",
      state: "hover",
      mount: (mtrl, host) => {
        const create = mtrl.createButton as unknown as (config: Record<string, unknown>) => { element: HTMLElement };
        const button = create({ label: "Label" });
        // The factory's `label` is the accessible name; the visible text is
        // the button's content.
        button.element.append(Object.assign(document.createElement("span"), { textContent: "Label" }));
        host.append(button.element);
      },
      parts: [{ name: "root", selector: ".mtrl-button" }, { name: "label", selector: "span" }],
    },
    {
      id: "filled/m/state layer (::before)",
      state: "hover",
      mount: (mtrl, host) => {
        const create = mtrl.createButton as unknown as (config: Record<string, unknown>) => { element: HTMLElement };
        const button = create({ label: "Label" });
        button.element.append(Object.assign(document.createElement("span"), { textContent: "Label" }));
        host.append(button.element);
      },
      parts: [{ name: "state layer", selector: ".mtrl-button", pseudo: "::before" }],
    },
    {
      id: "filled/m/dark",
      scheme: "dark",
      mount: (mtrl, host) => {
        const create = mtrl.createButton as unknown as (config: Record<string, unknown>) => { element: HTMLElement };
        const button = create({ label: "Label" });
        button.element.append(Object.assign(document.createElement("span"), { textContent: "Label" }));
        host.append(button.element);
      },
      parts: [{ name: "root", selector: ".mtrl-button" }, { name: "label", selector: "span" }],
    },
    {
      id: "filled/m/disabled",
      state: "disabled",
      mount: (mtrl, host) => {
        const create = mtrl.createButton as unknown as (config: Record<string, unknown>) => { element: HTMLElement };
        const button = create({ label: "Label", disabled: true });
        button.element.append(Object.assign(document.createElement("span"), { textContent: "Label" }));
        host.append(button.element);
      },
      parts: [{ name: "root", selector: ".mtrl-button" }, { name: "label", selector: "span" }],
    },
    {
      id: "filled/m/density -2",
      density: -2,
      mount: (mtrl, host) => {
        const create = mtrl.createButton as unknown as (config: Record<string, unknown>) => { element: HTMLElement };
        const button = create({ label: "Label" });
        // The factory's `label` is the accessible name; the visible text is
        // the button's content.
        button.element.append(Object.assign(document.createElement("span"), { textContent: "Label" }));
        host.append(button.element);
      },
      parts: [{ name: "root", selector: ".mtrl-button" }],
    },
  ];
  const rows = await harness.measure(cases);
  console.log(JSON.stringify({ component, source: harness.source, rows }, null, 2));
  await harness.close();
}
