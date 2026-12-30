// test/build/ci-concurrency.test.ts
//
// Parsed .github/workflows/ci.yml: a push cancels the pull request group and
// older-head runs outside it; a text edit and an unrelated label start no
// jobs in their own run group; a full-ci label never shares a group with
// another run of the same head. queue is absent.
import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  permissions?: Record<string, string>;
  steps: { name?: string; run?: string; env?: Record<string, string> }[];
}

interface PullRequestEvent {
  event_name: "pull_request";
  action: "opened" | "synchronize" | "edited" | "reopened" | "labeled";
  label?: string;
  number: number;
  run_id: number;
  base_from?: string;
}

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

const jobName = (job: string, run: PullRequestEvent): string => {
  const value = workflow.jobs[job]?.name;
  if (!value) return job;
  return String(evaluate(value, run));
};

const jobIf = (job: string, run: PullRequestEvent): boolean => {
  const value = workflow.jobs[job]?.if;
  if (!value) return true;
  return Boolean(evaluate(value.replace(/^always\(\) &&\s*/, "true && "), run));
};

const displayTitle = (run: PullRequestEvent, labels: string[] = []): string => {
  const expression = /^\$\{\{([\s\S]+)\}\}$/.exec(workflow["run-name"] ?? "")?.[1];
  if (!expression) throw new Error("CI must define its run-name expression");
  return runInNewContext(expression.replaceAll("github.event.pull_request.labels.*.name", "labelNames"), {
    github: {
      event_name: "pull_request",
      run_id: String(run.run_id),
      event: {
        action: run.action,
        number: run.number,
        label: { name: run.label ?? "" },
        changes: { base: { ref: { from: run.base_from ?? "" } } },
        pull_request: { base: { sha: "c".repeat(40) }, labels },
      },
    },
    labelNames: labels,
    contains: (items: string[], name: string) => items.includes(name),
    format: (template: string, ...args: unknown[]) =>
      template.replace(/\{(\d+)\}/g, (_, index: string) => String(args[Number(index)])),
  }, { timeout: 1000, contextCodeGeneration: { strings: false, wasm: false } }) as string;
};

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

  test("labeled full-ci uses its own run group and does not cancel the run of the same commit", () => {
    const fullCi = event("labeled", { label: "full-ci" });
    expect(cancelInProgress(fullCi)).toBe(false);
    expect(groupOf(fullCi)).toBe("ci-run-90");

    const unrelated = event("labeled", { label: "backport" });
    expect(cancelInProgress(unrelated)).toBe(false);
    expect(groupOf(unrelated)).toBe("ci-run-90");
  });

  test("queue is absent", () => {
    expect(workflow.concurrency?.queue).toBeUndefined();
  });
});

