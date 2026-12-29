import { expect, test } from "bun:test";
import { resolveClosedPrPolicySignal, resolvePrPolicySignal, type PrSignalRequest, type SignalPull } from "../../scripts/pr-policy-signal";
import { publishBackportLabel } from "../../scripts/release/backport-label";

const repository = "floor/material";
const headRepo = "alice/material";
const head = "1".repeat(40);
const branch = "fix/shape";
const pull = {
  number: 42, state: "open", title: "fix(button): preserve shape", labels: [{ name: "no-backport" }],
  head: { sha: head, ref: branch, repo: { full_name: headRepo } },
  base: { ref: "next", repo: { full_name: repository } },
};
const run = {
  event: "pull_request",
  path: ".github/workflows/pr-policy-signal.yml",
  conclusion: "success",
  repository: { full_name: repository },
  head_repository: { full_name: headRepo },
  head_branch: branch,
  head_sha: head,
  // This is a queue label only, including when a PR defines its own run name.
  display_title: "Merge evidence review 999",
  pull_requests: [{ number: pull.number }],
};

test("a policy signal uses GitHub's linked PR and verifies the live head", async () => {
  const request: PrSignalRequest = async (path) => {
    expect(path).toBe("pulls/42");
    return Response.json(pull);
  };
  expect(await resolvePrPolicySignal<SignalPull>(request, { workflow_run: run }, repository)).toMatchObject({ number: 42 });
  const stale: PrSignalRequest = async () => Response.json({ ...pull, head: { ...pull.head, sha: "2".repeat(40) } });
  expect(await resolvePrPolicySignal(stale, { workflow_run: run }, repository)).toBeNull();
});

test("a closed pull request is resolved from the commit when the signal lists no pull requests", async () => {
  const closed = { ...pull, state: "closed" };
  const workflow_run = { ...run, pull_requests: [] };
  const request: PrSignalRequest = async (path) => {
    if (path === `commits/${head}/pulls` || path.startsWith(`commits/${head}/pulls?`)) return Response.json([closed]);
    if (path.startsWith("pulls?")) return Response.json([]);
    if (path === "pulls/42") return Response.json(closed);
    return new Response(null, { status: 404 });
  };
  expect(await resolveClosedPrPolicySignal(request, { workflow_run }, repository, { base: "next" })).toMatchObject({
    number: 42,
    state: "closed",
  });
  const openSameHead: PrSignalRequest = async (path) => {
    if (path === `commits/${head}/pulls` || path.startsWith(`commits/${head}/pulls?`)) {
      return Response.json([closed, { ...pull, number: 44 }]);
    }
    if (path.startsWith("pulls?")) return Response.json([{ ...pull, number: 44 }]);
    return Response.json(closed);
  };
  expect(await resolveClosedPrPolicySignal(openSameHead, { workflow_run }, repository, { base: "next" })).toBeNull();
});

test("fork signals resolve by head repository, branch and SHA and reject ambiguous matches", async () => {
  const workflow_run = { ...run, pull_requests: [] };
  const lookup = (candidates: SignalPull[], current: SignalPull = pull): PrSignalRequest => async (path) => {
    if (path === "pulls/42") return Response.json(current);
    const url = new URL(path, "https://api.example.invalid/");
    expect(url.pathname).toBe("/pulls");
    expect(url.searchParams.get("state")).toBe("open");
    return Response.json(candidates);
  };
  const unrelated = { ...pull, number: 999, head: { ...pull.head, repo: { full_name: "someone/material" } } };
  expect(await resolvePrPolicySignal(lookup([unrelated, pull]), { workflow_run }, repository)).toMatchObject({ number: 42 });
  const moved = { ...pull, head: { ...pull.head, sha: "2".repeat(40) } };
  expect(await resolvePrPolicySignal(lookup([pull], moved), { workflow_run }, repository)).toBeNull();
  expect(await resolvePrPolicySignal(lookup([unrelated]), { workflow_run }, repository)).toBeNull();
  expect(await resolvePrPolicySignal(lookup([pull, { ...pull, number: 43 }]), { workflow_run }, repository)).toBeNull();
  const otherBase = { ...pull, number: 44, base: { ...pull.base, ref: "main" } };
  expect(await resolvePrPolicySignal(lookup([otherBase, pull]), { workflow_run }, repository, { base: "next" })).toBeNull();
});

