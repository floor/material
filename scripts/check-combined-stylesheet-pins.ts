// scripts/check-combined-stylesheet-pins.ts
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import * as sass from "sass";

import type baseline from "./fixtures/sass-config-baseline.json";
import {
  canWaiveCombinedStylesheetPins,
  combinedStylesheetPayloads,
  outsidePinNoticeContext,
  readPullChangedFiles,
  stylesheetBaseline,
  stylesheetPayloadDigest,
} from "./stylesheet-pins";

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

if (import.meta.main) {
  const { measured, pinned } = await measureCombinedPins(process.cwd());
  console.log(`Combined stylesheet measurements (CI ${process.env.GITHUB_RUN_ID ?? "local"})\n${JSON.stringify(measured, null, 2)}`);
  try {
    assert.deepEqual(measured, pinned, "Combined stylesheet pins differ from the baseline");
    console.log("All four combined stylesheet pins match.");
  } catch (error) {
    const outside = await outsidePinNoticeContext(process.env);
    const changedFiles = outside.outside && outside.baseSha ? readPullChangedFiles(outside.baseSha) : null;
    if (canWaiveCombinedStylesheetPins(outside, changedFiles)) {
      console.log(
        `combined-stylesheet-pins:check: notice: outside pull request${outside.number === undefined ? "" : ` #${outside.number}`} moved combined stylesheet pins via its src/styles/ change; maintainers refresh pins on carry`,
      );
    } else {
      throw error;
    }
  }
}
