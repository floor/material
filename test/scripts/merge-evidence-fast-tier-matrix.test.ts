import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  expectedCoverageJobs,
  verifyEvidence,
  type CompareInfo,
  type EvidenceInput,
  type MergeEvidenceRules,
} from "../../scripts/merge-evidence";
import { COVERS, GROUPS } from "../../scripts/ci-checks";
import { gateOfJob, verifyGateLogCoverage } from "../../scripts/gate-log";
import { guardJobs } from "../../scripts/guard-checks";

// Adversarial coverage for scripts/merge-evidence.ts on a fast-tier PR:
// a component change under src/ is selected for matrix:check by guard-checks
// (scripts/guard-checks.ts), and bottom-app-bar-toolbar:check is a GROUPS pick.
// The gate log must require their base-bound forms; plain or omitted rows must
// not verify.

const root = resolve(import.meta.dir, "../..");
const rules = JSON.parse(readFileSync(resolve(root, ".github/merge-evidence-rules.json"), "utf8")) as MergeEvidenceRules;
const fixture = JSON.parse(readFileSync(resolve(root, "test/scripts/fixtures/merge-evidence/recorded.json"), "utf8"));
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const FAST_CHANGED_FILES = ["src/components/button/button.ts"];

const input = (body: string): EvidenceInput => ({
  rules,
  head: fixture.head,
  pull: clone(fixture.pull),
  branchTip: fixture.branch.commit.sha,
  changedFiles: clone(FAST_CHANGED_FILES),
  commits: clone(fixture.commits),
  comments: [{ ...clone(fixture.comments[0]), body }, ...clone(fixture.comments.slice(1))],
  reviews: clone(fixture.reviews),
  compare: async (base: string, head: string) => (clone(fixture.compare) as Record<string, CompareInfo>)[`${base}...${head}`] ?? null,
  run: async (id: string) => (fixture.runs[id] ?? null),
  runJobs: async (id: string) => (fixture.jobs[id] ?? null),
});

const log = (base: string, head: string, comparisonRows: string[]): string =>
  [
    "<!-- material-gate-log v1 -->",
    "Gate log v1",
    `Head: ${head}`,
    `Next: ${base}`,
    "Lane: fast",
    "",
    "| Gate | Command | Result | Seconds |",
    "| --- | --- | --- | ---: |",
    "| build | `bun run build` | pass | 1 |",
    "| static | `bun run lint` | pass | 1 |",
    "| static | `bun run ts:check` | pass | 1 |",
    "| static | `bun run test:naming` | pass | 1 |",
    "| static | `bun run test:types` | pass | 1 |",
    "| package | `bun run tooling:check` | pass | 1 |",
    "| package | `bun run size:check` | pass | 1 |",
    "| static | `bun run ids:check` | pass | 1 |",
    "| static | `bun run public-names:check` | pass | 1 |",
    "| static | `bun run prefix:check` | pass | 1 |",
    `| static | \`CHANGELOG_BASE=${base} CHANGELOG_BASE_REF=next CHANGELOG_HEAD=${head} bun run changelog:check\` | pass | 1 |`,
    "| tests | `bun test --isolate test/build` | pass | 1 |",
    "| tests | `bun test --isolate` | pass | 120 |",
    ...comparisonRows,
    "",
    "Engines: chromium webkit",
    "Full CI: 12345678",
    "Size: 1,000 B packed (fixture)",
    "Result: pass",
    "Total: 200 s",
    "",
    "Notes: fixture gate log.",
    "",
    "**Agent:** DeepSeek V4.1 Flash · implementer",
    "",
  ].join("\n");

const PLAIN_MATRIX = "| browser | `bun run matrix:check` | pass | 30 |";
const PLAIN_TOOLBAR = "| browser | `bun run bottom-app-bar-toolbar:check` | pass | 10 |";

