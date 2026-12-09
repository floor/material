#!/usr/bin/env bash
# Capture, sweep and engine-diff the lists-tail components.
# Hold the shared browser lock before running. This script does not take a slot
# and does not write under conformance/matrix.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
out=${1:-}
if [[ -z "$out" || "$out" != /* ]]; then
  echo "Usage: scripts/lists-run.sh /absolute/output-directory" >&2
  exit 2
fi
if [[ -f "$HOME/.local/pw-libs/env.sh" ]]; then
  # shellcheck disable=SC1091
  . "$HOME/.local/pw-libs/env.sh"
fi
echo "lists-run: the caller holds the shared browser lock. This script does not take a slot."
mkdir -p "$out/styles/styles" "$out/captures" "$out/reports" "$out/engines"
export LISTS_RUN_OUT="$out"
bun - <<'BUN'
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compileString } from "sass";
import { sassOptions } from "./scripts/build-styles.ts";
import { sourceHash } from "./scripts/conformance/matrix-hash.ts";

const out = process.env.LISTS_RUN_OUT;
if (!out) throw new Error("LISTS_RUN_OUT is unset");
const styles = join(out, "styles");
mkdirSync(join(styles, "styles"), { recursive: true });
const prelude = '@use "abstract/emit" as trace-emit with ($typescale-tokens: true, $direction-arms: true);\n';
const options = sassOptions();
const main = compileString(prelude + await Bun.file("src/styles/main.scss").text(), options).css;
const segmented = compileString(prelude + '@use "components/segmented-button";\n', options).css;
writeFileSync(join(styles, "styles.css"), main);
writeFileSync(join(styles, "styles/segmented-button.css"), segmented);
writeFileSync(join(styles, "source-hash"), (await sourceHash(process.cwd())) + "\n");
console.log(`lists-run: probe styles in ${styles}`);
BUN
bun run scripts/conformance/probe-sass-sidecar.ts "$out/sidecar.json" --dist="$out/styles" \
  ripple list checkbox segmented-button loading-indicator badge bottom-sheet
cat > "$out/sheets.json" <<'EOF'
{
  "list": ["styles.css"],
  "checkbox": ["styles.css"],
  "segmented-button": ["styles.css", "styles/segmented-button.css"],
  "loading-indicator": ["styles.css"],
  "badge": ["styles.css"],
  "bottom-sheet": ["styles.css"]
}
EOF
components=list,checkbox,segmented-button,loading-indicator,badge,bottom-sheet
bun run scripts/conformance/dump-probe-snapshots.ts \
  --styles-dir="$out/styles" --out="$out/captures" \
  --components="$components" --colour-probe --shape-probe
bun run scripts/conformance/probe-sweep-bindings.ts \
  --captures="$out/captures" --sidecar="$out/sidecar.json" \
  --sheets="$out/sheets.json" --out="$out/reports"
for id in list checkbox segmented-button loading-indicator badge bottom-sheet; do
  bun run conformance "$id" > "$out/engines/$id.chromium.json"
  bun run conformance "$id" --webkit > "$out/engines/$id.webkit.json"
done
bun - <<'BUN'
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(process.env.LISTS_RUN_OUT!, "engines");
const lines: string[] = [];
for (const name of readdirSync(dir).filter(file => file.endsWith(".chromium.json")).sort()) {
  const id = name.replace(/\.chromium\.json$/, "");
  const read = (engine: string) => JSON.parse(readFileSync(join(dir, `${id}.${engine}.json`), "utf8")) as {
    rows?: Array<{ id: string; parts?: unknown }>;
  };
  const chromium = read("chromium");
  const webkit = read("webkit");
  const digest = (rows: Array<{ id: string; parts?: unknown }> | undefined) =>
    new Map((rows ?? []).map(row => [row.id, JSON.stringify(row.parts ?? null)]));
  const left = digest(chromium.rows);
  const right = digest(webkit.rows);
  const ids = [...new Set([...left.keys(), ...right.keys()])].sort();
  const differed = ids.filter(row => left.get(row) !== right.get(row));
  lines.push(`${id}: ${ids.length} rows, ${differed.length} differ`);
  for (const row of differed.slice(0, 20)) lines.push(`  ${row}`);
}
writeFileSync(join(dir, "diff.txt"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
BUN
echo "lists-run: capture, sweep and engine diff finished under $out"
