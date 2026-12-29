// test/build/outside-pull-request.test.ts
import { expect, test } from "bun:test";
import { isOutsidePullRequest } from "../../scripts/main-ci-proof";

test("shared outside pull predicate requires a present person login, another or deleted head repo, and outside contributor", () => {
  const fork = {
    user: { login: "alice-contributor", type: "User" },
    author_association: "FIRST_TIME_CONTRIBUTOR",
    head: { repo: { full_name: "alice-contributor/material" } },
  };
  expect(isOutsidePullRequest(fork)).toBe(true);
  expect(isOutsidePullRequest({ ...fork, head: { repo: null } })).toBe(true);
  expect(isOutsidePullRequest({ ...fork, head: { repo: { full_name: "floor/material" } } })).toBe(false);
  expect(isOutsidePullRequest({ ...fork, head: {} })).toBe(false);
  expect(isOutsidePullRequest({ ...fork, head: { repo: {} } })).toBe(false);
  expect(isOutsidePullRequest({ ...fork, head: { repo: { full_name: "" } } })).toBe(false);
  expect(isOutsidePullRequest({ ...fork, user: { type: "User" } })).toBe(false);
  expect(isOutsidePullRequest({ ...fork, user: { login: "  ", type: "User" } })).toBe(false);
  expect(isOutsidePullRequest({ ...fork, user: { login: "github-actions[bot]", type: "Bot" } })).toBe(false);
  expect(isOutsidePullRequest({ ...fork, user: { login: "github-actions[bot]", type: "Bot" }, head: { repo: null } })).toBe(false);
  expect(isOutsidePullRequest({ ...fork, user: { login: "someone" } })).toBe(true);
  expect(isOutsidePullRequest({ ...fork, user: { type: "User" }, head: { repo: null } })).toBe(false);
  expect(isOutsidePullRequest({ ...fork, user: { login: "floor", type: "User" } })).toBe(false);
  expect(isOutsidePullRequest({ ...fork, author_association: "MEMBER" })).toBe(false);
  expect(isOutsidePullRequest({ ...fork, user: { login: "Organization", type: "Organization" }, head: { repo: null } })).toBe(false);
});
