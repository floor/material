// scripts/check-combined-stylesheet-pins.ts
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, readFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import * as sass from "sass";

import type baseline from "./fixtures/sass-config-baseline.json";
import { componentStyles } from "./style-manifest";
import { combinedStylesheetPayloads, stylesheetBaseline, stylesheetPayloadDigest } from "./stylesheet-pins";

export const COMBINED_PINS_NOTICE =
  "This change moves the combined stylesheet pins. Nothing to do for you: the maintainers add the pin data (`bun run build && bun run pins:update --combined`) before the merge.";

export async function measureCombinedPins(root: string) {
  const fixture: typeof baseline = JSON.parse(await readFile(join(root, stylesheetBaseline), "utf8"));
  assert.equal(Bun.version, fixture.bun, "The frozen baseline uses the CI Bun version");
  assert.equal(sass.info, fixture.sass, "The frozen baseline uses the locked Sass compiler");

  const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");
  const compileMain = (style: "expanded" | "compressed"): string =>
    sass.compileString('@use "main";', {
      loadPaths: fixture.sourceOptions.loadPaths.map(path => resolve(root, path)), style, logger: sass.Logger.silent,
    }).css;

  // The contrast pin measures the compressed Sass entry before the build adds its banner.
  const contrast = compileMain("compressed");
  const measured = {
    sources: { main: sha256(compileMain("expanded")) },
    payloads: Object.fromEntries(await Promise.all(combinedStylesheetPayloads.map(async path =>
      [path, stylesheetPayloadDigest(await readFile(join(root, "dist", path), "utf8"))] as const))),
    contrastSplit: { sha256: sha256(contrast), length: contrast.length },
  };
  const pinned = {
    sources: { main: fixture.sources.main },
    payloads: Object.fromEntries(combinedStylesheetPayloads.map(path => [path, fixture.payloads[path]])),
    contrastSplit: fixture.contrastSplit,
  };
  return { fixture, measured, pinned };
}

/** Sass files the combined stylesheet entries load, from the compiler's own graph. */
export async function combinedStylesheetSources(root: string): Promise<string[]> {
  const fixture: typeof baseline = JSON.parse(await readFile(join(root, stylesheetBaseline), "utf8"));
  const loadPaths = fixture.sourceOptions.loadPaths.map(path => resolve(root, path));
  const entries = ['@use "main";'];
  if (existsSync(join(root, "src/styles/elements/_index.scss"))) entries.push('@use "elements";');
  if (existsSync(join(root, "src/styles/elements/_app-bars.scss"))) entries.push('@use "elements/app-bars";');
  if (existsSync(join(root, "src/styles/utilities/_ripple.scss"))) entries.push('@use "utilities/ripple";');
  for (const entry of Object.values(componentStyles)) {
    const source = entry.source;
    const file = join(root, "src/styles", source.replace(/\/([^/]+)$/, "/_$1.scss"));
    if (existsSync(file)) entries.push(`@use "${source}";`);
  }
  const loaded = new Set<string>();
  for (const entry of entries) {
    const compiled = sass.compileString(entry, { loadPaths, logger: sass.Logger.silent });
    for (const url of compiled.loadedUrls) {
      if (url.protocol !== "file:") continue;
      const path = relative(root, fileURLToPath(url)).split(sep).join("/");
      if (!path.startsWith("../") && path.endsWith(".scss")) loaded.add(path);
    }
  }
  return [...loaded].sort();
}

export function touchesCombinedStylesheet(changed: readonly string[], loaded: readonly string[]): boolean {
  const sources = new Set(loaded);
  return changed.some(file => file.startsWith("src/styles/") || (file.endsWith(".scss") && sources.has(file)));
}

async function reportStyleChange(root: string): Promise<void> {
  const changed = (await Bun.stdin.text()).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  // A path under src/styles/ is a combined source, and a diff with no Sass
  // file cannot be one. Both answers are known before the compiler graph.
  const run = changed.some(file => file.startsWith("src/styles/"))
    ? true
    : !changed.some(file => file.endsWith(".scss"))
      ? false
      : touchesCombinedStylesheet(changed, await combinedStylesheetSources(root));
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `run=${run}\n`);
  console.log(run ? "true" : "false");
}

async function reportNotice(root: string): Promise<void> {
  const { measured, pinned } = await measureCombinedPins(root);
  console.log(`Combined stylesheet measurements (CI ${process.env.GITHUB_RUN_ID ?? "local"})\n${JSON.stringify(measured, null, 2)}`);
  if (isDeepStrictEqual(measured, pinned)) {
    console.log("All four combined stylesheet pins match.");
    return;
  }
  console.log(`::notice::${COMBINED_PINS_NOTICE}`);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${COMBINED_PINS_NOTICE}\n`);
}

if (import.meta.main) {
  const root = process.cwd();
  if (process.argv.includes("--style-change")) {
    await reportStyleChange(root);
  } else if (process.argv.includes("--notice")) {
    await reportNotice(root);
  } else {
    const { measured, pinned } = await measureCombinedPins(root);
    console.log(`Combined stylesheet measurements (CI ${process.env.GITHUB_RUN_ID ?? "local"})\n${JSON.stringify(measured, null, 2)}`);
    assert.deepEqual(measured, pinned, "Combined stylesheet pins differ from the baseline");
    console.log("All four combined stylesheet pins match.");
  }
}
