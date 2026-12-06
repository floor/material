import assert from "node:assert/strict";
import { join } from "node:path";
import { createPackageFixture } from "./package-fixture";

const target = process.argv[2];
assert(target, "Expected the preview archive output path");
const fixture = await createPackageFixture();
try {
  await Bun.write(target, Bun.file(join(fixture.directory, fixture.pack.filename)));
} finally {
  await fixture.cleanup();
}
