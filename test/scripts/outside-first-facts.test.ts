import { describe, expect, test } from "bun:test";
import {
  buildFirstFactsDraft,
  classifyChangedFiles,
  knownCiFailureReason,
  main,
  normalizeCiStatus,
} from "../../scripts/ci/outside-first-facts";

const runMain = (argv: readonly string[]) => {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const code = main(argv, {
    stdout: line => stdout.push(line),
    stderr: line => stderr.push(line),
  });
  return { code, stdout: stdout.join("\n"), stderr: stderr.join("\n") };
};

const contentLines = (draft: string): string[] => {
  const lines = draft.split("\n");
  expect(lines.at(-1)).toBe("**Agent:** ...");
  return lines.slice(0, -1);
};

describe("scripts/ci/outside-first-facts.ts", () => {
  test("refuses to draft when neither test result nor review result is supplied", () => {
    expect(() => buildFirstFactsDraft({ prBody: "Fixes #12", changedFiles: ["src/a.ts"] }))
      .toThrow(/refus|test-result|review-result/i);
    expect(() => buildFirstFactsDraft({ testResult: "   ", reviewResult: "\n" }))
      .toThrow(/refus|test-result|review-result/i);

    const cli = runMain(["--pr-body", "Fixes #12", "--file", "src/a.ts"]);
    expect(cli.code).not.toBe(0);
    expect(cli.stdout).toBe("");
    expect(cli.stderr).toMatch(/refus|test-result|review-result/i);
  });

  test("accepts only a test result, only a review result, or both", () => {
    const onlyTest = buildFirstFactsDraft({ testResult: "bun test: 10 pass", ciStatus: "passed" });
    expect(onlyTest).toContain("Test result:");
    expect(onlyTest).toContain("bun test: 10 pass");
    expect(onlyTest).not.toContain("Review result:");

    const onlyReview = buildFirstFactsDraft({ reviewResult: "Two independent checks found no blockers", ciStatus: "passed" });
    expect(onlyReview).toContain("Review result:");
    expect(onlyReview).toContain("Two independent checks found no blockers");
    expect(onlyReview).not.toContain("Test result:");

    const both = buildFirstFactsDraft({
      testResult: "bun test: 10 pass",
      reviewResult: "Two independent checks found no blockers",
      ciStatus: "passed",
    });
    expect(both).toContain("Test result:");
    expect(both).toContain("bun test: 10 pass");
    expect(both).toContain("Review result:");
    expect(both).toContain("Two independent checks found no blockers");

    const cli = runMain(["--test-result", "single test file green"]);
    expect(cli.code).toBe(0);
    expect(cli.stdout).toContain("single test file green");
  });

  test("names fixed issues from the PR body and linked issues on the changes line", () => {
    const draft = buildFirstFactsDraft({
      prBody: "Fixes #12\nCloses #34\nRefs #45",
      prTitle: "Improve #67",
      linkedIssues: [56],
      testResult: "passed",
    });
    const changes = contentLines(draft)[0]!;
    for (const issue of ["#12", "#34", "#45", "#56", "#67"]) expect(changes).toContain(issue);
    expect(changes).toContain("source:");

    const none = buildFirstFactsDraft({ prBody: "No issue reference here", testResult: "passed" });
    expect(none).toMatch(/Fixes: none linked/i);
  });

  test("groups changed files into source, tests and other", () => {
    const groups = classifyChangedFiles([
      "src/components/button/button.ts",
      "test/components/button/button.test.ts",
      "browser-checks/button.pw.ts",
      "docs/button.md",
      ".changes/button.md",
      "scripts/check-button.ts",
    ]);
    expect(groups.source).toEqual(["src/components/button/button.ts"]);
    expect(groups.tests).toEqual([
      "browser-checks/button.pw.ts",
      "test/components/button/button.test.ts",
    ]);
    expect(groups.other).toEqual([
      ".changes/button.md",
      "docs/button.md",
      "scripts/check-button.ts",
    ]);

    const draft = buildFirstFactsDraft({
      changedFiles: ["src/a.ts", "test/a.test.ts", "README.md"],
      testResult: "passed",
    });
    const changes = contentLines(draft)[0]!;
    expect(changes).toMatch(/source: src\/a\.ts/);
    expect(changes).toMatch(/tests: test\/a\.test\.ts/);
    expect(changes).toMatch(/other: README\.md/);

    const withoutOther = buildFirstFactsDraft({ changedFiles: ["src/a.ts", "test/a.test.ts"], testResult: "passed" });
    expect(withoutOther).not.toContain("other:");

    const none = buildFirstFactsDraft({ changedFiles: [], testResult: "passed" });
    expect(contentLines(none)[0]).toContain("source: none");
    expect(contentLines(none)[0]).toContain("tests: none");
  });

  test("reports queued, in-progress, passed and red CI states", () => {
    expect(normalizeCiStatus("queued")).toBe("queued");
    expect(normalizeCiStatus("in_progress")).toBe("in progress");
    expect(normalizeCiStatus("in-progress")).toBe("in progress");
    expect(normalizeCiStatus("green")).toBe("passed");
    expect(normalizeCiStatus("failed")).toBe("red");
    for (const [input, expected] of [
      ["queued", "CI: queued"],
      ["in progress", "CI: in progress"],
      ["passed", "CI: passed"],
      ["red", "CI: red"],
    ] as const) {
      const draft = buildFirstFactsDraft({ ciStatus: input, testResult: "passed" });
      expect(draft).toContain(expected);
    }
    const cli = runMain(["--ci-status", "in-progress", "--test-result", "passed"]);
    expect(cli.code).toBe(0);
    expect(cli.stdout).toContain("CI: in progress");
  });

  test("lists red jobs with known ours reasons and marks unknown red jobs unexplained", () => {
    expect(knownCiFailureReason("tests")).toBe("missing changelog fragment");
    expect(knownCiFailureReason("package")).toBe("frozen baseline pins");
    expect(knownCiFailureReason("build")).toBeNull();

    const draft = buildFirstFactsDraft({
      ciStatus: "red",
      redJobs: ["tests", "package", "build"],
      testResult: "passed",
    });
    const ciLine = contentLines(draft).find(line => line.startsWith("CI:"))!;
    expect(ciLine).toContain("CI: red");
    expect(ciLine).toContain("we are fixing:");
    expect(ciLine).toContain("tests (missing changelog fragment)");
    expect(ciLine).toContain("package (frozen baseline pins)");
    expect(ciLine).toContain("unexplained (not claimed as ours): build");
    expect(ciLine).not.toMatch(/build.*known reason/i);

    const cli = runMain([
      "--ci-status", "red",
      "--red-job", "tests",
      "--red-jobs", "package,build",
      "--test-result", "passed",
    ]);
    expect(cli.code).toBe(0);
    expect(cli.stdout).toContain("missing changelog fragment");
    expect(cli.stdout).toContain("frozen baseline pins");
    expect(cli.stdout).toContain("unexplained (not claimed as ours): build");
  });

  test("prints expected landing time only when supplied", () => {
    const present = buildFirstFactsDraft({
      expectedTime: "today by about 18:30 UTC",
      testResult: "passed",
    });
    expect(present).toContain("Expected landing time: today by about 18:30 UTC");

    const absent = buildFirstFactsDraft({ testResult: "passed" });
    expect(absent).not.toContain("Expected landing time");
    expect(absent).not.toMatch(/\b\d{1,2}:\d{2}\b/);
    expect(absent).not.toMatch(/\b(?:today by|UTC)\b/i);

    const cliPresent = runMain(["--expected-time", "today by about 18:30 UTC", "--test-result", "passed"]);
    expect(cliPresent.code).toBe(0);
    expect(cliPresent.stdout).toContain("Expected landing time: today by about 18:30 UTC");
    const cliAbsent = runMain(["--test-result", "passed"]);
    expect(cliAbsent.stdout).not.toContain("Expected landing time");
  });

  test("keeps the FIRST LOOK draft to <=5 content lines plus the Agent footer and avoids banned phrases", () => {
    const draft = buildFirstFactsDraft({
      prBody: "Fixes #12\nCloses #34",
      prTitle: "Improve widget",
      linkedIssues: [56],
      changedFiles: [
        "src/components/button/button.ts",
        "src/components/button/config.ts",
        "test/components/button/button.test.ts",
        "browser-checks/button.pw.ts",
        "docs/button.md",
        ".changes/button.md",
      ],
      ciStatus: "red",
      redJobs: ["tests", "package", "build", "lint"],
      expectedTime: "today by about 18:30 UTC",
      testResult: "bun test --isolate: 23 pass, 0 fail",
      reviewResult: "Checked changed files and found one docs typo",
    });
    const lines = contentLines(draft);
    expect(lines.length).toBeLessThanOrEqual(5);
    expect(lines.length).toBe(5);
    for (const line of lines) {
      expect(line.trim().length).toBeGreaterThan(0);
      expect(line.length).toBeLessThanOrEqual(320);
    }
    expect(draft).toContain("source: src/components/button/button.ts, src/components/button/config.ts");
    expect(draft).toContain("tests: browser-checks/button.pw.ts, test/components/button/button.test.ts");
    expect(draft).toContain("other: .changes/button.md, docs/button.md");

    const banned: RegExp[] = [
      /nothing for you to do/i,
      /reviewers? (?:are|is) reading/i,
      /\bapprov(?:e|ed|al|ing)\b/i,
      /\bLGTM\b/i,
      /\blooks good\b/i,
      /\bready to merge\b/i,
      /we carry it/i,
      /\bthank(?:s| you)\b/i,
      /\b(?:builder|orchestrator|operator|tester|implementer|reviewer)(?:[-@\w]|\b)/i,
      /\b(?:priam|atlas|argus|helenus|teucer|orion|hermes)\b/i,
      /\bseat\b/i,
    ];
    for (const pattern of banned) expect(draft, String(pattern)).not.toMatch(pattern);
  });

  test("draft content lines remain <=5 for every supported combination", () => {
    for (const testResult of [null, "test passed"]) {
      for (const reviewResult of [null, "review finished"]) {
        if (testResult === null && reviewResult === null) continue;
        for (const expectedTime of [null, "today by about 18:30 UTC"]) {
          for (const ciStatus of ["queued", "in progress", "passed", "red"]) {
            const draft = buildFirstFactsDraft({
              prBody: "Fixes #12",
              changedFiles: ["src/a.ts", "test/a.test.ts"],
              ciStatus,
              redJobs: ciStatus === "red" ? ["tests", "build"] : [],
              expectedTime,
              testResult,
              reviewResult,
            });
            const lines = contentLines(draft);
            expect(lines.length).toBeLessThanOrEqual(5);
            expect(lines.every(line => line.trim().length > 0)).toBe(true);
          }
        }
      }
    }
  });

  test("never calls GitHub or any network write", () => {
    const originalFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls++;
      throw new Error("network must not be called");
    }) as typeof fetch;
    try {
      const result = runMain([
        "--pr-body", "Fixes #12",
        "--file", "src/a.ts",
        "--ci-status", "red",
        "--red-job", "tests",
        "--test-result", "single test file passed",
        "--review-result", "review found no blockers",
      ]);
      expect(result.code).toBe(0);
      expect(fetchCalls).toBe(0);
      expect(result.stdout).toContain("single test file passed");
      expect(result.stdout).toContain("review found no blockers");
      expect(result.stdout.split("\n").at(-1)).toBe("**Agent:** ...");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("rejects unknown CLI flags and invalid CI status with a nonzero exit", () => {
    const unknown = runMain(["--test-result", "passed", "--bogus", "x"]);
    expect(unknown.code).not.toBe(0);
    expect(unknown.stdout).toBe("");
    expect(unknown.stderr).toContain("bogus");
    const badStatus = runMain(["--test-result", "passed", "--ci-status", "purple"]);
    expect(badStatus.code).not.toBe(0);
    expect(badStatus.stdout).toBe("");
    expect(badStatus.stderr).toMatch(/CI status|purple/i);
  });
});
