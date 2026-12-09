#!/usr/bin/env bash
# Slider probe capture. The lead runs this under the shared browser lock.
# The seat sandbox cannot take a lock slot. Pass one absolute output directory.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
out=${1:?absolute output directory}
case "$out" in
  /*) ;;
  *) echo "sliders-run: output directory must be absolute" >&2; exit 2 ;;
esac
if [[ -z "${TMPDIR:-}" || "${TMPDIR}" != /* ]]; then
  echo "sliders-run: set TMPDIR to an absolute scratch directory" >&2
  exit 2
fi
mkdir -p "$out/colour" "$out/shape" "$out/sweep-colour" "$out/sweep-shape"
bun run build
bun run scripts/conformance/probe-sass-sidecar.ts "$out/sidecar.json" --dist="$root/dist" slider ripple
printf '%s\n' '{"slider":["styles.css"]}' > "$out/sheets.json"
bun run scripts/conformance/dump-probe-snapshots.ts \
  --styles-dir="$root/dist" --out="$out/colour" --components=slider --colour-probe
bun run scripts/conformance/dump-probe-snapshots.ts \
  --styles-dir="$root/dist" --out="$out/shape" --components=slider --shape-probe
bun run scripts/conformance/probe-sweep-bindings.ts \
  --captures="$out/colour" --sidecar="$out/sidecar.json" --sheets="$out/sheets.json" --out="$out/sweep-colour"
bun run scripts/conformance/probe-sweep-bindings.ts \
  --captures="$out/shape" --sidecar="$out/sidecar.json" --sheets="$out/sheets.json" --out="$out/sweep-shape"
bun run conformance --matrix --components=slider --preview="$out/slider-preview.json"
bun -e '
const file = process.argv[1];
const data = await Bun.file(file).json();
const components = data.components ?? [];
const slider = components.find(component => component.id === "slider");
if (!slider) throw new Error("slider preview has no slider component");
const differed = slider.properties.filter(row => row.material?.engines);
console.log(`slider preview: ${slider.properties.length} rows, ${differed.length} engine differences`);
for (const row of differed) console.log(`${row.id} ${JSON.stringify(row.material.engines)}`);
' "$out/slider-preview.json"
echo "sliders-run: colour and shape probes, both engines, sweep and engine diff written under $out"