test("fast-tier src change refuses a log whose matrix:check and bottom-app-bar-toolbar:check rows are plain", async () => {
  const body = log(fixture.next, fixture.head, [PLAIN_MATRIX, PLAIN_TOOLBAR]);
  const result = await verifyEvidence(input(body));
  expect(result.ok, result.gaps.join("\n")).toBe(false);
  const gaps = result.gaps.join("\n");
  expect(gaps).toContain("matrix:check");
  expect(gaps).toContain("bottom-app-bar-toolbar:check");
});

test("fast-tier src change refuses a log that omits matrix:check and bottom-app-bar-toolbar:check", async () => {
  // Keep one genuine browser row so the log header itself is well-formed and the
  // only defect is the missing base-bound comparison checks.
  const body = log(fixture.next, fixture.head, ["| browser | `bun run core:check` | pass | 10 |"]);
  const result = await verifyEvidence(input(body));
  expect(result.ok, result.gaps.join("\n")).toBe(false);
  const gaps = result.gaps.join("\n");
  expect(gaps).toContain("matrix:check");
  expect(gaps).toContain("bottom-app-bar-toolbar:check");
});

const buildFastRows = (changedFiles: readonly string[], omitCheck?: string): { rows: string[]; engines: string } => {
  const comparison = { base: fixture.next, branch: "next", head: fixture.head };
  const jobs = expectedCoverageJobs(changedFiles, comparison);
  const seen = new Set<string>();
  const rows: string[] = [];
  const engines = new Set<string>();
  for (const job of jobs) {
    if (job.check === omitCheck) continue;
    for (const engine of job.engines ?? (job.engine ? [job.engine] : [])) engines.add(engine);
    if (seen.has(job.command)) continue;
    seen.add(job.command);
    const gate = gateOfJob(job);
    // Skip always-on rows already rendered by `log(...)`.
    if (
      gate === "build"
      || job.check === "lint"
      || job.check === "ts:check"
      || job.check === "test:naming"
      || job.check === "test:types"
      || job.check === "tooling:check"
      || job.check === "size:check"
      || job.check === "ids:check"
      || job.check === "public-names:check"
      || job.check === "prefix:check"
      || job.check === "changelog:check"
      || job.check === "bun test --isolate test/build"
    ) continue;
    rows.push(`| ${gate} | \`${job.command}\` | pass | 5 |`);
  }
  const orderedEngines = ["chromium", "firefox", "webkit"].filter((engine) => engines.has(engine)).join(" ") || "none";
  return { rows, engines: orderedEngines };
};

test("fast-tier unrelated component change requires base-bound matrix:check and split rows, but not bottom-app-bar-toolbar:check", async () => {
  const changed = ["src/components/menu/menu.ts"];
  const { rows, engines } = buildFastRows(changed);
  expect(rows.some((row) => row.includes("bottom-app-bar-toolbar:check"))).toBe(false);
  expect(rows.some((row) => row.includes(`MATRIX_BASE_SHA=${fixture.next} bun run matrix:check`))).toBe(true);
  const body = log(fixture.next, fixture.head, rows).replace("Engines: chromium webkit", `Engines: ${engines}`);
  const result = await verifyEvidence({ ...input(body), changedFiles: changed });
  expect(result.ok, result.gaps.join("\n")).toBe(true);
});

