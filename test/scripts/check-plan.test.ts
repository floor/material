import { describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  checksReferencingFile,
  formatCheckCommand,
  formatPlanCommands,
  isGateSelectorFile,
  normalizeExpectedCommand,
} from "../../scripts/ci-check-plan";
import { GROUPS, NO_BROWSER_BASELINE, checkExercises, componentFolders, componentImports, elementIndex, select, selectionPicks } from "../../scripts/ci-checks";
import { changedFilesBetween, fullGroupsJobs, gateReleaseType, laneCoverageJobs, loadLaneSelectionAtBase, readRemoteLaneSelection, renderGateLog, verifyGateLogCoverage, type GuardComparisonRef, type GuardJob, type RunRecord } from "../../scripts/gate-log";
import { expectedCoverageJobs, verifyEvidence, type MergeEvidenceRules } from "../../scripts/merge-evidence";

const ROOT = resolve(import.meta.dir, "../..");
const RULES = JSON.parse(readFileSync(join(ROOT, ".github/merge-evidence-rules.json"), "utf8")) as MergeEvidenceRules;
const BASE = "54a83ebc798016867f7177072716025799999999";
const HEAD = "99c131c2640123456789abcdef0123456789abcd";

const runSelectJson = (files: readonly string[], extraEnv: Record<string, string> = {}): { picks: string[]; commands?: string[] } => {
  const dir = mkdtempSync(join(tmpdir(), "check-plan-select."));
  const changed = join(dir, "changed");
  writeFileSync(changed, `${files.join("\n")}\n`);
  try {
    const res = Bun.spawnSync([process.execPath, "scripts/ci-checks.ts", "select", "--json"], {
      cwd: ROOT,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        ...process.env,
        GITHUB_OUTPUT: "",
        CI_CHANGED_FILES: changed,
        CI_EVENT_NAME: "pull_request",
        CI_FAST_TIER: "1",
        CI_BASE_REF: "main",
        CI_BASE_SHA: "",
        CI_HEAD_SHA: "",
        ...extraEnv,
      },
    });
    expect(res.exitCode).toBe(0);
    return JSON.parse(res.stdout.toString().trim()) as { picks: string[]; commands?: string[] };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe("#2171 shared check command formatting and trusted plan (4a)", () => {
  test("select --json keeps exact select() picks with NO narrowing for slider, core, Sass, and policy files", async () => {
    const { scripts } = await Bun.file(join(ROOT, "package.json")).json() as { scripts: Record<string, string> };
    const components = await componentFolders();
    const imports = await componentImports(components);
    const elements = await elementIndex(components);
    const exercises = await checkExercises(scripts, components, elements);
    const every = [...new Set(GROUPS.flatMap((g) => [...g.checks]))].sort();

    for (const file of [
      "src/components/slider/slider.ts",
      "src/core/compose/component.ts",
      "src/styles/_variables.scss",
      "scripts/guard-checks.ts",
      "scripts/ci-checks.ts",
      "scripts/check-catalogue-identity.ts",
    ]) {
      const expected = select({
        files: [file],
        event: "pull_request",
        fastTier: true,
        base: "main",
        components,
        scripts,
        imports,
        elements,
        exercises,
      });
      const expectedPicks = selectionPicks(expected);
      const actual = runSelectJson([file]);
      expect(actual.picks).toEqual(expectedPicks.length ? expectedPicks : [...NO_BROWSER_BASELINE]);
      expect(actual.commands).toBeUndefined();
      if (file !== "src/components/slider/slider.ts") {
        expect(actual.picks).toEqual(every);
      }
    }
  });

  test("select --json emits exact prefixed commands when CI_BASE_SHA and CI_HEAD_SHA are supplied", () => {
    const out = runSelectJson(["src/core/compose/component.ts"], {
      CI_BASE_REF: "next",
      CI_BASE_SHA: BASE,
      CI_HEAD_SHA: HEAD,
    });
    expect(out.commands).toBeDefined();
    expect(out.commands).toEqual(formatPlanCommands(out.picks, { base: BASE, branch: "next", head: HEAD }));
    expect(out.commands).toContain(`MATRIX_BASE_SHA=${BASE} bun run matrix:check`);
    expect(out.commands).toContain(`PROTOTYPE_BASE_SHA=${BASE} bun run bottom-app-bar-toolbar:check`);
    expect(out.commands).toContain("bun run tooltip:check");
  });

  test("the archived selector keeps renamed conformance inputs and skips browsers for a docs release", () => {
    const repo = mkdtempSync(join(tmpdir(), "check-plan-lane-base."));
    const git = (...args: string[]) => {
      const result = Bun.spawnSync(["git", "-C", repo, ...args], { stdout: "pipe", stderr: "pipe" });
      expect(result.exitCode, result.stderr.toString()).toBe(0);
      return result.stdout.toString().trim();
    };
    try {
      git("init", "--quiet", "-b", "main");
      git("config", "user.name", "Fixture");
      git("config", "user.email", "fixture@example.com");
      for (const file of [
        "scripts/ci-checks.ts", "scripts/ci-check-manifests.ts", "scripts/ci-check-plan.ts",
        "scripts/conformance/entries.ts", "scripts/readme-blocks.ts", "scripts/release-scope.ts",
      ]) {
        mkdirSync(resolve(repo, file, ".."), { recursive: true });
        cpSync(join(ROOT, file), join(repo, file));
      }
      for (const dir of ["src/components", "src/elements", "src/styles/components", "conformance"]) {
        mkdirSync(join(repo, dir), { recursive: true });
        writeFileSync(join(repo, dir, ".gitkeep"), "");
      }
      const matrixFile = "conformance/coverage-map.json";
      writeFileSync(join(repo, matrixFile), "{}\n");
      writeFileSync(join(repo, "package.json"), '{"version":"3.23.1","scripts":{}}\n');
      git("add", ".");
      git("commit", "--quiet", "--no-gpg-sign", "-m", "Trusted selector");
      const base = git("rev-parse", "HEAD");
      git("mv", matrixFile, "coverage.md");
      git("commit", "--quiet", "--no-gpg-sign", "-m", "Rename conformance input");
      const head = git("rev-parse", "HEAD");
      expect(changedFilesBetween(base, head, repo)).toEqual([matrixFile, "coverage.md"]);
      const selected = loadLaneSelectionAtBase(base, head, repo);
      expect(selected.picks).toEqual(["matrix:check", "matrix:variants:check"]);
      const required = laneCoverageJobs(selected, { base, head, branch: "next" });
      expect(required.filter(job => job.command === "bun run matrix:variants:check").map(job => job.engine))
        .toEqual(["chromium", "firefox", "webkit"]);

      git("switch", "--quiet", "--detach", base);
      writeFileSync(join(repo, "package.json"), '{"version":"3.23.2","scripts":{}}\n');
      writeFileSync(join(repo, "CHANGELOG.md"), "## 3.23.2\n");
      git("add", ".");
      git("commit", "--quiet", "--no-gpg-sign", "-m", "Docs release");
      const docs = git("rev-parse", "HEAD");
      const docsComparison = { base, head: docs, branch: "main" };
      const docsRelease = gateReleaseType(docsComparison, changedFilesBetween(base, docs, repo), [], repo);
      expect(docsRelease).toBe("docs");
      const docsPicks = loadLaneSelectionAtBase(base, docs, repo, docsRelease);
      expect(docsPicks.picks).toEqual([...NO_BROWSER_BASELINE]);
      expect(laneCoverageJobs(docsPicks, docsComparison).every(job => job.engine === null)).toBe(true);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  test("a changed standalone check has a required row and a log note", () => {
    const comparison = { base: BASE, head: HEAD, branch: "next" };
    const check = "fixture-special:check";
    const job = expectedCoverageJobs(["package.json"], comparison, {
      baseScripts: { [check]: "bun run scripts/check-special.ts" },
      headScripts: { [check]: "" },
    }).find(item => item.check === check);
    expect(job?.command).toBe(`bun run ${check}`);
    const log = renderGateLog({
      base: BASE, head: HEAD, lane: "fast", jobs: [job!], changedChecks: [check],
      records: [{ command: job!.command, exitCode: 0, seconds: 1 }],
      size: "own 0 B", signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    expect(log).toContain(`Changed check scripts: \`${check}\``);
    expect(log).toContain(`| static | \`bun run ${check}\` | pass |`);
  });

  test("script maps and all plan inputs trigger the base-selector union", () => {
    for (const file of [
      "package.json", "scripts/guard-checks.ts", "scripts/ci-checks.ts", "scripts/ci-checks/loading-indicator.json",
      "scripts/merge-evidence.ts", "scripts/ci-check-plan.ts", "scripts/gate-log.ts",
    ]) expect(isGateSelectorFile(file)).toBe(true);
  });

  test("#2178 MATRIX_BASE_SHA normalization binds ONLY to caller comparison, never untrusted log headers", () => {
    const comparison: GuardComparisonRef = { base: BASE, branch: "next", head: HEAD };
    const prefixedMatrix = formatCheckCommand("matrix:check", comparison);
    expect(prefixedMatrix).toBe(`MATRIX_BASE_SHA=${BASE} bun run matrix:check`);

    const jobs: GuardJob[] = [
      { check: "build", command: "bun run build", engine: null },
      { check: "matrix:check", command: prefixedMatrix, engine: "chromium" },
    ];
    const records: RunRecord[] = [
      { command: "bun run build", exitCode: 0, seconds: 1, gate: "build" },
      { command: prefixedMatrix, exitCode: 0, seconds: 2, gate: "browser", declaredEngines: ["chromium"] },
    ];
    const log = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs,
      records,
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });

    const bareExpected: GuardJob[] = [
      { check: "build", command: "bun run build", engine: null },
      { check: "matrix:check", command: "bun run matrix:check", engine: "chromium" },
    ];

    // Trusted caller passes matching comparison -> passes.
    expect(verifyGateLogCoverage(log, bareExpected, RULES, { comparison }).ok).toBe(true);

    // Trusted caller passes wrong base -> rejected.
    const wrongBase = "1111111111111111111111111111111111111111";
    const wrongRes = verifyGateLogCoverage(log, bareExpected, RULES, {
      comparison: { base: wrongBase, branch: "next", head: HEAD },
    });
    expect(wrongRes.ok).toBe(false);
    expect(wrongRes.missing).toContain(`MATRIX_BASE_SHA=${wrongBase} bun run matrix:check`);

    // No trusted comparison passed -> MUST NOT normalize bare command from log's own Next:/Head:.
    const untrustedRes = verifyGateLogCoverage(log, bareExpected, RULES);
    expect(untrustedRes.ok).toBe(false);
    expect(untrustedRes.missing).toContain("bun run matrix:check");
    expect(normalizeExpectedCommand("matrix:check", "bun run matrix:check")).toBe("bun run matrix:check");
  });

  test("fullGroupsJobs formats bottom-app-bar-toolbar:check with PROTOTYPE_BASE_SHA=<base>", () => {
    const comparison: GuardComparisonRef = { base: BASE, branch: "next", head: HEAD };
    const jobs = fullGroupsJobs(comparison);
    const toolbarJobs = jobs.filter((j) => j.check === "bottom-app-bar-toolbar:check");
    expect(toolbarJobs.length).toBeGreaterThan(0);
    for (const job of toolbarJobs) {
      expect(job.command).toBe(`PROTOTYPE_BASE_SHA=${BASE} bun run bottom-app-bar-toolbar:check`);
    }
  });

  test("end-to-end merge-evidence omission test (#2178 replay): dropping compact-breakpoint-600px:check and tooltip-rtl:check fails verifyEvidence", async () => {
    const comparison: GuardComparisonRef = { base: BASE, branch: "next", head: HEAD };
    const changedFiles = [
      "browser-checks/compact-breakpoint-600px.pw.ts",
      "browser-checks/tooltip-rtl.pw.ts",
      "package.json",
      "scripts/ci-checks.ts",
    ];
    const headPkg = {
      version: "3.22.0",
      scripts: {
        "compact-breakpoint-600px:check": "bunx --bun playwright test browser-checks/compact-breakpoint-600px.pw.ts",
        "tooltip-rtl:check": "bunx --bun playwright test browser-checks/tooltip-rtl.pw.ts",
      },
    };

    expect(checksReferencingFile("browser-checks/compact-breakpoint-600px.pw.ts", headPkg.scripts))
      .toEqual(["compact-breakpoint-600px:check"]);
    expect(checksReferencingFile("browser-checks/tooltip-rtl.pw.ts", headPkg.scripts))
      .toEqual(["tooltip-rtl:check"]);

    const jobs = expectedCoverageJobs(changedFiles, comparison, { headScripts: headPkg.scripts });
    expect(jobs.some((j) => j.command === "bun run compact-breakpoint-600px:check")).toBe(true);
    expect(jobs.some((j) => j.command === "bun run tooltip-rtl:check")).toBe(true);

    const makeRecords = (list: readonly GuardJob[]): RunRecord[] => {
      const seen = new Set<string>();
      const out: RunRecord[] = [];
      for (const job of list) {
        if (seen.has(job.command)) continue;
        seen.add(job.command);
        const engines = list.filter((j) => j.command === job.command && j.engine).map((j) => j.engine!);
        out.push({
          command: job.command,
          exitCode: 0,
          seconds: 1,
          gate: engines.length > 0 ? "browser" : job.check === "build" ? "build" : "static",
          ...(engines.length > 0 ? { declaredEngines: [...new Set(engines)] } : {}),
        });
      }
      return out;
    };

    const fullLog = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs,
      records: makeRecords(jobs),
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });

    const strippedJobs = jobs.filter(
      (j) => j.check !== "compact-breakpoint-600px:check" && j.check !== "tooltip-rtl:check",
    );
    const strippedLog = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs: strippedJobs,
      records: makeRecords(strippedJobs),
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });

    const baseInput = {
      rules: RULES,
      head: HEAD,
      pull: {
        number: 2178,
        state: "open",
        draft: false,
        base: { ref: "next", sha: BASE },
        head: { sha: HEAD, ref: "train/next-1", repo: { full_name: RULES.repository } },
        user: { login: "floor" },
      },
      branchTip: BASE,
      changedFiles,
      commits: [{ sha: HEAD, parents: [{ sha: BASE }], commit: { message: "feat: train\n\nAgent: Gemini Neon 4 · reviewer" } }],
      reviews: [],
      readPackageJson: (ref: string) => (ref === HEAD ? headPkg : { version: "3.22.0", scripts: {} }),
      compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
      run: () => null,
      runJobs: () => null,
    };

    const signComments = [
      { id: 2, user: { login: "floor" }, author_association: "OWNER", created_at: "2026-12-23T01:00:00Z", body: `Approve at ${HEAD}\n\n**Agent:** Grok 4.7 · reviewer` },
      { id: 3, user: { login: "floor" }, author_association: "OWNER", created_at: "2026-12-23T01:01:00Z", body: `Approve at ${HEAD}\n\n**Agent:** Claude Opus 5.5 · reviewer` },
    ];

    const passRes = await verifyEvidence({
      ...baseInput,
      comments: [
        { id: 1, user: { login: "floor" }, author_association: "OWNER", created_at: "2026-12-23T00:59:00Z", body: fullLog },
        ...signComments,
      ],
    });
    expect(passRes.ok).toBe(true);

    const failRes = await verifyEvidence({
      ...baseInput,
      comments: [
        { id: 1, user: { login: "floor" }, author_association: "OWNER", created_at: "2026-12-23T00:59:00Z", body: strippedLog },
        ...signComments,
      ],
    });
    expect(failRes.ok).toBe(false);
    expect(failRes.gaps.some((g) => g.includes("compact-breakpoint-600px:check"))).toBe(true);
    expect(failRes.gaps.some((g) => g.includes("tooltip-rtl:check"))).toBe(true);

    // #2374: the guard's baseline still passes, but the live selector also
    // requires an unbound matrix-variants row for these three changed files.
    const conformance = [
      "conformance/coverage-map.json",
      "conformance/matrix/loading-indicator.json",
      "scripts/conformance/loading-indicator-bindings.ts",
    ];
    const conformanceJobs = expectedCoverageJobs(conformance, comparison);
    const archivedSelector = (files: readonly string[]) => ({
      picks: runSelectJson(files).picks,
      engines: Object.fromEntries(GROUPS.flatMap(group => group.checks.map(check => [check, group.browsers.split(" ")]))),
    });
    expect(archivedSelector(conformance).picks).toEqual(["matrix:check", "matrix:variants:check"]);
    expect(runSelectJson(conformance, { CI_BASE_REF: "next" }).picks).toContain("carousel:check");
    expect(runSelectJson(conformance, { CI_FAST_TIER: "" }).picks).toContain("carousel:check");
    const jobsWithMatrix: GuardJob[] = [...conformanceJobs,
      { check: "matrix:check", command: formatCheckCommand("matrix:check", comparison), engine: "chromium" },
      { check: "matrix:check", command: "bun run matrix:check", engine: "chromium" },
    ];
    const missingVariants = renderGateLog({
      base: BASE, head: HEAD, lane: "fast", jobs: jobsWithMatrix, records: makeRecords(jobsWithMatrix),
      size: "own 0 B", signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    const conformanceInput = {
      ...baseInput, changedFiles: conformance, readLaneSelection: (_base: string, files: readonly string[]) => archivedSelector(files),
      comments: [
        { id: 1, user: { login: "floor" }, author_association: "OWNER", created_at: "2026-12-23T00:59:00Z", body: missingVariants },
        ...signComments,
      ],
    };
    const refusal = await verifyEvidence(conformanceInput);
    expect(refusal.gaps).toContain("gate log: missing row for selector pick: bun run matrix:variants:check");

    const variant = { check: "matrix:variants:check", command: "bun run matrix:variants:check", engine: "chromium" };
    const red = renderGateLog({
      base: BASE, head: HEAD, lane: "fast", jobs: [...jobsWithMatrix, variant],
      records: [...makeRecords(jobsWithMatrix), { command: variant.command, exitCode: 1, seconds: 1 }],
      size: "own 0 B", signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    const redResult = await verifyEvidence({
      ...conformanceInput,
      comments: [{ ...conformanceInput.comments[0]!, body: red }, ...signComments],
    });
    expect(redResult.gaps).toContain("gate log: red row: browser bun run matrix:variants:check");
    expect(redResult.gaps.some(gap => gap.includes("missing row"))).toBe(false);
  });

  test("a failed remote lane read stops without returning partial picks", () => {
    const comparison = { base: BASE, head: HEAD, branch: "next" };
    const files = ["conformance/coverage-map.json"];
    for (const failed of ["init", "fetch"]) {
      let checkout: string | undefined;
      const calls: string[][] = [];
      expect(() => readRemoteLaneSelection(RULES.repository, BASE, files, null, { comparison }, (repo, args) => {
        checkout = repo;
        expect(existsSync(repo)).toBe(true);
        calls.push([...args]);
        return args[0] === failed
          ? { exitCode: 1, stderr: `${failed} failed` }
          : { exitCode: 0, stderr: "" };
      })).toThrow(`could not read trusted lane base ${BASE}: ${failed} failed`);
      expect(calls.map(args => args[0])).toEqual(failed === "init" ? ["init"] : ["init", "fetch"]);
      if (failed === "fetch") expect(calls[1]?.at(-1)).toBe(BASE);
      expect(existsSync(checkout!)).toBe(false);
    }
    expect(() => readRemoteLaneSelection(RULES.repository, "refs/heads/next", files, null, { comparison }, () => {
      throw new Error("unexpected git invocation");
    })).toThrow("invalid trusted lane base or repository");
  });

  test("trusted merge-evidence plan runs in a clean archive under bun --no-install (no node_modules or typescript)", () => {
    const workflow = readFileSync(join(ROOT, ".github/workflows/merge-evidence.yml"), "utf8");
    expect(workflow).toContain("scripts/ci-check-plan.ts");

    const downloadedPaths = [...workflow.matchAll(/\$GITHUB_WORKFLOW_SHA\/([^\s"]+)/g)].map((m) => m[1]!);
    expect(downloadedPaths.length).toBeGreaterThan(0);

    const tempDir = mkdtempSync(join(tmpdir(), "merge-evidence-noinstall."));
    try {
      for (const rel of downloadedPaths) {
        const dest = rel === ".github/merge-evidence-rules.json"
          ? join(tempDir, "merge-evidence-rules.json")
          : join(tempDir, rel);
        mkdirSync(resolve(dest, ".."), { recursive: true });
        cpSync(join(ROOT, rel), dest);
      }
      const probe = `
        import { expectedCoverageJobs } from "./scripts/merge-evidence.ts";
        import { formatPlanCommands } from "./scripts/ci-check-plan.ts";
        const jobs = expectedCoverageJobs(
          ["browser-checks/tooltip-rtl.pw.ts"],
          { base: "${BASE}", branch: "next", head: "${HEAD}" },
          { headScripts: { "tooltip-rtl:check": "bunx --bun playwright test browser-checks/tooltip-rtl.pw.ts" } },
        );
        const cmds = formatPlanCommands(["matrix:check", "tooltip-rtl:check"], { base: "${BASE}", branch: "next", head: "${HEAD}" });
        if (!jobs.some((j) => j.command === "bun run tooltip-rtl:check")) process.exit(2);
        if (!cmds.includes("MATRIX_BASE_SHA=${BASE} bun run matrix:check")) process.exit(3);
        console.log("NO_INSTALL_OK");
      `;
      const res = Bun.spawnSync([process.execPath, "--no-install", "-e", probe], {
        cwd: tempDir,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(res.exitCode).toBe(0);
      expect(res.stdout.toString().trim()).toBe("NO_INSTALL_OK");
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
