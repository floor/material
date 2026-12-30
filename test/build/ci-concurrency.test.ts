// test/build/ci-concurrency.test.ts
//
// Parsed .github/workflows/ci.yml concurrency: a new commit may cancel the
// earlier run; opened and the full-ci label wait in the pull request group;
// edited and reopened use their own run group, so nothing at the same commit
// is cancelled or thrown away. A text edit starts no jobs and publishes no
// check named ci-ok. queue is absent.
import { describe, expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
import { isIgnoredCiLabelRun } from "../../scripts/main-ci-proof";

interface Concurrency {
  group?: string;
  queue?: string;
  "cancel-in-progress"?: string | boolean;
}

interface Job {
  name?: string;
  if?: string;
  needs?: string | string[];
}

interface PullRequestEvent {
  event_name: "pull_request";
  action: "opened" | "synchronize" | "edited" | "reopened" | "labeled";
  label?: string;
  number: number;
  run_id: number;
  base_from?: string;
  body_from?: string;
  body?: string;
  title_from?: string;
  title?: string;
  head_ref?: string;
  base_ref?: string;
  head_repo?: string;
  labels?: string[];
}

const IGNORED_EDIT =
  "github.event.action == 'edited' && !github.event.changes.base.ref.from && github.base_ref != 'main' && !contains(github.event.changes.body.from, 'Size:') && !contains(github.event.pull_request.body, 'Size:') && !contains(github.event.changes.body.from, 'Merge-resolution:') && !contains(github.event.pull_request.body, 'Merge-resolution:') && !startsWith(github.event.changes.title.from, 'release') && !startsWith(github.event.pull_request.title, 'release')";

const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
const workflow = YAML.parse(await Bun.file(".github/workflows/ci.yml").text()) as {
  "run-name"?: string;
  concurrency?: Concurrency;
  jobs: Record<string, Job>;
};

const unwrap = (value: string): string => {
  const match = /^\$\{\{\s*([\s\S]*?)\s*\}\}$/.exec(value.trim());
  return match ? match[1]! : value.trim();
};

const lookup = (path: string, event: PullRequestEvent): unknown => {
  if (path === "github.event_name") return event.event_name;
  if (path === "github.event.action") return event.action;
  if (path === "github.event.label.name") return event.label ?? "";
  if (path === "github.event.pull_request.number") return event.number;
  if (path === "github.run_id") return event.run_id;
  if (path === "github.event.changes.base.ref.from") return event.base_from ?? "";
  if (path === "true") return true;
  if (path === "false") return false;
  throw new Error(`unhandled context ${path}`);
};

const tokenize = (source: string): string[] => {
  const tokens: string[] = [];
  const pattern = /\s*(==|!=|&&|\|\||!|\(|\)|,|'[^']*'|[A-Za-z_][\w.]*)/y;
  let index = 0;
  while (index < source.length) {
    pattern.lastIndex = index;
    const match = pattern.exec(source);
    if (!match) throw new Error(`cannot tokenize ${source.slice(index)}`);
    tokens.push(match[1]!);
    index = pattern.lastIndex;
  }
  return tokens;
};

const evaluate = (source: string, event: PullRequestEvent): unknown => {
  const tokens = tokenize(unwrap(source));
  let cursor = 0;
  const peek = (): string | undefined => tokens[cursor];
  const take = (): string => {
    const token = tokens[cursor];
    if (token === undefined) throw new Error(`unexpected end of ${source}`);
    cursor += 1;
    return token;
  };

  const primary = (): unknown => {
    const token = take();
    if (token === "!") return !primary();
    if (token === "(") {
      const value = or();
      expect(take()).toBe(")");
      return value;
    }
    if (token.startsWith("'")) return token.slice(1, -1);
    if (token === "format") {
      expect(take()).toBe("(");
      const template = primary();
      expect(take()).toBe(",");
      const argument = or();
      expect(take()).toBe(")");
      return String(template).replace("{0}", String(argument));
    }
    return lookup(token, event);
  };

  const comparison = (): unknown => {
    let left = primary();
    while (peek() === "==" || peek() === "!=") {
      const operator = take();
      const right = primary();
      left = operator === "==" ? left === right : left !== right;
    }
    return left;
  };

  const and = (): unknown => {
    let left = comparison();
    while (peek() === "&&") {
      take();
      const right = comparison();
      left = left && right;
    }
    return left;
  };

  const or = (): unknown => {
    let left = and();
    while (peek() === "||") {
      take();
      const right = and();
      left = left || right;
    }
    return left;
  };

  const value = or();
  if (cursor !== tokens.length) throw new Error(`trailing tokens in ${source}`);
  return value;
};

const event = (
  action: PullRequestEvent["action"],
  extras: Partial<PullRequestEvent> = {},
): PullRequestEvent => ({
  event_name: "pull_request",
  action,
  number: 17,
  run_id: 90,
  ...extras,
});

const cancelInProgress = (run: PullRequestEvent): boolean => {
  const value = workflow.concurrency?.["cancel-in-progress"];
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") throw new Error("ci.yml concurrency.cancel-in-progress is missing");
  return Boolean(evaluate(value, run));
};

const groupOf = (run: PullRequestEvent): string => {
  const value = workflow.concurrency?.group;
  if (!value) throw new Error("ci.yml concurrency.group is missing");
  return String(evaluate(value, run));
};

const githubOf = (run: PullRequestEvent) => ({
  event_name: run.event_name,
  run_id: String(run.run_id),
  head_ref: run.head_ref ?? "fix/example",
  base_ref: run.base_ref ?? "next",
  repository: "floor/material",
  event: {
    action: run.action,
    number: run.number,
    label: { name: run.label ?? "" },
    changes: {
      base: { ref: { from: run.base_from ?? "" } },
      body: { from: run.body_from ?? "" },
      title: { from: run.title_from ?? "" },
    },
    pull_request: {
      body: run.body ?? "",
      title: run.title ?? "",
      base: { sha: "c".repeat(40) },
      head: { repo: { full_name: run.head_repo ?? "contributor/material" } },
      labels: run.labels ?? [],
    },
  },
});

const evalGithub = (source: string, run: PullRequestEvent): unknown => {
  const expression = unwrap(source).replaceAll("github.event.pull_request.labels.*.name", "github.event.pull_request.labels");
  return runInNewContext(expression, {
    cancelled: () => false,
    github: githubOf(run),
    needs: {
      changes: {
        result: "success",
        outputs: { previous_ci: "", previous_ci_run: "", release_type: "minor", nightly_next_revision: "" },
      },
    },
    startsWith: (value: string, prefix: string) => (value ?? "").startsWith(prefix),
    contains: (value: string | string[], item: string) => (value ?? "").includes(item),
    format: (template: string, ...args: unknown[]) =>
      template.replace(/\{(\d+)\}/g, (_, index: string) => String(args[Number(index)])),
  }, { timeout: 1000, contextCodeGeneration: { strings: false, wasm: false } });
};

const jobName = (job: string, run: PullRequestEvent): string => {
  const value = workflow.jobs[job]?.name;
  if (!value) return job;
  return String(evalGithub(value, run));
};

const jobIf = (job: string, run: PullRequestEvent): boolean => {
  const value = workflow.jobs[job]?.if;
  if (!value) return true;
  return Boolean(evalGithub(value.replace(/^always\(\) &&\s*/, ""), run));
};

const displayTitle = (run: PullRequestEvent, labels: string[] = []): string => {
  const expression = /^\$\{\{([\s\S]+)\}\}$/.exec(workflow["run-name"] ?? "")?.[1];
  if (!expression) throw new Error("CI must define its run-name expression");
  return String(evalGithub(expression, { ...run, labels }));
};

const ignoredEdit = (extras: Partial<PullRequestEvent> = {}): PullRequestEvent =>
  event("edited", extras);

describe("CI concurrency for pull request events", () => {
  test("opened waits and does not cancel the run of the same commit", () => {
    const run = event("opened");
    expect(cancelInProgress(run)).toBe(false);
    expect(groupOf(run)).toBe("ci-pr-17");
  });

  test("synchronize cancels the earlier run of the pull request", () => {
    const run = event("synchronize");
    expect(cancelInProgress(run)).toBe(true);
    expect(groupOf(run)).toBe("ci-pr-17");
  });

  test("edited uses its own run group and does not cancel the run of the same commit", () => {
    const run = event("edited");
    expect(cancelInProgress(run)).toBe(false);
    expect(groupOf(run)).toBe("ci-run-90");
  });

  test("reopened uses its own run group and does not cancel the run of the same commit", () => {
    const run = event("reopened");
    expect(cancelInProgress(run)).toBe(false);
    expect(groupOf(run)).toBe("ci-run-90");
  });

  test("labeled waits and does not cancel the run of the same commit", () => {
    const fullCi = event("labeled", { label: "full-ci" });
    expect(cancelInProgress(fullCi)).toBe(false);
    expect(groupOf(fullCi)).toBe("ci-pr-17");

    const unrelated = event("labeled", { label: "backport" });
    expect(cancelInProgress(unrelated)).toBe(false);
    expect(groupOf(unrelated)).toBe("ci-run-90");
  });

  test("a full-ci label shares the group with a push and is cancelled by it", () => {
    const fullCi = event("labeled", { label: "full-ci" });
    const push = event("synchronize");
    expect(groupOf(fullCi)).toBe(groupOf(push));
    expect(groupOf(fullCi)).toBe("ci-pr-17");
    expect(cancelInProgress(fullCi)).toBe(false);
    expect(cancelInProgress(push)).toBe(true);
  });

  test("queue is absent", () => {
    expect(workflow.concurrency?.queue).toBeUndefined();
  });
});

describe("CI text edit starts no jobs and publishes no ci-ok", () => {
  test("the ignore condition is written the same in every job that can run without changes", () => {
    const sites = [
      workflow["run-name"] ?? "",
      workflow.jobs.changes?.if ?? "",
      workflow.jobs["release-rehearsal"]?.if ?? "",
      workflow.jobs["ci-ok"]?.if ?? "",
      workflow.jobs["ci-ok"]?.name ?? "",
      workflow.jobs.check?.if ?? "",
      workflow.jobs.check?.name ?? "",
    ];
    for (const site of sites) expect(site).toContain(IGNORED_EDIT);
  });

  test("an ignored edit starts no job in the file", () => {
    const text = ignoredEdit();
    expect(Boolean(evalGithub(IGNORED_EDIT, text))).toBe(true);
    for (const [name, job] of Object.entries(workflow.jobs)) {
      if (name === "changes" || name === "release-rehearsal" || name === "ci-ok" || name === "check") {
        expect(job.if, name).toContain(IGNORED_EDIT);
        if (name !== "changes") expect(jobIf(name, text), name).toBe(false);
        else expect(Boolean(evalGithub(job.if ?? "", text)), name).toBe(false);
        continue;
      }
      if (name === "nightly-issue") {
        expect(job.if).toContain("github.event_name == 'schedule'");
        expect(job.if).toContain("github.event_name == 'workflow_dispatch'");
        continue;
      }
      const needs = [job.needs ?? []].flat();
      const condition = job.if ?? "";
      expect(
        needs.includes("changes") || needs.includes("build") || needs.includes("package") ||
          condition.includes("needs.changes") || condition.includes("needs.build") || condition.includes("needs.package"),
        name,
      ).toBe(true);
    }
    expect(jobName("ci-ok", text)).toBe("ci-ok (text ignored)");
    expect(jobName("check", text)).toBe("check (text ignored)");
    expect(displayTitle(text)).toBe("CI ignored label on PR #17 · run 90");
  });

  const runsAsToday = (run: PullRequestEvent): void => {
    expect(Boolean(evalGithub(IGNORED_EDIT, run))).toBe(false);
    expect(jobName("ci-ok", run)).toBe("ci-ok");
    expect(jobName("check", run)).toBe("check");
    expect(jobIf("ci-ok", run)).toBe(true);
    expect(jobIf("check", run)).toBe(true);
    expect(Boolean(evalGithub(workflow.jobs.changes?.if ?? "", run))).toBe(true);
    expect(displayTitle(run)).toBe(`CI PR #17 against ${"c".repeat(40)}`);
  };

  test("a base change is not an ignored edit", () => {
    runsAsToday(ignoredEdit({ base_from: "next" }));
  });

  test("an edit of any pull request into main runs as today", () => {
    const docsIntoMain = ignoredEdit({ base_ref: "main", head_ref: "docs/example", head_repo: "contributor/material" });
    const releaseIntoMain = ignoredEdit({ base_ref: "main", head_ref: "release/3.24.0", head_repo: "floor/material" });
    const nextIntoMain = ignoredEdit({ base_ref: "main", head_ref: "next", head_repo: "floor/material" });
    runsAsToday(docsIntoMain);
    runsAsToday(releaseIntoMain);
    runsAsToday(nextIntoMain);
    expect(jobIf("release-rehearsal", docsIntoMain)).toBe(false);
    expect(jobIf("release-rehearsal", releaseIntoMain)).toBe(true);
    expect(jobIf("release-rehearsal", nextIntoMain)).toBe(true);
  });

  test("a Size line in the old or new body is not an ignored edit, removal included", () => {
    for (const run of [ignoredEdit({ body_from: "Size: grew" }), ignoredEdit({ body: "Size: grew" }), ignoredEdit({ body_from: "Size: grew", body: "plain" })]) {
      runsAsToday(run);
    }
  });

  test("a Merge-resolution line in the old or new body is not an ignored edit, removal included", () => {
    for (const run of [ignoredEdit({ body_from: "Merge-resolution: a.ts" }), ignoredEdit({ body: "Merge-resolution: a.ts" }), ignoredEdit({ body_from: "Merge-resolution: a.ts", body: "plain" })]) {
      runsAsToday(run);
    }
  });

  test("a title that starts with release, old or new, is not an ignored edit, removal included", () => {
    for (const run of [ignoredEdit({ title_from: "release: 3.24.0" }), ignoredEdit({ title: "release: 3.24.0" }), ignoredEdit({ title_from: "release: 3.24.0", title: "fix: example" })]) {
      runsAsToday(run);
    }
  });

  test("a text edit and an unrelated label stay out of the pull request group", () => {
    expect(groupOf(event("edited"))).toBe("ci-run-90");
    expect(groupOf(event("edited", { run_id: 91 }))).toBe("ci-run-91");
    expect(groupOf(event("labeled", { label: "backport" }))).toBe("ci-run-90");
    expect(groupOf(event("opened"))).toBe("ci-pr-17");
    expect(groupOf(event("synchronize"))).toBe("ci-pr-17");
  });

  test("readers on main skip a text-edit run and review-current does not pick a CI run", async () => {
    const text = event("edited");
    const title = displayTitle(text);
    expect(title).toBe("CI ignored label on PR #17 · run 90");
    expect(isIgnoredCiLabelRun({ id: 90, display_title: title, conclusion: "success" })).toBe(true);
    expect(isIgnoredCiLabelRun({ id: 90, display_title: title, conclusion: "skipped" })).toBe(true);
    expect(displayTitle(ignoredEdit({ base_from: "next" }))).toBe(`CI PR #17 against ${"c".repeat(40)}`);

    const evidence = await Bun.file("scripts/merge-evidence.ts").text();
    const state = await Bun.file("scripts/outside-pr-state.ts").text();
    const proof = await Bun.file("scripts/main-ci-proof.ts").text();
    expect(evidence).toContain("!isIgnoredCiLabelRun(run)");
    expect(state).toContain("!isIgnoredCiLabelRun(r)");
    expect(proof).toContain("/^CI ignored label on PR #[1-9]\\d* · run ([1-9]\\d*)$/");

    const review = await Bun.file("scripts/review-current.ts").text();
    const reviewCheck = await Bun.file("scripts/check-review-current.ts").text();
    const reviewWorkflow = await Bun.file(".github/workflows/review-current.yml").text();
    for (const source of [review, reviewCheck, reviewWorkflow]) {
      expect(source).not.toContain("actions/runs");
      expect(source).not.toContain("workflow_runs");
      expect(source).not.toContain("ci.yml/runs");
    }
  });
});
