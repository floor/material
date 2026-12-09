import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// The global md3.io totals must count each unique md.comp.* token key once
// across all family pages, keeping not-applicable and no-value outside the
// denominator and reporting each separately:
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

  test("real export-families.py run satisfies the denominator identity on deduplicated output", () => {
    const tmp = mkdtempSync(join(tmpdir(), "md3io-export-totals-"));
    try {
      const cacheDir = join(tmp, "cache");
      const flutterDir = join(tmp, "flutter");
      const outDir = join(tmp, "out");
      mkdirSync(cacheDir, { recursive: true });
      mkdirSync(flutterDir, { recursive: true });
      mkdirSync(outDir, { recursive: true });

      const dsdb = (setName: string, tokenNames: string[]) => ({
        system: {
          tokenSets: [{ name: `sys/tokenSets/${setName}`, tokenSetName: setName, displayName: setName }],
          tokens: tokenNames.map((tokenName, i) => ({
            name: `sys/tokenSets/${setName}/tokens/t${i}`,
            tokenName,
          })),
          values: [],
        },
      });

      // Shared measured token across two families + not-applicable (superseded) + no-value (absent from catalogue).
      writeFileSync(
        join(cacheDir, "carbon-buttons.json"),
        JSON.stringify(dsdb("md.comp.button", [
          "md.comp.button.filled.container.color",
          "md.comp.button.elevated.hovered.container.elevation",
        ])),
      );
      writeFileSync(
        join(cacheDir, "carbon-split-button.json"),
        JSON.stringify(dsdb("md.comp.split-button", [
          "md.comp.button.filled.container.color",
          "md.comp.navigation-bar.container.color",
        ])),
      );
      const indexPath = join(tmp, "index.json");
      writeFileSync(indexPath, JSON.stringify({
        Buttons: { file: "carbon-buttons.json" },
        "Split buttons": { file: "carbon-split-button.json" },
      }));
      const composePath = join(tmp, "compose.json");
      writeFileSync(composePath, JSON.stringify({ files: {} }));

      const proc = Bun.spawnSync(["python3", "-I", join(md3ioDir, "export-families.py")], {
        cwd: repo,
        env: {
          ...process.env,
          M3_EXPORT_CACHE: cacheDir,
          M3_EXPORT_INDEX: indexPath,
          M3_EXPORT_FLUTTER: flutterDir,
          M3_EXPORT_COMPOSE: composePath,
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
      // Shared button.filled.container.color counted once (in denominator);
      // navigation-bar.container.color is not-applicable (outside);
      // button.elevated.hovered.container.elevation is no-value (outside).
      expect(totals.denominator).toBe(1);
      expect(totals.measured).toBe(1);
      expect(totals.excludedNotApplicable).toBe(1);
      expect(totals.excludedNoValue).toBe(1);
      expect(out).toContain(
        `denominator ${totals.denominator}, measured ${totals.measured}`,
      );
      expect(out).toContain(
        `(outside denominator: notApplicable ${totals.excludedNotApplicable}, noValue ${totals.excludedNoValue})`,
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
