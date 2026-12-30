// test/build/ci-concurrency.test.ts
//
// Parsed .github/workflows/ci.yml concurrency: a new commit may cancel the
// earlier run; opened and the full-ci label wait in the pull request group;
// edited and reopened use their own run group, so nothing at the same commit
// is cancelled or thrown away. queue is absent.
import { describe, expect, test } from "bun:test";

interface Concurrency {
  group?: string;
  queue?: string;
  "cancel-in-progress"?: string | boolean;
}

interface PullRequestEvent {
  event_name: "pull_request";
  action: "opened" | "synchronize" | "edited" | "reopened" | "labeled";
  label?: string;
  number: number;
  run_id: number;
}

const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
const workflow = YAML.parse(await Bun.file(".github/workflows/ci.yml").text()) as {
  concurrency?: Concurrency;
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
  throw new Error(`unhandled context ${path}`);
};

const tokenize = (source: string): string[] => {
  const tokens: string[] = [];
  const pattern = /\s*(==|!=|&&|\|\||\(|\)|,|'[^']*'|[A-Za-z_][\w.]*)/y;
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

  test("queue is absent", () => {
    expect(workflow.concurrency?.queue).toBeUndefined();
  });
});
