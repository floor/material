// scripts/check-combined-stylesheet-pins.ts
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as sass from "sass";

import type baseline from "./fixtures/sass-config-release-baseline.json";
import { combinedStylesheetPayloads, releaseBaseline, stylesheetPayloadDigest } from "./stylesheet-pins";

export interface ReleaseMeasurements {
  buildInputs: Record<string, string>;
  sources: Record<string, string>;
  payloads: Record<string, string>;
  contrastSplit: { sha256: string; length: number };
  ssr: { modes: Record<string, string> };
}

export async function measureCombinedPins(root: string) {
  const fixture: typeof baseline = JSON.parse(await readFile(join(root, releaseBaseline), "utf8"));
  assert.equal(Bun.version, fixture.bun, "The frozen baseline uses the CI Bun version");
  assert.equal(sass.info, fixture.sass, "The frozen baseline uses the locked Sass compiler");

  const sha256 = (text: string | Buffer): string => createHash("sha256").update(text).digest("hex");
  const loadPaths = fixture.sourceOptions.loadPaths.map(path => resolve(root, path));
  const compileEntry = (entry: string, style: "expanded" | "compressed" = "expanded"): string =>
    sass.compileString(`@use "${entry}";`, { loadPaths, style, logger: sass.Logger.silent }).css;
  const compileMain = (style: "expanded" | "compressed"): string => compileEntry("main", style);

  // The contrast pin measures the compressed Sass entry before the build adds its banner.
  const contrast = compileMain("compressed");
  const buildInputs = Object.fromEntries(await Promise.all(Object.keys(fixture.buildInputs).map(async path =>
    [path, sha256(await readFile(join(root, path)))] as const)));
  const sources = Object.fromEntries(Object.keys(fixture.sources).map(entry => [entry, sha256(compileEntry(entry))]));
  const payloads = Object.fromEntries(await Promise.all(combinedStylesheetPayloads.map(async path =>
    [path, stylesheetPayloadDigest(await readFile(join(root, "dist", path), "utf8"))] as const)));
  const ssrModes: Record<string, string> = {};
  const random = Math.random;
  Math.random = () => 0.123456;
  try {
    if (fixture.ssr.rows.length === 0) {
      ssrModes.inline = sha256("");
      ssrModes.link = sha256("");
    } else {
      const { renderElement } = await import(pathToFileURL(join(root, "dist/ssr/index.js")).href) as typeof import("../src/ssr");
      for (const mode of ["inline", "link"] as const) {
        const hash = createHash("sha256");
        for (const row of fixture.ssr.rows) hash.update(row.tag + "\0").update(renderElement(row.tag, row.attributes, row.children,
          mode === "link" ? { styles: "link", cssBase: "/assets/css" } : {})).update("\0");
        ssrModes[mode] = hash.digest("hex");
      }
    }
  } finally {
    Math.random = random;
  }
  const measured: ReleaseMeasurements = {
    buildInputs,
    sources,
    payloads,
    contrastSplit: { sha256: sha256(contrast), length: contrast.length },
    ssr: { modes: ssrModes },
  };
  const pinned: ReleaseMeasurements = {
    buildInputs: fixture.buildInputs,
    sources: fixture.sources,
    payloads: Object.fromEntries(combinedStylesheetPayloads.map(path => [path, fixture.payloads[path]])),
    contrastSplit: fixture.contrastSplit,
    ssr: { modes: fixture.ssr.modes },
  };
  return { fixture, measured, pinned };
}

export function releaseBaselineDiff(measured: unknown, pinned: unknown): string[] {
  const lines: string[] = [];
  const walk = (left: unknown, right: unknown, prefix: string): void => {
    if (left !== null && typeof left === "object" && right !== null && typeof right === "object" &&
        !Array.isArray(left) && !Array.isArray(right)) {
      const a = left as Record<string, unknown>;
      const b = right as Record<string, unknown>;
      for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
        walk(a[key], b[key], prefix ? `${prefix}.${key}` : key);
      }
      return;
    }
    if (left !== right) lines.push(`~ ${prefix}: ${JSON.stringify(right)} -> ${JSON.stringify(left)}`);
  };
  walk(measured, pinned, "");
  return lines;
}

if (import.meta.main) {
  const { measured, pinned } = await measureCombinedPins(process.cwd());
  console.log(`Release-owned stylesheet baseline measurements (CI ${process.env.GITHUB_RUN_ID ?? "local"})\n${JSON.stringify(measured, null, 2)}`);
  assert.deepEqual(measured, pinned, "Release-owned stylesheet baseline differs from the built tree; refresh at the release cut with bun run pins:update --combined");
  console.log("Release-owned stylesheet baseline matches the build.");
}
