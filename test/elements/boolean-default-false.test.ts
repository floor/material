import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

test("explicit false overrides a true component default on an element or through React", async () => {
  const child = Bun.spawn([
    process.execPath, "test",
    fileURLToPath(new URL("./boolean-default-false.fixture.ts", import.meta.url)),
  ], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  expect(code, stdout + stderr).toBe(0);
});
