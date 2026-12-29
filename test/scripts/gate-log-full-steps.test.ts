import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { selectGuardChecks } from "../../scripts/guard-checks";
import { missingFullGateSteps, readGateFullSteps, verifyEvidence, type EvidenceInput, type MergeEvidenceRules } from "../../scripts/merge-evidence";

const ROOT = resolve(import.meta.dir, "../..");
const RULES = JSON.parse(readFileSync(resolve(ROOT, ".github/merge-evidence-rules.json"), "utf8")) as MergeEvidenceRules;
const REAL_LOG_8170242310 = readFileSync(resolve(ROOT, "test/scripts/fixtures/gate-log-8170242310.md"), "utf8");

const EXPECTED_14_MISSING = [
  "name:check",
  "matrix:provenance",
  "dist-modules:check",
  "syntax:check",
  "elements-css:check",
  "ssr-comments:check",
  "ssr-consumer:check",
  "styles-package:check",
  "readme:check",
  "docs-imports:check",
  "declaration-docs:check",
  "declaration-exports:check",
  "combined-stylesheet-pins:check",
  "size:report",
];

const FOURTEEN_ROWS = [
  "| static | `bun run name:check` | pass | 1 |",
  "| static | `bun run matrix:provenance` | pass | 2 |",
  "| package | `bun run dist-modules:check` | pass | 1 |",
  "| package | `bun run syntax:check` | pass | 1 |",
  "| package | `bun run elements-css:check` | pass | 1 |",
  "| package | `bun run ssr-comments:check` | pass | 1 |",
  "| package | `bun run ssr-consumer:check` | pass | 1 |",
  "| package | `bun run styles-package:check` | pass | 1 |",
  "| package | `bun run readme:check` | pass | 1 |",
  "| package | `bun run docs-imports:check` | pass | 1 |",
  "| package | `bun run declaration-docs:check` | pass | 1 |",
  "| package | `bun run declaration-exports:check` | pass | 1 |",
  "| package | `bun run combined-stylesheet-pins:check` | pass | 1 |",
  "| package | `MTRL_SIZE_TAG=v3.23.16 bun run size:report` | pass | 5 |",
].join("\n");

const withExtraRows = (log: string, rows: string): string =>
  log.replace("| tests | `bun test` | pass | 467 |", `${rows}\n| tests | \`bun test\` | pass | 467 |`);

const HEAD = "e0b059f1de8d08230dbcd620469e768a73434541";
const NEXT = "2c312537857e1047d4570d0fed2e5a7aac2292f7";

function makeEvalInput(comments: Array<{ id: number; body: string }>, baseRef: "next" | "main" = "next"): EvidenceInput {
  return {
    rules: RULES,
    head: HEAD,
    pull: {
      number: 2441,
      state: "open",
      draft: false,
      base: { ref: baseRef, sha: NEXT },
      head: { ref: "ci/outside-comments-switch", sha: HEAD },
      body: "test",
      labels: [],
      user: { login: "floor" },
    },
    branchTip: NEXT,
    changedFiles: ["scripts/outside-thanks.ts"],
    commits: [{ sha: HEAD, commit: { message: "feat(ci): test\n\nAgent: DeepSeek V4.1 Flash · implementer" } }],
    comments: comments.map(c => ({ id: c.id, body: c.body, user: { login: "floor" }, author_association: "OWNER", created_at: "2026-12-29T00:00:00Z" })),
    reviews: [
      { id: 1, state: "APPROVED", commit_id: HEAD, body: "LGTM\n\n**Agent:** Claude Opus 5.6 · reviewer", user: { login: "floor" }, author_association: "OWNER", submitted_at: "2026-12-29T00:01:00Z" },
      { id: 2, state: "APPROVED", commit_id: HEAD, body: "LGTM\n\n**Agent:** Gemini Neon 4 · reviewer", user: { login: "floor" }, author_association: "OWNER", submitted_at: "2026-12-29T00:02:00Z" },
    ],
    compare: async () => ({ status: "ahead" }),
    run: async () => null,
    runJobs: async () => null,
    expectedJobs: [],
  };
}

describe("full step 1-4 gate log coverage", () => {
  test("real gate log 8170242310 is refused with exactly the 14 missing command names", () => {
    const missing = missingFullGateSteps(REAL_LOG_8170242310, RULES);
    expect(missing).toEqual(EXPECTED_14_MISSING);
  });

  test("real gate log 8170242310 plus the 14 passing rows (including bound size:report) passes", () => {
    const completed = withExtraRows(REAL_LOG_8170242310, FOURTEEN_ROWS);
    expect(missingFullGateSteps(completed, RULES)).toEqual([]);
  });

  test("n/a does not count for any step 1-4 command", () => {
    const withNa = withExtraRows(
      REAL_LOG_8170242310,
      FOURTEEN_ROWS.replace(
        "| package | `MTRL_SIZE_TAG=v3.23.16 bun run size:report` | pass | 5 |",
        "| package | `bun run size:report` | n/a: skipped | 0 |",
      ),
    );
    expect(missingFullGateSteps(withNa, RULES)).toEqual(["size:report"]);
  });

  test("a supplement comment without the gate-log marker does not satisfy verifyEvidence on next", async () => {
    const supplement = `Supplement to the gate log above (comment 8170242310), same commit \`${HEAD}\`.\n\n| Command | Result | Seconds |\n| --- | --- | ---: |\n${FOURTEEN_ROWS}\n\n**Agent:** DeepSeek V4.1 Flash · implementer`;
    const result = await verifyEvidence(makeEvalInput([
      { id: 8170242310, body: REAL_LOG_8170242310 },
      { id: 8170249999, body: supplement },
    ], "next"));
    expect(result.ok).toBe(false);
    const stepRefusal = result.refused.find(r => r.includes("missing step 1-4"));
    expect(stepRefusal).toBeDefined();
    for (const name of EXPECTED_14_MISSING) {
      expect(stepRefusal).toContain(name);
    }
  });

  test("release pull requests targeting main keep their own rule", async () => {
    const result = await verifyEvidence(makeEvalInput([
      { id: 8170242310, body: REAL_LOG_8170242310 },
    ], "main"));
    expect(result.refused.some(r => r.includes("missing step 1-4"))).toBe(false);
  });

  test("guard-checks includes every command from the shared step 1-4 data file", () => {
    const steps = readGateFullSteps();
    expect(steps.length).toBe(28);
    const picks = selectGuardChecks({
      files: ["docs/guide.md"],
      labels: [],
      components: new Set(),
      scripts: {},
      imports: new Map(),
      elements: { byTag: new Map(), byFile: new Map() },
      exercises: new Map(),
    });
    const pickedChecks = new Set(picks.map(p => p.check));
    for (const step of steps) {
      const ok = pickedChecks.has(step.check) || (step.check === "bun test" && pickedChecks.has("bun test --isolate"));
      expect(ok, `guard-checks missing ${step.check}`).toBe(true);
    }
  });
});
