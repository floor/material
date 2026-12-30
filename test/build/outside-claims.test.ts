// test/build/outside-claims.test.ts
import { expect, test } from "bun:test";
import {
  CLOSING_ISSUES_QUERY,
  MAX_FIXED_ISSUES,
  MAX_LINKED_ISSUES,
  carriedPullNumbers,
  checkOutsideClaims,
  fixedIssueNumbers,
  fixedIssueResult,
  isClaimExemptPull,
  linkedIssueNumbers,
  linkedIssueResult,
  outsideClaimConflict,
  parseClosingIssuesReferencesResponse,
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
  head: { repo: { full_name: "alice-contributor/material" } },
};
const numbers = (count: number) => Array.from({ length: count }, (_, index) => index + 1);

test("linked issue parsing: outside uses closing words + sidebar links, ours uses closing words + ref/refs + #N in title", () => {
  expect([...linkedIssueNumbers(
    "FiXeS #7, #8. CLOSES floor/material#7\nrefs: https://github.com/floor/material/issues/9",
  )]).toEqual([7, 8]);
  expect([...linkedIssueNumbers("See #9", [7, 8])]).toEqual([7, 8]);
  expect([...fixedIssueNumbers("Fixes #7\nCloses #8\nResolves #9\nRefs #10", "fix(button): handle #11")]).toEqual([7, 8, 9, 10, 11]);
  expect([...carriedPullNumbers('Fixes #7\n\nCarries #500, #501\n"Carries #502"\ncarries #503')]).toEqual([500, 501, 502, 503]);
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

test("outside reserves with closing words or sidebar links only; ours is checked on closing words, ref/refs and #N in title", () => {
  const closingWords = [
    "fix", "FIXES", "FiXeD",
    "close", "CLOSES", "ClOsEd",
    "resolve", "RESOLVES", "ReSoLvEd",
  ];
  for (const [index, word] of closingWords.entries()) {
    const id = index + 1;
    const body = `${word} #${id}`;
    expect([...linkedIssueNumbers(body)]).toEqual([id]);
    expect([...fixedIssueNumbers(body)]).toEqual([id]);
    expect(outsideClaimConflict(
      { ...ours, body },
      [ours, { ...outside, body: `${word.toUpperCase()} #${id}` }],
      new Set([id]),
    )).toContain(`#${id}`);
  }
  // Outside 'Ref #10' / 'Refs #10' does NOT reserve (solves roadmap mentions).
  for (const word of ["ref", "ReFs"]) {
    expect([...linkedIssueNumbers(`${word} #10`)]).toEqual([]);
    expect([...fixedIssueNumbers(`${word} #10`)]).toEqual([10]);
  }
  expect(outsideClaimConflict(
    { ...ours, body: "Fixes #10" },
    [ours, { ...outside, body: "Refs #10" }],
    new Set([10]),
  )).toBeNull();
  // Ours with 'Ref #10' or '#10' in title DOES conflict with an outside closing link or sidebar link.
  expect(outsideClaimConflict(
    { ...ours, body: "Ref #10" },
    [ours, { ...outside, body: "Fixes #10" }],
    new Set([10]),
  )).toContain("#500");
  expect(outsideClaimConflict(
    { ...ours, title: "fix(chips): corner target (#10)", body: "" },
    [ours, { ...outside, body: "", closingIssuesReferences: [10] }],
    new Set([10]),
  )).toContain("#500");
});

test("outside links cap at five, while our pull request fixes are checked up to fifty", () => {
  expect(MAX_LINKED_ISSUES).toBe(5);
  expect(MAX_FIXED_ISSUES).toBe(50);
  expect([...linkedIssueNumbers("Fixes #1, #2, #3, #4, #5")]).toEqual([1, 2, 3, 4, 5]);
  expect(linkedIssueResult("Fixes #1, #2, #3, #4, #5, #6")).toEqual({ issues: new Set(), overLimit: true });
  const fifty = numbers(50).map(number => `#${number}`).join(", ");
  expect([...fixedIssueNumbers(`Fixes ${fifty}`)]).toEqual(numbers(50));
  expect(fixedIssueResult(`Fixes ${fifty}, #51`)).toEqual({ issues: new Set(), overLimit: true });
});

test("the guard checks all nine issues our pull request fixes, not just five", () => {
  const fixed = numbers(9).map(number => `#${number}`).join(", ");
  const conflict = outsideClaimConflict(
    { ...ours, body: `Fixes ${fixed}` },
    [ours, { ...outside, body: "Fixes #7" }],
    new Set([7]),
  );
  expect(conflict).not.toBeNull();
  expect(conflict).toContain("#7");
  expect(conflict).toContain("#500");
  expect(conflict).toContain("Carries #500");
  expect(outsideClaimConflict(
    { ...ours, body: `Fixes ${fixed}` },
    [ours, { ...outside, body: "Fixes #7", labels: [{ name: "outside/waiting-on-author" }] }],
    new Set(),
  )).toBeNull();
});

test("more than fifty fixed issues fails with a clear line instead of passing or reading more", () => {
  const body = `Fixes ${numbers(50).map(number => `#${number}`).join(", ")}, #51`;
  const check = checkOutsideClaims({ ...ours, body }, [ours], new Set());
  expect(check.conflict).toBe(`Fixes more than ${MAX_FIXED_ISSUES} issues; outside claims cannot be checked.`);
});

test("our PR fixing an issue with an open outside PR fails with one line naming it", () => {
  const conflict = outsideClaimConflict(
    { ...ours, body: "Fixes #7" },
    [ours, { ...outside, body: "Closes #7" }],
    new Set([7]),
  );
  expect(conflict).toBe('Fixes #7 with open outside PR #500; merge their branch into ours with "Carries #500", or comment or push to check again.');
  expect(conflict?.includes("\n")).toBe(false);
  expect(conflict).toContain("#500");
  expect(conflict).toContain("Carries #500");
  expect(outsideClaimConflict(
    { ...ours, body: "Closes floor/material#7" },
    [{ ...outside, body: "Fixes https://github.com/floor/material/issues/7" }],
    new Set([7]),
  )).toContain("#500");
});

test("late outside/claimed label still blocks unless the outside PR is waiting on its author", () => {
  const activeOutside = { ...outside, body: "Fixes #7", labels: [{ name: "outside/needs-review" }] };
  const unlabeledOutside = { ...outside, body: "Fixes #7" };
  const waitingOutside = { ...outside, body: "Fixes #7", labels: [{ name: "outside/waiting-on-author" }] };
  // Missing outside/claimed still conflicts when outside PR does not carry outside/waiting-on-author.
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7" }, [ours, activeOutside], new Set())).toContain("#500");
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7" }, [ours, unlabeledOutside], new Set())).toContain("#500");
  // Waiting on author still conflicts while outside/claimed is present.
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7" }, [ours, waitingOutside], new Set([7]))).toContain("#500");
  // Missing outside/claimed frees the issue only when the outside PR carries outside/waiting-on-author.
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7" }, [ours, waitingOutside], new Set())).toBeNull();
});

test("'Carries #N' passes only when our branch contains #N's HEAD commit", () => {
  const outsideHead = "9".repeat(40);
  const open = [ours, { ...outside, head: { sha: outsideHead, repo: { full_name: "alice-contributor/material" } }, body: "Fixes #7" }];
  // Without #500's HEAD in our branch (e.g. contributor pushed a newer head or prose only), Carries #500 asks to merge their latest head.
  const withoutHead = outsideClaimConflict({ ...ours, body: "Fixes #7\n\nCarries #500" }, open, new Set([7]));
  expect(withoutHead).toBe('Fixes #7 with open outside PR #500; merge their latest head (9999999), or comment or push to check again.');
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7\n\nCarries #500" }, open, new Set([7]), "floor/material", new Set(["8".repeat(40)]))).toContain("merge their latest head (9999999)");
  // When #500's HEAD commit is in our branch, Carries #500 passes.
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7\n\nCarries #500" }, open, new Set([7]), "floor/material", new Set([outsideHead]))).toBeNull();
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7\n\nCarries #500" }, open, new Set(), "floor/material", new Set([outsideHead]))).toBeNull();
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7\n\nCarries #501" }, open, new Set([7]), "floor/material", new Set([outsideHead]))).toContain("#500");
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7\n\n`Carries #500`" }, open, new Set([7]), "floor/material", new Set([outsideHead]))).toContain("#500");
});

test("the outside/claimed label and open pulls edge cases", () => {
  const open = [ours, { ...outside, body: "Fixes #7" }];
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7" }, [ours], new Set([7]))).toBeNull();
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7" }, [ours, { ...outside, body: "Fixes #8" }], new Set([7]))).toBeNull();
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7" }, [ours, { ...outside, body: "Fixes #1, #2, #3, #4, #5, #7" }], new Set([7]))).toBeNull();
  const six = checkOutsideClaims({ ...ours, body: "Fixes #7" }, [ours, { ...outside, body: "Fixes #1, #2, #3, #4, #5, #7" }], new Set([7]));
  expect(six.conflict).toBeNull();
  expect(six.notices).toHaveLength(1);
  expect(six.notices[0]).toContain("#500");
  expect(six.notices[0]).toContain("more than 5");
  expect(six.notices[0]).toContain("claims none");
  expect(outsideClaimConflict({ ...ours, body: "Fixes #8" }, open, new Set([7]))).toBeNull();
  expect(outsideClaimConflict({ ...ours, body: "Refs #7" }, open, new Set([7]))).toContain("#500");
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7" }, [ours, { ...outside, state: "closed", body: "Fixes #7" }], new Set([7]))).toBeNull();
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7" }, [ours, { ...outside, body: "Fixes #7", base: { repo: { full_name: "other/material" } } }], new Set([7]))).toBeNull();
  expect(outsideClaimConflict({ ...ours, body: "Fixes #7" }, [ours, { ...outside, body: "Fixes #7", user: { login: "floor", type: "User" }, author_association: "MEMBER" }], new Set([7]))).toBeNull();
  expect(outsideClaimConflict({ ...outside, body: "Fixes #7" }, [{ ...ours, body: "Fixes #7" }], new Set([7]))).toBeNull();
});

test("release promotions into main and release-bot forward merges into next pass, while ordinary PRs named forward-merge are checked", () => {
  const release = {
    ...ours,
    base: { ref: "main", repo: { full_name: "floor/material" } },
    head: { ref: "release/3.24.0" },
    body: "Fixes #7",
  };
  const botForwardMerge = {
    ...ours,
    user: { login: "github-actions[bot]", type: "Bot" },
    base: { ref: "next", repo: { full_name: "floor/material" } },
    head: { ref: "forward-merge/v3.23.16", repo: { full_name: "floor/material" } },
    body: "Fixes #7",
  };
  const ordinaryForwardMerge = {
    ...ours,
    user: { login: "floor", type: "User" },
    base: { ref: "next", repo: { full_name: "floor/material" } },
    head: { ref: "forward-merge/3.0.0", repo: { full_name: "floor/material" } },
    body: "Fixes #7",
  };
  expect(isClaimExemptPull(release)).toBe(true);
  expect(isClaimExemptPull(botForwardMerge)).toBe(true);
  expect(isClaimExemptPull(ordinaryForwardMerge)).toBe(false);
  expect(checkOutsideClaims(release, [{ ...outside, body: "Fixes #7" }], new Set([7]))).toEqual({ conflict: null, notices: [] });
  expect(checkOutsideClaims(botForwardMerge, [{ ...outside, body: "Fixes #7" }], new Set([7]))).toEqual({ conflict: null, notices: [] });
  expect(checkOutsideClaims(ordinaryForwardMerge, [{ ...outside, body: "Fixes #7" }], new Set([7])).conflict).toContain("#500");
});

test("a pull request number in our title like (#2353) is ignored once filtered to confirmed issues", () => {
  const prTitle = { ...ours, title: "fix(chip): cherry-pick guard (#2353)", body: "" };
  const outsideLinkingSameNumber = { ...outside, body: "Fixes #2353" };
  expect(checkOutsideClaims(prTitle, [outsideLinkingSameNumber], new Set([2353]), "floor/material", new Set(), new Set())).toEqual({
    conflict: null,
    notices: [],
  });
  expect(checkOutsideClaims(prTitle, [outsideLinkingSameNumber], new Set([2353]), "floor/material", new Set(), new Set([2353])).conflict).toContain("#500");
});

test("shared closingIssuesReferences GraphQL parser keeps same-repo issues and throws on malformed payloads", () => {
  expect(CLOSING_ISSUES_QUERY).toContain("closingIssuesReferences");
  expect(parseClosingIssuesReferencesResponse({
    repository: {
      pullRequest: {
        closingIssuesReferences: {
          nodes: [
            { number: 7, repository: { nameWithOwner: "floor/material" } },
            { number: 8, repository: { nameWithOwner: "other/repo" } },
          ],
        },
      },
    },
  }, 500, "floor/material")).toEqual([7]);
  expect(parseClosingIssuesReferencesResponse({ repository: { pullRequest: null } }, 500, "floor/material")).toEqual([]);
  expect(() => parseClosingIssuesReferencesResponse({ repository: {} }, 500, "floor/material")).toThrow(/closingIssuesReferences/);
});
