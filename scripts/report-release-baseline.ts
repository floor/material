#!/usr/bin/env bun
// Nightly report on next: show how the release-owned stylesheet baseline
// (combined payloads, sources, contrast split, build inputs, SSR modes)
// differs from what the nightly build measures. Drift is expected between
// releases; this posts the diff and never fails the nightly.
import { appendFile } from "node:fs/promises";
import { measureCombinedPins, releaseBaselineDiff } from "./check-combined-stylesheet-pins";

const { measured, pinned } = await measureCombinedPins(process.cwd());
const changed = releaseBaselineDiff(measured, pinned);
const lines = [
  "## Nightly release-owned stylesheet baseline diff",
  "",
  changed.length === 0
    ? "No combined-value drift from the committed release baseline."
    : "The committed release baseline is expected to be stale on next until the next release; differences from the nightly build:",
  ...(changed.length === 0 ? [] : ["", "```text", ...changed, "```"]),
  "",
];
const report = lines.join("\n");
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, report);