describe("CI traps for a superseded or idle pull request run", () => {
  test("a text edit creates no check named ci-ok or check", () => {
    const text = event("edited");
    expect(jobName("ci-ok", text)).toBe("ci-ok (text ignored)");
    expect(jobName("check", text)).toBe("check (text ignored)");
    expect(jobName("ci-ok", text)).not.toBe("ci-ok");
    expect(jobName("check", text)).not.toBe("check");
    expect(jobIf("ci-ok", text)).toBe(false);
    expect(jobIf("check", text)).toBe(false);
    expect(workflow.jobs.changes?.if).toContain("github.event.action != 'edited' || github.event.changes.base.ref.from");

    const base = event("edited", { base_from: "next" });
    expect(jobName("ci-ok", base)).toBe("ci-ok");
    expect(jobName("check", base)).toBe("check");
    expect(jobIf("ci-ok", base)).toBe(true);
  });

  test("a text edit and an unrelated label stay out of the pull request group", () => {
    expect(groupOf(event("edited"))).toBe("ci-run-90");
    expect(groupOf(event("edited", { run_id: 91 }))).toBe("ci-run-91");
    expect(groupOf(event("labeled", { label: "backport" }))).toBe("ci-run-90");
    expect(groupOf(event("opened"))).toBe("ci-pr-17");
    expect(groupOf(event("synchronize"))).toBe("ci-pr-17");
  });

  test("a second full-ci label cannot cancel a waiting full-ci run of the same head", () => {
    const first = event("labeled", { label: "full-ci", run_id: 90 });
    const second = event("labeled", { label: "full-ci", run_id: 91 });
    expect(cancelInProgress(first)).toBe(false);
    expect(cancelInProgress(second)).toBe(false);
    expect(groupOf(first)).toBe("ci-run-90");
    expect(groupOf(second)).toBe("ci-run-91");
    expect(groupOf(first)).not.toBe(groupOf(event("opened")));
    expect(groupOf(second)).not.toBe(groupOf(first));
  });

  test("readers on main skip a text-edit run and review-current does not pick a CI run", async () => {
    const text = event("edited");
    const title = displayTitle(text);
    expect(title).toBe("CI ignored label on PR #17 · run 90");
    expect(isIgnoredCiLabelRun({ id: 90, display_title: title, conclusion: "success" })).toBe(true);
    expect(isIgnoredCiLabelRun({ id: 90, display_title: title, conclusion: "skipped" })).toBe(true);
    expect(displayTitle(event("edited", { base_from: "next" }))).toBe(`CI PR #17 against ${"c".repeat(40)}`);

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

describe("CI stops older-head runs of the same pull request", () => {
  test("synchronize cancels older heads and leaves the same head, other pull requests, and finished runs", async () => {
    const job = workflow.jobs["stop-superseded"];
    expect(job?.if).toBe("github.event_name == 'pull_request' && github.event.action == 'synchronize'");
    expect(job?.permissions).toEqual({ actions: "write", contents: "read" });
    expect([workflow.jobs["ci-ok"]?.needs].flat()).toContain("stop-superseded");
    const script = job?.steps[0]?.run;
    if (!script) throw new Error("stop-superseded must cancel older-head runs");

    const head = "a".repeat(40);
    const older = "b".repeat(40);
    const runs = {
      workflow_runs: [
        { id: 1, status: "in_progress", head_sha: older, head_branch: "feat", head_repository: { id: 9 }, pull_requests: [{ number: 17 }] },
        { id: 2, status: "in_progress", head_sha: head, head_branch: "feat", head_repository: { id: 9 }, pull_requests: [{ number: 17 }] },
        { id: 3, status: "queued", head_sha: older, head_branch: "other", head_repository: { id: 9 }, pull_requests: [{ number: 18 }] },
        { id: 4, status: "completed", head_sha: older, head_branch: "feat", head_repository: { id: 9 }, pull_requests: [{ number: 17 }] },
        { id: 5, status: "waiting", head_sha: older, head_branch: "feat", head_repository: { id: 8 }, pull_requests: [] },
        { id: 90, status: "in_progress", head_sha: head, head_branch: "feat", head_repository: { id: 9 }, pull_requests: [{ number: 17 }] },
      ],
    };
    const dir = await mkdtemp(join(tmpdir(), "ci-stop-"));
    const logFile = join(dir, "gh.log");
    try {
      await writeFile(logFile, "");
      const child = Bun.spawnSync(["bash", "-c", `
        gh() {
          printf '%s\\n' "$*" >> "$GH_LOG"
          case "$*" in
            *"/ci.yml/runs"*)
              printf '%s\\n' "$RUNS" | jq -r '.workflow_runs[] | [.id, .status, .head_sha, .head_branch, (.head_repository.id // 0), ([.pull_requests[].number] | join(","))] | @tsv'
              ;;
            *"/cancel") return 0 ;;
            *) printf 'completed\\n' ;;
          esac
        }
        ${script}
      `], {
        env: {
          ...process.env,
          GH_LOG: logFile,
          RUNS: JSON.stringify(runs),
          GITHUB_REPOSITORY: "owner/library",
          GITHUB_RUN_ID: "90",
          PR_HEAD_SHA: head,
          PR_NUMBER: "17",
          HEAD_REF: "feat",
          HEAD_REPO_ID: "8",
        },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(child.exitCode, child.stderr.toString()).toBe(0);
      const log = await readFile(logFile, "utf8");
      expect(log).toContain("/actions/runs/1/cancel");
      expect(log).toContain("/actions/runs/5/cancel");
      expect(log).not.toContain("/actions/runs/2/cancel");
      expect(log).not.toContain("/actions/runs/3/cancel");
      expect(log).not.toContain("/actions/runs/4/cancel");
      expect(log).not.toContain("/actions/runs/90/cancel");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
