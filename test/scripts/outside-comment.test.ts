import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  MOMENTS,
  inspectCommentMarker,
  main,
  renderIssueComment,
  renderOutsideComment,
  validateCommentContent,
  validateOutsideComment,
  type OutsideCommentAdapters,
  type OutsideCommentRecord,
} from "../../scripts/outside-comment";

const HEAD = "a".repeat(40);
const OTHER_HEAD = "b".repeat(40);
const w = (...parts: string[]): string => parts.join("");

const fixture = JSON.parse(
  readFileSync(resolve(import.meta.dir, "fixtures/outside-comments-2026-12-28.json"), "utf8"),
) as { pr: number; id: number; author: string; created_at: string; body: string }[];
const expected = JSON.parse(
  readFileSync(resolve(import.meta.dir, "fixtures/outside-comments-2026-12-28.expected.json"), "utf8"),
) as { id: number; pr: number; verdict: "allow" | "reject"; reasons: string[] }[];

const makeAdapters = (overrides: Partial<OutsideCommentAdapters> = {}) => {
  const calls = { readPull: [] as number[], listComments: [] as number[], readCi: [] as [number, string][],
    isCommitInNext: [] as string[], isVersionOnNpm: [] as string[], postComment: [] as [number, string][] };
  const adapters: OutsideCommentAdapters = {
    readPull: async (pr) => {
      calls.readPull.push(pr);
      return {
        headSha: HEAD,
        title: "Fix widget",
        body: "Fixes #12",
        files: ["src/widget.ts", "test/widget.test.ts"],
      };
    },
    listComments: async (pr) => {
      calls.listComments.push(pr);
      return [];
    },
    readCi: async (pr, head) => {
      calls.readCi.push([pr, head]);
      return { status: "passed", redJobs: [] };
    },
    isCommitInNext: async (sha) => {
      calls.isCommitInNext.push(sha);
      return true;
    },
    isVersionOnNpm: async (version) => {
      calls.isVersionOnNpm.push(version);
      return true;
    },
    postComment: async (pr, body) => {
      calls.postComment.push([pr, body]);
      return { id: 900 };
    },
    ...overrides,
  };
  return { adapters, calls };
};

const runCli = async (argv: readonly string[], adapters: OutsideCommentAdapters) => {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const code = await main(argv, {
    adapters,
    stdout: line => stdout.push(line),
    stderr: line => stderr.push(line),
  });
  return { code, stdout: stdout.join("\n"), stderr: stderr.join("\n") };
};

