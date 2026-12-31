import { execFileSync, spawnSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const targetRef = "refs/heads/next";
const isGitId = (value: string): boolean => /^[0-9a-f]{40}$/.test(value);

interface MergePlan {
  readonly repositoryId: number;
  readonly pullRequest: number;
  readonly targetRef: string;
  readonly base: string;
  readonly head: string;
  readonly checkout: string;
  readonly tree: string;
}

/** The identity fields of a validated CI receipt from the trusted planner. */
export interface MergeReceipt {
  readonly schema: number;
  readonly planDigest: string;
  readonly plan: MergePlan;
  readonly execution: {
    readonly runId: string;
    readonly attempt: number;
    readonly head: string;
    readonly checkout: string;
    readonly tree: string;
  };
}

interface ShadowDecision {
  readonly binding: {
    readonly comparison: MergePlan;
    readonly scope: string;
    readonly planDigest: string;
    readonly run: Pick<MergeReceipt["execution"], "runId" | "attempt"> | null;
  };
  readonly decision: "pass" | "pending" | "refused";
  readonly missing: readonly string[];
  readonly refused: readonly string[];
}

/** Invoke the independent verifier against the exact receipt and locked comparison. */
type Decide = (receipt: MergeReceipt, liveBase: string) => ShadowDecision | Promise<ShadowDecision>;

interface Pull {
  readonly number: number;
  readonly head: string;
  readonly scope: string;
  readonly draft?: boolean;
  readonly historyOnly?: boolean;
}

interface Commit {
  tree: string;
  parents: string[];
}

interface AppliedMerge {
  readonly merge: string;
  readonly base: string;
  readonly head: string;
  readonly tree: string;
  readonly checkout: string;
  readonly planDigest: string;
  readonly runId: string;
  readonly attempt: number;
}

export type MergeRehearsal =
  | { status: "merged" | "recovered"; merge: string }
  | { status: "refused"; reason: string };

const refuse = (reason: string): MergeRehearsal => ({ status: "refused", reason });

const orderedParents = (commit: Commit, first: string, second: string): boolean =>
  commit.parents.length === 2 && commit.parents[0] === first && commit.parents[1] === second;

const comparisonFields = ["repositoryId", "pullRequest", "targetRef", "base", "head", "checkout", "tree"] as const;

function matchesDecision(receipt: MergeReceipt, scope: string, binding: ShadowDecision["binding"]): boolean {
  const { plan, planDigest, execution } = receipt;
  return !!binding?.comparison && binding.scope === scope && binding.planDigest === planDigest &&
    binding.run?.runId === execution.runId && binding.run?.attempt === execution.attempt &&
    comparisonFields.every(key => binding.comparison[key] === plan[key]);
}

const sandboxGitEnvironment = {
  PATH: process.env.PATH,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_NO_REPLACE_OBJECTS: "1",
  GIT_AUTHOR_NAME: "Merge rehearsal",
  GIT_AUTHOR_EMAIL: "merge-rehearsal@example.test",
  GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z",
  GIT_COMMITTER_NAME: "Merge rehearsal",
  GIT_COMMITTER_EMAIL: "merge-rehearsal@example.test",
  GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z",
};

/** Run the writer and its simulated API in a newly created local bare repository. */
export class MergeWriterSandbox {
  readonly repositoryId = randomInt(1, 2 ** 40);
  readonly #directory = mkdtempSync(join(tmpdir(), "mtrl-merge-writer-"));
  readonly #pulls = new Map<number, Pull>();
  readonly #applied = new Map<number, AppliedMerge>();
  #targetQueue: Promise<void> = Promise.resolve();
  #certifiedTip: string | null = null;
  #sequence = 0;
  #mergeCalls = 0;
  #loseReply = false;

  constructor() {
    this.#git(["init", "--bare", "--template=", "--object-format=sha1"]);
    this.#git(["update-ref", targetRef, this.writeCommit(this.writeTree("initial target"), [])]);
  }

  get mergeCalls(): number { return this.#mergeCalls; }

  dispose(): void { rmSync(this.#directory, { force: true, recursive: true }); }

  #git(args: readonly string[], input?: string): string {
    return execFileSync("git", ["--git-dir", this.#directory, ...args], {
      cwd: this.#directory, encoding: "utf8", env: sandboxGitEnvironment, input, stdio: ["pipe", "pipe", "pipe"],
    }).trim();
  }

  #withTarget<T>(action: () => T | Promise<T>): Promise<T> {
    const result = this.#targetQueue.then(action);
    this.#targetQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  #ancestor(base: string, head: string): boolean {
    const result = spawnSync("git", ["--git-dir", this.#directory, "merge-base", "--is-ancestor", base, head], {
      cwd: this.#directory, env: sandboxGitEnvironment, stdio: "ignore",
    });
    return result.status === 0;
  }

  readBase(): string { return this.#git(["rev-parse", "--verify", targetRef]); }

  readCommit(id: string): Commit {
    if (!isGitId(id) || this.#git(["cat-file", "-t", id]) !== "commit") throw new Error("Expected a sandbox commit");
    const [tree, parents] = this.#git(["show", "-s", "--format=%T%n%P", id]).split("\n");
    if (!tree) throw new Error("Missing sandbox tree");
    return { tree, parents: parents ? parents.split(" ") : [] };
  }

  writeTree(text: string): string {
    const blob = this.#git(["hash-object", "-w", "--stdin"], text);
    return this.#git(["mktree"], `100644 blob ${blob}\tfixture.txt\n`);
  }

  writeCommit(tree: string, parents: readonly string[]): string {
    if (![tree, ...parents].every(isGitId)) throw new Error("Expected sandbox object IDs");
    return this.#git(["commit-tree", tree, ...parents.flatMap(id => ["-p", id]), "-m", `Sandbox commit ${++this.#sequence}`]);
  }

  open(pull: Pull): void {
    if (this.#pulls.has(pull.number)) throw new Error("Pull request already exists in the rehearsal");
    if (!pull.scope.trim()) throw new Error("Pull request has no review scope");
    this.readCommit(pull.head);
    this.#pulls.set(pull.number, { ...pull });
  }

  certifyReleaseTip(tip: string): void {
    this.readCommit(tip);
    this.#certifiedTip = tip;
  }

  advanceBase(text: string): Promise<string> {
    return this.#withTarget(() => {
      const current = this.readBase();
      const advanced = this.writeCommit(this.writeTree(text), [current]);
      this.#git(["update-ref", targetRef, advanced, current]);
      return advanced;
    });
  }

  loseNextResponse(): void { this.#loseReply = true; }

  #applyApiMerge(receipt: MergeReceipt, expectedHead: string): string {
    const { plan, execution, planDigest } = receipt;
    if (this.#pulls.get(plan.pullRequest)?.head !== expectedHead) throw new Error("API expected head mismatch");
    this.#mergeCalls++;
    const merge = this.writeCommit(plan.tree, [plan.base, expectedHead]);
    this.#git(["update-ref", targetRef, merge, plan.base]);
    this.#applied.set(plan.pullRequest, {
      merge, base: plan.base, head: expectedHead, checkout: plan.checkout, tree: plan.tree,
      planDigest, runId: execution.runId, attempt: execution.attempt,
    });
    if (this.#loseReply) {
      this.#loseReply = false;
      throw new Error("Simulated lost API response");
    }
    return merge;
  }

  #confirmed(receipt: MergeReceipt, applied: AppliedMerge): boolean {
    const { plan, planDigest, execution } = receipt;
    const commit = this.readCommit(applied.merge);
    return applied.base === plan.base && applied.head === plan.head && applied.checkout === plan.checkout && applied.tree === plan.tree &&
      receipt.schema === 1 && applied.planDigest === planDigest && applied.runId === execution.runId &&
      applied.attempt === execution.attempt && execution.head === plan.head &&
      execution.checkout === plan.checkout && execution.tree === plan.tree &&
      orderedParents(commit, plan.base, plan.head) && commit.tree === plan.tree &&
      this.#ancestor(applied.merge, this.readBase());
  }

  #proveCheckout(plan: MergePlan, pull: Pull): string | null {
    if (!this.#ancestor(plan.base, plan.head)) return "Target base is not an ancestor of the PR head";
    const head = this.readCommit(plan.head);
    const checkout = this.readCommit(plan.checkout);
    if (checkout.tree !== plan.tree || head.tree !== plan.tree ||
        (plan.checkout !== plan.head && !orderedParents(checkout, plan.base, plan.head))) {
      return "Receipt checkout does not prove the tested tree";
    }
    return pull.historyOnly ? this.#proveHistoryOnly(plan, head) : null;
  }

  #proveHistoryOnly(plan: MergePlan, head = this.readCommit(plan.head)): string | null {
    const tip = this.#certifiedTip;
    return tip && orderedParents(head, plan.base, tip) && !this.#ancestor(tip, plan.base) &&
      this.readCommit(plan.base).tree === plan.tree
      ? null : "History-only head does not match the certified release merge";
  }

  merge(proof: MergeReceipt, decide: Decide): Promise<MergeRehearsal> {
    const receipt = structuredClone(proof);
    return this.#withTarget(async () => {
      const { plan, execution, planDigest } = receipt;
      if (plan.repositoryId !== this.repositoryId || plan.targetRef !== targetRef) {
        return refuse("Receipt names a different sandbox repository or target");
      }
      const pull = this.#pulls.get(plan.pullRequest);
      if (!pull || pull.draft) return refuse(pull ? "Pull request is a draft" : "Pull request is absent");
      if (pull.head !== plan.head) return refuse("Pull request head differs from the receipt");
      if (plan.base === plan.head) return refuse("A merge requires distinct base and head commits");

      const prior = this.#applied.get(pull.number);
      if (prior) return this.#confirmed(receipt, prior)
        ? { status: "recovered", merge: prior.merge } : refuse("Existing merge did not match the exact receipt");
      if (this.readBase() !== plan.base) return refuse("Target moved since the receipt was recorded");
      try {
        const checkoutError = this.#proveCheckout(plan, pull);
        if (checkoutError) return refuse(checkoutError);
      } catch {
        return refuse("Receipt checkout does not prove the tested tree");
      }
      if (receipt.schema !== 1 || !/^[0-9a-f]{64}$/.test(planDigest) || !/^[1-9]\d*$/.test(execution.runId) ||
          !Number.isSafeInteger(execution.attempt) || execution.attempt < 1 ||
          execution.head !== plan.head || execution.checkout !== plan.checkout || execution.tree !== plan.tree) {
        return refuse("Run attempt does not match the tested receipt");
      }
      try {
        const decision = await decide(structuredClone(receipt), plan.base);
        if (decision.decision !== "pass" || decision.missing.length || decision.refused.length) {
          return refuse("Independent verifier did not pass the exact evidence");
        }
        if (!matchesDecision(receipt, pull.scope, decision.binding)) {
          return refuse("Independent verifier decision is bound to different evidence");
        }
      } catch {
        return refuse("Independent verifier could not read the exact evidence");
      }
      if (pull.historyOnly) {
        const historyError = this.#proveHistoryOnly(plan);
        if (historyError) return refuse(historyError);
      }
      try {
        this.#applyApiMerge(receipt, plan.head);
      } catch {
        const observed = this.#applied.get(pull.number);
        return observed && this.#confirmed(receipt, observed)
          ? { status: "recovered", merge: observed.merge } : refuse("Ambiguous API response without a matching merge");
      }
      const observed = this.#applied.get(pull.number);
      return observed && this.#confirmed(receipt, observed)
        ? { status: "merged", merge: observed.merge } : refuse("Observed merge did not match its parents and tested tree");
    });
  }
}