test("merge evidence also accepts its review signal while the backport gate ignores it", async () => {
  const review = { ...run, event: "pull_request_review", path: ".github/workflows/merge-evidence-review-signal.yml" };
  const request: PrSignalRequest = async () => Response.json(pull);
  expect(await resolvePrPolicySignal(request, { workflow_run: review }, repository, { allowReview: true })).toMatchObject({ number: 42 });
  expect(await resolvePrPolicySignal(request, { workflow_run: review }, repository)).toBeNull();
  const invalidPath = { ...run, path: ".github/workflows/different.yml" };
  expect(await resolvePrPolicySignal(request, { workflow_run: invalidPath }, repository)).toBeNull();
});

test("merge evidence wakes on completed pull_request CI runs while backport-label and non-PR CI runs are ignored", async () => {
  const ciRun = { ...run, event: "pull_request", path: ".github/workflows/ci.yml" };
  const request: PrSignalRequest = async () => Response.json(pull);
  expect(await resolvePrPolicySignal(request, { workflow_run: ciRun }, repository, { allowCi: true })).toMatchObject({ number: 42 });
  expect(await resolvePrPolicySignal(request, { workflow_run: { ...ciRun, conclusion: "failure" } }, repository, { allowCi: true })).toMatchObject({ number: 42 });
  expect(await resolvePrPolicySignal(request, { workflow_run: { ...ciRun, event: "schedule" } }, repository, { allowCi: true })).toBeNull();
  expect(await resolvePrPolicySignal(request, { workflow_run: ciRun }, repository)).toBeNull();
});

test("the backport decision publishes only to the verified PR head and next base", async () => {
  const writes: { path: string; data: unknown }[] = [];
  let current: typeof pull & { user?: { login: string }; author_association?: string } = pull;
  let openPulls = [pull];
  const request: PrSignalRequest = async (path, method, data) => {
    if (method === "POST") {
      writes.push({ path, data });
      return new Response(null, { status: 201 });
    }
    if (path.startsWith("pulls?")) {
      return Response.json(openPulls.map((entry) => entry.number === current.number ? current : entry));
    }
    return Response.json(current);
  };
  openPulls = [pull, { ...pull, number: 44, head: { ...pull.head, ref: "other-ref" } }];
  expect(await publishBackportLabel(request, { workflow_run: run }, repository)).toBe(0);
  expect(writes.pop()).toMatchObject({
    path: `statuses/${head}`,
    data: { context: "backport-label", state: "failure", description: expect.stringContaining("#42, #44") },
  });
  openPulls = [pull];
  expect(await publishBackportLabel(request, { workflow_run: run }, repository)).toBe(0);
  expect(writes.pop()).toMatchObject({ path: `statuses/${head}`, data: { context: "backport-label", state: "success" } });
  current = { ...pull, labels: [], user: { login: "floor" }, author_association: "MEMBER" };
  expect(await publishBackportLabel(request, { workflow_run: run }, repository)).toBe(0);
  expect(writes.pop()).toMatchObject({ path: `statuses/${head}`, data: { context: "backport-label", state: "pending" } });
  current = { ...pull, labels: [{ name: "backport" }, { name: "no-backport" }] };
  expect(await publishBackportLabel(request, { workflow_run: run }, repository)).toBe(0);
  expect(writes.pop()).toMatchObject({ path: `statuses/${head}`, data: { context: "backport-label", state: "failure" } });
  current = { ...pull, head: { ...pull.head, sha: "2".repeat(40) } };
  expect(await publishBackportLabel(request, { workflow_run: run }, repository)).toBe(0);
  current = { ...pull, base: { ...pull.base, ref: "main" } };
  expect(await publishBackportLabel(request, { workflow_run: run }, repository)).toBe(0);
  expect(writes).toEqual([]);
});

