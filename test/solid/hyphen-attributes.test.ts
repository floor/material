import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

// The Solid client build and its element registry need a fresh DOM and the browser condition.
test("Solid browser components put hyphenated host attributes on the element reactively", async () => {
  const child = Bun.spawn([
    process.execPath, "test", "--conditions=browser", "--timeout", "20000",
    fileURLToPath(new URL("./hyphen-attributes.fixture.ts", import.meta.url)),
  ], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  expect(code, stdout + stderr).toBe(0);
  const output = stripVTControlCharacters(stdout + stderr);
  expect(output).toMatch(/^\(pass\) Solid component own attributes without a JS property are written as HTML attributes(?:\s|$)/m);
}, 60000);
