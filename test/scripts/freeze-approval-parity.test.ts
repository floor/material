import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  GhApiError,
  assertReleaseListsNotEmpty,
  readReleaseFiles,
  type CommitPageGetter,
} from "../../scripts/freeze-approval-parity";

const root = resolve(import.meta.dir, "../..");
const sha = "a".repeat(40);
const file = (name: string) => ({
  filename: name,
  status: "modified",
  sha: "b".repeat(40),
  additions: 1,
  deletions: 2,
  patch: "-old\n+new",
});

describe("freeze-approval-parity recorder", () => {
  test("releaseFiles reads one page", async () => {
    const calls: string[] = [];
    const getPage: CommitPageGetter = async path => {
      calls.push(path);
      return { sha, files: [file("src/a.ts"), file("src/b.ts")] };
    };
    const files = await readReleaseFiles(sha, getPage);
    expect(calls).toEqual([`commits/${sha}?per_page=100&page=1`]);
    expect(files?.map(entry => entry.filename)).toEqual(["src/a.ts", "src/b.ts"]);
    expect(files?.[0]).toMatchObject({ status: "modified", additions: 1, deletions: 2, patch: "-old\n+new" });
  });

  test("releaseFiles reads two pages", async () => {
    const calls: string[] = [];
    const firstPage = Array.from({ length: 100 }, (_, index) => file(`first-${index}.ts`));
    const getPage: CommitPageGetter = async path => {
      calls.push(path);
      if (path.endsWith("page=1")) return { sha, files: firstPage };
      if (path.endsWith("page=2")) return { sha, files: [file("second-0.ts")] };
      throw new Error(`unexpected ${path}`);
    };
    const files = await readReleaseFiles(sha, getPage);
    expect(calls).toEqual([
      `commits/${sha}?per_page=100&page=1`,
      `commits/${sha}?per_page=100&page=2`,
    ]);
    expect(files).toHaveLength(101);
    expect(files?.at(-1)?.filename).toBe("second-0.ts");
  });

  test("releaseFiles marks the whole list unreadable when a second page is bad", async () => {
    const calls: string[] = [];
    const firstPage = Array.from({ length: 100 }, (_, index) => file(`first-${index}.ts`));
    const getPage: CommitPageGetter = async path => {
      calls.push(path);
      if (path.endsWith("page=1")) return { sha, files: firstPage };
      return { sha: "c".repeat(40), files: [file("wrong-sha.ts")] };
    };
    expect(await readReleaseFiles(sha, getPage)).toBeNull();
    expect(calls).toHaveLength(2);

    const malformed: CommitPageGetter = async path =>
      path.endsWith("page=1") ? { sha, files: firstPage } : { sha, files: null };
    expect(await readReleaseFiles(sha, malformed)).toBeNull();
  });

  test("releaseFiles returns null for a 404 or 410", async () => {
    expect(await readReleaseFiles(sha, async () => null)).toBeNull();
    expect(await readReleaseFiles(sha, async () => {
      throw new GhApiError(`commits/${sha}?per_page=100&page=1`, 404, "Not Found");
    })).toBeNull();
    expect(await readReleaseFiles(sha, async () => {
      throw new GhApiError(`commits/${sha}?per_page=100&page=1`, 410, "Gone");
    })).toBeNull();
  });

  test("recorder holds no login data and reads GitHub only through gh api", () => {
    const source = readFileSync(resolve(root, "scripts/freeze-approval-parity.ts"), "utf8");
    expect(source).not.toMatch(/GH_TOKEN|GITHUB_TOKEN|gh auth token|Authorization|Bearer|api\.github\.com|fetch\(/);
    expect(source).toMatch(/\["gh", \.\.\.args\]/);
    expect(source).toMatch(/\["api", fullPath\]/);
  });

  test("recorder stops when every list of a release is empty", () => {
    const releasePull = { number: 2323, labels: [{ name: "release" }] };
    expect(() => assertReleaseListsNotEmpty(2323, releasePull, {
      releaseFiles: { [sha]: null },
      releaseAssociations: { [sha]: [{ number: 2323 }] },
    })).toThrow(/release #2323 has every list empty/);

    expect(() => assertReleaseListsNotEmpty(2323, releasePull, {
      releaseFiles: { [sha]: [file("package.json")] },
    })).not.toThrow();

    expect(() => assertReleaseListsNotEmpty(2274, { number: 2274, labels: [{ name: "full-ci" }] }, {
      releaseFiles: {},
    })).not.toThrow();
  });
});
