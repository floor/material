import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// The global md3.io totals must count each unique md.comp.* token key once
// across all family pages from committed repository inputs, keeping
// not-applicable and no-value outside the denominator and reporting each
// separately:
//   denominator = measured + notYetMeasured + notMeasurable + notImplemented + acceptedDeviation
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

describe("md3.io global export totals", () => {
  test("deduplicates by md.comp.* key and keeps not-applicable and no-value outside denominator", () => {
    const { code, out, err } = runPython(`${importTotals}
import json
families = [
  ("alpha", [
    {"key": "md.comp.shared.token", "implementations": {"material": {"status": "match"}}},
    {"key": "md.comp.alpha.only", "implementations": {"material": {"status": "not-yet-measured"}}},
    {"key": "md.comp.na.token", "implementations": {"material": {"status": "not-applicable"}}},
    {"key": "md.comp.noval.token", "implementations": {"material": {"status": "no-value"}}},
    {"key": "not.a.token", "implementations": {"material": {"status": "match"}}},
    {"implementations": {"material": {"status": "match"}}},
  ]),
  ("beta", [
    {"key": "md.comp.shared.token", "implementations": {"material": {"status": "not-yet-measured"}}},
    {"key": "md.comp.beta.only", "implementations": {"material": {"status": "drift-candidate"}}},
    {"key": "md.comp.na.token", "implementations": {"material": {"status": "not-applicable"}}},
    {"key": "md.comp.noval.token", "implementations": {"material": {"status": "no-value"}}},
  ]),
]
totals = global_totals(families)
print(json.dumps(totals))
print(gate_line(totals))`);
    expect(code, err).toBe(0);
    const [rawTotals, line] = out.trim().split("\n");
    const totals = JSON.parse(rawTotals!);
    expect(totals.denominator).toBe(3);
    expect(totals.measured).toBe(2);
    expect(totals.match).toBe(1);
    expect(totals.candidate).toBe(1);
    expect(totals.differs).toBe(0);
    expect(totals.notYetMeasured).toBe(1);
    expect(totals.notMeasurable).toBe(0);
    expect(totals.notImplemented).toBe(0);
    expect(totals.acceptedDeviation).toBe(0);
    expect(totals.excludedNotApplicable).toBe(1);
    expect(totals.excludedNoValue).toBe(1);
    expect(
      totals.measured
      + totals.notYetMeasured
      + totals.notMeasurable
      + totals.notImplemented
      + totals.acceptedDeviation,
    ).toBe(totals.denominator);
    expect(line).toContain("denominator 3, measured 2 (match 1, candidate 1, differs 0)");
    expect(line).toContain("(outside denominator: notApplicable 1, noValue 1)");
  });

  test("a key measured on one page only is measured once, not zero or twice", () => {
    const { code, out, err } = runPython(`${importTotals}
import json
families = [
  ("alpha", [{"key": "md.comp.t.one", "implementations": {"material": {"status": "not-measurable"}}}]),
  ("beta", [{"key": "md.comp.t.one", "implementations": {"material": {"status": "differs"}}},
            {"key": "md.comp.t.two", "implementations": {"material": {"status": "accepted-deviation"}}}]),
]
print(json.dumps(global_totals(families)))`);
    expect(code, err).toBe(0);
    const totals = JSON.parse(out.trim());
    expect(totals.denominator).toBe(2);
    expect(totals.measured).toBe(1);
    expect(totals.differs).toBe(1);
    expect(totals.acceptedDeviation).toBe(1);
    expect(totals.notMeasurable).toBe(0);
  });

  test("real export-families.py run from committed inputs satisfies the denominator identity", () => {
    const outDir = mkdtempSync(join(tmpdir(), "md3io-export-totals-"));
    try {
      const proc = Bun.spawnSync(["python3", "-I", join(md3ioDir, "export-families.py")], {
        cwd: repo,
        env: {
          ...process.env,
          M3_EXPORT_OUT: outDir,
          M3_MATRIX_WORKTREE: repo,
          M3_MATRIX_REF: "HEAD",
        },
        stdout: "pipe",
        stderr: "pipe",
      });
      const out = proc.stdout.toString();
      const err = proc.stderr.toString();
      expect(proc.exitCode, err || out).toBe(0);

      const familyFiles = readdirSync(outDir).filter(f => f.endsWith("-family.json"));
      expect(familyFiles).toHaveLength(37);

      const pins = JSON.parse(readFileSync(join(repo, "conformance/reference-pins.json"), "utf8"));
      const cat = JSON.parse(readFileSync(join(repo, pins.pins.m3AllComponents.file), "utf8"));
      const uniqueCatalogueTokens = new Set<string>();
      for (const comp of Object.values(cat.components) as { tokens: { token: string }[] }[]) {
        for (const tok of comp.tokens) {
          if (tok.token.startsWith("md.comp.")) uniqueCatalogueTokens.add(tok.token);
        }
      }

      const totalsDoc = JSON.parse(readFileSync(join(outDir, "totals.json"), "utf8"));
      const totals = totalsDoc.totals;
      expect(totals.measured).toBe(totals.match + totals.candidate + totals.differs);
      expect(totals.denominator).toBe(
        totals.measured
        + totals.notYetMeasured
        + totals.notMeasurable
        + totals.notImplemented
        + totals.acceptedDeviation,
      );
      expect(totals.denominator + totals.excludedNotApplicable + totals.excludedNoValue).toBe(
        uniqueCatalogueTokens.size,
      );
      expect(totals.excludedNoValue).toBe(0);
      expect(out).toContain(
        `denominator ${totals.denominator}, measured ${totals.measured}`,
      );
      expect(out).toContain(
        `(outside denominator: notApplicable ${totals.excludedNotApplicable}, noValue ${totals.excludedNoValue})`,
      );
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  test("export-families.py fails loudly when a required input or ref is missing", () => {
    const outDir = mkdtempSync(join(tmpdir(), "md3io-export-missing-"));
    try {
      const proc = Bun.spawnSync(["python3", "-I", join(md3ioDir, "export-families.py")], {
        cwd: repo,
        env: {
          ...process.env,
          M3_EXPORT_OUT: outDir,
          M3_MATRIX_WORKTREE: repo,
          M3_MATRIX_REF: "refs/does-not-exist-for-test",
        },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(proc.exitCode).not.toBe(0);
      expect(proc.stderr.toString()).toContain("invalid M3_MATRIX_REF");
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});
