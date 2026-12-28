// test/build/outside-claims.test.ts
import { expect, test } from "bun:test";
import {
  carriedPullNumbers,
  fixedIssueNumbers,
  linkedIssueNumbers,
  outsideClaimConflict,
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
