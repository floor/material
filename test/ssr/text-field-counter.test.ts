// test/ssr/text-field-counter.test.ts
import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

test("the text field's character counter on the server, in an isolated process", async () => {
  const child = Bun.spawn([
    process.execPath, "test", "--timeout", "20000", fileURLToPath(new URL("./text-field-counter.fixture.ts", import.meta.url)),
  ], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  expect(code, stdout + stderr).toBe(0);
}, 20000);
