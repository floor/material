import { expect, test } from "bun:test";
import { commitMessageFindings, terminalAgentFinding } from "../../scripts/check-commit-messages";
import { personaNames } from "../../scripts/public-names";

test("ordinary prose and valid trailers pass", () => {
  const message = [
    "fix: keep the spread operator stable",
    "",
    "A reviewer checked the result.",
    "",
    "Co-authored-by: Codex <noreply@openai.com>",
    "Agent: GPT Sol 6.2 · medium · builder",
  ].join("\n");
  expect(commitMessageFindings(message)).toEqual([]);
  expect(terminalAgentFinding(message)).toBeNull();
});

test("a Co-authored-by line after the Agent line is refused", () => {
  const last = "Co-authored-by: gemini-code-assist[bot] <176961590+gemini-code-assist[bot]@users.noreply.github.com>";
  const message = [
    "conformance(button): measure the three tokens",
    "",
    "Body.",
    "",
    "Agent: Gemini Neon 4 · orchestrator",
    last,
  ].join("\n");
  expect(terminalAgentFinding(message)).toEqual({ line: 6, match: "terminal Agent line", text: last });
});

test("a commit carrying an Agent line that is not last is refused", () => {
  const message = [
    "fix: keep the spread operator stable",
    "",
    "Agent: GPT Sol 6.2 · medium · builder",
    "A reviewer checked the result.",
  ].join("\n");
  expect(terminalAgentFinding(message))
    .toEqual({ line: 4, match: "terminal Agent line", text: "A reviewer checked the result." });
});

test("an Agent line after prose in the final block is refused: the trailer block must be strict", () => {
  const message = [
    "fix: keep the spread operator stable",
    "",
    "A reviewer checked the result.",
    "Agent: GPT Sol 6.2 · medium · builder",
  ].join("\n");
  expect(terminalAgentFinding(message))
    .toEqual({ line: 3, match: "terminal Agent line", text: "A reviewer checked the result." });
});

test("two Agent entries in the trailer block are refused", () => {
  const message = [
    "fix: keep the spread operator stable",
    "",
    "Agent: GPT Sol 6.2 · medium · builder",
    "Agent: Gemini Neon 4 · medium · builder",
  ].join("\n");
  expect(terminalAgentFinding(message))
    .toEqual({ line: 4, match: "duplicate Agent line", text: "Agent: Gemini Neon 4 · medium · builder" });
});

test("a cherry-pick note after the terminal Agent line is ignored", () => {
  const message = [
    "fix: keep the spread operator stable",
    "",
    "Agent: GPT Sol 6.2 · medium · builder",
    "",
    "(cherry picked from commit " + "1".repeat(40) + ")",
  ].join("\n");
  expect(terminalAgentFinding(message)).toBeNull();
});

test("the terminal Agent order rule applies only from 2026-12-21T00:00:00Z by committer date", () => {
  const message = [
    "fix: keep the spread operator stable",
    "",
    "Agent: GPT Sol 6.2 · medium · builder",
    "Co-authored-by: gemini-code-assist <gemini-code-assist@users.noreply.github.com>",
  ].join("\n");
  expect(terminalAgentFinding(message, { committedAt: "2026-12-20T23:59:59Z" })).toBeNull();
  expect(terminalAgentFinding(message, { committedAt: "2026-12-21T00:00:00Z" }))
    .toEqual({ line: 4, match: "terminal Agent line", text: "Co-authored-by: gemini-code-assist <gemini-code-assist@users.noreply.github.com>" });
});

test("a commit without an Agent trailer is not refused", () => {
  expect(terminalAgentFinding("fix: keep the spread operator stable\n\nA reviewer checked the result.\n")).toBeNull();
});

test("merge commits are exempt from the terminal Agent rule", () => {
  const message = "Merge 34dfae02619ebd36c8779c60f2f8f544ac3736c0 into 0fbebe63f77f3768f2ed44388c10503373da9340";
  expect(terminalAgentFinding(message, { parents: 2, author: "Floor <admin@floor.io>", committer: "GitHub <noreply@github.com>" })).toBeNull();
});

test("bot-authored commits are exempt; a web-editor committer is not", () => {
  const message = ["fix: generated change", "", "Agent: Gemini Neon 4 · orchestrator", "Co-authored-by: github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>"].join("\n");
  const author = "dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>";
  expect(terminalAgentFinding(message, { parents: 1, author, committer: author })).toBeNull();
  expect(terminalAgentFinding(message, { parents: 1, author: "Floor <admin@floor.io>", committer: "GitHub <noreply@github.com>" }))
    .toEqual({ line: 4, match: "terminal Agent line", text: "Co-authored-by: github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>" });
});

test("commits already in the base branch are not enforced", () => {
  const message = ["conformance(button): measure the three tokens", "", "Agent: Gemini Neon 4 · orchestrator", "Co-authored-by: gemini-code-assist[bot] <176961590+gemini-code-assist[bot]@users.noreply.github.com>"].join("\n");
  expect(terminalAgentFinding(message, { parents: 1, author: "Floor <admin@floor.io>", committer: "Floor <admin@floor.io>", merged: true })).toBeNull();
});

test("a merge attribution reports the exact line and a single seat match", () => {
  const seat = ["builder", "5"].join("-");
  const text = `Reviewed-by: GPT (${seat} issuecomment-7668977916)`;
  expect(commitMessageFindings(`Merge pull request #1639\n\n${text}\n`))
    .toEqual([{ line: 3, match: seat, text }]);
});

test("all hyphenated roles, shared names, and internal references are caught", () => {
  const seats = ["builder", "reviewer", "operator", "tester", "auditor", "architect", "implementer"]
    .map(role => [role, "a1"].join("-"));
  const id = ["FLO", "241"].join("-");
  const values = [...seats, ...personaNames, id];
  const text = values.join(" ");
  expect(commitMessageFindings(text).map(finding => finding.match).sort()).toEqual(values.sort());
});

test("a trailer cannot hide a prohibited name or reference", () => {
  const seat = ["reviewer", "9"].join("-");
  const id = ["flo", "92"].join("");
  const text = `Agent: GPT Sol 6.2 · medium · ${seat}`;
  const coAuthor = `Co-authored-by: ${id} <example@example.com>`;
  expect(commitMessageFindings(`${text}\n${coAuthor}`)).toEqual([
    { line: 1, match: seat, text },
    { line: 2, match: id, text: coAuthor },
  ]);
});
