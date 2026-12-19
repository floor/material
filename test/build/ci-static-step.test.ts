// test/build/ci-static-step.test.ts
//
// CI's static job runs its seven checks side by side and prints each one's output
// afterwards. Run under the shell Actions uses (bash -e -o pipefail), a failing
// check used to end its background shell before its status was written, and the
// step then stopped before printing anything: the log said "exit code 1" and
// nothing else. This runs the step's own text, with `bun run` stubbed.
import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPTS = ["ts:check", "lint", "test:naming", "test:types", "ids:check", "public-names:check", "prefix:check", "commit-messages:check"];
interface Step {
  id?: string; name?: string; run?: string; uses?: string; if?: string; env?: Record<string, string>;
  with?: { "fetch-depth"?: number };
}
const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
const workflow = YAML.parse(await Bun.file(".github/workflows/ci.yml").text()) as {
  jobs: Record<"changes" | "identity" | "static", { steps: Step[]; outputs?: Record<string, string>; needs?: string[] }>;
};
const step = workflow.jobs.static.steps.find(candidate => candidate.run?.includes("for script in"));
const promotion = workflow.jobs.changes.steps.find(candidate => candidate.id === "promotion")!;
const release = workflow.jobs.changes.steps.find(candidate => candidate.id === "release")!;
const identity = workflow.jobs.identity.steps.find(candidate => candidate.run?.includes("bun run catalogue:identity:check"))!;

