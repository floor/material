#!/usr/bin/env bun
// Nightly report on next: show how the release-owned stylesheet baseline
// (combined payloads, sources, contrast split, build inputs, SSR modes)
// differs from what the nightly build measures. The workflow writes this
// report to an artifact and a separate nightly job posts it on its tracking
// issue; baseline drift never fails the nightly.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { measureCombinedPins, releaseBaselineDiff } from "./check-combined-stylesheet-pins";

export function renderReport(changed: readonly string[]): string {
  return [
    "## Nightly release-owned stylesheet baseline diff",
    "",
    changed.length === 0
      ? "No combined-value drift from the committed release baseline."
      : "The committed release baseline is expected to be stale on next until the next release; differences from the nightly build:",
    ...(changed.length === 0 ? [] : ["", "```text", ...changed, "```"]),
  ].join("\n");
}

if (import.meta.main) {
  const { measured, pinned } = await measureCombinedPins(process.cwd());
  const report = renderReport(releaseBaselineDiff(measured, pinned));
  console.log(report);
  const path = process.env.RELEASE_BASELINE_REPORT_PATH;
  if (path) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${report}\n`);
  }
}
