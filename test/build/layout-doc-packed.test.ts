import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");

test("package.json files list ships LAYOUT.md in the published tarball", () => {
  const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as { files?: string[] };
  expect(existsSync(resolve(root, "LAYOUT.md"))).toBe(true);
  expect(pkg.files).toContain("LAYOUT.md");
});
