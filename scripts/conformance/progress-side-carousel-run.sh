#!/usr/bin/env bash
# Capture progress, side-sheet and carousel for the sprint train.
# Run this under the shared browser lock. The builder sandbox cannot take a lock slot.
# Usage: bash scripts/conformance/progress-side-carousel-run.sh <probe-styles-dir> <out-dir>
set -euo pipefail

styles=${1:?probe styles directory}
out=${2:?output directory}
if [[ ${styles} != /* || ${out} != /* ]]; then
  echo "Pass absolute paths for the probe styles directory and the output directory" >&2
  exit 1
fi
if [[ -z ${TMPDIR:-} || ${TMPDIR} != /* ]]; then
  echo "Set TMPDIR to an absolute scratch directory" >&2
  exit 1
fi

root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"
components=progress,side-sheet,carousel
mkdir -p "$out/captures" "$out/reports" "$out/measure"

bun run scripts/conformance/dump-probe-snapshots.ts --plan --components="$components" > "$out/plan.json"
bun run scripts/conformance/dump-probe-snapshots.ts \
  --styles-dir="$styles" --out="$out/captures" --components="$components" \
  --colour-probe --shape-probe --expect-plan="$out/plan.json"

bun run scripts/conformance/probe-sass-sidecar.ts "$out/sidecar.json" --dist="$styles"
# The default sidecar compiles every sheet, including ripple.

bun -e '
import { colourProbeTheme } from "./scripts/conformance/colour-probe-theme.ts";
import { SHAPE_PROBE_PX, STATE_PROBE_OPACITY } from "./scripts/conformance/probe-theme-manifest.ts";
const out = process.argv[1];
const snapshot = await Bun.file(`${out}/captures/progress.json`).json();
const css = snapshot.theme.css.find(sheet => sheet.file === "styles.css");
if (!css || !snapshot.theme.source) throw new Error("Progress capture has no stylesheet stamp");
const manifest = {
  schema: 1,
  sourceHash: snapshot.theme.source,
  css,
  colour: colourProbeTheme.hexByRole,
  shape: SHAPE_PROBE_PX,
  state: STATE_PROBE_OPACITY,
  typography: {},
  typographyCollisions: [],
};
await Bun.write(`${out}/manifest.json`, JSON.stringify(manifest, null, 2) + "\n");
await Bun.write(`${out}/sheets.json`, JSON.stringify({
  progress: ["styles.css"],
  "side-sheet": ["styles.css"],
  carousel: ["styles.css"],
}, null, 2) + "\n");
' "$out"

bun run scripts/conformance/probe-sweep-bindings.ts \
  --captures="$out/captures" --sidecar="$out/sidecar.json" --manifest="$out/manifest.json" \
  --sheets="$out/sheets.json" --out="$out/reports"

bun run scripts/conformance/measure-probe-bindings.ts --reports "$out/reports" --out "$out/measure"

bun -e '
const out = process.argv[1];
for (const id of ["progress", "side-sheet", "carousel"]) {
  const report = await Bun.file(`${out}/reports/${id}.probe-report.json`).json();
  console.log(`\n${id} remaining ${report.remaining.length}`);
  for (const row of report.remaining) console.log(`${row.state}\t${row.reason}\t${row.token}`);
}
for (const id of ["progress", "side-sheet", "carousel"]) {
  const file = Bun.file(`${out}/measure/${id}.real-theme-readings.json`);
  if (!await file.exists()) continue;
  const readings = await file.json();
  const byEngine = new Map(readings.map(row => [row.engine, row.cases]));
  const chromium = byEngine.get("chromium") ?? [];
  const webkit = byEngine.get("webkit") ?? [];
  const web = new Map(webkit.map(row => [JSON.stringify([row.id, row.case]), JSON.stringify(row.measurements ?? row.value ?? row)]));
  let diffs = 0;
  for (const row of chromium) {
    const key = JSON.stringify([row.id, row.case]);
    const other = web.get(key);
    if (other !== undefined && other !== JSON.stringify(row.measurements ?? row.value ?? row)) diffs++;
  }
  console.log(`${id} engine readings chromium ${chromium.length} webkit ${webkit.length} diffs ${diffs}`);
}
' "$out"

echo "progress-side-carousel capture finished: $out"
