import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { exportReferenceCatalogue, type MeasurementEvidence } from "./reference-resolver";

function readEvidence(value: unknown): MeasurementEvidence[] {
  if (!Array.isArray(value)) throw new Error("Expected an array of verified measurement entries");
  return value.map((entry: unknown, index) => {
    if (!entry || typeof entry !== "object" || !("token" in entry) || !("cataloguePage" in entry) ||
        typeof entry.token !== "string" || typeof entry.cataloguePage !== "string") {
      throw new Error(`Expected token and cataloguePage strings in measurement entry ${index + 1}`);
    }
    return { token: entry.token, cataloguePage: entry.cataloguePage };
  });
}

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: { out: { type: "string" }, measured: { type: "string" } },
});
const out = values.out ?? "analysis/reference-resolver.json";
const evidence = values.measured ? readEvidence(await Bun.file(values.measured).json()) : [];
const catalogue = exportReferenceCatalogue(evidence);
await mkdir(dirname(out), { recursive: true });
await Bun.write(out, JSON.stringify(catalogue, null, 2) + "\n");
console.log(`Reference catalogue: ${catalogue.counts.total} page entries, ${catalogue.counts.denominator} in denominator`);
