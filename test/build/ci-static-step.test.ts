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

const runPromotion = async (headRef: string, headSha: string) => {
  const directory = await mkdtemp(join(tmpdir(), "ci-promotion-"));
  const output = join(directory, "github-output");
  try {
    // Actions provides a regular file for step outputs.
    await Bun.write(output, "");
    const result = Bun.spawnSync({
      cmd: ["bash", "--noprofile", "--norc", "-e", "-o", "pipefail", "-c", promotion.run!],
      env: {
        ...process.env,
        GITHUB_OUTPUT: output,
        HEAD_REF: headRef,
        PR_HEAD_SHA: headSha,
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    return { code: result.exitCode, output: await Bun.file(output).text(), stderr: result.stderr.toString() };
  } finally {
    await rm(output, { force: true });
    await rmdir(directory);
  }
};

const runRelease = async (options: {
  baseRef?: string;
  headRef?: string;
  headSha?: string;
  mergeBase?: string;
  nextRef?: boolean;
  headFetch?: boolean;
  version?: string;
  lastTag?: string;
} = {}) => {
  const {
    baseRef = "main",
    headRef = "release/3.21.0",
    headSha = "b".repeat(40),
    mergeBase = "c".repeat(40),
    nextRef = true,
    headFetch = true,
    version = "3.21.0",
    lastTag = "v3.20.3",
  } = options;
  const directory = await mkdtemp(join(tmpdir(), "ci-release-"));
  const output = join(directory, "github-output");
  try {
    await Bun.write(output, "");
    const result = Bun.spawnSync({
      cmd: ["bash", "--noprofile", "--norc", "-e", "-o", "pipefail", "-c", `
git() {
  case "$*" in
    'fetch --quiet --unshallow origin ${headSha}'|'fetch --quiet origin ${headSha}') return "$HEAD_FETCH" ;;
    'fetch --quiet --tags origin') return 0 ;;
    'show ${headSha}:package.json') printf '{"name":"material","version":"%s"}\\n' "$PACKAGE_VERSION" ;;
    'tag --list v*') printf '%s\\n' "$LAST_TAG" ;;
    'fetch --quiet origin refs/heads/next') return "$NEXT_REF" ;;
    'rev-parse --verify FETCH_HEAD^{commit}') echo next ;;
    'merge-base next ${headSha}') printf '%s\\n' "$MERGE_BASE" ;;
    *) echo "unexpected git command: $*" >&2; exit 99 ;;
  esac
}
${release.run}
`],
      env: {
        ...process.env, GITHUB_OUTPUT: output, PR_HEAD_SHA: headSha,
        BASE_REF: baseRef, HEAD_REF: headRef,
        NEXT_REF: nextRef ? "0" : "1", HEAD_FETCH: headFetch ? "0" : "1",
        MERGE_BASE: mergeBase, PACKAGE_VERSION: version, LAST_TAG: lastTag,
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    return { code: result.exitCode, output: await Bun.file(output).text(), stderr: result.stderr.toString() };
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
    expect(promotion.env?.HEAD_REF).toBe("${{ github.head_ref }}");
    expect(promotion.env?.PR_HEAD_SHA).toBe("${{ github.event.pull_request.head.sha }}");
    expect(workflow.jobs.changes.outputs?.promotion_base).toBe("${{ steps.promotion.outputs.sha }}");
  });

  test("selects the pinned PR head for a promotion from next", async () => {
    const head = "a".repeat(40);
    const result = await runPromotion("next", head);
    expect(result.code, result.stderr).toBe(0);
    expect(result.output).toBe(`sha=${head}\n`);
  });

  test("does not select a promotion for another head branch", async () => {
    const result = await runPromotion("fix/example", "a".repeat(40));
    expect(result.code, result.stderr).toBe(0);
    expect(result.output).toBe("");
  });

  test("fails closed when a promotion has no valid pinned head", async () => {
    for (const head of ["", "not-a-sha"]) {
      const result = await runPromotion("next", head);
      expect(result.code, `${JSON.stringify(head)} should fail`).not.toBe(0);
      expect(result.output).toBe("");
    }
  });

  test("only classifies release scope for same-repository pull requests", () => {
    const scope = workflow.jobs.changes.steps.find(candidate => candidate.id === "release_scope")!;
    expect(scope.if?.trim()).toBe(
      "github.event_name == 'pull_request' && github.base_ref == 'main' && " +
      "(startsWith(github.head_ref, 'release/') || github.head_ref == 'next') && " +
      "github.event.pull_request.head.repo.full_name == github.repository",
    );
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

  test("selects the pinned next merge base for a minor release bump cut from next", async () => {
    const mergeBase = "c".repeat(40);
    const result = await runRelease({ mergeBase });
    expect(result.code, result.stderr).toBe(0);
    expect(result.output).toBe(`sha=${mergeBase}\n`);
  });

  test("a patch release bump cut from main is not gated by next", async () => {
    const result = await runRelease({
      headRef: "release/3.20.4", version: "3.20.4", lastTag: "v3.20.3", mergeBase: "d".repeat(40),
    });
    expect(result.code, result.stderr).toBe(0);
    expect(result.output).toBe("");
  });

  test("a minor SemVer bump is gated whatever the branch is named", async () => {
    for (const headRef of ["release/3.21.1", "Release/3.21.0", "promotion/3.21.0", "other/3.21.0"]) {
      const mergeBase = "e".repeat(40);
      const result = await runRelease({ headRef, version: "3.21.0", lastTag: "v3.20.3", mergeBase });
      expect(result.code, `${headRef}: ${result.stderr}`).toBe(0);
      expect(result.output, headRef).toBe(`sha=${mergeBase}\n`);
    }
  });

  test("a patch SemVer bump is not gated even on a release/X.Y.0 branch name", async () => {
    const result = await runRelease({
      headRef: "release/3.21.0", version: "3.20.4", lastTag: "v3.20.3", mergeBase: "d".repeat(40),
    });
    expect(result.code, result.stderr).toBe(0);
    expect(result.output).toBe("");
  });

  test.each([
    ["release/3.21.0", "next"],
    ["release/3.21.0", "Main"],
  ] as const)("does not gate %s on base %s", async (headRef, baseRef) => {
    const result = await runRelease({ headRef, baseRef });
    expect(result.code, result.stderr).toBe(0);
    expect(result.output).toBe("");
  });

  test("does not gate a promotion from next in the release step", async () => {
    const result = await runRelease({ headRef: "next" });
    expect(result.code, result.stderr).toBe(0);
    expect(result.output).toBe("");
  });

  test("does not gate an unchanged or lower version", async () => {
    for (const version of ["3.20.3", "3.20.2"]) {
      const result = await runRelease({ version, lastTag: "v3.20.3" });
      expect(result.code, `${version}: ${result.stderr}`).toBe(0);
      expect(result.output, version).toBe("");
    }
  });

  test("fails closed without a readable version or last tag, or without a readable next origin", async () => {
    const missingNext = await runRelease({ nextRef: false });
    expect(missingNext.code).not.toBe(0);
    expect(missingNext.output).toBe("");
    const missingHead = await runRelease({ headFetch: false });
    expect(missingHead.code).not.toBe(0);
    expect(missingHead.output).toBe("");
    const noMergeBase = await runRelease({ mergeBase: "" });
    expect(noMergeBase.code).not.toBe(0);
    expect(noMergeBase.output).toBe("");
    const malformedVersion = await runRelease({ version: "not-a-version" });
    expect(malformedVersion.code).not.toBe(0);
    expect(malformedVersion.output).toBe("");
    const missingTag = await runRelease({ lastTag: "" });
    expect(missingTag.code).not.toBe(0);
    expect(missingTag.output).toBe("");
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
