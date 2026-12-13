import { expect, test } from "bun:test";
import { commitMessageFindings } from "../../scripts/check-commit-messages";
import { personaNames } from "../../scripts/public-names";

test("ordinary prose and valid trailers pass", () => {
  const message = [
    "fix: keep the spread operator stable",
    "",
    "A reviewer checked the result.",
    "",
    "Agent: GPT Sol 6.2 · medium · builder",
    "Co-authored-by: Codex <noreply@openai.com>",
  ].join("\n");
  expect(commitMessageFindings(message)).toEqual([]);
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
