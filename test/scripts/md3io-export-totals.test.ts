import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

// The global md3.io totals must count a token key once even when two family
// pages list it; summing the per-family files double-counts such tokens. The
// aggregation lives in its own module so it can be tested without the
// exporter's data dependencies. On code without that module this test fails.
const md3ioDir = resolve(import.meta.dir, "../../scripts/conformance/md3io");

function runPython(source: string) {
  const proc = Bun.spawnSync(["python3", "-I", "-c", source], {
    cwd: resolve(md3ioDir, "../../.."),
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
  ]),
  ("beta", [
    {"key": "md.comp.shared.token", "implementations": {"material": {"status": "not-yet-measured"}}},
    {"key": "md.comp.beta.only", "implementations": {"material": {"status": "drift-candidate"}}},
  ]),
]
totals = global_totals(families)
print(json.dumps(totals))
print(gate_line(totals))
`;

describe("md3.io global export totals", () => {
  test("a token listed on two family pages is counted once", () => {
    const { code, out } = runPython(`${importTotals}\n${sample}`);
    expect(code).toBe(0);
    const lines = out.trim().split("\n");
    const totals = JSON.parse(lines[0]);
    expect(totals.denominator).toBe(3);
    expect(totals.measured).toBe(2);
    expect(totals.match).toBe(1);
    expect(totals.candidate).toBe(1);
    expect(totals.differs).toBe(0);
    expect(totals.notYetMeasured).toBe(1);
    expect(lines[1]).toContain("denominator 3, measured 2 (match 1, candidate 1, differs 0)");
  });

  test("a key measured on one page only is measured once, not zero or twice", () => {
    const { code, out } = runPython(`${importTotals}
import json
families = [
  ("alpha", [{"key": "t.one", "implementations": {"material": {"status": "differs"}}}]),
  ("beta", [{"key": "t.one", "implementations": {"material": {"status": "not-measurable"}}},
            {"key": "t.two", "implementations": {"material": {"status": "not-measurable"}}}]),
]
print(json.dumps(global_totals(families)))`);
    expect(code).toBe(0);
    const totals = JSON.parse(out.trim());
    expect(totals.denominator).toBe(2);
    expect(totals.measured).toBe(1);
    expect(totals.differs).toBe(1);
    expect(totals.notMeasurable).toBe(1);
  });
});
