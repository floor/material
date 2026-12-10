// test/ssr/nonce.test.ts
import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

test("SSR nonce option in an isolated realm", async () => {
  const child = Bun.spawn([process.execPath, "test", "--timeout", "20000", fileURLToPath(new URL("./nonce.fixture.ts", import.meta.url))], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  expect(code, stdout + stderr).toBe(0);
}, 30000);
