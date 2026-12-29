import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { selectGuardChecks } from "../../scripts/guard-checks";
import { gateStepOrderViolations, missingFullGateSteps, readGateFullSteps, verifyEvidence, type EvidenceInput, type MergeEvidenceRules } from "../../scripts/merge-evidence";

const ROOT = resolve(import.meta.dir, "../..");
const RULES = JSON.parse(readFileSync(resolve(ROOT, ".github/merge-evidence-rules.json"), "utf8")) as MergeEvidenceRules;
const REAL_LOG_8170242310 = readFileSync(resolve(ROOT, "test/scripts/fixtures/gate-log-8170242310.md"), "utf8");
const COMPLETE_LOG_8170242310 = readFileSync(resolve(ROOT, "test/scripts/fixtures/gate-log-8170242310-complete.md"), "utf8");
const NA_FULL_CI_LOG = readFileSync(resolve(ROOT, "test/scripts/fixtures/gate-log-8170242310-na-full-ci.md"), "utf8");

const EXPECTED_15_MISSING = [
  "name:check",
  "matrix:provenance",
  "dist-modules:check",
  "syntax:check",
  "elements-css:check",
  "ssr-comments:check",
  "ssr-consumer:check",
  "size",
  "styles-package:check",
  "readme:check",
  "docs-imports:check",
  "declaration-docs:check",
  "declaration-exports:check",
  "combined-stylesheet-pins:check",
  "size:report",
];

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
  test("real gate log 8170242310 is refused with exactly the 15 missing command names (including size)", () => {
    const missing = missingFullGateSteps(REAL_LOG_8170242310, RULES);
    expect(missing).toEqual(EXPECTED_15_MISSING);
  });

  test("complete log fixture passes through the real verifyEvidence path (without expectedJobs: []) including env-prefixed size:report", async () => {
    expect(missingFullGateSteps(COMPLETE_LOG_8170242310, RULES)).toEqual([]);
    expect(gateStepOrderViolations(COMPLETE_LOG_8170242310, RULES)).toEqual([]);
    const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as Record<string, unknown>;
    const realInput = makeEvalInput([{ id: 8170242310, body: COMPLETE_LOG_8170242310 }], "next");
    delete realInput.expectedJobs;
    realInput.changedFiles = [".github/workflows/outside-intake.yml"];
    realInput.compare = async () => ({ status: "ahead", behind_by: 0 });
    realInput.readPackageJson = () => pkg;
    const result = await verifyEvidence(realInput);
    expect(result.ok, result.gaps.join("\n")).toBe(true);
  });

  test("merge-evidence.yml fetches scripts/gate-full-steps.json and every runtime file loaded by merge-evidence.ts", () => {
    const workflow = readFileSync(resolve(ROOT, ".github/workflows/merge-evidence.yml"), "utf8");
    const mergeEvidenceSrc = readFileSync(resolve(ROOT, "scripts/merge-evidence.ts"), "utf8");
    // Every relative ./<name> TS import and JSON data file read by merge-evidence.ts must be fetched in merge-evidence.yml.
    const requiredFiles = new Set<string>([
      "scripts/merge-evidence.ts",
      "scripts/gate-full-steps.json",
      ".github/merge-evidence-rules.json",
    ]);
    for (const m of mergeEvidenceSrc.matchAll(/from\s+"(\.\/[^"]+)"/g)) {
      const rel = m[1]!.slice(2);
      requiredFiles.add(`scripts/${rel.endsWith(".ts") ? rel : `${rel}.ts`}`);
    }
    for (const m of mergeEvidenceSrc.matchAll(/"(scripts\/[a-z0-9-]+\.json)"/g)) {
      requiredFiles.add(m[1]!);
    }
    for (const file of requiredFiles) {
      expect(workflow, `.github/workflows/merge-evidence.yml must fetch ${file}`).toContain(`/$GITHUB_WORKFLOW_SHA/${file}`);
    }
  });

  test("missing size alone is refused naming size", () => {
    const withoutSize = COMPLETE_LOG_8170242310.replace("| package | `bun run size` | pass | 3 |\n", "");
    expect(missingFullGateSteps(withoutSize, RULES)).toEqual(["size"]);
  });

  test("unlisted env prefixes are refused for every step (no general stripping)", () => {
    const replaceRow = (from: string, to: string): string => {
      expect(COMPLETE_LOG_8170242310).toContain(from);
      return COMPLETE_LOG_8170242310.replace(from, to);
    };
    const prefixes = [
      "GITHUB_EVENT_NAME=schedule",
      "MTRL_SIZE_BASE=.size-release-base",
      `MATRIX_BASE_SHA=${NEXT}`,
      `BASE_SHA=${NEXT}`,
      "CI_FAST_TIER=1",
      "SKIP_tests=1",
      "ALLOW_ANYTHING=1",
      "GITHUB_EVENT_PATH=/tmp/event.json",
    ];
    for (const prefix of prefixes) {
      const body = replaceRow(
        "| package | `bun run tooling:check` | pass | 67 |",
        `| package | \`${prefix} bun run tooling:check\` | pass | 67 |`,
      );
      expect(missingFullGateSteps(body, RULES), prefix).toEqual(["tooling:check"]);
    }
    for (const prefix of ["GITHUB_EVENT_NAME=schedule", "MTRL_SIZE_BASE=.size-release-base"]) {
      const body = replaceRow(
        "| package | `MTRL_SIZE_TAG=v3.23.16 bun run size:report` | pass | 5 |",
        `| package | \`${prefix} bun run size:report\` | pass | 5 |`,
      );
      expect(missingFullGateSteps(body, RULES), prefix).toEqual(["size:report"]);
    }
  });

  test("size:report accepts only MTRL_SIZE_TAG release tags", () => {
    const replaceSizeTag = (tag: string): string => COMPLETE_LOG_8170242310
      .replace("`MTRL_SIZE_TAG=v3.23.16 bun run size:report`", `\`MTRL_SIZE_TAG=${tag} bun run size:report\``);
    expect(missingFullGateSteps(replaceSizeTag("v3.23.15"), RULES)).toEqual([]);
    for (const bad of ["latest", "3.23.16", "v3.23", "v3.23.16-rc.1", NEXT, "main"]) {
      expect(missingFullGateSteps(replaceSizeTag(bad), RULES), bad).toEqual(["size:report"]);
    }
  });

  test("changelog:check prefixes bind base and head to the log's Next and Head", () => {
    const wrongBase = COMPLETE_LOG_8170242310.replace(`CHANGELOG_BASE=${NEXT}`, `CHANGELOG_BASE=${HEAD}`);
    expect(missingFullGateSteps(wrongBase, RULES)).toEqual(["changelog:check"]);
    const wrongHead = COMPLETE_LOG_8170242310.replace(`CHANGELOG_HEAD=${HEAD}`, `CHANGELOG_HEAD=${NEXT}`);
    expect(missingFullGateSteps(wrongHead, RULES)).toEqual(["changelog:check"]);
    const wrongRef = COMPLETE_LOG_8170242310.replace("CHANGELOG_BASE_REF=next", "CHANGELOG_BASE_REF=main");
    expect(missingFullGateSteps(wrongRef, RULES)).toEqual(["changelog:check"]);
  });

  test("commit-messages:check argument must equal the log's Next", () => {
    const wrongBase = COMPLETE_LOG_8170242310.replace(
      `bun run commit-messages:check ${NEXT}`,
      `bun run commit-messages:check ${HEAD}`,
    );
    expect(missingFullGateSteps(wrongBase, RULES)).toEqual(["commit-messages:check"]);
    const otherBase = COMPLETE_LOG_8170242310.replace(
      `bun run commit-messages:check ${NEXT}`,
      "bun run commit-messages:check 0000000000000000000000000000000000000000",
    );
    expect(missingFullGateSteps(otherBase, RULES)).toEqual(["commit-messages:check"]);
  });

  test("size:report before size:check is refused naming the pair", async () => {
    const swapped = COMPLETE_LOG_8170242310
      .replace("| package | `MTRL_SIZE_TAG=v3.23.16 bun run size:report` | pass | 5 |\n", "")
      .replace(
        "| package | `bun run size:check` | pass | 7 |",
        "| package | `MTRL_SIZE_TAG=v3.23.16 bun run size:report` | pass | 5 |\n| package | `bun run size:check` | pass | 7 |",
      );
    const violations = gateStepOrderViolations(swapped, RULES);
    expect(violations.some(v => v.includes("size:report") && v.includes("size:check"))).toBe(true);
    const result = await verifyEvidence(makeEvalInput([{ id: 8170242310, body: swapped }], "next"));
    expect(result.ok).toBe(false);
    expect(result.refused.some(r => r.includes("size:report") && r.includes("size:check"))).toBe(true);
  });

  test("n/a: covered by Full CI <id> on a step 1-4 command is refused on a PR into next", async () => {
    expect(missingFullGateSteps(NA_FULL_CI_LOG, RULES)).toEqual(["size:report"]);
    const result = await verifyEvidence(makeEvalInput([{ id: 8170242310, body: NA_FULL_CI_LOG }], "next"));
    expect(result.ok).toBe(false);
    expect(result.refused.some(r => r.includes("size:report"))).toBe(true);
  });

  test("a supplement comment without the gate-log marker does not satisfy verifyEvidence on next", async () => {
    const supplement = `Supplement to the gate log above (comment 8170242310), same commit \`${HEAD}\`.\n\n**Agent:** DeepSeek V4.1 Flash · implementer`;
    const result = await verifyEvidence(makeEvalInput([
      { id: 8170242310, body: REAL_LOG_8170242310 },
      { id: 8170249999, body: supplement },
    ], "next"));
    expect(result.ok).toBe(false);
    const stepRefusal = result.refused.find(r => r.includes("missing step 1-4"));
    expect(stepRefusal).toBeDefined();
    for (const name of EXPECTED_15_MISSING) {
      expect(stepRefusal).toContain(name);
    }
  });

  test("release pull requests targeting main keep their own rule", async () => {
    const result = await verifyEvidence(makeEvalInput([
      { id: 8170242310, body: REAL_LOG_8170242310 },
    ], "main"));
    expect(result.refused.some(r => r.includes("step 1-4"))).toBe(false);
  });

  test("guard-checks prints all 29 step 1-4 commands with build, size:check, size, size:report in order", () => {
    const steps = readGateFullSteps();
    expect(steps.length).toBe(29);
    const picks = selectGuardChecks({
      files: ["docs/guide.md"],
      labels: [],
      components: new Set(),
      scripts: {},
      imports: new Map(),
      elements: { byTag: new Map(), byFile: new Map() },
      exercises: new Map(),
    });
    const order = picks.map(p => p.check);
    const pickedChecks = new Set(order);
    for (const step of steps) {
      const ok = pickedChecks.has(step.check) || (step.check === "bun test" && pickedChecks.has("bun test --isolate"));
      expect(ok, `guard-checks missing ${step.check}`).toBe(true);
    }
    const iBuild = order.indexOf("build");
    const iSizeCheck = order.indexOf("size:check");
    const iSize = order.indexOf("size");
    const iSizeReport = order.indexOf("size:report");
    expect(iBuild).toBeLessThan(iSizeCheck);
    expect(iSizeCheck).toBeLessThan(iSize);
    expect(iSize).toBeLessThan(iSizeReport);
  });
});
