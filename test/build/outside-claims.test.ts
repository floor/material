// test/build/outside-claims.test.ts
import { expect, test } from "bun:test";
import {
  CLAIM_EXPIRY_MS,
  MAX_LINKED_ISSUES,
  carriedPullNumbers,
  checkOutsideClaims,
  fixedIssueNumbers,
  fixedIssueResult,
  lastAuthorActivityAt,
  linkedIssueNumbers,
  linkedIssueResult,
  outsideClaimActive,
  outsideClaimConflict,
  outsideClaimDecision,
  outsideClaimHistory,
} from "../../scripts/outside-claims";

const ours = {
  number: 42,
  state: "open",
  user: { login: "floor", type: "User" },
  author_association: "MEMBER",
  base: { repo: { full_name: "floor/material" } },
};
const outside = {
  number: 500,
  state: "open",
  user: { login: "alice-contributor", type: "User" },
  author_association: "FIRST_TIME_CONTRIBUTOR",
  base: { repo: { full_name: "floor/material" } },
};

test("linked issue parsing reads only bounded issue numbers from fixed link keywords", () => {
  expect([...linkedIssueNumbers(
    "FiXeS #7, #8. CLOSES floor/material#7\nrefs: https://github.com/floor/material/issues/9",
  )]).toEqual([7, 8, 9]);
  expect([...fixedIssueNumbers("Fixes #7\nCloses #8\nResolves #9\nRefs #10")]).toEqual([7, 8, 9]);
  expect([...carriedPullNumbers('Fixes #7\n\nCarries #500, #501\n"Carries #502"\ncarries #503')]).toEqual([500, 501, 502]);
  const body = [
    "See #3. Prefixes #7. Fixes other/material#6. Closes https://github.com/floor/else/issues/8",
    "Fixes #0. Closes #123abc. Fixes #9007199254740992. Fixes #007.",
    "<!-- Fixes #1 -->", "`Fixes #2`", "> Refs #3", "```md", "Closes #4", "```",
    "Carries #0. Carries #123abc. Carries #9007199254740992.",
    "<!-- Carries #1 -->", "`Carries #2`", "> Carries #3", "```md", "Carries #4", "```",
  ].join("\n");
  expect([...linkedIssueNumbers(body)]).toEqual([]);
  expect([...fixedIssueNumbers(body)]).toEqual([]);
  expect([...carriedPullNumbers(body)]).toEqual([]);
  expect(linkedIssueNumbers(null).size).toBe(0);
  expect(carriedPullNumbers(undefined).size).toBe(0);
});

test("our PR fixing an issue with an open outside PR fails with one line naming it", () => {
  const conflict = outsideClaimConflict(
    { ...ours, body: "Fixes #7" },
    [ours, { ...outside, body: "Refs #7" }],
  );
  expect(conflict).toBe('Fixes #7 with open outside PR #500; add "Carries #500" to this PR body or wait for it to close.');
  expect(conflict?.includes("\n")).toBe(false);
  expect(conflict).toContain("#500");
  expect(conflict).toContain("Carries #500");
  expect(outsideClaimConflict(
    { ...ours, body: "Closes floor/material#7" },
    [{ ...outside, body: "Fixes https://github.com/floor/material/issues/7" }],
  )).toContain("#500");
});

test("a pull request linking more than five issues claims none and the shared guard agrees", () => {
  expect(MAX_LINKED_ISSUES).toBe(5);
  expect([...linkedIssueNumbers("Fixes #1, #2, #3, #4, #5")]).toEqual([1, 2, 3, 4, 5]);
  expect([...fixedIssueNumbers("Fixes #1, #2, #3, #4, #5")]).toEqual([1, 2, 3, 4, 5]);
  const six = "Fixes #7, #8, #9, #10, #11, #12";
  expect(linkedIssueResult(six)).toEqual({ issues: new Set(), overLimit: true });
  expect(fixedIssueResult("Closes #1, #2, #3, #4, #5, #6")).toEqual({ issues: new Set(), overLimit: true });
  expect(outsideClaimConflict(
    { ...ours, body: "Fixes #7" },
    [ours, { ...outside, body: six }],
  )).toBeNull();
  expect(outsideClaimConflict(
    { ...ours, body: "Fixes #1, #2, #3, #4, #5, #7" },
    [ours, { ...outside, body: "Fixes #7" }],
  )).toBeNull();
  const check = checkOutsideClaims(
    { ...ours, body: "Fixes #7" },
    [ours, { ...outside, body: six }],
  );
  expect(check.conflict).toBeNull();
  expect(check.notices).toHaveLength(1);
  expect(check.notices[0]).toContain("#500");
  expect(check.notices[0]).toContain("more than 5");
  expect(check.notices[0]).toContain("claims none");
});

test("a waiting claim ends after 14 days without author activity, excluding time waiting on us", () => {
  const now = Date.parse("2026-12-28T00:00:00Z");
  const day = 24 * 60 * 60 * 1000;
  const waiting = { ...outside, body: "Fixes #7", labels: [{ name: "outside/waiting-on-author" }] };
  const expired = { ...waiting, waitingSince: now - 15 * day, lastAuthorActivityAt: now - 20 * day };
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7" }, [ours, expired], "floor/material", now)).toBeNull();
  expect(outsideClaimDecision(expired, { now }).issues.size).toBe(0);
  const active = { ...waiting, waitingSince: now - 13 * day, lastAuthorActivityAt: now - 20 * day };
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7" }, [ours, active], "floor/material", now)).toContain("#500");
  // Twenty wall-clock days are fine when only two of them waited on the author.
  const waitingOnUs = { ...waiting, waitingSince: now - 2 * day, lastAuthorActivityAt: now - 20 * day };
  expect(outsideClaimActive({ waitingOnAuthor: true, waitingSince: waitingOnUs.waitingSince, lastAuthorActivityAt: waitingOnUs.lastAuthorActivityAt, now })).toBe(true);
  expect(outsideClaimActive({ waitingOnAuthor: true, waitingSince: now - CLAIM_EXPIRY_MS, now })).toBe(false);
  expect(outsideClaimActive({ waitingOnAuthor: false, waitingSince: now - 100 * day, lastAuthorActivityAt: now - 100 * day, now })).toBe(true);
  expect(outsideClaimActive({ waitingOnAuthor: true, waitingSince: now - 20 * day, lastAuthorActivityAt: now - 2 * day, now })).toBe(true);
});

