#!/usr/bin/env bun
// scripts/check-extended-fab-baseline-typography.ts
/**
 * #1776: the baseline Extended FAB label typography.
 *
 * M3 baseline Extended FAB uses LabelLarge: 14px / 20px / 500 / 0.1px. The
 * shipped component sheet keeps the plain family (Google Sans Text first after
 * #1801, Roboto fallback) and its literal LabelLarge metrics.
 * LabelLarge and TitleSmall share all four metrics, so the role is identified
 * from the opt-in typescale-token profile declaration and the conformance
 * role resolver, not from the metrics alone.
 *
 *   bun run scripts/check-extended-fab-baseline-typography.ts
 *   bun run scripts/check-extended-fab-baseline-typography.ts --repo <checkout>
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { webkit, type Browser, type BrowserContext } from "playwright";
import { launchChromium } from "./browser-profile";
import { measureMetric } from "./conformance/matrix-metrics";
import type { CaseResult } from "./conformance/measure";

const args = process.argv.slice(2);
const valueOf = (flag: string): string | undefined => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
};
const root = resolve(valueOf("--repo") ?? resolve(import.meta.dir, ".."));
const options = { loadPaths: [resolve(root, "src/styles")], style: "expanded" as const, logger: Logger.silent };
const compile = (source: string): string => compileString(source, options).css;
const sharedCss = [
  compile('@use "base/tokens";'),
  compile('@use "themes/baseline";'),
  compile('@use "utilities/ripple";'),
].join("\n");
const defaultExtended = compile('@use "components/extended-fab";');
const profileExtended = compile('@use "config" with ($typescale-tokens: true);\n@use "components/extended-fab";');

const bundle = await Bun.build({
  entrypoints: ["extended-fab-baseline-typography-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^extended-fab-baseline-typography-entry\.ts$/ }, () => ({
        path: resolve(root, "extended-fab-baseline-typography-entry.ts"),
      }));
      build.onLoad({ filter: /extended-fab-baseline-typography-entry\.ts$/ }, () => ({
        contents: `
import { createExtendedFab } from ${JSON.stringify(resolve(root, "src/components/extended-fab/index.ts"))};
import { defineExtendedFab } from ${JSON.stringify(resolve(root, "src/elements/extended-fab.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
const w = window as unknown as Record<string, unknown>;
w.createExtendedFab = createExtendedFab;
w.defineExtendedFab = defineExtendedFab;
w.registerStyles = registerStyles;
`,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const LABEL_LARGE = {
  fontSize: "14px",
  lineHeight: "20px",
  fontWeight: "500",
  letterSpacing: "0.1px",
} as const;
const EXISTING_FAMILY = "Google Sans Text";
const VARIANTS = ["primary-container", "primary", "secondary", "tertiary"] as const;
const pageHtml = `<!doctype html><html lang="en" data-theme="baseline" data-theme-mode="light"><head><meta charset="utf-8">
<style>body{margin:0;padding:24px;display:flex;gap:24px;flex-wrap:wrap}</style></head><body></body></html>`;

type Page = Awaited<ReturnType<BrowserContext["newPage"]>>;
type Reading = {
  fontFamily: string;
  fontSize: string;
  lineHeight: string;
  fontWeight: string;
  letterSpacing: string;
  declaration: Record<string, string>;
  declarationRoles: string[];
  resolvedTokens: Record<string, string>;
  titleSmallProbe: Record<string, string>;
  labelLargeProbe: Record<string, string>;
  actualFace: { available: boolean; detail: string };
};

const openPage = async (target: Browser | BrowserContext, extendedCss: string): Promise<Page> => {
  const page = await target.newPage({ viewport: { width: 900, height: 600 } });
  await page.setContent(pageHtml);
  await page.addStyleTag({ content: `${sharedCss}\n${extendedCss}` });
  await page.addScriptTag({ content: js });
  await page.evaluate((sheet) => {
    const w = window as unknown as {
      registerStyles: (sheets: Record<string, string>) => void;
      defineExtendedFab: () => void;
    };
    w.registerStyles({ "extended-fab": sheet });
    w.defineExtendedFab();
  }, extendedCss);
  return page;
};

const measure = async (page: Page, kind: "factory" | "element", variant: string): Promise<Reading> => {
  return page.evaluate(({ kind, variant }) => {
    document.body.replaceChildren();
    const htmlStyle = document.documentElement.style;
    for (const role of ["label-large", "title-small"]) {
      for (const name of ["font-size", "line-height", "letter-spacing", "font-weight"]) {
        htmlStyle.removeProperty(`--mtrl-sys-typescale-${role}-${name}`);
      }
    }
    const icon = '<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path fill="currentColor" d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z"/></svg>';
    let root: HTMLElement;
    if (kind === "factory") {
      const w = window as unknown as { createExtendedFab: (config: Record<string, unknown>) => { element: HTMLElement } };
      const fab = w.createExtendedFab({ icon, text: "Create", ariaLabel: "Create", size: "baseline", variant });
      document.body.append(fab.element);
      root = fab.element;
    } else {
      const el = document.createElement("m-extended-fab");
      el.setAttribute("icon", icon);
      el.setAttribute("size", "baseline");
      el.setAttribute("variant", variant);
      el.textContent = "Create";
      document.body.append(el);
      root = el.shadowRoot!.querySelector<HTMLElement>(".mtrl-extended-fab")!;
    }
    const text = root.querySelector<HTMLElement>(".mtrl-extended-fab__text")!;
    const style = getComputedStyle(text);
    const declaration: Record<string, string> = {};
    for (const sheet of Array.from(document.styleSheets)) {
      let rules: CSSRuleList | undefined;
      try { rules = sheet.cssRules; } catch { continue; }
      for (const rule of Array.from(rules ?? [])) {
        if (!(rule instanceof CSSStyleRule)) continue;
        if (!rule.selectorText?.trim().endsWith(".mtrl-extended-fab--baseline .mtrl-extended-fab__text")) continue;
        for (const property of ["font-family", "font-size", "line-height", "letter-spacing", "font-weight"]) {
          const value = rule.style.getPropertyValue(property);
          if (value) declaration[property] = value;
        }
      }
    }
    const declarationRoles = new Set<string>();
    for (const value of Object.values(declaration)) {
      for (const match of value.matchAll(/--mtrl-sys-typescale-([a-z0-9-]+)-(?:font-size|font-weight|line-height|letter-spacing|font)\b/g)) {
        declarationRoles.add(match[1]!);
      }
    }
    const metrics = () => ({
      fontFamily: getComputedStyle(text).fontFamily,
      fontSize: getComputedStyle(text).fontSize,
      lineHeight: getComputedStyle(text).lineHeight,
      fontWeight: getComputedStyle(text).fontWeight,
      letterSpacing: getComputedStyle(text).letterSpacing,
    });
    // TitleSmall shares LabelLarge's metrics; perturb it and expect no change.
    htmlStyle.setProperty("--mtrl-sys-typescale-title-small-font-size", "31px");
    htmlStyle.setProperty("--mtrl-sys-typescale-title-small-line-height", "32px");
    htmlStyle.setProperty("--mtrl-sys-typescale-title-small-letter-spacing", "0.3px");
    htmlStyle.setProperty("--mtrl-sys-typescale-title-small-font-weight", "600");
    const titleSmallProbe = metrics();
    for (const name of ["font-size", "line-height", "letter-spacing", "font-weight"]) {
      htmlStyle.removeProperty(`--mtrl-sys-typescale-title-small-${name}`);
    }
    // Perturb LabelLarge and expect the label to follow in the token profile.
    htmlStyle.setProperty("--mtrl-sys-typescale-label-large-font-size", "19px");
    htmlStyle.setProperty("--mtrl-sys-typescale-label-large-line-height", "29px");
    htmlStyle.setProperty("--mtrl-sys-typescale-label-large-letter-spacing", "0.35px");
    htmlStyle.setProperty("--mtrl-sys-typescale-label-large-font-weight", "600");
    const labelLargeProbe = metrics();
    for (const name of ["font-size", "line-height", "letter-spacing", "font-weight"]) {
      htmlStyle.removeProperty(`--mtrl-sys-typescale-label-large-${name}`);
    }
    const ctx = document.createElement("canvas").getContext("2d")!;
    const width = (font: string) => {
      ctx.font = font;
      return ctx.measureText("mmwmwi MMWWWI 0123456789").width;
    };
    const wMono = width('500 14px "Google Sans Text", monospace');
    const wSerif = width('500 14px "Google Sans Text", serif');
    const wPlainMono = width("500 14px monospace");
    const wPlainSerif = width("500 14px serif");
    const canvasAvailable = Math.abs(wMono - wSerif) < 0.01 && (Math.abs(wMono - wPlainMono) > 0.01 || Math.abs(wSerif - wPlainSerif) > 0.01);
    const rootStyle = getComputedStyle(document.documentElement);
    const token = (name: string) => rootStyle.getPropertyValue(`--mtrl-sys-typescale-label-large-${name}`).trim();
    return {
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      lineHeight: style.lineHeight,
      fontWeight: style.fontWeight,
      letterSpacing: style.letterSpacing,
      declaration,
      declarationRoles: [...declarationRoles].sort(),
      resolvedTokens: {
        font: token("font"),
        fontSize: token("font-size"),
        lineHeight: token("line-height"),
        letterSpacing: token("letter-spacing"),
        fontWeight: token("font-weight"),
      },
      titleSmallProbe,
      labelLargeProbe,
      actualFace: {
        available: canvasAvailable,
        detail: `canvas widths mono=${wMono.toFixed(2)} serif=${wSerif.toFixed(2)} plainMono=${wPlainMono.toFixed(2)} plainSerif=${wPlainSerif.toFixed(2)}`,
      },
    };
  }, { kind, variant });
};

const firstFamily = (value: string): string => (value.split(",")[0] ?? "").trim().replace(/^["']|["']$/g, "");
const failures: string[] = [];
const check = (ok: boolean, message: string): void => {
  if (ok) console.log(`  ok ${message}`);
  else failures.push(message);
};
const eq = (actual: unknown, expected: unknown, message: string): void => {
  try { assert.deepEqual(actual, expected); console.log(`  ok ${message}`); }
  catch { failures.push(`${message}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`); }
};

const roleFor = (reading: Reading): string | null => {
  const nominal = {
    size: LABEL_LARGE.fontSize,
    weight: LABEL_LARGE.fontWeight,
    lineHeight: LABEL_LARGE.lineHeight,
    tracking: LABEL_LARGE.letterSpacing,
  };
  const part = {
    style: {
      fontSize: reading.fontSize,
      fontWeight: reading.fontWeight,
      lineHeight: reading.lineHeight,
      letterSpacing: reading.letterSpacing,
    },
    rect: { x: 0, y: 0, width: 10, height: 10 },
    roleDeclarations: reading.declarationRoles,
  };
  const parts = { text: part };
  const row: CaseResult = {
    id: "baseline", state: "rest", density: 0, zoom: 1, parts,
    themes: { palettes: { light: {}, dark: {}, seed: {} }, light: parts, dark: parts, seed: parts },
    metrics: { compact: parts, shapeProfile: parts, typography: { LabelLarge: nominal, TitleSmall: nominal } },
  };
  return measureMetric({ part: "text", kind: "typography", style: "fontSize" }, [row], reading.fontSize, "baseline").role;
};

const runEngine = async (target: Browser | BrowserContext, engine: string): Promise<void> => {
  const page = await openPage(target, defaultExtended);
  const profile = await openPage(target, profileExtended);
  try {
    const variants: Array<[string, "factory" | "element", string]> = [];
    for (const variant of VARIANTS) variants.push([`factory ${variant}`, "factory", variant]);
    variants.push(["element default", "element", "primary-container"]);
    for (const [label, kind, variant] of variants) {
      const reading = await measure(page, kind, variant);
      const at = `${engine} ${label}`;
      check(firstFamily(reading.fontFamily) === EXISTING_FAMILY, `${at}: keeps existing CSS family (${reading.fontFamily})`);
      eq(reading.fontSize, LABEL_LARGE.fontSize, `${at}: literal fontSize is ${LABEL_LARGE.fontSize}`);
      eq(reading.lineHeight, LABEL_LARGE.lineHeight, `${at}: literal lineHeight is ${LABEL_LARGE.lineHeight}`);
      eq(reading.fontWeight, LABEL_LARGE.fontWeight, `${at}: literal fontWeight is ${LABEL_LARGE.fontWeight}`);
      eq(reading.letterSpacing, LABEL_LARGE.letterSpacing, `${at}: literal letterSpacing is ${LABEL_LARGE.letterSpacing}`);
      eq([reading.resolvedTokens.fontSize, reading.resolvedTokens.lineHeight, reading.resolvedTokens.letterSpacing, reading.resolvedTokens.fontWeight],
        [LABEL_LARGE.fontSize, LABEL_LARGE.lineHeight, LABEL_LARGE.letterSpacing, LABEL_LARGE.fontWeight],
        `${at}: resolved LabelLarge type tokens match the literal metrics`);
      if (kind === "factory" && variant === "primary-container") {
        const declaration = reading.declaration;
        check((declaration["font-family"] ?? "").includes("--mtrl-ref-typeface-plain") && (declaration["font-family"] ?? "").includes("Roboto"),
          `${at}: default CSS declaration keeps the plain family token with Roboto fallback (${declaration["font-family"]})`);
        eq([declaration["font-size"], declaration["line-height"], declaration["letter-spacing"], declaration["font-weight"]],
          [LABEL_LARGE.fontSize, LABEL_LARGE.lineHeight, LABEL_LARGE.letterSpacing, LABEL_LARGE.fontWeight],
          `${at}: default CSS declaration literals match LabelLarge`);
        console.log(`  info ${at}: actual platform face available=${reading.actualFace.available} (${reading.actualFace.detail})`);
      }
    }
    for (const variant of VARIANTS) {
      const reading = await measure(profile, "factory", variant);
      const at = `${engine} profile factory ${variant}`;
      check(firstFamily(reading.fontFamily) === EXISTING_FAMILY, `${at}: keeps existing CSS family (${reading.fontFamily})`);
      const declaration = reading.declaration;
      check((declaration["font-family"] ?? "").includes("--mtrl-sys-typescale-label-large-font"), `${at}: profile declaration font-family is the LabelLarge role token`);
      check((declaration["font-size"] ?? "").includes("--mtrl-sys-typescale-label-large-font-size"), `${at}: profile declaration font-size is the LabelLarge role token`);
      check((declaration["line-height"] ?? "").includes("--mtrl-sys-typescale-label-large-line-height"), `${at}: profile declaration line-height is the LabelLarge role token`);
      check((declaration["letter-spacing"] ?? "").includes("--mtrl-sys-typescale-label-large-letter-spacing"), `${at}: profile declaration letter-spacing is the LabelLarge role token`);
      check((declaration["font-weight"] ?? "").includes("--mtrl-sys-typescale-label-large-font-weight"), `${at}: profile declaration font-weight is the LabelLarge role token`);
      eq(reading.declarationRoles, ["label-large"], `${at}: declaration names only the LabelLarge role`);
      eq([reading.fontSize, reading.lineHeight, reading.fontWeight, reading.letterSpacing],
        [LABEL_LARGE.fontSize, LABEL_LARGE.lineHeight, LABEL_LARGE.fontWeight, LABEL_LARGE.letterSpacing],
        `${at}: token profile metrics match LabelLarge`);
      eq(roleFor(reading), "LabelLarge", `${at}: conformance role resolver identifies LabelLarge despite identical TitleSmall metrics`);
      eq(reading.titleSmallProbe.fontSize, LABEL_LARGE.fontSize, `${at}: ignores TitleSmall size`);
      eq(reading.titleSmallProbe.lineHeight, LABEL_LARGE.lineHeight, `${at}: ignores TitleSmall lineHeight`);
      eq(reading.titleSmallProbe.letterSpacing, LABEL_LARGE.letterSpacing, `${at}: ignores TitleSmall letterSpacing`);
      eq(reading.titleSmallProbe.fontWeight, LABEL_LARGE.fontWeight, `${at}: ignores TitleSmall weight`);
      eq([reading.labelLargeProbe.fontSize, reading.labelLargeProbe.lineHeight, reading.labelLargeProbe.letterSpacing, reading.labelLargeProbe.fontWeight],
        ["19px", "29px", "0.35px", "600"], `${at}: follows LabelLarge role tokens`);
    }
    if (engine === "chromium") {
      await measure(page, "factory", "primary-container");
      const cdp = await (target as BrowserContext).newCDPSession(page);
      await cdp.send("DOM.enable");
      await cdp.send("CSS.enable");
      const document = await cdp.send("DOM.getDocument") as { root: { nodeId: number } };
      const queried = await cdp.send("DOM.querySelector", { nodeId: document.root.nodeId, selector: ".mtrl-extended-fab__text" }) as { nodeId: number };
      if (queried.nodeId) {
        const fonts = await cdp.send("CSS.getPlatformFontsForNode", { nodeId: queried.nodeId }) as { fonts: Array<{ familyName: string; glyphCount: number }> };
        const families = fonts.fonts.map(font => font.familyName);
        console.log(`  info ${engine}: platform fonts ${JSON.stringify(families)}`);
      } else {
        console.log(`  info ${engine}: platform font query found no text node`);
      }
    }
  } finally {
    await page.close();
    await profile.close();
  }
};

const chromium = await launchChromium({ headless: true });
try {
  await runEngine(chromium, "chromium");
} finally {
  await chromium.close();
}
const skipMissingWebkit = process.argv.includes("--skip-missing-webkit");
let webkitBrowser: Browser | null = null;
try {
  webkitBrowser = await webkit.launch({ headless: true });
} catch (error) {
  if (!skipMissingWebkit) throw error;
  console.log("extended-fab-baseline-typography: WebKit not installed here, skipped by --skip-missing-webkit");
}
if (webkitBrowser) {
  try {
    await runEngine(webkitBrowser, "webkit");
  } finally {
    await webkitBrowser.close();
  }
}

assert.deepEqual(failures, [], `extended-fab baseline typography check failed:\n${failures.join("\n")}`);
console.log("Extended FAB baseline label typography check passed.");