test("backport-label passes an outside fix PR without labels, fails both labels, and keeps team PRs pending", async () => {
  const writes: { path: string; data: unknown }[] = [];
  let current: typeof pull & { user: { login: string; type?: string }; author_association: string } = {
    ...pull,
    labels: [],
    user: { login: "alice" },
    author_association: "FIRST_TIME_CONTRIBUTOR",
  };
  const request: PrSignalRequest = async (path, method, data) => {
    if (method === "POST") {
      writes.push({ path, data });
      return new Response(null, { status: 201 });
    }
    if (path.startsWith("pulls?")) return Response.json([current]);
    return Response.json(current);
  };

  expect(await publishBackportLabel(request, { workflow_run: run }, repository)).toBe(0);
  expect(writes.pop()).toMatchObject({
    path: `statuses/${head}`,
    data: {
      context: "backport-label",
      state: "success",
      description: "Maintainers choose the backport label before merging.",
    },
  });

  current = { ...current, labels: [{ name: "backport" }, { name: "no-backport" }] };
  expect(await publishBackportLabel(request, { workflow_run: run }, repository)).toBe(0);
  expect(writes.pop()).toMatchObject({
    path: `statuses/${head}`,
    data: { context: "backport-label", state: "failure" },
  });

  current = { ...pull, labels: [], user: { login: "floor" }, author_association: "MEMBER" };
  expect(await publishBackportLabel(request, { workflow_run: run }, repository)).toBe(0);
  expect(writes.pop()).toMatchObject({
    path: `statuses/${head}`,
    data: { context: "backport-label", state: "pending" },
  });

  current = {
    ...pull,
    labels: [],
    user: { login: "github-actions[bot]", type: "Bot" },
    author_association: "CONTRIBUTOR",
    head: { ...pull.head, repo: { full_name: repository } },
  };
  expect(await publishBackportLabel(request, { workflow_run: run }, repository)).toBe(0);
  expect(writes.pop()).toMatchObject({
    path: `statuses/${head}`,
    data: { context: "backport-label", state: "pending" },
  });
});

test("backport-label reconciles the remaining open PR when a sibling sharing its SHA closes or moves away", async () => {
  const siblingBranch = "fix/sibling";
  const siblingClosedRun = {
    ...run,
    head_branch: siblingBranch,
    head_sha: head,
    pull_requests: [{ number: 44 }],
  };
  const siblingClosedPull = {
    ...pull,
    number: 44,
    state: "closed",
    head: { sha: head, ref: siblingBranch, repo: { full_name: headRepo } },
  };
  const writes: { path: string; data: unknown }[] = [];
  const closeRequest: PrSignalRequest = async (path, method, data) => {
    if (method === "POST") {
      writes.push({ path, data });
      return new Response(null, { status: 201 });
    }
    if (path === "pulls/44") return Response.json(siblingClosedPull);
    if (path === "pulls/42") return Response.json(pull);
    if (path.startsWith("pulls?")) return Response.json([pull]);
    return Response.json({ workflow_runs: [] });
  };
  expect(await publishBackportLabel(closeRequest, { workflow_run: siblingClosedRun }, repository)).toBe(0);
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({
    path: `statuses/${head}`,
    data: { context: "backport-label", state: "success" },
  });

  // Now sibling #44 moves from shared `head` to `movedHead`; both #44 (at movedHead) and remaining #42 (at head) must publish.
  const movedHead = "2".repeat(40);
  const siblingMovedPull = {
    ...pull,
    number: 44,
    state: "open",
    head: { sha: movedHead, ref: siblingBranch, repo: { full_name: headRepo } },
  };
  const siblingMovedRun = {
    ...run,
    head_branch: siblingBranch,
    head_sha: movedHead,
    pull_requests: [{ number: 44 }],
  };
  const moveWrites: { path: string; data: unknown }[] = [];
  const moveRequest: PrSignalRequest = async (path, method, data) => {
    if (method === "POST") {
      moveWrites.push({ path, data });
      return new Response(null, { status: 201 });
    }
    if (path === "pulls/44") return Response.json(siblingMovedPull);
    if (path === "pulls/42") return Response.json(pull);
    if (path.startsWith("pulls?")) return Response.json([pull, siblingMovedPull]);
    if (path.startsWith("actions/workflows/pr-policy-signal.yml/runs")) {
      return Response.json({
        workflow_runs: [
          { head_sha: movedHead, head_branch: siblingBranch, head_repository: { full_name: headRepo } },
          { head_sha: head, head_branch: siblingBranch, head_repository: { full_name: headRepo } },
        ],
      });
    }
    return new Response(null, { status: 404 });
  };
  expect(await publishBackportLabel(moveRequest, { workflow_run: siblingMovedRun }, repository)).toBe(0);
  expect(moveWrites).toEqual(expect.arrayContaining([
    expect.objectContaining({ path: `statuses/${movedHead}`, data: expect.objectContaining({ context: "backport-label", state: "success" }) }),
    expect.objectContaining({ path: `statuses/${head}`, data: expect.objectContaining({ context: "backport-label", state: "success" }) }),
  ]));
});
