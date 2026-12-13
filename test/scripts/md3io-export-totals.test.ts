import { describe, expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

function makeTempWorktree(customize: (wt: string) => void): string {
  const wt = mkdtempSync(join(tmpdir(), "md3io-wt-"));
  for (const name of ["node_modules", "package.json", "tsconfig.json", "src", ".git"]) {
    symlinkSync(join(repo, name), join(wt, name));
  }
  mkdirSync(join(wt, "conformance"), { recursive: true });
  for (const name of readdirSync(join(repo, "conformance"))) {
    symlinkSync(join(repo, "conformance", name), join(wt, "conformance", name));
  }
  mkdirSync(join(wt, "scripts", "conformance"), { recursive: true });
  for (const name of readdirSync(join(repo, "scripts", "conformance"))) {
    symlinkSync(join(repo, "scripts", "conformance", name), join(wt, "scripts", "conformance", name));
  }
  customize(wt);
  return wt;
}

function runExporter(wt: string, extraEnv: Record<string, string> = {}) {
  const outDir = join(wt, ".export-out");
  const proc = Bun.spawnSync(["python3", "-I", join(md3ioDir, "export-families.py")], {
    cwd: wt,
    env: {
      ...process.env,
      M3_EXPORT_OUT: outDir,
      M3_MATRIX_WORKTREE: wt,
      M3_MATRIX_REF: "HEAD",
      ...extraEnv,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString(), outDir };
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

  // It spawns processes.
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
      const expectedCommit = Bun.spawnSync(["git", "-C", repo, "rev-parse", "HEAD"], { stdout: "pipe" }).stdout.toString().trim();
      const expectedBranch = Bun.spawnSync(["git", "-C", repo, "rev-parse", "--abbrev-ref", "HEAD"], { stdout: "pipe" }).stdout.toString().trim();
      expect(totalsDoc.material.commit).toBe(expectedCommit);
      expect(totalsDoc.material.commit).toMatch(/^[0-9a-f]{40}$/i);
      if (expectedBranch && expectedBranch !== "HEAD") {
        expect(totalsDoc.material.branch).toBe(expectedBranch);
      } else {
        expect("branch" in totalsDoc.material).toBe(false);
      }
      expect(totalsDoc.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/);
      expect(Number.isNaN(Date.parse(totalsDoc.generatedAt))).toBe(false);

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
      expect(totals.excludedNoValue).toBeGreaterThan(0);
      // Every token classified as no-value must carry null in the committed M3 catalogue
      // (non-null typescale/palette tokens such as outlined-segmented-button label-text scalars stay in denominator).
      const catalogueValues = new Map<string, Set<unknown>>();
      for (const comp of Object.values(cat.components) as { tokens: { token: string; value: unknown }[] }[]) {
        for (const tok of comp.tokens) {
          if (!tok.token.startsWith("md.comp.")) continue;
          const vals = catalogueValues.get(tok.token) ?? new Set<unknown>();
          vals.add(tok.value);
          catalogueValues.set(tok.token, vals);
        }
      }
      const noValueTokens = new Set<string>();
      for (const file of familyFiles) {
        const fam = JSON.parse(readFileSync(join(outDir, file), "utf8"));
        for (const t of fam.tokens as { key: string; implementations: { material: { status: string } } }[]) {
          if (t.implementations.material.status === "no-value") noValueTokens.add(t.key);
        }
      }
      for (const name of noValueTokens) {
        expect(catalogueValues.get(name)?.has(null), `non-null token marked no-value: ${name}`).toBe(true);
      }
      for (const prop of ["font", "size", "weight", "line-height", "tracking"]) {
        expect(noValueTokens.has(`md.comp.outlined-segmented-button.label-text.${prop}`)).toBe(false);
      }
      expect(noValueTokens.has("md.comp.outlined-segmented-button.label-text.type")).toBe(true);
      expect(noValueTokens.has("md.comp.navigation-drawer.scrim.color")).toBe(false);
      expect(out).toContain(
        `denominator ${totals.denominator}, measured ${totals.measured}`,
      );
      expect(out).toContain(
        `(outside denominator: notApplicable ${totals.excludedNotApplicable}, noValue ${totals.excludedNoValue})`,
      );
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 30_000);

  test("stamps explicit M3_MATERIAL_BRANCH and M3_EXPORT_GENERATED_AT, and omits branch on a bare SHA ref", () => {
    const expectedCommit = Bun.spawnSync(["git", "-C", repo, "rev-parse", "HEAD"], { stdout: "pipe" }).stdout.toString().trim();
    const explicitOut = mkdtempSync(join(tmpdir(), "md3io-export-stamp-explicit-"));
    const detachedOut = mkdtempSync(join(tmpdir(), "md3io-export-stamp-detached-"));
    try {
      const stampTime = "2026-12-12T18:30:00Z";
      const explicit = Bun.spawnSync(["python3", "-I", join(md3ioDir, "export-families.py")], {
        cwd: repo,
        env: {
          ...process.env,
          M3_EXPORT_OUT: explicitOut,
          M3_MATRIX_WORKTREE: repo,
          M3_MATRIX_REF: expectedCommit,
          M3_MATERIAL_BRANCH: "next",
          M3_EXPORT_GENERATED_AT: stampTime,
        },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(explicit.exitCode, explicit.stderr.toString()).toBe(0);
      const explicitDoc = JSON.parse(readFileSync(join(explicitOut, "totals.json"), "utf8"));
      expect(explicitDoc.material).toEqual({ commit: expectedCommit, branch: "next" });
      expect(explicitDoc.generatedAt).toBe(stampTime);

      const envWithoutBranch = { ...process.env };
      delete envWithoutBranch.M3_MATERIAL_BRANCH;
      delete envWithoutBranch.M3_EXPORT_GENERATED_AT;
      const detached = Bun.spawnSync(["python3", "-I", join(md3ioDir, "export-families.py")], {
        cwd: repo,
        env: {
          ...envWithoutBranch,
          M3_EXPORT_OUT: detachedOut,
          M3_MATRIX_WORKTREE: repo,
          M3_MATRIX_REF: expectedCommit,
        },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(detached.exitCode, detached.stderr.toString()).toBe(0);
      const detachedDoc = JSON.parse(readFileSync(join(detachedOut, "totals.json"), "utf8"));
      expect(detachedDoc.material).toEqual({ commit: expectedCommit });
      expect("branch" in detachedDoc.material).toBe(false);
    } finally {
      rmSync(explicitOut, { recursive: true, force: true });
      rmSync(detachedOut, { recursive: true, force: true });
    }
  }, 30_000);

  test("fails loudly when any required committed input, pin hash, ref, generator, or resolver fails", () => {
    const pins = JSON.parse(readFileSync(join(repo, "conformance/reference-pins.json"), "utf8"));
    const m3File = pins.pins.m3AllComponents.file as string;
    const flutterFile = pins.pins.flutter.file as string;

    const cases: {
      name: string;
      customize: (wt: string) => void;
      env?: Record<string, string>;
      expectedErr: string;
    }[] = [
      {
        name: "missing reference-pins.json",
        customize: wt => rmSync(join(wt, "conformance/reference-pins.json")),
        expectedErr: "missing required committed input: conformance/reference-pins.json",
      },
      {
        name: "missing m3AllComponents snapshot",
        customize: wt => rmSync(join(wt, m3File)),
        expectedErr: `missing required committed input: ${m3File}`,
      },
      {
        name: "m3AllComponents sha256 mismatch",
        customize: wt => {
          rmSync(join(wt, m3File));
          writeFileSync(join(wt, m3File), JSON.stringify({ components: {} }));
        },
        expectedErr: `sha256 mismatch for ${m3File}`,
      },
      {
        name: "missing flutter pin file",
        customize: wt => rmSync(join(wt, flutterFile)),
        expectedErr: `missing required committed input: ${flutterFile}`,
      },
      {
        name: "flutter pin sha256 mismatch",
        customize: wt => {
          rmSync(join(wt, flutterFile));
          copyFileSync(join(repo, flutterFile), join(wt, flutterFile));
          writeFileSync(join(wt, flutterFile), readFileSync(join(wt, flutterFile), "utf8") + "\n ");
        },
        expectedErr: `sha256 mismatch for ${flutterFile}`,
      },
      {
        name: "missing compose-tokens-1.5.0.json",
        customize: wt => rmSync(join(wt, "conformance/compose-tokens-1.5.0.json")),
        expectedErr: "missing required committed input: conformance/compose-tokens-1.5.0.json",
      },
      {
        name: "invalid M3_MATRIX_REF",
        customize: () => {},
        env: { M3_MATRIX_REF: "refs/does-not-exist-for-test" },
        expectedErr: "invalid M3_MATRIX_REF",
      },
      {
        name: "failing token-generator",
        customize: () => {},
        env: { M3_EXPORT_FAULT: "badge" },
        expectedErr: "token-generator failed for badge",
      },
      {
        name: "failing reference-resolver",
        customize: wt => rmSync(join(wt, "scripts/conformance/reference-resolver.ts")),
        expectedErr: "resolver_classes: resolver unavailable",
      },
    ];

    for (const c of cases) {
      const wt = makeTempWorktree(c.customize);
      try {
        const res = runExporter(wt, c.env);
        expect(res.code, `${c.name}: expected non-zero exit`).not.toBe(0);
        expect(res.err, `${c.name}: stderr`).toContain(c.expectedErr);
      } finally {
        rmSync(wt, { recursive: true, force: true });
      }
    }
  }, 20_000);
});
