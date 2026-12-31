import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

test("explicit false overrides a true component default on an element or through React and Vue", async () => {
  const child = Bun.spawn([
    process.execPath, "test",
    fileURLToPath(new URL("./boolean-default-false.fixture.ts", import.meta.url)),
  ], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  expect(code, stdout + stderr).toBe(0);
});

test("configured booleans preserve user dismissal across unrelated adapter updates", async () => {
  const child = Bun.spawn([
    process.execPath, "test", "--conditions=browser",
    fileURLToPath(new URL("../solid/boolean-rerender.fixture.ts", import.meta.url)),
  ], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  expect(code, stdout + stderr).toBe(0);
});
