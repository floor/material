import { describe, expect, test } from "bun:test";
import { MergeWriterSandbox, type MergeReceipt } from "../../scripts/release/merge-writer-shadow";

const scope = "reviewed";
const passing = (receipt: MergeReceipt) => ({
  decision: "pass" as const, missing: [], refused: [],
  binding: {
    comparison: receipt.plan, scope, planDigest: receipt.planDigest,
    run: { runId: receipt.execution.runId, attempt: receipt.execution.attempt },
  },
});
const pending = (receipt: MergeReceipt) => ({
  ...passing(receipt), decision: "pending" as const, missing: ["1 current approval"],
});
const next = "refs/heads/next";

function receipt(sandbox: MergeWriterSandbox, pr: number, base: string, head: string, checkout = head): MergeReceipt {
  const { tree } = sandbox.readCommit(checkout);
  return {
    schema: 1,
    planDigest: "a".repeat(64),
    plan: { repositoryId: sandbox.repositoryId, pullRequest: pr, targetRef: next, base, head, checkout, tree },
    execution: { runId: "123", attempt: 2, head, checkout, tree },
  };
}

function withSandbox(action: (sandbox: MergeWriterSandbox) => Promise<void>) {
  return async () => {
    const sandbox = new MergeWriterSandbox();
    try {
      await action(sandbox);
    } finally {
      sandbox.dispose();
    }
  };
}

