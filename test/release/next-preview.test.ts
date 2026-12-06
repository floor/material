import { expect, test } from "bun:test";
import { decidePreview } from "../../scripts/next-preview";

const sha = "a".repeat(40);
const previous = "b".repeat(40);
const reserved = "c".repeat(40);

function fixture() {
  return {
    sha,
    version: "3.17.3",
    now: new Date("2026-12-06T15:00:00Z"),
    force: false,
    dryRun: false,
    packument: {
      "dist-tags": { latest: "3.17.3" },
      versions: { "3.18.0-next.4": { gitHead: previous } } as Record<string, { gitHead: string }>,
      time: { "3.18.0-next.4": "2026-12-06T11:00:00Z" } as Record<string, string>,
    },
    tags: [{ version: "3.18.0-next.6", sha: reserved }],
  };
}

test("a failed reservation still raises the next sequence; another minor starts its own sequence", () => {
  const options = fixture();
  expect(decidePreview(options)).toEqual({ mode: "build", version: "3.18.0-next.7", previous });
  expect(decidePreview({ ...options, version: "3.18.0" })).toEqual({ mode: "build", version: "3.19.0-next.1", previous });
});

test("a tagged commit cannot be retried, and a published commit can only repair its matching release", () => {
  const options = fixture();
  expect(decidePreview({ ...options, sha: reserved }).mode).toBe("skip");
  expect(decidePreview({ ...options, sha: previous }).mode).toBe("skip");
  options.tags.push({ version: "3.18.0-next.4", sha: previous });
  expect(decidePreview({ ...options, sha: previous }).mode).toBe("repair");
  expect(decidePreview({ ...options, sha: previous, dryRun: true }).mode).toBe("skip");
});

test("force bypasses spacing only, preserving quiet hours, the UTC cap and SHA deduplication", () => {
  const options = fixture();
  options.now = new Date("2026-12-06T14:59:59Z");
  expect(decidePreview(options).mode).toBe("skip");
  options.force = true;
  expect(decidePreview(options).mode).toBe("build");
  for (const time of ["02:00:00", "04:59:59"]) {
    expect(decidePreview({ ...options, now: new Date(`2026-12-07T${time}Z`) }).mode).toBe("skip");
  }
  expect(decidePreview({ ...options, now: new Date("2026-12-07T05:00:00Z") }).mode).toBe("build");
  for (const number of [2, 3]) {
    const version = `3.18.0-next.${number}`;
    options.packument.versions[version] = { gitHead: reserved };
    options.packument.time[version] = "2026-12-06T10:00:00Z";
  }
  expect(decidePreview(options).mode).toBe("skip");
  expect(decidePreview({ ...options, now: new Date("2026-12-07T00:00:00Z") }).mode).toBe("build");
});

test("allow dry runs before 3.17.3 and fail closed on missing publication times", () => {
  const options = fixture();
  options.packument["dist-tags"].latest = "3.17.2";
  expect(decidePreview(options).mode).toBe("skip");
  expect(decidePreview({ ...options, dryRun: true }).mode).toBe("build");
  delete options.packument.time["3.18.0-next.4"];
  expect(() => decidePreview(options)).toThrow("Missing npm publication time");
});