describe("scripts/outside-comment.ts", () => {
  test("one moments list holds all eight names", () => {
    expect([...MOMENTS]).toEqual([
      "first-look", "changed", "act", "problem", "landed", "released", "closed", "answer", "taken",
    ]);
  });

  test("real public comments match their prewritten expected verdicts and reasons", () => {
    expect(fixture.length).toBe(61);
    expect(expected.length).toBe(61);
    for (const want of expected) {
      const comment = fixture.find(item => item.id === want.id);
      expect(comment, String(want.id)).toBeDefined();
      const result = validateCommentContent(comment!.body, { moment: "answer" });
      expect(result.ok, `${want.id}: ${result.errors.join("; ")}`).toBe(want.verdict === "allow");
      expect([...result.codes].sort(), String(want.id)).toEqual([...want.reasons].sort());
    }
  });

  test("content limits refuse over 5 content lines or over 60 words", () => {
    const five = Array.from({ length: 5 }, (_, i) => `Line ${i + 1} is factual.`).join("\n");
    expect(validateCommentContent(five, { moment: "answer" }).ok).toBe(true);
    const six = Array.from({ length: 6 }, (_, i) => `Line ${i + 1} is factual.`).join("\n");
    const sixResult = validateCommentContent(six, { moment: "answer" });
    expect(sixResult.ok).toBe(false);
    expect(sixResult.codes).toContain("line-limit");

    const sixty = Array.from({ length: 60 }, () => "word").join(" ");
    expect(validateCommentContent(sixty, { moment: "answer" }).ok).toBe(true);
    const sixtyOne = Array.from({ length: 61 }, () => "word").join(" ");
    const wordResult = validateCommentContent(sixtyOne, { moment: "answer" });
    expect(wordResult.ok).toBe(false);
    expect(wordResult.codes).toContain("word-limit");
  });

  test("content limits ignore the leading hidden marker and trailing Agent signature", () => {
    const content = Array.from({ length: 5 }, (_, i) => `Line ${i + 1} is factual.`).join("\n");
    const body = renderOutsideComment("answer", HEAD, content);
    const result = validateOutsideComment(body, { moment: "answer", head: HEAD, existingComments: [] });
    expect(result.ok, result.errors.join("; ")).toBe(true);
    expect(result.lineCount).toBe(5);
    const words = Array.from({ length: 60 }, () => "word").join(" ");
    const full = renderOutsideComment("answer", HEAD, words);
    expect(validateCommentContent(full, { moment: "answer" }).ok).toBe(true);
    expect(validateCommentContent(full, { moment: "answer" }).wordCount).toBe(60);
  });

  test("any date, time or timing promise is refused", () => {
    const samples = [
      "today", "tomorrow", "soon",
      "Monday", "Sunday", "Mon", "Fri", "Sat",
      "January", "December", "Jan", "Dec",
      "2026-12-28", "30 Dec", "Dec 30", "23:00", "15 min", "2 hours",
    ];
    for (const sample of samples) {
      const result = validateCommentContent(`The change lands ${sample}.`, { moment: "answer" });
      expect(result.ok, sample).toBe(false);
      expect(result.codes, sample).toContain("date-time");
    }
    expect(validateCommentContent("The change is in next.", { moment: "answer" }).ok).toBe(true);
  });

  test("banned phrases are refused case-insensitively", () => {
    const samples = [
      "Nothing for you to do.",
      "This is a correction.",
      "A quick follow-up.",
      "An update on the work.",
      "NOTHING FOR YOU TO DO",
      "FOLLOW-UP",
      "UPDATE",
    ];
    for (const sample of samples) {
      const result = validateCommentContent(sample, { moment: "answer" });
      expect(result.ok, sample).toBe(false);
      expect(result.codes, sample).toContain("banned-phrase");
    }
  });

  test("inside words, model names and seat names are refused outside the Agent signature", () => {
    const insideSamples = [
      w("la", "ne"), w("car", "ry"), w("car", "ries"), w("car", "ried"),
      w("ga", "te"), w("se", "at"), w("re", "viewer"), w("pi", "ns"),
      w("ch", "ain"),
      w("Gem", "ini"), w("G", "rok"), w("Deep", "Seek"), w("G", "LM"),
      w("Clau", "de"), w("G", "PT"), w("Op", "us"), w("Son", "net"), w("Hai", "ku"),
      w("Pri", "am"), w("At", "las"), w("Cir", "ce"), w("Hya", "cinth"),
      w("Mer", "ope"), w("Phae", "thon"), w("Poly", "damas"), w("Lao", "dice"),
      w("Hel", "en"), w("Ar", "gus"), w("Hel", "enus"), w("Teu", "cer"),
      w("Ori", "on"), w("Her", "mes"),
    ];
    for (const sample of insideSamples) {
      const result = validateCommentContent(`This mentions ${sample} in public.`, { moment: "answer" });
      expect(result.ok, sample).toBe(false);
      expect(result.codes, sample).toContain("inside-word");
    }
    const signed = `The change is factual.\n\n**Agent:** ${w("Pri", "am")} · ${w("orche", "strator")}`;
    expect(validateCommentContent(signed, { moment: "answer" }).ok).toBe(true);
  });

  test("thank-you wording is refused everywhere except landed", () => {
    for (const sample of ["Thanks.", "Thank you.", "Thank you for the change.", "Much appreciated.", "Grateful."]) {
      const rejected = validateCommentContent(sample, { moment: "answer" });
      expect(rejected.ok, sample).toBe(false);
      expect(rejected.codes, sample).toContain("thanks");
      const landed = validateCommentContent(sample, { moment: "landed" });
      expect(landed.ok, `landed: ${sample}`).toBe(true);
    }
  });

  test("marker inspection validates leading syntax and the content hash", () => {
    const content = "The change is factual.";
    const body = renderOutsideComment("answer", HEAD, content);
    expect(body.startsWith(`<!-- outside-comment:v1 moment=answer head=${HEAD} hash=`)).toBe(true);
    expect(inspectCommentMarker(body).status).toBe("valid");
    expect(inspectCommentMarker(body.replace("**Agent:** ...", "**Agent:** Model · role")).status).toBe("valid");
    expect(inspectCommentMarker("No marker here.").status).toBe("missing");
    expect(inspectCommentMarker(`${content}\n${body.split("\n")[0]}`).status).toBe("non-leading");
    expect(inspectCommentMarker(` Earlier\n${body}`).status).toBe("non-leading");
    expect(inspectCommentMarker(body.replace("moment=answer", "moment=unknown")).status).toBe("malformed");
    expect(inspectCommentMarker(body.replace("hash=", "hash=zzzz")).status).toBe("malformed");
    expect(inspectCommentMarker(body.replace(content, `${content} Extra.`)).status).toBe("forged");
  });

  test("validation refuses duplicate same-moment state from unminimized team or bot comments", () => {
    const body = renderOutsideComment("answer", HEAD, "The change is factual.");
    const existingComments: OutsideCommentRecord[] = [
      { id: 1, author: "floor", body, isMinimized: false },
    ];
    const duplicate = validateOutsideComment(body, { moment: "answer", head: HEAD, existingComments });
    expect(duplicate.ok).toBe(false);
    expect(duplicate.codes).toContain("duplicate");
    expect(validateOutsideComment(body, {
      moment: "answer",
      head: HEAD,
      existingComments: [{ id: 1, author: "floor", body, isMinimized: true }],
    }).ok).toBe(true);
    expect(validateOutsideComment(body, {
      moment: "answer",
      head: HEAD,
      existingComments: [{ id: 1, author: "outsider", body, isMinimized: false }],
    }).ok).toBe(true);
    const otherHeadBody = renderOutsideComment("answer", OTHER_HEAD, "The change is factual.");
    expect(validateOutsideComment(otherHeadBody, {
      moment: "answer",
      head: OTHER_HEAD,
      existingComments: [{ id: 1, author: "github-actions[bot]", body, isMinimized: false }],
    }).ok).toBe(true);
    expect(validateOutsideComment(body, { moment: "closed", head: HEAD, existingComments: [] }).ok).toBe(false);
  });

  test("every moment dry-runs a valid <=5-line <=60-word comment and never posts by default", async () => {
    const cases: { argv: string[]; moment: string; needle: string }[] = [
      { moment: "first-look", argv: ["--moment", "first-look", "--what", "Fixes the widget state."], needle: "CI: passed" },
      { moment: "changed", argv: ["--moment", "changed", "--what", "the widget handler", "--reason", "the expected state differed"], needle: "We changed" },
      { moment: "act", argv: ["--moment", "act", "--what", "run the focused test file"], needle: "run the focused test file" },
      { moment: "problem", argv: ["--moment", "problem", "--what", "a missing null check"], needle: "a missing null check" },
      { moment: "landed", argv: ["--moment", "landed", "--commit", HEAD, "--release-kind", "patch"], needle: "Thank you" },
      { moment: "released", argv: ["--moment", "released", "--version", "3.24.0"], needle: "3.24.0" },
      { moment: "closed", argv: ["--moment", "closed", "--reason", "the content is in the target branch"], needle: "the content is in the target branch" },
      { moment: "answer", argv: ["--moment", "answer", "--what", "the behaviour matches the issue"], needle: "the behaviour matches the issue" },
    ];
    for (const item of cases) {
      const { adapters, calls } = makeAdapters();
      const result = await runCli(["--pr", "42", ...item.argv], adapters);
      expect(result.code, `${item.moment}: ${result.stderr}`).toBe(0);
      expect(calls.postComment, item.moment).toHaveLength(0);
      expect(result.stdout, item.moment).toContain(item.needle);
      const content = validateCommentContent(result.stdout, { moment: item.moment });
      expect(content.lineCount, item.moment).toBeLessThanOrEqual(5);
      expect(content.wordCount, item.moment).toBeLessThanOrEqual(60);
      expect(content.ok, `${item.moment}: ${content.errors.join("; ")}`).toBe(true);
      expect(inspectCommentMarker(result.stdout).status, item.moment).toBe("valid");
      expect(result.stdout).not.toContain("Expected landing time");
    }
  });

  test("first-look requires CI to have been read and renders CI plus known/unknown red jobs", async () => {
    for (const readCi of [null, undefined]) {
      const { adapters, calls } = makeAdapters({
        readCi: async () => readCi as never,
      });
      const refused = await runCli(["--pr", "42", "--moment", "first-look"], adapters);
      expect(refused.code).not.toBe(0);
      expect(refused.stdout).toBe("");
      expect(refused.stderr).toMatch(/CI.*read/i);
      expect(calls.postComment).toHaveLength(0);
    }
    const { adapters } = makeAdapters({
      readCi: async () => ({ status: "red", redJobs: ["tests", "package", "build"] }),
      listComments: async () => [],
    });
    const result = await runCli(["--pr", "42", "--moment", "first-look", "--what", "Fixes the widget."], adapters);
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout).toContain("CI: red");
    expect(result.stdout).toContain("missing changelog fragment");
    expect(result.stdout).toContain("frozen baseline records");
    expect(result.stdout).not.toContain(w("pi", "ns"));
    expect(result.stdout).toContain("unexplained (not claimed as ours): build");
    expect(validateCommentContent(result.stdout, { moment: "first-look" }).ok).toBe(true);
  });

  test("moment inputs and proof preconditions refuse cleanly with no post", async () => {
    const changedMissing = await runCli(["--pr", "42", "--moment", "changed", "--what", "x"], makeAdapters().adapters);
    expect(changedMissing.code).not.toBe(0);
    expect(changedMissing.stdout).toBe("");
    expect(changedMissing.stderr).toMatch(/reason/i);

    const closedMissing = await runCli(["--pr", "42", "--moment", "closed"], makeAdapters().adapters);
    expect(closedMissing.code).not.toBe(0);
    expect(closedMissing.stderr).toMatch(/reason/i);

    for (const isCommitInNext of [async () => false, async () => null]) {
      const { adapters, calls } = makeAdapters({ isCommitInNext });
      const landed = await runCli(["--pr", "42", "--moment", "landed", "--commit", HEAD, "--release-kind", "patch"], adapters);
      expect(landed.code).not.toBe(0);
      expect(landed.stdout).toBe("");
      expect(landed.stderr).toMatch(/next/i);
      expect(calls.postComment).toHaveLength(0);
    }

    const missingVersion = await runCli(["--pr", "42", "--moment", "released"], makeAdapters().adapters);
    expect(missingVersion.code).not.toBe(0);
    expect(missingVersion.stdout).toBe("");
    expect(missingVersion.stderr).toMatch(/version/i);

    for (const isVersionOnNpm of [async () => false, async () => null]) {
      const { adapters, calls } = makeAdapters({ isVersionOnNpm });
      const released = await runCli(["--pr", "42", "--moment", "released", "--version", "3.24.0"], adapters);
      expect(released.code).not.toBe(0);
      expect(released.stdout).toBe("");
      expect(released.stderr).toMatch(/npm/i);
      expect(calls.postComment).toHaveLength(0);
    }
  });

  test("--post writes only after validation; duplicate state, bad text or unknown flags refuse without posting", async () => {
    const { adapters, calls } = makeAdapters();
    const posted = await runCli(["--pr", "42", "--moment", "answer", "--what", "the behaviour matches", "--post"], adapters);
    expect(posted.code, posted.stderr).toBe(0);
    expect(calls.postComment).toHaveLength(1);
    expect(calls.postComment[0]![0]).toBe(42);
    expect(inspectCommentMarker(calls.postComment[0]![1]).status).toBe("valid");

    const duplicateAdapters = makeAdapters({
      listComments: async () => [{ id: 1, author: "floor", body: calls.postComment[0]![1], isMinimized: false }],
    });
    const duplicate = await runCli(["--pr", "42", "--moment", "answer", "--what", "the behaviour matches", "--post"], duplicateAdapters.adapters);
    expect(duplicate.code).not.toBe(0);
    expect(duplicate.stdout).toBe("");
    expect(duplicate.stderr).toMatch(/duplicate/i);
    expect(duplicateAdapters.calls.postComment).toHaveLength(0);

    for (const badWhat of ["today", "Nothing for you to do", "Thank you", "reviewer", w("Gem", "ini")]) {
      const badAdapters = makeAdapters();
      const bad = await runCli(["--pr", "42", "--moment", "answer", "--what", badWhat, "--post"], badAdapters.adapters);
      expect(bad.code, badWhat).not.toBe(0);
      expect(bad.stdout).toBe("");
      expect(badAdapters.calls.postComment).toHaveLength(0);
    }

    const expectedTime = await runCli(["--pr", "42", "--moment", "answer", "--what", "ok", "--expected-time", "today"], makeAdapters().adapters);
    expect(expectedTime.code).not.toBe(0);
    expect(expectedTime.stderr).toMatch(/expected-time|unknown argument/i);
  });

  test("injected adapters mean no network calls occur", async () => {
    const originalFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls++;
      throw new Error("network must not run");
    }) as typeof fetch;
    try {
      const { adapters, calls } = makeAdapters();
      const result = await runCli(["--pr", "42", "--moment", "answer", "--what", "the behaviour matches"], adapters);
      expect(result.code).toBe(0);
      expect(fetchCalls).toBe(0);
      expect(calls.postComment).toHaveLength(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
  test("context-sensitive date/time promises are refused", () => {
    const refused: [string, string][] = [
      ["shortly", "We will look at this shortly."],
      ["four-digit year", "It ships in 2026."],
      ["a couple days", "It takes a couple days."],
      ["a couple of days", "It takes a couple of days."],
      ["a few hours", "It takes a few hours."],
      ["in a bit", "We will check in a bit."],
      ["ASAP", "Please reply ASAP."],
      ["next release", "It will be in the next release."],
      ["24h", "It needs 24h."],
      ["3d", "It needs 3d."],
      ["within 2 hours", "We will check within 2 hours."],
      ["within a day", "We will check within a day."],
      ["within minutes", "We will check within minutes."],
      ["within a few days", "We will check within a few days."],
      ["until tomorrow", "It waits until tomorrow."],
      ["until Monday", "It waits until Monday."],
      ["until May 5", "It waits until May 5."],
      ["until 2026-12-30", "It waits until 2026-12-30."],
      ["May 5", "It lands May 5."],
      ["5 May", "It lands 5 May."],
      ["in May", "It lands in May."],
      ["on Sat", "It lands on Sat."],
      ["Sat,", "It lands Sat, as planned."],
      ["by Sun", "It lands by Sun."],
    ];
    for (const [name, sentence] of refused) {
      const result = validateCommentContent(sentence, { moment: "answer" });
      expect(result.ok, name).toBe(false);
      expect(result.codes, name).toContain("date-time");
    }
    const routeLabel = validateCommentContent("This follows route A.", { moment: "answer" });
    expect(routeLabel.ok).toBe(false);
    expect(routeLabel.codes).toContain("inside-word");
  });

  test("ordinary prose, lowercase words, paths and backticked code pass", () => {
    const passed = [
      "The pressed layer stays within the button.",
      "It works now.",
      "Clearing aria-label now removes the attribute.",
      "It waits until focus leaves.",
      "The focus does not route away from the dialog.",
      "This may be fine for the layout.",
      "The cat sat on the mat.",
      "The sun is bright outside.",
      "See scripts/gate-log.ts for the comparison.",
      "See src/components/button/api.ts and package.json.",
      "Run `scripts/gate-log.ts` and `2026-12-28` and `gate` and `soon`.",
    ];
    for (const sentence of passed) {
      const result = validateCommentContent(sentence, { moment: "answer" });
      expect(result.ok, `${sentence}: ${result.errors.join("; ")}`).toBe(true);
    }
  });

  test("the next versioned patch phrase passes on landed while vague next release is refused", () => {
    const patch = validateCommentContent("The next 3.23 patch includes the fix.\nThank you.", { moment: "landed" });
    expect(patch.ok, patch.errors.join("; ")).toBe(true);
    expect(patch.codes).not.toContain("date-time");
    const vague = validateCommentContent("The next release includes the fix.\nThank you.", { moment: "landed" });
    expect(vague.ok).toBe(false);
    expect(vague.codes).toContain("date-time");
  });

  test("lowercase weekdays after next, this or last are refused without regressing ordinary lowercase words", () => {
    for (const sentence of ["It lands next monday.", "It lands this friday.", "It lands last tuesday."]) {
      const result = validateCommentContent(sentence, { moment: "answer" });
      expect(result.ok, sentence).toBe(false);
      expect(result.codes, sentence).toContain("date-time");
    }
    for (const sentence of ["The layering may change.", "The cat sat on the mat.", "The sun is bright."]) {
      const result = validateCommentContent(sentence, { moment: "answer" });
      expect(result.ok, `${sentence}: ${result.errors.join("; ")}`).toBe(true);
    }
  });

  const makeIssueAdapters = (overrides: Partial<OutsideCommentAdapters> = {}) => makeAdapters({
    readTargetKind: async (number) => number === 77 ? "issue" : number === 78 ? "pull" : "issue",
    readIssue: async (number) => ({ kind: "issue", title: `Issue ${number}`, body: "An issue body", state: "open" }),
    ...overrides,
  });

  test("issue and PR targets are mutually exclusive and must match their real kind", async () => {
    for (const argv of [
      ["--pr", "42", "--issue", "12", "--moment", "answer", "--what", "the behaviour matches"],
      ["--moment", "answer", "--what", "the behaviour matches"],
    ]) {
      const fake = makeAdapters();
      const result = await runCli(argv, fake.adapters);
      expect(result.code).not.toBe(0);
      expect(result.stdout).toBe("");
      expect(result.stderr).toMatch(/--pr|--issue/i);
      expect(fake.calls.postComment).toHaveLength(0);
    }

    const issueAsPr = makeIssueAdapters();
    const wrongPr = await runCli(["--pr", "77", "--moment", "answer", "--what", "the behaviour matches"], issueAsPr.adapters);
    expect(wrongPr.code).not.toBe(0);
    expect(wrongPr.stdout).toBe("");
    expect(wrongPr.stderr).toMatch(/77.*issue.*pull request|not a pull request/i);
    expect(issueAsPr.calls.postComment).toHaveLength(0);

    const pullAsIssue = makeIssueAdapters();
    const wrongIssue = await runCli(["--issue", "78", "--moment", "answer", "--what", "the behaviour matches"], pullAsIssue.adapters);
    expect(wrongIssue.code).not.toBe(0);
    expect(wrongIssue.stdout).toBe("");
    expect(wrongIssue.stderr).toMatch(/78.*pull request.*issue|not an issue/i);
    expect(pullAsIssue.calls.postComment).toHaveLength(0);

    const fallbackIssueAsPr = makeAdapters({
      readPull: async () => ({ headSha: HEAD, kind: "issue", title: "Issue", body: "", files: [] }),
    });
    const wrongFallbackPr = await runCli(["--pr", "77", "--moment", "answer", "--what", "the behaviour matches"], fallbackIssueAsPr.adapters);
    expect(wrongFallbackPr.code).not.toBe(0);
    expect(wrongFallbackPr.stderr).toMatch(/issue|pull request/i);
    expect(fallbackIssueAsPr.calls.postComment).toHaveLength(0);

    const fallbackPullAsIssue = makeAdapters({
      readIssue: async () => ({ kind: "pull", title: "PR", body: "", state: "open" }),
    });
    const wrongFallbackIssue = await runCli(["--issue", "78", "--moment", "answer", "--what", "the behaviour matches"], fallbackPullAsIssue.adapters);
    expect(wrongFallbackIssue.code).not.toBe(0);
    expect(wrongFallbackIssue.stderr).toMatch(/pull request|issue/i);
    expect(fallbackPullAsIssue.calls.postComment).toHaveLength(0);
  });

  test("issue mode allows only taken, answer and closed moments; PR mode refuses taken", async () => {
    for (const [moment, extra] of [
      ["first-look", []],
      ["changed", ["--what", "the code", "--reason", "the reason"]],
      ["act", ["--what", "the action"]],
      ["problem", ["--what", "the problem"]],
      ["landed", ["--commit", HEAD, "--release-kind", "patch"]],
      ["released", ["--version", "3.24.0"]],
    ] as [string, string[]][]) {
      const fake = makeIssueAdapters();
      const result = await runCli(["--issue", "12", "--moment", moment, ...extra], fake.adapters);
      expect(result.code, moment).not.toBe(0);
      expect(result.stdout, moment).toBe("");
      expect(result.stderr, moment).toMatch(/moment|issue|not allowed/i);
      expect(fake.calls.postComment, moment).toHaveLength(0);
    }

    const takenOnPr = makeAdapters();
    const refusedTaken = await runCli([
      "--pr", "42", "--moment", "taken", "--what", "This one is yours, @name.",
    ], takenOnPr.adapters);
    expect(refusedTaken.code).not.toBe(0);
    expect(refusedTaken.stdout).toBe("");
    expect(refusedTaken.stderr).toMatch(/taken.*issue|only.*issue/i);
    expect(takenOnPr.calls.postComment).toHaveLength(0);

    for (const [moment, args, text] of [
      ["taken", ["--what", "This one is yours, @name."], "This one is yours, @name."],
      ["taken", ["--what", "This one is taken: someone is working on it in #42."], "This one is taken: someone is working on it in #42."],
      ["answer", ["--what", "The behaviour matches the issue."], "The behaviour matches the issue."],
      ["closed", ["--reason", "the fix is merged"], "the fix is merged"],
    ] as [string, string[], string][]) {
      const fake = makeIssueAdapters();
      const result = await runCli(["--issue", "12", "--moment", moment, ...args], fake.adapters);
      expect(result.code, `${moment}: ${result.stderr}`).toBe(0);
      expect(result.stdout).toContain(text);
      expect(result.stdout.startsWith(`<!-- outside-comment:v1 moment=${moment} issue=12 hash=`)).toBe(true);
      expect(inspectCommentMarker(result.stdout).status).toBe("valid");
      expect(validateCommentContent(result.stdout, { moment }).ok).toBe(true);
      expect(fake.calls.postComment).toHaveLength(0);
    }
  });

  test("issue taken wording passes while held-until promises are refused", async () => {
    for (const okText of [
      "This one is yours, @name.",
      "This one is taken: someone is working on it in #42.",
    ]) {
      const result = validateCommentContent(okText, { moment: "taken" });
      expect(result.ok, `${okText}: ${result.errors.join("; ")}`).toBe(true);
    }
    for (const held of [
      "This one is held for @name until 30 December.",
      "This one is held until 2026-12-30.",
      "This one is held until Friday.",
      "This one is held until <date>.",
    ]) {
      const result = validateCommentContent(held, { moment: "taken" });
      expect(result.ok, held).toBe(false);
      expect(result.codes, held).toContain("date-time");
    }
    const cli = makeIssueAdapters();
    const refused = await runCli([
      "--issue", "12", "--moment", "taken", "--what", "This one is held for @name until 30 December.", "--post",
    ], cli.adapters);
    expect(refused.code).not.toBe(0);
    expect(refused.stdout).toBe("");
    expect(refused.stderr).toMatch(/date|time|until/i);
    expect(cli.calls.postComment).toHaveLength(0);
  });

  test("issue markers generate, verify and deduplicate by issue target", () => {
    const content = "This one is yours, @name.";
    const body = renderIssueComment("taken", 12, content);
    expect(body.startsWith("<!-- outside-comment:v1 moment=taken issue=12 hash=")).toBe(true);
    expect(inspectCommentMarker(body).status).toBe("valid");
    expect(validateOutsideComment(body, { moment: "taken", issue: 12, existingComments: [] }).ok).toBe(true);
    const duplicate = validateOutsideComment(body, {
      moment: "taken",
      issue: 12,
      existingComments: [{ id: 1, author: "floor", body, isMinimized: false }],
    });
    expect(duplicate.ok).toBe(false);
    expect(duplicate.codes).toContain("duplicate");
    expect(validateOutsideComment(body, {
      moment: "taken",
      issue: 12,
      existingComments: [{ id: 1, author: "floor", body: renderIssueComment("taken", 13, content), isMinimized: false }],
    }).ok).toBe(true);
    expect(validateOutsideComment(body, { moment: "taken", issue: 13, existingComments: [] }).ok).toBe(false);
    expect(validateOutsideComment(body, { moment: "taken", head: HEAD, existingComments: [] }).ok).toBe(false);
  });

});
