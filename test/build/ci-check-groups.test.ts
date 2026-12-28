// test/build/ci-check-groups.test.ts
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCheckGroups } from "../../scripts/ci-check-manifests";
import { laneOfChangedFiles, type MergeEvidenceRules } from "../../scripts/merge-evidence";

const REPO_ROOT = resolve(import.meta.dir, "../..");

describe("scripts/ci-check-groups.json", () => {
  test("parseCheckGroups rejects unknown keys, wrong types, double groups, double checks, and double JSON keys", () => {
    const valid = JSON.stringify([{ group: "alpha", browsers: "chromium", checks: ["alpha:check"] }]);
    expect(parseCheckGroups("groups.json", valid)).toEqual([
      { group: "alpha", browsers: "chromium", checks: ["alpha:check"] },
    ]);

    const invalidCases: Array<[string, string, RegExp]> = [
      ["unknown key", JSON.stringify([{ group: "alpha", browsers: "chromium", checks: ["alpha:check"], extra: 1 }]), /unknown key extra/],
      ["wrong type (group)", JSON.stringify([{ group: 123, browsers: "chromium", checks: ["alpha:check"] }]), /group must be/],
      ["wrong type (browsers)", JSON.stringify([{ group: "alpha", browsers: ["chromium"], checks: ["alpha:check"] }]), /browsers must be/],
      ["wrong type (checks)", JSON.stringify([{ group: "alpha", browsers: "chromium", checks: "alpha:check" }]), /checks must be/],
      ["empty checks", JSON.stringify([{ group: "alpha", browsers: "chromium", checks: [] }]), /checks must be/],
      ["wrong type (args)", JSON.stringify([{ group: "alpha", browsers: "chromium", checks: ["alpha:check"], args: 42 }]), /args must be/],
      ["double group", JSON.stringify([
        { group: "alpha", browsers: "chromium", checks: ["a:check"] },
        { group: "alpha", browsers: "webkit", checks: ["b:check"] },
      ]), /duplicate group alpha/],
      ["double check in one group", JSON.stringify([
        { group: "alpha", browsers: "chromium", checks: ["a:check", "a:check"] },
      ]), /group alpha: duplicate check a:check/],
      ["double check across groups", JSON.stringify([
        { group: "alpha", browsers: "chromium", checks: ["a:check"] },
        { group: "beta", browsers: "webkit", checks: ["a:check"] },
      ]), /duplicate check a:check/],
      ["double JSON key", '[{"group":"alpha","group":"beta","browsers":"chromium","checks":["a:check"]}]', /duplicate JSON key group/],
      ["double JSON key (checks)", '[{"group":"alpha","browsers":"chromium","checks":["a:check"],"checks":["b:check"]}]', /duplicate JSON key checks/],
      ["empty array", "[]", /non-empty JSON array/],
      ["non-array", '{"groups":[]}', /non-empty JSON array/],
      ["invalid JSON", "[{", /unexpected|expected|unterminated/i],
    ];

    for (const [label, text, pattern] of invalidCases) {
      expect(() => parseCheckGroups("groups.json", text), label).toThrow(pattern);
    }
  });

  test("scripts/ci-check-groups.json is classified as core lane like scripts/ci-checks.ts", () => {
    const rules = JSON.parse(readFileSync(resolve(REPO_ROOT, ".github/merge-evidence-rules.json"), "utf8")) as MergeEvidenceRules;
    expect(laneOfChangedFiles(["scripts/ci-check-groups.json"], rules)).toBe("core");
    expect(laneOfChangedFiles(["scripts/ci-checks.ts"], rules)).toBe("core");
  });
});
