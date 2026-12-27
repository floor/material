import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { verifyEvidence, type CompareInfo, type EvidenceInput, type MergeEvidenceRules } from "../../scripts/merge-evidence";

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
    "| tests | `bun test test/build` | pass | 1 |",
    "| tests | `bun test` | pass | 120 |",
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
