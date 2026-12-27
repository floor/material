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

const importTotals = `import sys; sys.path.insert(0, ${JSON.stringify(md3ioDir)}); from export_totals import COUNT_KEYS, compose_totals, compute_export_totals, global_totals, gate_line, verify_export_agreement`;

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

  test("counts parity-sourced matches as match/measured and reports parity as their source", () => {
    const { code, out, err } = runPython(`${importTotals}
import json
families = [
  ("alpha", [
    {"key": "md.comp.p.one", "implementations": {"material": {"status": "match", "method": "parity"}}},
    {"key": "md.comp.p.two", "implementations": {"material": {"status": "match", "method": "measured"}}},
  ]),
]
print(json.dumps(global_totals(families)))`);
    expect(code, err).toBe(0);
    const totals = JSON.parse(out.trim());
    expect(totals.parity).toBe(1);
    expect(totals.match).toBe(2);
    expect(totals.measured).toBe(2);
    expect(totals.denominator).toBe(2);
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
      const datePicker = JSON.parse(readFileSync(join(outDir, "date-pickers-family.json"), "utf8"));
      const dockedDateCell = datePicker.tokens.find((t: { key: string }) =>
        t.key === "md.comp.date-picker.docked.date.container.height");
      expect(dockedDateCell.implementations.material).toMatchObject({ value: "48px", status: "match" });
      expect(datePicker.counts.differs).toBe(0);

      // measured.material.date must reflect when material was measured at the exported ref,
      // not CATALOGUE.read (when the M3 catalogue was read) and not provenance-only hash rebinds.
      const headRawDate = Bun.spawnSync(
        ["git", "-C", repo, "log", "-1", "--format=%cs", expectedCommit, "--", "conformance/matrix/*.json", ":!conformance/matrix/index.json"],
        { stdout: "pipe" },
      ).stdout.toString().trim();
      expect(headRawDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      const seenDates = new Set<string>();
      for (const file of familyFiles) {
        const fam = JSON.parse(readFileSync(join(outDir, file), "utf8"));
        expect(fam.read).toBe(cat.read);
        expect(fam.measured?.material?.version).toBe(expectedCommit);
        expect(fam.measured?.material?.date, `${file}: measured.material.date`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(fam.measured?.material?.date, `${file}: must not copy CATALOGUE.read`).not.toBe(cat.read);
        seenDates.add(fam.measured.material.date);
      }
      expect(seenDates.size).toBe(1);
      const [resolvedHeadDate] = [...seenDates];
      expect(resolvedHeadDate! <= headRawDate, `resolved ${resolvedHeadDate} > raw ${headRawDate}`).toBe(true);
      const has20261221Measure = Bun.spawnSync(
        ["git", "-C", repo, "merge-base", "--is-ancestor", "975d8745f", expectedCommit],
      ).exitCode === 0;
      const minExpectedHeadDate = has20261221Measure ? "2026-12-21" : "2026-12-20";
      expect(
        resolvedHeadDate! >= minExpectedHeadDate,
        `resolved ${resolvedHeadDate} < ${minExpectedHeadDate}`,
      ).toBe(true);

      // Pin the exact resolved dates on immutable commits when their history is present.
      for (const [sha, expectedDate] of [
        ["b03d023a9aecbdc0d35040001c2ecac982e1bae6", "2026-12-20"],
        ["0cdc74a4b81cdce45c557455c2d44656c7573901", "2026-12-21"],
      ] as const) {
        if (Bun.spawnSync(["git", "-C", repo, "cat-file", "-e", `${sha}^{commit}`]).exitCode !== 0) continue;
        const pinOut = mkdtempSync(join(tmpdir(), "md3io-export-pin-"));
        try {
          const pinProc = Bun.spawnSync(["python3", "-I", join(md3ioDir, "export-families.py")], {
            cwd: repo,
            env: {
              ...process.env,
              M3_EXPORT_OUT: pinOut,
              M3_MATRIX_WORKTREE: repo,
              M3_MATRIX_REF: sha,
            },
            stdout: "pipe",
            stderr: "pipe",
          });
          expect(pinProc.exitCode, pinProc.stderr.toString()).toBe(0);
          const pinButtons = JSON.parse(readFileSync(join(pinOut, "buttons-family.json"), "utf8"));
          expect(pinButtons.measured?.material).toEqual({ version: sha, date: expectedDate });
        } finally {
          rmSync(pinOut, { recursive: true, force: true });
        }
      }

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
      expect(explicitDoc.compose).toBeDefined();
      expect(explicitDoc.compose.version).toBe("1.5.0");
      expect(explicitDoc.compose.date).toBe("2026-11-18");
      expect(explicitDoc.compose.denominator).toBe(explicitDoc.totals.denominator);
      // Every per-family file's counts must match totals.json.families and sum to totals.json.totals
      const countKeys = [
        "match",
        "candidate",
        "differs",
        "notYetMeasured",
        "notMeasurable",
        "notImplemented",
        "acceptedDeviation",
        "measured",
        "denominator",
        "excludedNotApplicable",
        "excludedNoValue",
      ] as const;
      const familyFiles = readdirSync(explicitOut).filter(f => f.endsWith("-family.json")).sort();
      expect(familyFiles.length).toBeGreaterThan(30);
      const summed = Object.fromEntries(countKeys.map(k => [k, 0])) as Record<string, number>;
      for (const file of familyFiles) {
        const slug = file.slice(0, -"-family.json".length);
        const famDoc = JSON.parse(readFileSync(join(explicitOut, file), "utf8"));
        expect(famDoc.counts).toEqual(explicitDoc.families[slug]);
        for (const k of countKeys) summed[k] += famDoc.counts[k];
      }
      for (const k of countKeys) {
        expect(summed[k], `sum(family.counts.${k}) === totals.${k}`).toBe(explicitDoc.totals[k]);
      }
      const splitDoc = JSON.parse(readFileSync(join(explicitOut, "split-button-family.json"), "utf8"));
      expect(splitDoc.sharedKeys).toBe(202);
      expect(splitDoc.counts.denominator).toBe(61);
      expect(splitDoc.counts.excludedNotApplicable).toBe(0);
      expect(splitDoc.counts.candidate).toBe(0);
      expect(splitDoc.tokens.filter((t: { shared?: boolean; owner?: string }) => t.shared === true && t.owner === "buttons").length).toBe(202);

      // Agreement verifier passes on the real export, and fails when totals.json differs from family sums
      const agreeOk = runPython(`${importTotals}\nverify_export_agreement(${JSON.stringify(explicitOut)})`);
      expect(agreeOk.code, agreeOk.err).toBe(0);

      splitDoc.counts.candidate += 1;
      splitDoc.counts.measured += 1;
      splitDoc.counts.denominator += 1;
      writeFileSync(join(explicitOut, "split-button-family.json"), JSON.stringify(splitDoc, null, 1));
      explicitDoc.families["split-button"] = splitDoc.counts;
      writeFileSync(join(explicitOut, "totals.json"), JSON.stringify(explicitDoc, null, 1));
      const agreeFail = runPython(`${importTotals}\nverify_export_agreement(${JSON.stringify(explicitOut)})`);
      expect(agreeFail.code).not.toBe(0);
      expect(agreeFail.err).toContain("!= sum of family counts");
      expect(explicitDoc.compose.valued).toBe(
        explicitDoc.compose.match
        + explicitDoc.compose.differs
        + explicitDoc.compose.declared
        + explicitDoc.compose.candidate,
      );
      expect(
        explicitDoc.compose.match
        + explicitDoc.compose.differs
        + explicitDoc.compose.declared
        + explicitDoc.compose.candidate
        + explicitDoc.compose.notYetMeasured
        + explicitDoc.compose.notMeasurable
        + explicitDoc.compose.notImplemented
        + explicitDoc.compose.acceptedDeviation
        + explicitDoc.compose.notApplicable
        + explicitDoc.compose.noValue,
      ).toBe(explicitDoc.compose.denominator);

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

  test("compose_totals shares material's applicable denominator and deduplicates keys", () => {
    const { code, out, err } = runPython(`${importTotals}
import json
families = [
  ("alpha", [
    {"key": "md.comp.shared.match", "implementations": {"material": {"status": "match"}, "compose": {"status": "match"}}},
    {"key": "md.comp.decl", "implementations": {"material": {"status": "match"}, "compose": {"status": "has-value"}}},
    {"key": "md.comp.diff", "implementations": {"material": {"status": "differs"}, "compose": {"status": "differs"}}},
    {"key": "md.comp.missing", "implementations": {"material": {"status": "not-implemented"}, "compose": {"status": "no-value"}}},
    {"key": "md.comp.mat.noval", "implementations": {"material": {"status": "no-value"}, "compose": {"status": "has-value"}}},
    {"key": "md.comp.mat.na", "implementations": {"material": {"status": "not-applicable"}, "compose": {"status": "match"}}},
  ]),
  ("beta", [
    {"key": "md.comp.shared.match", "implementations": {"material": {"status": "match"}, "compose": {"status": "no-value"}}},
  ]),
]
print(json.dumps(compose_totals(families, version="1.5.0", date="2026-11-18")))`);
    expect(code, err).toBe(0);
    expect(JSON.parse(out.trim())).toEqual({
      version: "1.5.0",
      date: "2026-11-18",
      match: 1,
      differs: 1,
      declared: 1,
      candidate: 0,
      notYetMeasured: 0,
      notMeasurable: 0,
      notImplemented: 0,
      acceptedDeviation: 0,
      notApplicable: 0,
      noValue: 1,
      valued: 3,
      denominator: 4,
    });
  });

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

  test("audits all 203 text-fields rows and fails closed on red, missing, or removed parity", () => {
    const importParity = `import sys; sys.path.insert(0, ${JSON.stringify(md3ioDir)}); from select_parity import PARITY_MAPPED, PARITY_UNCOVERED, PARITY_DIRECT, PARITY_DIFFERS, PARITY_NOT_IMPLEMENTED, PARITY_NOT_APPLICABLE, parity_decision, parity_gate`;
    const { code, out, err } = runPython(`${importParity}
import json, os, shutil, tempfile
keys = set(PARITY_MAPPED) | set(PARITY_UNCOVERED) | set(PARITY_DIRECT) | set(PARITY_DIFFERS) | set(PARITY_NOT_IMPLEMENTED) | set(PARITY_NOT_APPLICABLE)
assert len(PARITY_MAPPED) == 168 and len(PARITY_UNCOVERED) == 6 and len(PARITY_DIRECT) == 5 and len(PARITY_DIFFERS) == 2
assert len(PARITY_NOT_IMPLEMENTED) == 18 and len(PARITY_NOT_APPLICABLE) == 4
assert len(PARITY_MAPPED) + len(PARITY_UNCOVERED) + len(PARITY_DIRECT) + len(PARITY_DIFFERS) + len(PARITY_NOT_IMPLEMENTED) + len(PARITY_NOT_APPLICABLE) == len(keys) == 203
ok_gate = {"ok": True, "reason": ""}
mapped = "md.comp.filled-select.text-field.input-text.color"
green_row = {"status": {"spec": "match"}, "material": {"value": "OnSurface"}}
decision = parity_decision(mapped, ok_gate, lambda row_id: green_row if row_id == PARITY_MAPPED[mapped]["row"] else None)
assert decision["status"] == "match" and decision["method"] == "parity" and decision["value"] == "OnSurface"
assert "select-field-parity:check" in decision["reason"]
red_row = {"status": {"spec": "drift"}, "material": {"value": "transparent"}}
red = parity_decision(mapped, ok_gate, lambda row_id: red_row)
assert red["status"] == "not-yet-measured" and "red" in red["reason"] and "fail-closed" in red["reason"]
missing = parity_decision(mapped, ok_gate, lambda row_id: None)
assert missing["status"] == "not-yet-measured" and "missing" in missing["reason"]
for reason in ("parity check red", "parity check missing", "parity check removed"):
    down = parity_decision(mapped, {"ok": False, "reason": reason}, lambda row_id: green_row)
    assert down["status"] == "not-yet-measured" and "unavailable" in down["reason"] and reason in down["reason"]
novalue = parity_decision(mapped, ok_gate, lambda row_id: {"status": {"spec": "match"}, "material": {"value": None}})
assert novalue["status"] == "not-yet-measured" and "no material value" in novalue["reason"]
direct = "md.comp.filled-select.menu.list-item.selected.container.color"
d = parity_decision(direct, ok_gate, lambda row_id: green_row)
assert d["status"] == "match" and d["method"] == "parity" and d["value"] == "SurfaceContainerHighest"
assert parity_decision(direct, {"ok": False, "reason": "removed"}, lambda row_id: green_row)["status"] == "not-yet-measured"
differs = "md.comp.outlined-select.text-field.error.hover.state-layer.color"
df = parity_decision(differs, ok_gate, lambda row_id: green_row)
assert df["status"] == "differs" and df["method"] == "measured" and "background-image none" in df["reason"] and "#2311" in df["reason"]
assert parity_decision(differs, {"ok": False, "reason": "removed"}, lambda row_id: green_row)["status"] == "not-yet-measured"
ni = "md.comp.filled-select.text-field.leading-icon.color"
assert parity_decision(ni, ok_gate, lambda row_id: green_row)["status"] == "not-implemented"
na = "md.comp.filled-select.text-field.caret.color"
assert parity_decision(na, ok_gate, lambda row_id: green_row)["status"] == "not-applicable"
uncovered = "md.comp.filled-select.menu.list-item.with-trailing-icon.trailing-icon.color"
left = parity_decision(uncovered, ok_gate, lambda row_id: green_row)
assert left["status"] == "not-yet-measured" and left["reason"] == PARITY_UNCOVERED[uncovered]
# Gate accepts the real committed registration/source.
repo = ${JSON.stringify(repo)}
assert parity_gate(repo)["ok"] is True
with tempfile.TemporaryDirectory() as tmp:
    for rel in ("package.json", "scripts/ci-checks.ts", "scripts/ci-checks/select.json", "browser-checks/select-field-parity.pw.ts"):
        os.makedirs(os.path.dirname(os.path.join(tmp, rel)) or tmp, exist_ok=True)
        shutil.copy(os.path.join(repo, rel), os.path.join(tmp, rel))
    manifest_path = os.path.join(tmp, "scripts/ci-checks/select.json")
    manifest = json.load(open(manifest_path, encoding="utf-8"))
    manifest["checks"] = [c for c in manifest["checks"] if c != "select-field-parity:check"]
    json.dump(manifest, open(manifest_path, "w", encoding="utf-8"))
    removed = parity_gate(tmp)
    assert removed["ok"] is False and "select.json" in removed["reason"]
    shutil.copy(os.path.join(repo, "scripts/ci-checks/select.json"), manifest_path)
    package_path = os.path.join(tmp, "package.json")
    package = json.load(open(package_path, encoding="utf-8"))
    package["scripts"].pop("select-field-parity:check")
    json.dump(package, open(package_path, "w", encoding="utf-8"))
    assert parity_gate(tmp)["ok"] is False
    shutil.copy(os.path.join(repo, "package.json"), package_path)
    spec_path = os.path.join(tmp, "browser-checks/select-field-parity.pw.ts")
    spec = open(spec_path, encoding="utf-8").read()
    open(spec_path, "w", encoding="utf-8").write(spec.replace("notchBorderTopColor: notchStyle?.borderTopColor ?? null", ""))
    red_check = parity_gate(tmp)
    assert red_check["ok"] is False and "notchBorderTopColor" in red_check["reason"]
    open(spec_path, "w", encoding="utf-8").write(spec + "\\ntest.skip('disabled', () => {});\\n")
    assert parity_gate(tmp)["ok"] is False
print(json.dumps({"mapped": len(PARITY_MAPPED), "left": len(PARITY_UNCOVERED), "direct": len(PARITY_DIRECT), "differs": len(PARITY_DIFFERS), "notImplemented": len(PARITY_NOT_IMPLEMENTED), "notApplicable": len(PARITY_NOT_APPLICABLE)}))`);
    expect(code, err).toBe(0);
    expect(JSON.parse(out.trim())).toEqual({ mapped: 168, left: 6, direct: 5, differs: 2, notImplemented: 18, notApplicable: 4 });
  });

  test("the exporter leaves all 203 rows uncounted when select-field-parity registration is removed", () => {
    const wt = makeTempWorktree((dir) => {
      symlinkSync(join(repo, "browser-checks"), join(dir, "browser-checks"));
      symlinkSync(join(repo, "scripts", "ci-checks.ts"), join(dir, "scripts", "ci-checks.ts"));
      mkdirSync(join(dir, "scripts", "ci-checks"), { recursive: true });
      for (const name of readdirSync(join(repo, "scripts", "ci-checks"))) {
        if (name === "select.json") continue;
        symlinkSync(join(repo, "scripts", "ci-checks", name), join(dir, "scripts", "ci-checks", name));
      }
      const manifest = JSON.parse(readFileSync(join(repo, "scripts", "ci-checks", "select.json"), "utf8"));
      manifest.checks = manifest.checks.filter((check: string) => check !== "select-field-parity:check");
      writeFileSync(join(dir, "scripts", "ci-checks", "select.json"), JSON.stringify(manifest, null, 2) + "\n");
    });
    try {
      const res = runExporter(wt);
      expect(res.code, res.err || res.out).toBe(0);
      const family = JSON.parse(readFileSync(join(res.outDir, "text-fields-family.json"), "utf8"));
      const token = family.tokens.find((entry: { key: string }) => entry.key === "md.comp.filled-select.text-field.input-text.color");
      expect(token.implementations.material.status).toBe("not-yet-measured");
      expect(token.implementations.material.reason).toContain("unavailable");
      expect(token.implementations.material.reason).toContain("select.json");
      const totals = JSON.parse(readFileSync(join(res.outDir, "totals.json"), "utf8"));
      expect(totals.totals.parity).toBe(0);
      expect(totals.totals.notYetMeasured).toBe(181);
      expect(family.counts.parity).toBe(0);
      expect(family.counts.notYetMeasured).toBe(181);
    } finally {
      rmSync(wt, { recursive: true, force: true });
    }
  }, 30_000);

  test("ignores provenance-only hash rebinds and spec.read-only commits when resolving measured.material.date", () => {
    const wt = mkdtempSync(join(tmpdir(), "md3io-date-wt-"));
    try {
      for (const name of ["node_modules", "package.json", "tsconfig.json", "src"]) {
        symlinkSync(join(repo, name), join(wt, name));
      }
      mkdirSync(join(wt, "conformance", "matrix"), { recursive: true });
      for (const name of readdirSync(join(repo, "conformance"))) {
        if (name === "matrix") continue;
        symlinkSync(join(repo, "conformance", name), join(wt, "conformance", name));
      }
      for (const name of readdirSync(join(repo, "conformance", "matrix"))) {
        const source = join(repo, "conformance", "matrix", name);
        const target = join(wt, "conformance", "matrix", name);
        if (name.endsWith(".json") && name !== "index.json") {
          const record = JSON.parse(readFileSync(source, "utf8"));
          if (record && typeof record === "object" && !Array.isArray(record) && "measured" in record) {
            delete record.measured;
            writeFileSync(target, JSON.stringify(record, null, 2) + "\n");
            continue;
          }
        }
        copyFileSync(source, target);
      }
      mkdirSync(join(wt, "scripts", "conformance"), { recursive: true });
      for (const name of readdirSync(join(repo, "scripts", "conformance"))) {
        symlinkSync(join(repo, "scripts", "conformance", name), join(wt, "scripts", "conformance", name));
      }

      const git = (args: string[], date?: string) => {
        const proc = Bun.spawnSync(["git", "-C", wt, ...args], {
          env: {
            ...process.env,
            GIT_AUTHOR_NAME: "Test",
            GIT_AUTHOR_EMAIL: "test@example.com",
            GIT_COMMITTER_NAME: "Test",
            GIT_COMMITTER_EMAIL: "test@example.com",
            ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}),
          },
          stdout: "pipe",
          stderr: "pipe",
        });
        expect(proc.exitCode, proc.stderr.toString()).toBe(0);
        return proc.stdout.toString().trim();
      };

      git(["init", "-q"]);
      git(["add", "conformance/matrix"]);
      git(["commit", "-q", "-m", "initial matrix measurements"], "2026-12-18T12:00:00Z");

      // Add a provenance-only rebind commit on a later date: only inputHash and measurementHash change.
      const badgePath = join(wt, "conformance", "matrix", "badge.json");
      const badge = JSON.parse(readFileSync(badgePath, "utf8"));
      badge.provenance = {
        ...badge.provenance,
        inputHash: "0".repeat(64),
        measurementHash: "f".repeat(64),
      };
      writeFileSync(badgePath, JSON.stringify(badge, null, 2) + "\n");
      git(["add", "conformance/matrix/badge.json"]);
      git(["commit", "-q", "-m", "chore: provenance-only rebind"], "2026-12-25T12:00:00Z");

      // Add a citation-only commit on an even later date: only spec.read changes.
      badge.component.properties[0].spec = {
        ...badge.component.properties[0].spec,
        read: "2026-12-26",
      };
      writeFileSync(badgePath, JSON.stringify(badge, null, 2) + "\n");
      git(["add", "conformance/matrix/badge.json"]);
      git(["commit", "-q", "-m", "fix: update spec citation read date"], "2026-12-26T12:00:00Z");

      const res = runExporter(wt, { M3_MATRIX_REF: "HEAD" });
      expect(res.code, res.err || res.out).toBe(0);
      const badgeFamily = JSON.parse(readFileSync(join(res.outDir, "badges-family.json"), "utf8"));
      expect(badgeFamily.measured?.material?.date).toBe("2026-12-18");

      // When a record carries its own stamped measured date, the exporter reads it first.
      badge.measured = "2026-12-23";
      writeFileSync(badgePath, JSON.stringify(badge, null, 2) + "\n");
      git(["add", "conformance/matrix/badge.json"]);
      git(["commit", "-q", "-m", "chore: record-native measured date"], "2026-12-27T12:00:00Z");

      const stampedRes = runExporter(wt, { M3_MATRIX_REF: "HEAD" });
      expect(stampedRes.code, stampedRes.err || stampedRes.out).toBe(0);
      const stampedFamily = JSON.parse(readFileSync(join(stampedRes.outDir, "badges-family.json"), "utf8"));
      expect(stampedFamily.measured?.material?.date).toBe("2026-12-23");

      // Mixed set: an unstamped record measured later than the stamped record must still advance the date.
      const dividerPath = join(wt, "conformance", "matrix", "divider.json");
      const divider = JSON.parse(readFileSync(dividerPath, "utf8"));
      divider.component.properties[0].material = {
        ...divider.component.properties[0].material,
        value: "999px",
      };
      writeFileSync(dividerPath, JSON.stringify(divider, null, 2) + "\n");
      git(["add", "conformance/matrix/divider.json"]);
      git(["commit", "-q", "-m", "chore: unstamped divider re-measure"], "2026-12-28T12:00:00Z");

      const mixedRes = runExporter(wt, { M3_MATRIX_REF: "HEAD" });
      expect(mixedRes.code, mixedRes.err || mixedRes.out).toBe(0);
      const mixedFamily = JSON.parse(readFileSync(join(mixedRes.outDir, "badges-family.json"), "utf8"));
      expect(mixedFamily.measured?.material?.date).toBe("2026-12-28");

      // Impossible calendar date on a record must fail loudly.
      badge.measured = "2026-02-31";
      writeFileSync(badgePath, JSON.stringify(badge, null, 2) + "\n");
      git(["add", "conformance/matrix/badge.json"]);
      git(["commit", "-q", "-m", "chore: invalid calendar date"], "2026-12-29T12:00:00Z");

      const invalidRes = runExporter(wt, { M3_MATRIX_REF: "HEAD" });
      expect(invalidRes.code).not.toBe(0);
      expect(invalidRes.err).toContain("2026-02-31");
    } finally {
      rmSync(wt, { recursive: true, force: true });
    }
  }, 30_000);
});