test("fast-tier merge-evidence refuses logs missing any new split row", async () => {
  const cases: ReadonlyArray<{ changed: string[]; missing: string }> = [
    { changed: ["src/styles/components/_button.scss"], missing: "forced-colors-edges-firefox:check" },
    { changed: ["src/components/carousel/carousel.ts"], missing: "ssr-upgrade-webkit:check" },
    { changed: ["src/components/menu/menu.ts"], missing: "direction-late-mount:check" },
    { changed: ["src/components/menu/menu.ts"], missing: "keyboard-focus:check" },
    { changed: ["src/components/menu/menu.ts"], missing: "timepicker-transitions:check" },
    { changed: ["src/components/menu/menu.ts"], missing: "timepicker-seconds-width:check" },
    { changed: ["src/components/menu/menu.ts"], missing: "icon-button-shape-default:check" },
    { changed: ["src/components/checkbox/checkbox.ts"], missing: "a11y-wrapper-opt-in:check" },
    { changed: ["src/components/radios/radios.ts"], missing: "a11y-name-role-a:check" },
    { changed: ["src/components/card/card.ts"], missing: "a11y-name-role-e:check" },
    { changed: ["src/components/card/card.ts"], missing: "a18-card-actions:check" },
    { changed: ["src/components/timepicker/timepicker.ts"], missing: "timepicker-throw:check" },
    { changed: ["src/components/timepicker/timepicker.ts"], missing: "timepicker-capture-loss:check" },
    { changed: ["src/components/timepicker/timepicker.ts"], missing: "timepicker-scroll-bounds:check" },
    { changed: ["src/components/timepicker/timepicker.ts"], missing: "drift-822:check" },
  ];
  for (const { changed, missing } of cases) {
    const { rows, engines } = buildFastRows(changed, missing);
    const body = log(fixture.next, fixture.head, rows).replace("Engines: chromium webkit", `Engines: ${engines}`);
    const result = await verifyEvidence({ ...input(body), changedFiles: changed });
    expect(result.ok, `expected refusal when ${missing} is omitted for ${changed.join(",")}`).toBe(false);
    expect(result.gaps.join("\n")).toContain(`bun run ${missing}`);
  }
});

test("stylesheet change requires matrix:check:a and matrix:check:b rows whose Engines line names chromium, firefox, and webkit", async () => {
  const changed = ["src/styles/components/_button.scss"];
  const comparison = { base: fixture.next, branch: "next", head: fixture.head };
  const jobs = expectedCoverageJobs(changed, comparison);
  const matrixJobs = jobs.filter((job) => job.check === "matrix:check:a" || job.check === "matrix:check:b");
  expect(matrixJobs).toHaveLength(2);
  for (const job of matrixJobs) expect(job.engines).toEqual(["chromium", "firefox", "webkit"]);

  const { rows } = buildFastRows(changed);
  expect(rows.filter((row) => row.includes("matrix:check:a") || row.includes("matrix:check:b"))).toHaveLength(2);

  const chromiumOnlyBody = log(fixture.next, fixture.head, rows).replace("Engines: chromium webkit", "Engines: chromium");
  const refused = await verifyEvidence({ ...input(chromiumOnlyBody), changedFiles: changed });
  expect(refused.ok).toBe(false);
  expect(refused.gaps.join("\n")).toContain("missing browser engine in Engines line: firefox");
  expect(refused.gaps.join("\n")).toContain("missing browser engine in Engines line: webkit");

  const allThreeBody = log(fixture.next, fixture.head, rows).replace(
    "Engines: chromium webkit",
    "Engines: chromium firefox webkit",
  );
  const passed = await verifyEvidence({ ...input(allThreeBody), changedFiles: changed });
  expect(passed.ok, passed.gaps.join("\n")).toBe(true);
});