const runPromotion = async (mergeTree: string, headTree: string, ancestry: "0" | "1") => {
  const directory = await mkdtemp(join(tmpdir(), "ci-promotion-"));
  const output = join(directory, "github-output");
  try {
    // Actions provides a regular file for step outputs.
    await Bun.write(output, "");
    const result = Bun.spawnSync({
      cmd: ["bash", "--noprofile", "--norc", "-e", "-o", "pipefail", "-c", `
git() {
  case "$*" in
    'fetch --quiet --depth=1 origin refs/heads/next'|'fetch --quiet --unshallow origin head') ;;
    'rev-parse FETCH_HEAD') echo next ;;
    'rev-parse next^{tree}') echo staged-tree ;;
    'rev-parse HEAD^{tree}') echo "$MERGE_TREE" ;;
    'rev-parse head^{tree}') echo "$HEAD_TREE" ;;
    'merge-base --is-ancestor next head') return "$ANCESTRY" ;;
    *) echo "unexpected git command: $*" >&2; exit 99 ;;
  esac
}
${promotion.run}
`],
      env: {
        ...process.env,
        GITHUB_OUTPUT: output,
        PR_HEAD_SHA: "head",
        MERGE_TREE: mergeTree,
        HEAD_TREE: headTree,
        ANCESTRY: ancestry,
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    return await Bun.file(output).text();
  } finally {
    await rm(output, { force: true });
    await rmdir(directory);
  }
};

const runRelease = async (ancestry: "0" | "1", baseRef = "main", headRef = "release/demo") => {
  const directory = await mkdtemp(join(tmpdir(), "ci-release-"));
  const output = join(directory, "github-output");
  try {
    await Bun.write(output, "");
    const result = Bun.spawnSync({
      cmd: ["bash", "--noprofile", "--norc", "-e", "-o", "pipefail", "-c", `
git() {
  case "$*" in
    'fetch --quiet --depth=1 origin refs/heads/next'|'fetch --quiet --unshallow origin head') ;;
    'rev-parse FETCH_HEAD') echo next ;;
    'merge-base --is-ancestor next head') return "$ANCESTRY" ;;
    *) echo "unexpected git command: $*" >&2; exit 99 ;;
  esac
}
${release.run}
`],
      env: {
        ...process.env, GITHUB_OUTPUT: output, PR_HEAD_SHA: "head", ANCESTRY: ancestry,
        BASE_REF: baseRef, HEAD_REF: headRef,
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    return await Bun.file(output).text();
  } finally {
    await rm(output, { force: true });
    await rmdir(directory);
  }
};

/** Runs the step as Actions does; the script named `failing` prints two lines and exits 3. */
const runStep = async (failing: string): Promise<{ code: number; output: string }> => {
  const directory = await mkdtemp(join(tmpdir(), "ci-static-"));
  try {
    await Bun.write(join(directory, "step.sh"), step!.run!);
    await Bun.write(join(directory, "run.sh"), `bun() {
  if [ "$2" = "$FAILING" ]; then echo "$2: its output"; echo "$2: its error" >&2; return 3; fi
  echo "$2: fine"
}
source "${join(directory, "step.sh")}"
`);
    const child = Bun.spawn(["bash", "--noprofile", "--norc", "-e", "-o", "pipefail", join(directory, "run.sh")], {
      env: { ...process.env, FAILING: failing }, stdout: "pipe", stderr: "pipe",
    });
    const [output, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    return { code, output: output + errors };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

describe("CI's static step", () => {
  test("requires matrix provenance on pull requests", () => {
    const checkout = workflow.jobs.static.steps.find(candidate => candidate.uses?.startsWith("actions/checkout@"));
    expect(checkout?.with?.["fetch-depth"]).toBe(0);
    expect(workflow.jobs.static.steps.find(candidate => candidate.name === "Matrix provenance")).toEqual({
      name: "Matrix provenance", run: "bun run matrix:provenance",
    });
  });

  test("uses the promotion base for the split publication when selected and otherwise uses the PR base", () => {
    const cutover = workflow.jobs.static.steps.find(candidate =>
      candidate.name === "Matrix cutover preserves published bytes and row IDs");
    expect(cutover?.if).toBe("github.event_name == 'pull_request'");
    expect(cutover?.env?.MATRIX_CUTOVER_BASE).toBe("${{ needs.changes.outputs.promotion_base || github.event.pull_request.base.sha }}");
    expect(cutover?.run).toBe('bun run conformance --matrix --verify-cutover "$MATRIX_CUTOVER_BASE"');
  });

  test("only considers same-repository pull requests into main for a promotion", () => {
    expect(promotion.if?.trim()).toBe(
      "github.event_name == 'pull_request' && github.base_ref == 'main' && " +
      "github.event.pull_request.head.repo.full_name == github.repository",
    );
    expect(workflow.jobs.changes.outputs?.promotion_base).toBe("${{ steps.promotion.outputs.sha }}");
  });

  test("selects next when both trees match and the PR head carries next", async () => {
    expect(await runPromotion("staged-tree", "staged-tree", "0")).toBe("sha=next\n");
  });

  test("only considers same-repository release pull requests into main, based on next", () => {
    expect(release.if?.trim()).toBe(
      "github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository",
    );
    expect(release.env?.BASE_REF).toBe("${{ github.base_ref }}");
    expect(release.env?.HEAD_REF).toBe("${{ github.head_ref }}");
    expect(release.env?.PR_HEAD_SHA).toBe("${{ github.event.pull_request.head.sha }}");
    expect(workflow.jobs.changes.outputs?.release_base).toBe("${{ steps.release.outputs.sha }}");
  });

  test("selects next as the release base when next is an ancestor of the release head", async () => {
    expect(await runRelease("0")).toBe("sha=next\n");
  });

  test("uses the usual base when the release head does not carry next", async () => {
    expect(await runRelease("1")).toBe("");
  });

  test.each([
    ["Release/demo", "main"],
    ["RELEASE/demo", "main"],
    ["other/demo", "main"],
    ["release/demo", "Main"],
  ] as const)("does not select next for %s on base %s", async (headRef, baseRef) => {
    expect(await runRelease("0", baseRef, headRef)).toBe("");
  });

  test.each([
    ["ordinary merge", "different-tree", "different-tree", "0"],
    ["different PR head tree", "staged-tree", "different-tree", "0"],
    ["equal trees without ancestry", "staged-tree", "staged-tree", "1"],
  ] as const)("uses the usual base for %s", async (_name, mergeTree, headTree, ancestry) => {
    expect(await runPromotion(mergeTree, headTree, ancestry)).toBe("");
  });

  test.each([
    ["", "usual-base", false],
    ["next", "next", true],
  ] as const)("runs the empty-diff catalogue comparison only with a promotion base (%s)", (promotionBase, base, checksPackage) => {
    expect(workflow.jobs.identity.needs).toContain("changes");
    expect(identity.env?.PROMOTION_BASE).toBe("${{ needs.changes.outputs.promotion_base }}");
    const result = Bun.spawnSync({
      cmd: ["bash", "--noprofile", "--norc", "-e", "-o", "pipefail", "-c", `
git() {
  case "$1 $2" in
    'rev-parse HEAD') echo merge ;;
    'rev-parse HEAD^1') echo usual-base ;;
    'diff --name-only') echo "diff-base=$3" >&2 ;;
    'worktree add') echo "worktree-base=$4" ;;
    *) exit 99 ;;
  esac
}
cd() { :; }
npm() { :; }
bun() { echo "bun $*"; }
${identity.run}
`],
      env: { ...process.env, GITHUB_EVENT_NAME: "pull_request", GITHUB_WORKSPACE: ".", PROMOTION_BASE: promotionBase, RELEASE_BASE: "" },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(result.exitCode).toBe(0);
    expect(result.stderr.toString()).toBe(`diff-base=${base}\n`);
    const output = result.stdout.toString();
    expect(output.includes(`worktree-base=${base}`)).toBe(checksPackage);
    expect(output.includes("bun run catalogue:identity:check")).toBe(checksPackage);
  });

  test("compares a release pull request against next with release metadata accounted for", () => {
    const result = Bun.spawnSync({
      cmd: ["bash", "--noprofile", "--norc", "-e", "-o", "pipefail", "-c", `
git() {
  case "$1 $2" in
    'rev-parse HEAD') echo merge ;;
    'diff --name-only') echo "diff-base=$3" >&2 ;;
    'worktree add') echo "worktree-base=$4" ;;
    *) exit 99 ;;
  esac
}
cd() { :; }
npm() { :; }
bun() { echo "bun $* release=$MTRL_CATALOGUE_RELEASE_PR"; }
${identity.run}
`],
      env: { ...process.env, GITHUB_EVENT_NAME: "pull_request", GITHUB_WORKSPACE: ".", PROMOTION_BASE: "", RELEASE_BASE: "next" },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(result.exitCode).toBe(0);
    expect(result.stderr.toString()).toBe("diff-base=next\n");
    const output = result.stdout.toString();
    expect(output).toContain("worktree-base=next");
    expect(output).toContain("bun run catalogue:identity:check release=1");
  });

  test("runs every static check in the inventory", () => {
    expect(step).toBeDefined();
    expect(step!.run).toContain(`for script in ${SCRIPTS.join(" ")}; do`);
  });

  test("passes, with each check's output, when every check passes", async () => {
    const { code, output } = await runStep("none");
    expect(code).toBe(0);
    for (const script of SCRIPTS) expect(output).toContain(`::group::${script} (exit 0)\n${script}: fine\n::endgroup::`);
    expect(output).not.toContain("::error::");
  });

  for (const failing of SCRIPTS) {
    test(`fails and prints ${failing}'s output and status when it fails`, async () => {
      const { code, output } = await runStep(failing);
      expect(code).toBe(1);
      expect(output).toContain(`::group::${failing} (exit 3)`);
      expect(output).toContain(`${failing}: its output`);
      expect(output).toContain(`${failing}: its error`);
      expect(output).toContain(`::error::${failing} failed`);
      // The other four are still printed, as passing.
      for (const script of SCRIPTS.filter(name => name !== failing)) expect(output).toContain(`::group::${script} (exit 0)`);
      expect(output.match(/::error::/g)).toHaveLength(1);
    });
  }
});
