import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

// Other suites install browser globals. Exercise the real server realm in isolation.
test("carousel rendering, server scope and slide adoption in an isolated process", async () => {
  const child = Bun.spawn([
    process.execPath, "test", fileURLToPath(new URL("./carousel-scope.fixture.ts", import.meta.url)),
  ], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  expect(code, stdout + stderr).toBe(0);
}, 20000);