test("author comments and pushes refresh the claim clock and a push resets waiting state", () => {
  const opened = Date.parse("2026-12-01T00:00:00Z");
  const at = (days: number) => new Date(opened + days * 24 * 60 * 60 * 1000).toISOString();
  const pull = { ...outside, head: { sha: "a".repeat(40) }, created_at: at(0) };
  const wait = { user: { login: "floor", type: "User" }, body: "State: waiting-on-author", created_at: at(1) };
  const authorComment = { user: { login: "alice-contributor", type: "User" }, body: "Working on it", created_at: at(10) };
  const oldCommit = { author: { login: "alice-contributor" }, commit: { message: "open", committer: { date: at(0) } } };
  const pushedAfterWait = { author: { login: "alice-contributor" }, commit: { message: "rewrite", committer: { date: at(12) } } };
  expect(lastAuthorActivityAt(pull, [authorComment], [], [pushedAfterWait])).toBe(opened + 12 * 24 * 60 * 60 * 1000);
  const twelveDays = opened + 12 * 24 * 60 * 60 * 1000;
  expect(outsideClaimHistory(pull, [wait, authorComment], [], [oldCommit], twelveDays)).toEqual({
    waitingOnAuthor: true,
    waitingSince: opened + 1 * 24 * 60 * 60 * 1000,
    waitingMs: 2 * 24 * 60 * 60 * 1000,
    lastAuthorActivityAt: opened + 10 * 24 * 60 * 60 * 1000,
  });
  expect(outsideClaimHistory(pull, [wait], [], [pushedAfterWait]).waitingSince).toBeNull();
});

test("only accumulated waiting-on-author time counts, not time waiting on us", () => {
  const opened = Date.parse("2026-12-01T00:00:00Z");
  const day = 24 * 60 * 60 * 1000;
  const at = (days: number) => new Date(opened + days * day).toISOString();
  const pull = { ...outside, head: { sha: "a".repeat(40) }, created_at: at(0) };
  const oldCommit = { commit: { message: "open", committer: { date: at(0) } } };
  const wait = (days: number) => ({ user: { login: "floor", type: "User" }, body: "State: waiting-on-author", created_at: at(days) });
  const maintainer = (days: number) => ({ user: { login: "floor", type: "User" }, body: "State: maintainer-fixing", created_at: at(days) });
  // Waiting day 1–6 (5 days), on us day 6–16 (10 days), waiting day 16–19 (3 days): 8 days total.
  const mostlyOnUs = outsideClaimHistory(pull, [wait(1), maintainer(6), wait(16)], [], [oldCommit], opened + 19 * day);
  expect(mostlyOnUs.waitingMs).toBe(8 * day);
  expect(outsideClaimActive({ waitingOnAuthor: true, waitingMs: mostlyOnUs.waitingMs, lastAuthorActivityAt: mostlyOnUs.lastAuthorActivityAt, now: opened + 19 * day })).toBe(true);
  // Waiting day 1–11 (10 days), on us day 11–13 (2 days), waiting day 13–19 (6 days): 16 days total.
  const expired = outsideClaimHistory(pull, [wait(1), maintainer(11), wait(13)], [], [oldCommit], opened + 19 * day);
  expect(expired.waitingMs).toBe(16 * day);
  expect(outsideClaimActive({ waitingOnAuthor: true, waitingMs: expired.waitingMs, lastAuthorActivityAt: expired.lastAuthorActivityAt, now: opened + 19 * day })).toBe(false);
});

test("a release promotion PR into main passes despite an open outside claim", () => {
  const release = {
    ...ours,
    base: { ref: "main", repo: { full_name: "floor/material" } },
    head: { ref: "release/3.24.0" },
    body: "Fixes #7",
  };
  const check = checkOutsideClaims(release, [{ ...outside, body: "Fixes #7" }], "floor/material");
  expect(check).toEqual({ conflict: null, notices: [] });
});

test("Carries #N exempts only that outside PR and only outside open PRs trigger failure", () => {
  const open = [ours, { ...outside, body: "Fixes #7" }];
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7\n\nCarries #500" }, open)).toBeNull();
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7\n\nCarries #501" }, open)).toContain("#500");
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7\n\n`Carries #500`" }, open)).toContain("#500");
  expect(outsideClaimConflict({ ...ours, body: "Fixes #8" }, open)).toBeNull();
  expect(outsideClaimConflict({ ...ours, body: "Refs #7" }, open)).toBeNull();
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7" }, [ours, { ...outside, state: "closed", body: "Fixes #7" }])).toBeNull();
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7" }, [ours, { ...outside, body: "Fixes #7", base: { repo: { full_name: "other/material" } } }])).toBeNull();
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7" }, [ours, { ...outside, body: "Fixes #7", user: { login: "floor", type: "User" }, author_association: "MEMBER" }])).toBeNull();
  expect(outsideClaimConflict({ ...outside, body: "Fixes #7" }, [{ ...ours, body: "Fixes #7" }])).toBeNull();
});
