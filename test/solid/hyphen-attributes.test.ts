import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The Solid client build and its element registry need a fresh DOM and the browser condition.
test("Solid browser components put hyphenated host attributes on the element reactively", async () => {
  const dir = await mkdtemp(join(tmpdir(), "solid-attributes-"));
  const report = join(dir, "results.xml");
  try {
    const child = Bun.spawn([
      process.execPath, "test", "--conditions=browser", "--timeout", "20000",
      "--reporter=junit", `--reporter-outfile=${report}`,
      fileURLToPath(new URL("./hyphen-attributes.fixture.ts", import.meta.url)),
    ], { stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
    ]);
    expect(code, stdout + stderr).toBe(0);
    // Bun omits console pass lines in some environments. A passing JUnit case has no child elements.
    const xml = await Bun.file(report).text();
    expect(xml).toMatch(/<testcase\b[^>]*\bname="Solid component own attributes without a JS property are written as HTML attributes"[^>]*\/>/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 60000);
