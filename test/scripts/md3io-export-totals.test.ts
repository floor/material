import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

// The global md3.io totals must count a token key once even when two family
// pages list it; summing the per-family files double-counts such tokens. The
// aggregation lives in its own module so it can be tested without the
// exporter's data dependencies. On code without that module this test fails.
const md3ioDir = resolve(import.meta.dir, "../../scripts/conformance/md3io");
const repo = resolve(import.meta.dir, "../..");

function runPython(source: string) {
  const proc = Bun.spawnSync(["python3", "-I", "-c", source], {
    cwd: repo,
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
}

const importTotals = `import sys; sys.path.insert(0, ${JSON.stringify(md3ioDir)}); from export_totals import global_totals, gate_line`;

const sample = `
import json
families = [
  ("alpha", [
    {"key": "md.comp.shared.token", "implementations": {"material": {"status": "match"}}},
    {"key": "md.comp.alpha.only", "implementations": {"material": {"status": "not-yet-measured"}}},
    {"key": "md.comp.na.token", "implementations": {"material": {"status": "not-applicable"}}},
    {"key": "not.a.token", "implementations": {"material": {"status": "match"}}},
    {"implementations": {"material": {"status": "match"}}},
  ]),
  ("beta", [
    {"key": "md.comp.shared.token", "implementations": {"material": {"status": "not-yet-measured"}}},
    {"key": "md.comp.beta.only", "implementations": {"material": {"status": "drift-candidate"}}},
    {"key": "md.comp.na.token", "implementations": {"material": {"status": "not-applicable"}}},
  ]),
]
totals = global_totals(families)
print(json.dumps(totals))
print(gate_line(totals))
`;

describe("md3.io global export totals", () => {
  test("a token listed on two family pages is counted once; only md.comp keys count; not-applicable is excluded", () => {
    const { code, out } = runPython(`${importTotals}\n${sample}`);
    expect(code).toBe(0);
    const lines = out.trim().split("\n");
    const totals = JSON.parse(lines[0]);
    // md.comp.shared.token, md.comp.alpha.only, md.comp.beta.only — the
    // not-applicable key is excluded, the non-md.comp key and the keyless
    // entry are ignored.
    expect(totals.denominator).toBe(3);
    expect(totals.excludedNotApplicable).toBe(1);
    expect(totals.measured).toBe(2);
    expect(totals.match).toBe(1);
    expect(totals.candidate).toBe(1);
    expect(totals.differs).toBe(0);
    expect(totals.notYetMeasured).toBe(1);
    // every printed bucket sums to the denominator
    expect(totals.match + totals.candidate + totals.differs + totals.notYetMeasured +
      totals.notMeasurable + totals.notImplemented + totals.acceptedDeviation + totals.noValue)
      .toBe(totals.denominator);
    expect(lines[1]).toContain("denominator 3, measured 2 (match 1, candidate 1, differs 0)");
  });

  test("a key measured on one page only is measured once, not zero or twice", () => {
    const { code, out } = runPython(`${importTotals}
import json
families = [
  ("alpha", [{"key": "md.comp.t.one", "implementations": {"material": {"status": "differs"}}}]),
  ("beta", [{"key": "md.comp.t.one", "implementations": {"material": {"status": "not-measurable"}}},
            {"key": "md.comp.t.two", "implementations": {"material": {"status": "not-measurable"}}}]),
]
print(json.dumps(global_totals(families)))`);
    expect(code).toBe(0);
    const totals = JSON.parse(out.trim());
    expect(totals.denominator).toBe(2);
    expect(totals.measured).toBe(1);
    expect(totals.differs).toBe(1);
    expect(totals.notMeasurable).toBe(1);
  });

  test("the denominator never exceeds the distinct md.comp token ids in the committed catalogue", () => {
    const { code, out } = runPython(`${importTotals}
import glob, json, os, re
cat = glob.glob(os.path.join(${JSON.stringify(repo)}, "conformance", "m3-tokens-all-components-*.json"))[0]
ids = set(re.findall(r"md\\.comp\\.[A-Za-z0-9_.()\\-]+", open(cat).read()))
families = [("all", [{"key": k, "implementations": {"material": {"status": "not-yet-measured"}}} for k in sorted(ids)])]
t = global_totals(families)
print(len(ids), t["denominator"])`);
    expect(code).toBe(0);
    const [catalogueCount, denominator] = out.trim().split(" ").map(Number);
    expect(denominator).toBeLessThanOrEqual(catalogueCount);
    expect(denominator).toBe(catalogueCount);
  });
});