describe("dry merge writer", () => {
  test("races two PRs and a base update under one target lock", withSandbox(async sandbox => {
    const base = sandbox.readBase();
    const firstTree = sandbox.writeTree("first candidate");
    const first = sandbox.writeCommit(firstTree, [base]);
    const second = sandbox.writeCommit(sandbox.writeTree("second candidate"), [base]);
    sandbox.open({ scope, number: 1, head: first });
    sandbox.open({ scope, number: 2, head: second });

    const [merged, advanced, stale] = await Promise.all([
      sandbox.merge(receipt(sandbox, 1, base, first), passing),
      sandbox.advanceBase("scheduled base update"),
      sandbox.merge(receipt(sandbox, 2, base, second), passing),
    ]);
    if (merged.status !== "merged") throw new Error("First PR did not merge in the sandbox");
    expect(sandbox.readCommit(merged.merge)).toEqual({ parents: [base, first], tree: firstTree });
    expect(sandbox.readCommit(advanced).parents).toEqual([merged.merge]);
    expect(sandbox.readBase()).toBe(advanced);
    expect(stale).toEqual({ status: "refused", reason: "Target moved since the receipt was recorded" });
    expect(sandbox.mergeCalls).toBe(1);
  }));

  test("checks readiness, exact head, ancestry, tested tree and the verifier decision", withSandbox(async sandbox => {
    const base = sandbox.readBase();
    const tree = sandbox.writeTree("candidate");
    const head = sandbox.writeCommit(tree, [base]);
    const stale = sandbox.writeCommit(sandbox.writeTree("old candidate"), [base]);
    const unrelated = sandbox.writeCommit(tree, []);
    sandbox.open({ scope, number: 1, head, draft: true });
    sandbox.open({ scope, number: 2, head });
    sandbox.open({ scope, number: 3, head: unrelated });
    const good = receipt(sandbox, 2, base, head);

    expect(await sandbox.merge(receipt(sandbox, 1, base, head), passing)).toEqual({
      status: "refused", reason: "Pull request is a draft",
    });
    expect(await sandbox.merge(receipt(sandbox, 2, base, stale), passing)).toEqual({
      status: "refused", reason: "Pull request head differs from the receipt",
    });
    expect(await sandbox.merge(receipt(sandbox, 3, base, unrelated), passing)).toEqual({
      status: "refused", reason: "Target base is not an ancestor of the PR head",
    });
    expect(await sandbox.merge({ ...good, plan: { ...good.plan, tree: sandbox.readCommit(base).tree } }, passing)).toEqual({
      status: "refused", reason: "Receipt checkout does not prove the tested tree",
    });
    expect(await sandbox.merge(good, pending)).toEqual({
      status: "refused", reason: "Independent verifier did not pass the exact evidence",
    });
    expect(sandbox.mergeCalls).toBe(0);
    expect(sandbox.readBase()).toBe(base);
  }));

  test("accepts only the certified nested history-only parents and equal trees", withSandbox(async sandbox => {
    const base = sandbox.readBase();
    const { tree } = sandbox.readCommit(base);
    const stable = sandbox.writeCommit(sandbox.writeTree("released"), []);
    const other = sandbox.writeCommit(sandbox.writeTree("unreviewed intermediate"), [stable]);
    sandbox.certifyReleaseTip(stable);
    const invalid = sandbox.writeCommit(tree, [base, other]);
    const valid = sandbox.writeCommit(tree, [base, stable]);
    sandbox.open({ scope, number: 1, head: invalid, historyOnly: true });
    sandbox.open({ scope, number: 2, head: valid, historyOnly: true });

    expect(await sandbox.merge(receipt(sandbox, 1, base, invalid), passing)).toEqual({
      status: "refused", reason: "History-only head does not match the certified release merge",
    });
    const tested = sandbox.writeCommit(tree, [base, valid]);
    const yes = await sandbox.merge(receipt(sandbox, 2, base, valid, tested), passing);
    if (yes.status !== "merged") throw new Error("Certified history-only merge did not pass");
    expect(sandbox.readCommit(yes.merge)).toEqual({ parents: [base, valid], tree });
    expect(sandbox.readCommit(valid)).toEqual({ parents: [base, stable], tree });
    expect(sandbox.mergeCalls).toBe(1);
  }));

  test("identical base and head cannot mutate the target or invoke the API", withSandbox(async sandbox => {
    const base = sandbox.readBase();
    sandbox.open({ scope, number: 1, head: base });
    expect(await sandbox.merge(receipt(sandbox, 1, base, base), passing)).toEqual({
      status: "refused", reason: "A merge requires distinct base and head commits",
    });
    expect(sandbox.mergeCalls).toBe(0);
    expect(sandbox.readBase()).toBe(base);
  }));

  test("a certified release tip change during verification invalidates the history-only merge", withSandbox(async sandbox => {
    const base = sandbox.readBase();
    const { tree } = sandbox.readCommit(base);
    const certified = sandbox.writeCommit(sandbox.writeTree("first release"), []);
    const newer = sandbox.writeCommit(sandbox.writeTree("new release"), [certified]);
    const head = sandbox.writeCommit(tree, [base, certified]);
    sandbox.certifyReleaseTip(certified);
    sandbox.open({ scope, number: 1, head, historyOnly: true });

    const waiting = Promise.withResolvers<void>();
    const resumed = Promise.withResolvers<void>();
    const result = sandbox.merge(receipt(sandbox, 1, base, head), async proof => {
      waiting.resolve();
      await resumed.promise;
      return passing(proof);
    });
    await waiting.promise;
    sandbox.certifyReleaseTip(newer);
    resumed.resolve();
    expect(await result).toEqual({ status: "refused", reason: "History-only head does not match the certified release merge" });
    expect(sandbox.mergeCalls).toBe(0);
    expect(sandbox.readBase()).toBe(base);
  }));

  test("keeps the checked receipt unchanged across the verifier call", withSandbox(async sandbox => {
    const base = sandbox.readBase();
    const tree = sandbox.writeTree("reviewed tree");
    const head = sandbox.writeCommit(tree, [base]);
    const replacement = sandbox.writeTree("different tree");
    sandbox.open({ scope, number: 1, head });
    const proof = receipt(sandbox, 1, base, head);

    const result = await sandbox.merge(proof, observed => {
      const decision = passing(structuredClone(observed));
      (observed.plan as { tree: string }).tree = replacement;
      return decision;
    });
    if (result.status !== "merged") throw new Error("The unmodified receipt did not merge");
    expect(sandbox.readCommit(result.merge).tree).toBe(tree);
    expect(proof.plan.tree).toBe(tree);
  }));

  test("refuses a passing verdict from another PR sharing the exact same head and tree", withSandbox(async sandbox => {
    const base = sandbox.readBase();
    const tree = sandbox.writeTree("shared head");
    const head = sandbox.writeCommit(tree, [base]);
    sandbox.open({ scope, number: 1, head });
    sandbox.open({ scope, number: 2, head });
    const first = receipt(sandbox, 1, base, head);
    const second = receipt(sandbox, 2, base, head);
    const stale = passing(second);
    for (const decision of [
      passing(first),
      { ...stale, binding: { ...stale.binding, scope: "obsolete scope" } },
      { ...stale, binding: { ...stale.binding, planDigest: "b".repeat(64) } },
      { ...stale, binding: { ...stale.binding, run: { ...stale.binding.run, attempt: 1 } } },
    ]) {
      expect(await sandbox.merge(second, () => decision)).toEqual({
        status: "refused", reason: "Independent verifier decision is bound to different evidence",
      });
    }
    expect(sandbox.mergeCalls).toBe(0);
    expect(sandbox.readBase()).toBe(base);
  }));

  test("recovers a lost response by reading the graph and never submits a second API merge", withSandbox(async sandbox => {
    const base = sandbox.readBase();
    const tree = sandbox.writeTree("one exact merge");
    const head = sandbox.writeCommit(tree, [base]);
    sandbox.open({ scope, number: 1, head });
    const proof = receipt(sandbox, 1, base, head);
    sandbox.loseNextResponse();
    const recovered = await sandbox.merge(proof, passing);
    expect(recovered).toEqual({ status: "recovered", merge: sandbox.readBase() });
    expect(sandbox.readCommit(sandbox.readBase())).toEqual({ parents: [base, head], tree });
    expect(await sandbox.merge(proof, passing)).toEqual(recovered);
    expect(sandbox.mergeCalls).toBe(1);
  }));
});