test("for every GROUPS command, guardJobs plan job and expectedCoverageJobs coverage job demand the same engines", () => {
  const pkgScripts = (JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as {
    scripts: Record<string, string>;
  }).scripts;
  const comparison = { base: fixture.next, branch: "next", head: fixture.head };
  const allChecks = GROUPS.flatMap((group) => [...group.checks]);
  const coverageByCheck = new Map<string, { count: number; engines: string[] }>();
  const collect = (files: readonly string[], labels: readonly string[] = []) => {
    const jobs = expectedCoverageJobs(files, comparison, { headScripts: pkgScripts, labels });
    for (const check of new Set(jobs.map((j) => j.check))) {
      const matched = jobs.filter((j) => j.check === check);
      const engines = matched.flatMap((j) => j.engines ?? (j.engine ? [j.engine] : []));
      if (!coverageByCheck.has(check)) coverageByCheck.set(check, { count: matched.length, engines });
    }
  };

  const directFiles = new Set<string>();
  for (const check of allChecks) {
    for (const match of (pkgScripts[check] ?? "").matchAll(/(?:browser-checks\/|scripts\/check-)[a-zA-Z0-9_./-]+\.ts/g)) {
      directFiles.add(match[0]);
    }
  }
  collect([...directFiles], ["browser:firefox", "browser:webkit"]);
  const coverComponents = [...new Set(Object.values(COVERS).flat())];
  collect(coverComponents.map((comp) => `src/components/${comp}/${comp}.ts`), ["browser:firefox", "browser:webkit"]);
  collect(["src/styles/components/_button.scss"], ["browser:firefox", "browser:webkit"]);

  const missing: string[] = [];
  const mismatched: string[] = [];
  for (const check of allChecks) {
    const plan = guardJobs([{ check, reasons: [] }], [], comparison, pkgScripts);
    const planEngines = plan.flatMap((j) => j.engines ?? (j.engine ? [j.engine] : []));
    const cov = coverageByCheck.get(check);
    if (!cov) {
      missing.push(check);
      continue;
    }
    if (plan.length !== 1 || cov.count !== 1 || JSON.stringify(planEngines) !== JSON.stringify(cov.engines)) {
      mismatched.push(
        `${check}: plan(${plan.length})=${JSON.stringify(planEngines)} vs cov(${cov.count})=${JSON.stringify(cov.engines)}`,
      );
    }
  }
  expect(missing).toEqual([]);
  expect(mismatched).toEqual([]);

  // ssr:check:b declares firefox and webkit only — neither side adds an undeclared chromium.
  const ssrPlan = guardJobs([{ check: "ssr:check:b", reasons: [] }], [], comparison, pkgScripts);
  expect(ssrPlan).toHaveLength(1);
  expect(ssrPlan[0]!.engine).toBe("firefox");
  expect(ssrPlan[0]!.engines).toEqual(["firefox", "webkit"]);
  expect(coverageByCheck.get("ssr:check:b")?.engines).toEqual(["firefox", "webkit"]);

  // Local gate-log verify using guardJobs refuses a chromium-only log for multi-engine commands.
  const matrixPlan = guardJobs([{ check: "matrix:check:a", reasons: [] }], [], comparison, pkgScripts);
  const matrixRow = `| browser | \`MATRIX_BASE_SHA=${fixture.next} bun run matrix:check:a\` | pass | 30 |`;
  const chromiumOnly = log(fixture.next, fixture.head, [matrixRow]).replace("Engines: chromium webkit", "Engines: chromium");
  const localRefused = verifyGateLogCoverage(chromiumOnly, matrixPlan, rules, { comparison });
  expect(localRefused.ok).toBe(false);
  expect(localRefused.missingEngines).toEqual(["firefox", "webkit"]);
});

test("merge-evidence refuses gate logs whose unit test rows omit --isolate", async () => {
  const changed = ["src/components/menu/menu.ts"];
  const { rows, engines } = buildFastRows(changed);
  const passingBody = log(fixture.next, fixture.head, rows).replace("Engines: chromium webkit", `Engines: ${engines}`);
  const ok = await verifyEvidence({ ...input(passingBody), changedFiles: changed });
  expect(ok.ok, ok.gaps.join("\n")).toBe(true);

  const withoutIsolateBoth = passingBody
    .replace("| tests | `bun test --isolate test/build` | pass | 1 |", "| tests | `bun test test/build` | pass | 1 |")
    .replace("| tests | `bun test --isolate` | pass | 120 |", "| tests | `bun test` | pass | 120 |");
  const refusedBoth = await verifyEvidence({ ...input(withoutIsolateBoth), changedFiles: changed });
  expect(refusedBoth.ok).toBe(false);
  expect(refusedBoth.gaps.join("\n")).toContain("bun test --isolate test/build");

  const plainFullOnly = passingBody
    .replace("| tests | `bun test --isolate test/build` | pass | 1 |\n", "")
    .replace("| tests | `bun test --isolate` | pass | 120 |", "| tests | `bun test` | pass | 120 |");
  const refusedFullOnly = await verifyEvidence({ ...input(plainFullOnly), changedFiles: changed });
  expect(refusedFullOnly.ok).toBe(false);
  expect(refusedFullOnly.gaps.join("\n")).toContain("bun test --isolate test/build");
});
